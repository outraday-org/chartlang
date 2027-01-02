// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { readFileSync } from "node:fs";

import { feedKey } from "@invinite-org/chartlang-core";
import { describe, expect, it, vi } from "vitest";

import { compiled, walk } from "./__fixtures__/scripts.js";
import { alertRunnerCapabilities } from "./capabilities.js";
import { securityUseOf, snapshotFidelityOf } from "./fidelity.js";
import { createAlertRunner } from "./runner.js";
import { chunkEnd } from "./securityFeeds.js";
import { createSeriesRunner } from "./series.js";
import type {
    AlertBar,
    AlertRunnerCompiledScript,
    AlertRunnerDiagnostic,
    CreateSeriesRunnerOpts,
    SeriesRunner,
} from "./types.js";

vi.setConfig({ testTimeout: 120_000 });

const DAY = 86_400_000;
const MAIN = walk(120, 0, DAY);
const QQQ = MAIN.map((bar, i) => priced(bar, 300 + 20 * Math.sin(i / 5) + i));
const SPY = MAIN.map((bar, i) => priced(bar, 500 + 30 * Math.cos(i / 7) - i));
const LAST = MAIN.length - 1;

function priced(bar: AlertBar, close: number): AlertBar {
    return { ...bar, open: close - 1, high: close + 2, low: close - 2, close };
}

function script(body: string, inputs = ""): string {
    return `import { defineIndicator, input } from "@invinite-org/chartlang-core";

export default defineIndicator({
    name: "Feeds",
    apiVersion: 1,
    overlay: false,
    inputs: { ${inputs} },
    compute({ bar, ta, plot, request, inputs, alert, barstate }) {
        ${body}
    },
});
`;
}

const INPUTS = `sym: input.symbol("NASDAQ:QQQ"), tf: input.interval("")`;
const REQUEST = "{ symbol: inputs.sym as string, interval: inputs.tf as string }";

/** Close, the one before, and two averages: on the main clock and inside the expression. */
const BOTH_FORMS = script(
    `const q = request.security(${REQUEST});
        const e = request.security(${REQUEST}, (b) => ta.ema(b.close, 5));
        plot(q.close.current, { title: "close" });
        plot(q.close[1], { title: "previous" });
        plot(ta.ema(q.close.current, 5).current, { title: "outer" });
        plot(e.current, { title: "inner" });
        plot(e[1], { title: "inner previous" });
        plot(ta.ema(bar.close, 5).current, { title: "own" });`,
    INPUTS,
);

const QQQ_FEED = { symbol: "NASDAQ:QQQ", interval: "", barInterval: "1D" };
const QQQ_KEY = feedKey("NASDAQ:QQQ", "");

type Opened = Readonly<{
    runner: SeriesRunner;
    seen: AlertRunnerDiagnostic[];
    titled(plots: Readonly<Record<string, unknown>>): Record<string, unknown>;
}>;

async function open(
    source: string | AlertRunnerCompiledScript,
    extra: Partial<CreateSeriesRunnerOpts> = {},
): Promise<Opened> {
    const script = typeof source === "string" ? await compiled(source) : source;
    const plots = script.manifest.plots ?? [];
    const seen: AlertRunnerDiagnostic[] = [];
    const runner = await createSeriesRunner({
        compiled: script,
        interval: "1D",
        symInfo: { ticker: "TQQQ" },
        plotSlots: plots.map((plot) => plot.slotId),
        minWarmUpBars: 0,
        // Real time depends on the machine; the step budget still holds.
        limits: { maxStepMs: 60_000 },
        onDiagnostic: (d) => {
            if (!d.message.startsWith("step overshoot")) seen.push(d);
        },
        ...extra,
    });
    return {
        runner,
        seen,
        titled: (values) =>
            Object.fromEntries(plots.map((plot) => [plot.title, values[plot.slotId]])),
    };
}

/** Per title, the value of every main bar: all bars in the warm-up. */
async function warm(
    source: string,
    main: ReadonlyArray<AlertBar>,
    secondary: Readonly<Record<string, ReadonlyArray<AlertBar>>>,
    extra: Partial<CreateSeriesRunnerOpts>,
): Promise<Record<string, unknown>> {
    const { runner, seen, titled } = await open(source, extra);
    const { plots } = await runner.warmUp(main, { secondary });
    runner.dispose();
    expect(seen).toEqual([]);
    return titled(plots);
}

/** The same, one closed bar after the other. */
async function live(
    source: string,
    main: ReadonlyArray<AlertBar>,
    secondary: Readonly<Record<string, ReadonlyArray<AlertBar>>>,
    extra: Partial<CreateSeriesRunnerOpts>,
): Promise<Record<string, unknown>> {
    const { runner, seen, titled } = await open(source, extra);
    const rows: Record<string, unknown>[] = [];
    const next = new Map(Object.keys(secondary).map((key) => [key, 0]));
    for (const bar of main) {
        for (const [key, bars] of Object.entries(secondary)) {
            let i = next.get(key) as number;
            for (; i < bars.length && (bars[i] as AlertBar).time <= bar.time; i += 1) {
                await runner.onSecondaryBarClose(key, bars[i] as AlertBar);
            }
            next.set(key, i);
        }
        rows.push(titled((await runner.onBarClose(bar)).plots));
    }
    runner.dispose();
    expect(seen).toEqual([]);
    return Object.fromEntries(
        Object.keys(rows[0] ?? {}).map((title) => [title, rows.map((row) => row[title])]),
    );
}

const closes = (bars: ReadonlyArray<AlertBar>): number[] => bars.map((bar) => bar.close);

describe("feeds of another symbol", () => {
    it("reads them on the alert's own timeframe, in both forms", async () => {
        const got = await warm(
            BOTH_FORMS,
            MAIN,
            { [QQQ_KEY]: QQQ },
            {
                securityFeeds: [QQQ_FEED],
                warmUpChunkBars: 25,
            },
        );
        expect(got.close).toEqual(closes(QQQ));
        expect(got.previous).toEqual([Number.NaN, ...closes(QQQ).slice(0, -1)]);
        expect(got.inner).toEqual(got.outer);
        // The same average a runner on QQQ itself gives.
        const onQqq = await warm(
            BOTH_FORMS,
            QQQ,
            {},
            {
                symInfo: { ticker: "QQQ" },
                securityFeeds: [],
                ownSymbols: ["NASDAQ:QQQ"],
            },
        );
        expect(got.inner).toEqual(onQqq.own);
        expect(onQqq.inner).toEqual(onQqq.own);
        expect(onQqq.close).toEqual(closes(QQQ));
    });

    it("gives the same in the warm-up, in any chunk, as bar by bar", async () => {
        const secondary = { [QQQ_KEY]: QQQ };
        const extra = { securityFeeds: [QQQ_FEED] };
        const one = await live(BOTH_FORMS, MAIN, secondary, extra);
        expect(one.close).toEqual(closes(QQQ));
        for (const warmUpChunkBars of [1, 7, 25, 500]) {
            expect(
                await warm(BOTH_FORMS, MAIN, secondary, { ...extra, warmUpChunkBars }),
                `chunks of ${warmUpChunkBars}`,
            ).toEqual(one);
        }
    });

    it("follows an input.symbol and an input.interval off their defaults", async () => {
        const week = 7 * DAY;
        const weeks = SPY.filter((_, i) => i % 7 === 0);
        const spyDaily = { symbol: "AMEX:SPY", interval: "", barInterval: "1D" };
        const daily = await warm(
            BOTH_FORMS,
            MAIN,
            { [feedKey("AMEX:SPY", "")]: SPY },
            {
                securityFeeds: [spyDaily],
                inputs: { sym: "AMEX:SPY" },
            },
        );
        expect(daily.close).toEqual(closes(SPY));
        const secondary = { [feedKey("AMEX:SPY", "1W")]: weeks };
        const extra = {
            securityFeeds: [{ symbol: "AMEX:SPY", interval: "1W", barInterval: "1W" }],
            inputs: { sym: "AMEX:SPY", tf: "1W" },
        };
        const weekly = await warm(BOTH_FORMS, MAIN, secondary, extra);
        const opened = MAIN.map((bar) => weeks.filter((w) => w.time <= bar.time).at(-1)?.close);
        expect(weeks[1]?.time).toBe((weeks[0] as AlertBar).time + week);
        expect(weekly.close).toEqual(opened);
        expect(await live(BOTH_FORMS, MAIN, secondary, extra)).toEqual(weekly);
    });

    it("keeps two symbols apart", async () => {
        const source = script(
            `plot(request.security({ symbol: "NASDAQ:QQQ", interval: "" }).close.current, { title: "q" });
        plot(request.security({ symbol: "AMEX:SPY", interval: "" }).close.current, { title: "s" });
        plot(request.security({ symbol: "NASDAQ:QQQ", interval: "" }, (b) => b.close.current).current, { title: "qe" });
        plot(request.security({ symbol: "AMEX:SPY", interval: "" }, (b) => b.close.current).current, { title: "se" });`,
        );
        const got = await warm(
            source,
            MAIN,
            { [QQQ_KEY]: QQQ, "AMEX:SPY@": SPY },
            { securityFeeds: [QQQ_FEED, { ...QQQ_FEED, symbol: "AMEX:SPY" }] },
        );
        expect(got.q).toEqual(closes(QQQ));
        expect(got.qe).toEqual(closes(QQQ));
        expect(got.s).toEqual(closes(SPY));
        expect(got.se).toEqual(closes(SPY));
    });

    it("pairs by open time when the other symbol has fewer, more or other bars", async () => {
        const weekendDays = MAIN.filter((_, i) => i % 7 < 5);
        const hole = QQQ.filter((_, i) => i < 40 || i >= 47);
        const cases: ReadonlyArray<readonly [string, AlertBar[], AlertBar[]]> = [
            ["starts later", MAIN, QQQ.slice(30)],
            ["starts earlier", MAIN.slice(60), QQQ],
            ["ends earlier", MAIN, QQQ.slice(0, 100)],
            ["has a hole", MAIN, hole],
            ["trades on more days", weekendDays, QQQ],
            ["trades on fewer days", MAIN, QQQ.filter((_, i) => i % 7 < 5)],
        ];
        const last = (times: AlertBar[], until: number): number =>
            times.filter((bar) => bar.time <= until).at(-1)?.close ?? Number.NaN;
        for (const [name, main, other] of cases) {
            const secondary = { [QQQ_KEY]: other };
            const extra = { securityFeeds: [QQQ_FEED], warmUpChunkBars: 25 };
            const got = await warm(BOTH_FORMS, main, secondary, extra);
            expect(got.close, name).toEqual(main.map((bar) => last(other, bar.time)));
            expect(got.previous, name).toEqual([
                Number.NaN,
                ...main.slice(0, -1).map((bar) => last(other, bar.time)),
            ]);
            if (name !== "starts earlier") {
                expect(await live(BOTH_FORMS, main, secondary, extra), name).toEqual(got);
            }
        }
    });

    it("runs years of earlier bars in chunks, not in the first compute", async () => {
        const years = walk(3_000, 0, DAY).map((bar) => ({ ...bar, time: bar.time - 2_900 * DAY }));
        const source = script(
            `const e = request.security({ symbol: "NASDAQ:QQQ", interval: "" }, (b) => ta.ema(b.close, 5));
        if (bar.close > 0) alert("bar");
        plot(e.current, { title: "e" });
        plot(ta.ema(bar.close, 5).current, { title: "own" });`,
        );
        // 2,901 bars at once need far more than this.
        const limits = { maxStepMs: 60_000, maxSteps: 200_000 };
        const main = years.slice(-50);
        const { runner, seen, titled } = await open(source, {
            securityFeeds: [QQQ_FEED],
            warmUpChunkBars: 25,
            limits,
        });
        const plots = titled(
            (await runner.warmUp(main, { secondary: { [QQQ_KEY]: years } })).plots,
        );
        expect(seen).toEqual([]);
        expect(runner.lastBarTime).toBe(main.at(-1)?.time);
        runner.dispose();
        const all = await warm(
            source,
            years,
            {},
            { securityFeeds: [], ownSymbols: ["NASDAQ:QQQ"] },
        );
        expect(plots.e).toEqual((all.own as number[]).slice(-50));
        // The tick that hands the expressions over leaves nothing behind.
        const plain = await warm(source, main, { [QQQ_KEY]: [] }, { securityFeeds: [QQQ_FEED] });
        expect(plots.own).toEqual(plain.own);
    });

    it("keeps an external series in step with a long history before the first bar", async () => {
        const source = script(
            `plot(inputs.fed.current, { title: "fed" });
        plot(request.security({ symbol: "NASDAQ:QQQ", interval: "" }, (b) => b.close.current).current, { title: "q" });`,
            `fed: input.externalSeries({ name: "fed", schema: { kind: "external-series-schema" } })`,
        );
        const { runner, seen, titled } = await open(source, {
            securityFeeds: [QQQ_FEED],
            externalSeries: { names: ["fed"] },
            warmUpChunkBars: 5,
        });
        const main = MAIN.slice(60, LAST);
        const { plots } = await runner.warmUp(main, {
            secondary: { [QQQ_KEY]: QQQ.slice(0, LAST) },
            externalSeries: { fed: main.map((_, i) => i) },
        });
        expect(titled(plots)).toEqual({
            fed: main.map((_, i) => i),
            q: closes(QQQ.slice(60, LAST)),
        });
        // The lossy copy replays the same events.
        const pre = await runner.onPreClose(MAIN[LAST] as AlertBar, 0, {
            secondary: { [QQQ_KEY]: QQQ[LAST] as AlertBar },
            externalSeries: { fed: 77 },
        });
        expect(titled(pre.plots)).toEqual({ fed: 77, q: QQQ[LAST]?.close });
        expect(seen).toEqual([]);
        runner.dispose();
    });
});

describe("Trend Wizard, as converted from Pine", () => {
    it("gives on TQQQ with its switch on the trend it gives on a QQQ alert", async () => {
        const source = readFileSync(
            new URL(
                "../../pine-converter/fixtures/98-trend-wizard-full.expected.chart.ts",
                import.meta.url,
            ),
            "utf8",
        );
        const main = walk(400, 0, DAY);
        const other = walk(400, 500, DAY).map((bar, i) => ({
            ...bar,
            time: (main[i] as AlertBar).time,
        }));
        const run = async (
            bars: ReadonlyArray<AlertBar>,
            extra: Partial<CreateSeriesRunnerOpts>,
            secondary: Record<string, AlertBar[]>,
        ): Promise<Record<string, unknown>> => {
            const { runner, titled } = await open(source, { warmUpChunkBars: 25, ...extra });
            const { plots } = await runner.warmUp(bars, { secondary });
            runner.dispose();
            return titled(plots);
        };
        const inputs = { src_symbol_swtch: true };
        const onTqqq = await run(main, { inputs, securityFeeds: [QQQ_FEED] }, { [QQQ_KEY]: other });
        const onQqq = { symInfo: { ticker: "QQQ" }, securityFeeds: [], ownSymbols: ["NASDAQ:QQQ"] };
        for (const switched of [true, false]) {
            const expected = await run(
                other,
                { ...onQqq, inputs: { src_symbol_swtch: switched } },
                {},
            );
            expect(Object.keys(expected).length).toBeGreaterThan(20);
            expect(onTqqq).toEqual(expected);
        }
        const values = Object.values(onTqqq).flat() as number[];
        expect(new Set(values.filter(Number.isFinite)).size).toBeGreaterThan(1_000);
    });
});

describe("the alert's own symbol", () => {
    const OWN = ["NASDAQ:TQQQ", "Chart"];

    it("is the main stream in every spelling, also as an expression", async () => {
        const expected = await warm(
            BOTH_FORMS,
            MAIN,
            {},
            { securityFeeds: [], inputs: { sym: "" } },
        );
        expect(expected.close).toEqual(closes(MAIN));
        expect(expected.inner).toEqual(expected.own);
        for (const sym of ["TQQQ", "NASDAQ:TQQQ", "Chart"]) {
            // A host may list the main stream too; it takes no bars.
            const securityFeeds = [{ symbol: sym, interval: "", barInterval: "1D" }];
            const extra = { securityFeeds, ownSymbols: OWN, inputs: { sym } };
            expect(await warm(BOTH_FORMS, MAIN, {}, extra), sym).toEqual(expected);
            expect(await live(BOTH_FORMS, MAIN, {}, extra), sym).toEqual(expected);
        }
    });

    it("shares one stream per interval between its spellings", async () => {
        const weeks = MAIN.filter((_, i) => i % 7 === 0);
        const week = { interval: "1W", barInterval: "1W" };
        const { runner } = await open(BOTH_FORMS, {
            securityFeeds: [week, { ...week, symbol: "Chart" }],
            ownSymbols: OWN,
            inputs: { sym: "Chart", tf: "1W" },
        });
        await expect(
            runner.warmUp(MAIN, { secondary: { "1W": weeks, "Chart@1W": weeks } }),
        ).rejects.toMatchObject({ code: "invalid-argument" });
        await runner.warmUp(MAIN.slice(0, 50), { secondary: { "Chart@1W": weeks.slice(0, 3) } });
        expect(runner.lastSecondaryBarTime("1W")).toBe(weeks[2]?.time);
        expect(runner.lastSecondaryBarTime("Chart@1W")).toBe(weeks[2]?.time);
        runner.dispose();
    });

    it("gives a higher timeframe the values it has without the new options", async () => {
        const weeks = MAIN.filter((_, i) => i % 7 === 0);
        const source = script(
            `const e = request.security({ interval: "1W" }, (b) => ta.ema(b.close, 3));
        plot(request.security({ interval: "1W" }).close.current, { title: "w" });
        plot(e.current, { title: "e" });`,
        );
        const secondary = { "1W": weeks };
        const before = await warm(source, MAIN, secondary, { warmUpChunkBars: 25 });
        const now = await warm(source, MAIN, secondary, {
            warmUpChunkBars: 25,
            securityFeeds: [{ interval: "1W", barInterval: "1W" }],
            ownSymbols: OWN,
        });
        expect(now).toEqual(before);
    });
});

describe("before the close", () => {
    const secondary = { [QQQ_KEY]: QQQ.slice(0, LAST) };
    const forming = MAIN[LAST] as AlertBar;
    const formingQqq = QQQ[LAST] as AlertBar;
    const extra = { securityFeeds: [QQQ_FEED] };

    it("reads the forming bar of both symbols and leaves no trace", async () => {
        const closed = await warm(BOTH_FORMS, MAIN, { [QQQ_KEY]: QQQ }, extra);
        const at = (i: number): Record<string, unknown> =>
            Object.fromEntries(
                Object.entries(closed).map(([title, all]) => [title, (all as number[])[i]]),
            );
        const { runner, seen, titled } = await open(BOTH_FORMS, extra);
        await runner.warmUp(MAIN.slice(0, LAST), { secondary });

        const half = priced(formingQqq, 1_000);
        const first = await runner.onPreClose(forming, 240_000, { secondary: { [QQQ_KEY]: half } });
        expect(titled(first.plots).close).toBe(1_000);
        const second = await runner.onPreClose(forming, 60_000, {
            secondary: { [QQQ_KEY]: formingQqq },
        });
        expect(titled(second.plots)).toEqual(at(LAST));
        // `null` says that there is none: the feed keeps its last closed bar.
        const none = { secondary: { [QQQ_KEY]: null } };
        const without = titled((await runner.onPreClose(forming, 60_000, none)).plots);
        expect(without.close).toBe(QQQ[LAST - 1]?.close);
        expect(runner.lastSecondaryBarTime(QQQ_KEY)).toBe(QQQ[LAST - 1]?.time);

        await runner.onSecondaryBarClose(QQQ_KEY, formingQqq);
        expect(titled((await runner.onBarClose(forming)).plots)).toEqual(at(LAST));
        expect(seen).toEqual([]);
        runner.dispose();
    });

    it("refuses a bar it already has and a feed it does not know", async () => {
        const { runner } = await open(BOTH_FORMS, extra);
        await runner.warmUp(MAIN.slice(0, LAST), { secondary });
        const pre = (given: Record<string, AlertBar>): Promise<unknown> =>
            runner.onPreClose(forming, 0, { secondary: given });
        await expect(pre({ [QQQ_KEY]: QQQ[LAST - 1] as AlertBar })).rejects.toMatchObject({
            code: "stale-bar",
        });
        await expect(pre({ "NASDAQ:SMH@": formingQqq })).rejects.toMatchObject({
            code: "unknown-interval",
        });
        await expect(pre([] as never)).rejects.toMatchObject({ code: "invalid-argument" });
        // Left out, it would be yesterday's value without a word.
        for (const forgotten of [runner.onPreClose(forming, 0), pre({})]) {
            await expect(forgotten).rejects.toMatchObject({
                code: "invalid-argument",
                message: expect.stringContaining("NASDAQ:QQQ@"),
            });
        }
        // None of it harmed the runner.
        await runner.onPreClose(forming, 0, { secondary: { [QQQ_KEY]: formingQqq } });
        runner.dispose();
    });
});

describe("failures are visible", () => {
    it("reports a symbol outside the list, with and without other feeds", async () => {
        const source = script(
            `plot(request.security(${REQUEST}).close.current);
        plot(request.security(${REQUEST}, (b) => ta.ema(b.close, 5)).current);`,
            INPUTS,
        );
        for (const [securityFeeds, code] of [
            [[], "multi-symbol-not-supported"],
            [[{ ...QQQ_FEED, symbol: "AMEX:SPY" }], "unknown-secondary-stream"],
        ] as const) {
            const { runner, seen } = await open(source, { securityFeeds });
            await runner.warmUp(MAIN, {
                secondary: securityFeeds.length === 0 ? {} : { "AMEX:SPY@": SPY },
            });
            runner.dispose();
            const codes = seen.map((d) => (d.source === "runtime" ? d.diagnostic.code : d.message));
            // Once per call in the script, not per bar.
            expect(codes).toEqual([code, code]);
            expect(seen.map((d) => d.source === "runtime" && d.diagnostic.severity)).toEqual([
                "error",
                "error",
            ]);
            if (securityFeeds.length > 0) {
                expect(seen[0]?.message).toBe(
                    'Requested feed "NASDAQ:QQQ@" is not one the host supplies: AMEX:SPY@',
                );
            }
        }
    });

    it("refuses a warm-up without the bars of a listed feed", async () => {
        const { runner } = await open(BOTH_FORMS, { securityFeeds: [QQQ_FEED] });
        await expect(runner.warmUp(MAIN)).rejects.toMatchObject({
            code: "invalid-argument",
            message: expect.stringContaining("NASDAQ:QQQ@"),
        });
        await runner.warmUp(MAIN, { secondary: { [QQQ_KEY]: [] } });
        expect(runner.lastSecondaryBarTime(QQQ_KEY)).toBeNull();
        runner.dispose();
        const own = await open(BOTH_FORMS, {
            securityFeeds: [{ interval: "1W", barInterval: "1W" }],
            inputs: { sym: "", tf: "1W" },
        });
        await expect(own.runner.warmUp(MAIN)).rejects.toMatchObject({ code: "invalid-argument" });
        own.runner.dispose();
    });

    it("turns a throw in an expression into one error of the bar that reads it", async () => {
        const source = script(
            `const e = request.security({ symbol: "NASDAQ:QQQ", interval: "" }, (b) => {
            const close = b.close.current;
            return close === 999 ? (null as unknown as string).length : close;
        });
        alert("value " + e.current);
        plot(e.current, { title: "e" });`,
        );
        const extra = { securityFeeds: [QQQ_FEED] };
        const { runner, seen, titled } = await open(source, extra);
        await runner.warmUp(MAIN.slice(0, 50), { secondary: { [QQQ_KEY]: QQQ.slice(0, 50) } });
        await runner.onSecondaryBarClose(QQQ_KEY, priced(QQQ[50] as AlertBar, 999));
        expect(seen).toEqual([]);
        const bad = await runner.onBarClose(MAIN[50] as AlertBar);
        expect(bad.events).toEqual([]);
        expect(seen.map((d) => d.message)).toEqual([expect.stringContaining("null")]);
        // The next bar is read at its own place again.
        await runner.onSecondaryBarClose(QQQ_KEY, QQQ[51] as AlertBar);
        const next = await runner.onBarClose(MAIN[51] as AlertBar);
        expect(seen).toHaveLength(1);
        expect(next.events).toHaveLength(1);
        expect(titled(next.plots).e).toBe(QQQ[51]?.close);
        runner.dispose();
    });

    it("validates the list", async () => {
        const refused: ReadonlyArray<Partial<CreateSeriesRunnerOpts>> = [
            { ownSymbols: ["Chart"] },
            { securityFeeds: [{ ...QQQ_FEED, barInterval: "1W" }] },
            { securityFeeds: [{ ...QQQ_FEED, interval: "1W" }] },
            { securityFeeds: [{ ...QQQ_FEED, interval: "1h", barInterval: "1h" }] },
            { securityFeeds: [{ ...QQQ_FEED, barInterval: "soon" }] },
        ];
        for (const extra of refused) {
            await expect(open(BOTH_FORMS, extra)).rejects.toMatchObject({
                code: "invalid-argument",
            });
        }
    });
});

describe("snapshots and keys", () => {
    it("never stores a runner that reads another symbol", async () => {
        const data = script(
            `plot(request.security({ symbol: "NASDAQ:QQQ", interval: "" }).close.current, { title: "q" });`,
        );
        const own = script(
            `plot(request.security({ interval: "" }, (b) => ta.ema(b.close, 5)).current, { title: "q" });`,
        );
        const now = await compiled(data);
        const ownNow = await compiled(own);
        const ownSymbols = ["TQQQ"];
        expect(snapshotFidelityOf(now)).toBe("exact");
        expect(snapshotFidelityOf(now, { securityFeeds: [QQQ_FEED], ownSymbols })).toBe("lossy");
        expect(
            snapshotFidelityOf(now, { securityFeeds: [], ownSymbols: ["TQQQ", "NASDAQ:QQQ"] }),
        ).toBe("exact");
        // An expression on the own timeframe keeps its averages nowhere.
        expect(snapshotFidelityOf(ownNow, { securityFeeds: [], ownSymbols })).toBe("lossy");
        const { runner } = await open(data, { securityFeeds: [QQQ_FEED] });
        expect(runner.snapshotFidelity).toBe("lossy");
        expect(await runner.exportSnapshot()).toBeNull();
        runner.dispose();
    });

    it("tells the two forms of a call apart", () => {
        const call = (rest: string): string => `request.security("a.chart.ts:1:1#0", ${rest}`;
        expect(securityUseOf("plot(1)")).toBe("none");
        expect(securityUseOf(call('{ symbol: "a}(", interval: "" }).close'))).toBe("data");
        expect(securityUseOf(call("{ interval: x({ a: 1 }) }, ).close"))).toBe("data");
        expect(securityUseOf(call('{ symbol: "\\"}", interval: "" }, (b) => b.close)'))).toBe(
            "expression",
        );
        expect(securityUseOf(call("opts)"))).toBe("expression");
        expect(securityUseOf(call("{ interval:"))).toBe("expression");
    });

    it("declares what the list needs, and the same bag for the same intervals", async () => {
        const { manifest } = await compiled(
            script(
                `plot(request.security({ interval: "1W" }).close.current);
        plot(request.security({ interval: "1M" }).close.current);`,
            ),
        );
        const base = { manifest, interval: "1D", maxLookback: 100 };
        const ownSymbols = ["TQQQ"];
        const own = ["1W", "1M"].map((interval) => ({ interval, barInterval: interval }));
        expect(alertRunnerCapabilities({ ...base, securityFeeds: own, ownSymbols })).toEqual(
            alertRunnerCapabilities(base),
        );
        const both = alertRunnerCapabilities({
            ...base,
            securityFeeds: [...own, QQQ_FEED],
            ownSymbols,
        });
        expect(both.multiSymbol).toBe(true);
        expect(both.intervals.map((i) => i.value)).toEqual(["1D", "1M", "1W"]);
    });

    it("refuses a snapshot taken under another list", async () => {
        const source = script(
            `plot(request.security({ symbol: "NASDAQ:TQQQ", interval: "" }).close.current, { title: "q" });`,
        );
        const create = async (ownSymbols: string[], snapshot?: unknown) =>
            createAlertRunner({
                compiled: await compiled(source),
                interval: "1D",
                frequency: "every_time",
                symInfo: { ticker: "TQQQ" },
                securityFeeds: [],
                ownSymbols,
                ...(snapshot === undefined ? {} : { snapshot }),
            });
        const first = await create([]);
        await first.warmUp(MAIN);
        const stored = await first.exportSnapshot();
        first.dispose();
        const other = await create(["NASDAQ:TQQQ"], stored);
        expect(other.snapshotStatus).toBe("key-mismatch");
        other.dispose();
        const same = await create([], stored);
        expect(same.snapshotStatus).toBe("restored");
        same.dispose();
    });

    it("restores a snapshot the version before wrote", async () => {
        const stored = JSON.parse(
            readFileSync(new URL("./__fixtures__/snapshot-1.5.1.json", import.meta.url), "utf8"),
        );
        const r = await createAlertRunner({ ...stored.opts, snapshot: stored.snapshot });
        expect(r.key).toEqual(stored.snapshot.key);
        expect(r.snapshotStatus).toBe("restored");
        expect(await r.onBarClose(stored.bar)).toEqual(stored.events);
        expect(stored.events).toHaveLength(1);
        r.dispose();
    });
});

describe("chunkEnd", () => {
    it("shortens a chunk in which another symbol has too many bars", () => {
        const minutes = walk(6_000, 0, 60_000);
        const sparse = [0, 1, 2, 2_000, 2_001].map((i) => minutes[i] as AlertBar);
        const foreign = [{ bars: minutes, next: 0 }];
        expect(chunkEnd(sparse, 0, 25, [])).toBe(5);
        expect(chunkEnd(sparse, 0, 2, foreign)).toBe(2);
        expect(chunkEnd(sparse, 0, 25, foreign)).toBe(3);
        expect(chunkEnd(sparse, 2, 25, foreign)).toBe(3);
        expect(chunkEnd(sparse, 3, 25, foreign)).toBe(5);
    });
});

// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { type CandleEvent, capabilities } from "@invinite-org/chartlang-adapter-kit";
import type { Capabilities, RunnerEmissions } from "@invinite-org/chartlang-adapter-kit";
import { type StateSnapshot, defineIndicator, input } from "@invinite-org/chartlang-core";
import type {
    Bar,
    CompiledScriptBundle,
    CompiledScriptObject,
    ScriptManifest,
} from "@invinite-org/chartlang-core";
import { describe, expect, it } from "vitest";

import {
    type CreateScriptRunnerArgs,
    type ScriptRunner,
    createScriptRunner,
} from "../createScriptRunner.js";
import type { PersistentStateStore } from "../persistentStateStore.js";

const MINUTE = 60_000;
const CAPABILITIES: Capabilities = {
    plots: capabilities.allPhase5Plots(),
    drawings: new Set(),
    alerts: new Set(["log"]),
    alertConditions: false,
    logs: true,
    orders: true,
    inputs: new Set(),
    intervals: [
        { value: "1m", label: "1m", group: "minute" },
        { value: "1D", label: "1D", group: "day" },
    ],
    multiTimeframe: true,
    multiSymbol: false,
    subPanes: 1,
    symInfoFields: new Set(),
    maxDrawingsPerScript: { lines: 0, labels: 0, boxes: 0, polylines: 0, other: 0 },
    maxLookback: 50,
    maxTickHz: 10,
};

/** What the compiler hands to `compute`: every stateful call takes a slot id first. */
type Num = Readonly<{ current: number; [n: number]: number }>;
type Slot<T> = { value: T };
type SeriesSlot<T> = { value: T; readonly current: T; readonly [n: number]: T };
type Script = Readonly<{
    bar: Readonly<{ time: number; open: Num; close: Num }>;
    barstate: Readonly<{ isconfirmed: boolean; isrealtime: boolean }>;
    inputs: Readonly<Record<string, Num>>;
    plot: (slotId: string, value: number, opts?: { title: string }) => void;
    alert: (slotId: string, message: string) => void;
    runtime: Readonly<{ error: (message: string) => never }>;
    order: Readonly<{
        buy: (slotId: string, opts?: object) => void;
        close: (slotId: string) => void;
        position: () => Readonly<{ size: number; avgPrice: number | null }>;
    }>;
    request: Readonly<{
        security: {
            (slotId: string, opts: { interval: string }): Readonly<{ close: Num }>;
            (
                slotId: string,
                opts: { interval: string },
                expr: (bar: Readonly<{ close: Num }>) => number,
            ): Num;
        };
    }>;
    ta: Readonly<Record<"sma" | "ema" | "rsi", (slotId: string, src: Num, n: number) => Num>> &
        Readonly<{ supportResistanceZones: (slotId: string) => { frame: { index: number } } }>;
    state: Readonly<{
        int: (slotId: string, init: number) => Slot<number>;
        float: (slotId: string, init: number) => Slot<number>;
        series: (slotId: string, init: number) => SeriesSlot<number>;
        boolSeries: (slotId: string, init: boolean) => SeriesSlot<boolean>;
        array: (slotId: string, n: number) => { push(v: number): void; sum(): number };
        map: (
            slotId: string,
            n: number,
        ) => { set(k: number, v: number): void; readonly size: number };
        tick: Readonly<{ int: (slotId: string, init: number) => Slot<number> }>;
    }>;
}>;

function script(
    name: string,
    compute: (ctx: Script) => void,
    manifest: Partial<ScriptManifest> = {},
): CompiledScriptObject {
    const compiled = defineIndicator({
        name,
        apiVersion: 1,
        compute: (ctx) => compute(ctx as unknown as Script),
    });
    return { ...compiled, manifest: { ...compiled.manifest, maxLookback: 20, ...manifest } };
}

function bar(i: number, close: number, interval = "1m"): Bar {
    return {
        time: i * MINUTE,
        open: 30,
        high: Math.max(30, close) + 1,
        low: Math.min(30, close) - 1,
        close,
        volume: 100 + i,
        symbol: "AAPL",
        interval,
    } as Bar;
}

const tick = (b: Bar, streamKey?: string): CandleEvent => ({
    kind: "tick",
    bar: b,
    ...(streamKey === undefined ? {} : { streamKey }),
});
const close = (b: Bar, streamKey?: string): CandleEvent => ({
    kind: "close",
    bar: b,
    ...(streamKey === undefined ? {} : { streamKey }),
});
const history = (bars: ReadonlyArray<Bar>, streamKey?: string): CandleEvent => ({
    kind: "history",
    bars,
    ...(streamKey === undefined ? {} : { streamKey }),
});

const isOpenHistory = (event: CandleEvent): boolean =>
    event.kind === "history" && event.lastBarForming === true;

type Mount = Omit<CreateScriptRunnerArgs, "capabilities">;
function mount(args: Mount): ScriptRunner {
    return createScriptRunner({ capabilities: CAPABILITIES, now: () => 0, ...args });
}

/** The picture a host keeps: the last value drawn per slot and bar. */
type Picture = Map<string, number | null>;
function absorb(picture: Picture, out: RunnerEmissions): void {
    for (const plot of out.plots) picture.set(`${plot.slotId}@${plot.bar}`, plot.value);
}

async function play(
    runner: ScriptRunner,
    events: ReadonlyArray<CandleEvent>,
    picture: Picture = new Map(),
): Promise<Record<string, number | null>> {
    for (const event of events) {
        await runner.push(event);
        absorb(picture, runner.drain());
    }
    return Object.fromEntries(picture);
}

const CLOSES = [10, 20, 33, 40, 35, 50, 42, 61];
const BARS = CLOSES.map((value, i) => bar(i, value));
const SEEDED = 3;

type Path = "closes" | "ticks then close" | "ticks only" | "open bar in history";
const LIVE_PATHS: ReadonlyArray<Path> = ["ticks then close", "ticks only", "open bar in history"];

/** One live bar. Every path ends on the bar's real values. */
function live(path: Path, b: Bar, streamKey?: string): CandleEvent[] {
    if (path === "closes") return [close(b, streamKey)];
    const wrong = { ...b, close: b.close + 7, high: b.high + 9, volume: 1 };
    const ticks = [
        tick(wrong, streamKey),
        tick({ ...wrong, close: 1 }, streamKey),
        tick(b, streamKey),
    ];
    if (path === "ticks only") return ticks;
    const [first = wrong, ...later] = ticks.map((event) => (event.kind === "tick" ? event.bar : b));
    const opening =
        path === "open bar in history"
            ? { ...history([first], streamKey), lastBarForming: true as const }
            : tick(first, streamKey);
    return [opening, ...later.map((next) => tick(next, streamKey)), close(b, streamKey)];
}

function mainEvents(path: Path): CandleEvent[] {
    const events = [history(BARS.slice(0, SEEDED))];
    for (const b of BARS.slice(SEEDED)) events.push(...live(path, b));
    // Nothing follows the last bar, so only its own close can finish it.
    const last = BARS[BARS.length - 1];
    if (path === "ticks only" && last !== undefined) events.push(close(last));
    return events;
}

const STATE = script("state", ({ bar: b, plot, state }) => {
    const count = state.int("count", 0);
    count.value += 1;
    const sum = state.series("sum", 0);
    sum.value = (Number.isFinite(sum[1]) ? sum[1] : 0) + b.close.current;
    const up = state.boolSeries("up", false);
    up.value = b.close.current > b.close[1];
    const list = state.array("list", 4);
    list.push(b.close.current);
    const seen = state.map("seen", 50);
    seen.set(b.close.current, 1);
    plot("close", b.close.current);
    plot("prev", b.close[1]);
    plot("open", b.open.current);
    plot("count", count.value);
    plot("sum", sum.current);
    plot("up", up[1] ? 1 : 0);
    plot("list", list.sum());
    plot("seen", seen.size);
});

const README = script("readme", ({ bar: b, plot, state, ta }) => {
    const count = state.int("count", 0);
    count.value += 1;
    plot("prev", b.close[1]);
    plot("sma", ta.sma("sma", b.close, 3).current);
    plot("ema", ta.ema("ema", b.close, 3).current);
    plot("count", count.value);
});

const producer = (name: string, slotId: string): CompiledScriptObject =>
    script(
        name,
        ({ bar: b, plot, state }) => {
            const sum = state.float(`${name}-sum`, 0);
            sum.value += b.close.current;
            plot(slotId, sum.value, { title: "line" });
        },
        { outputs: [{ title: "line", kind: "series-number" }] },
    );

const BUNDLE: CompiledScriptBundle = {
    primary: script("consumer", ({ plot }) => {
        const read = (globalThis as Record<string, unknown>).__chartlang_depOutput as (
            slotId: string,
            producerId: string,
            title: string,
        ) => Num;
        for (const id of ["dep", "sib"]) {
            const line = read("x", id, "line");
            plot(`${id}-0`, line.current);
            plot(`${id}-1`, line[1]);
        }
    }),
    dependencies: [{ localId: "dep", compiled: producer("dep", "d:1:1#0") }],
    siblings: [{ exportName: "sib", compiled: producer("sib", "s:1:1#0") }],
};

const EXTERNAL = script(
    "external",
    ({ inputs, plot }) => {
        plot("feed", inputs.feed?.current ?? Number.NaN);
        plot("feed-1", inputs.feed?.[1] ?? Number.NaN);
    },
    { inputs: { feed: input.externalSeries({ name: "feed", schema: {} as never }) } },
);

const ORDERS = script("orders", ({ bar: b, order, plot }) => {
    plot("size", order.position().size);
    plot("avg", order.position().avgPrice ?? -1);
    if (b.close.current > b.close[1]) order.buy("buy");
    else if (order.position().size > 2) order.close("close");
});

const SECURITY = script(
    "security",
    ({ plot, request, state }) => {
        const daily = request.security("data", { interval: "1D" });
        const sum = request.security("expr", { interval: "1D" }, (b) => {
            const total = state.series("total", 0);
            total.value = (Number.isFinite(total[1]) ? total[1] : 0) + b.close.current;
            return total.current + b.close[1];
        });
        plot("daily", daily.close.current);
        plot("daily-1", daily.close[1]);
        plot("sum", sum.current);
        plot("sum-1", sum[1]);
    },
    {
        requestedIntervals: ["1D"],
        securityExpressions: [{ slotId: "expr", interval: "1D", paramName: "b" }],
    },
);

/** A daily bar starts with every second minute bar; its updates arrive first. */
function securityEvents(path: Path): CandleEvent[] {
    const events: CandleEvent[] = [];
    BARS.forEach((b, i) => {
        if (i % 2 === 0) {
            const day = bar(i, 1_000 + i * i, "1D");
            const isLast = i + 2 >= BARS.length;
            events.push(...live(path, day, "1D"));
            if (isLast && path === "ticks only") events.push(close(day, "1D"));
        }
        events.push(...live(path, b));
    });
    const last = BARS[BARS.length - 1];
    if (path === "ticks only" && last !== undefined) events.push(close(last));
    return events;
}

const CASES: ReadonlyArray<{
    readonly name: string;
    readonly args: Mount;
    readonly events: (path: Path) => CandleEvent[];
}> = [
    { name: "bars and state", args: { compiled: STATE }, events: mainEvents },
    { name: "a dependency and a sibling", args: { compiled: BUNDLE }, events: mainEvents },
    {
        name: "an external series",
        args: {
            compiled: EXTERNAL,
            externalSeriesFeeds: { feed: { values: CLOSES.map((value) => value * 10) } },
        },
        events: mainEvents,
    },
    { name: "orders", args: { compiled: ORDERS }, events: mainEvents },
    { name: "secondary streams", args: { compiled: SECURITY }, events: securityEvents },
];

describe("forming bar: the README table", () => {
    const [b0, b1, b2, b3] = BARS as [Bar, Bar, Bar, Bar, ...Bar[]];
    const reference = { "prev@3": 33, "sma@3": 31, "ema@3": 32, "count@3": 4 };

    it.each([
        ["history of all bars", [history([b0, b1, b2, b3])]],
        ["close only", [history([b0, b1, b2]), close(b3)]],
        ["ticks, then nothing", [history([b0, b1, b2]), tick({ ...b3, close: 90 }), tick(b3)]],
        [
            "ticks, then close",
            [
                history([b0, b1, b2]),
                tick({ ...b3, close: 90 }),
                tick({ ...b3, close: 5 }),
                close(b3),
            ],
        ],
    ])("%s", async (_name, events) => {
        const picture = await play(mount({ compiled: README }), events);
        expect(picture).toMatchObject(reference);
        expect(Object.keys(picture).filter((key) => key.endsWith("@4"))).toEqual([]);
    });
});

describe("forming bar: live equals replay", () => {
    for (const { name, args, events } of CASES) {
        it.each(LIVE_PATHS)(`${name}: %s`, async (path) => {
            const expected = await play(mount(args), events("closes"));
            expect(Object.keys(expected).length).toBeGreaterThan(BARS.length);
            expect(await play(mount(args), events(path))).toEqual(expected);
        });
    }

    it("closes only equal one history batch", async () => {
        for (const { args } of CASES.filter((entry) => entry.events === mainEvents)) {
            expect(await play(mount(args), mainEvents("closes"))).toEqual(
                await play(mount(args), [history(BARS)]),
            );
        }
    });
});

describe("forming bar: event order", () => {
    const counter = script("counter", ({ bar: b, barstate, plot, state }) => {
        const count = state.int("count", 0);
        count.value += 1;
        const ticks = state.tick.int("ticks", 0);
        ticks.value += 1;
        plot("close", b.close.current);
        plot("prev", b.close[1]);
        plot("count", count.value);
        plot("ticks", ticks.value);
        plot("confirmed", barstate.isconfirmed ? 1 : 0);
    });

    it("keeps the emissions of a bar finalized by the next bar's tick", async () => {
        const runner = mount({ compiled: counter });
        await play(runner, [history([bar(0, 10)]), tick(bar(1, 20))]);
        await runner.push(tick(bar(2, 30)));
        const out = runner.drain();
        expect([out.fromBar, out.toBar]).toEqual([1, 2]);
        expect(
            out.plots.filter((p) => p.slotId === "confirmed").map((p) => [p.bar, p.value]),
        ).toEqual([
            [1, 1],
            [2, 0],
        ]);
    });

    it("finalizes the open bar when a close skips it", async () => {
        const picture = await play(mount({ compiled: counter }), [
            tick(bar(0, 10)),
            tick(bar(1, 20)),
            close(bar(3, 40)),
            close(bar(4, 50)),
        ]);
        expect(picture).toMatchObject({
            "close@1": 20,
            "close@2": 40,
            "prev@2": 20,
            "count@3": 4,
        });
    });

    it("lets state.tick survive the ticks of a bar", async () => {
        const picture = await play(mount({ compiled: counter }), [
            tick(bar(0, 10)),
            tick(bar(0, 11)),
            tick(bar(0, 12)),
        ]);
        expect(picture).toMatchObject({ "ticks@0": 3, "count@0": 1 });
    });

    it("takes the whole bar from the close, open included", async () => {
        const opens = script("opens", ({ bar: b, plot }) => plot("open", b.open.current));
        const runner = mount({ compiled: opens });
        expect(
            await play(runner, [
                tick({ ...bar(0, 10), open: 1 }),
                tick({ ...bar(0, 10), open: 2 }),
            ]),
        ).toEqual({ "open@0": 1 });
        expect(await play(runner, [close({ ...bar(0, 10), open: 3 })])).toEqual({ "open@0": 3 });
    });

    it.each([
        ["a duplicate close", [close(bar(1, 99))], "the last closed bar is 60000"],
        ["a tick of a closed bar", [tick(bar(1, 99))], "the last closed bar is 60000"],
        [
            "a tick older than the open bar",
            [tick(bar(4, 50)), tick(bar(3, 99))],
            "the forming bar is 240000",
        ],
        [
            "a tick of a closed bar while one is open",
            [tick(bar(4, 50)), tick(bar(0, 99))],
            "the last closed bar is 60000",
        ],
        ["a duplicate forming close", [{ ...close(bar(1, 99)), forming: true as const }], "60000"],
    ])("ignores %s and reports it once", async (_name, late, reason) => {
        const seed = history([bar(0, 10), bar(1, 20)]);
        const runner = mount({ compiled: counter });
        await play(runner, [seed, ...late.slice(0, -1)]);
        const stale = late[late.length - 1] as CandleEvent;
        const before = JSON.stringify(runner.exportSnapshot());

        await runner.push(stale);
        const out = runner.drain();
        expect(out.plots).toEqual([]);
        expect(out.diagnostics).toMatchObject([
            { code: "stale-bar-event", severity: "warning", slotId: null },
        ]);
        expect(out.diagnostics[0]?.message).toContain(reason);

        await runner.push(stale);
        expect(runner.drain().diagnostics).toEqual([]);
        expect(JSON.stringify(runner.exportSnapshot())).toBe(before);
    });

    it("ignores a stale event of a secondary stream", async () => {
        const runner = mount({ compiled: SECURITY });
        await runner.push(close(bar(1, 5, "1D"), "1D"));
        await runner.push(close(bar(1, 6, "1D"), "1D"));
        const [diagnostic] = runner.drain().diagnostics;
        expect(diagnostic?.code).toBe("stale-bar-event");
        expect(diagnostic?.message).toContain('secondary stream "1D"');
        expect(runner.exportSnapshot()?.streams["1D"]?.filled).toBe(1);
    });

    it("starts the bar after a halted close from the same state as a replay", async () => {
        const halting = script("halting", ({ bar: b, plot, runtime, state }) => {
            const count = state.int("count", 0);
            count.value += 1;
            if (b.close.current === 20) runtime.error("stop");
            plot("count", count.value);
        });
        const bars = [bar(0, 10), bar(1, 20), bar(2, 30)];
        const replay = await play(mount({ compiled: halting }), [history(bars)]);
        expect(replay).toEqual({ "count@0": 1, "count@2": 3 });
        expect(
            await play(mount({ compiled: halting }), [
                history(bars.slice(0, 2)),
                tick(bar(2, 29)),
                close(bar(2, 30)),
            ]),
        ).toEqual(replay);
    });
});

describe("forming bar: history that ends with the open bar", () => {
    const flagged = (bars: ReadonlyArray<Bar>): CandleEvent => ({
        ...history(bars),
        lastBarForming: true as const,
    });
    const confirmed = script("confirmed", ({ bar: b, barstate, plot, state }) => {
        const done = state.int("done", 0);
        if (barstate.isconfirmed) done.value += 1;
        plot("close", b.close.current);
        plot("confirmed", barstate.isconfirmed ? 1 : 0);
        plot("done", done.value);
    });
    const four = [bar(0, 10), bar(1, 20), bar(2, 30), bar(3, 40)];

    it("confirms every bar but the flagged one, in one drain", async () => {
        const runner = mount({ compiled: confirmed });
        await runner.push(history(four));
        const all = runner.drain().plots.filter((p) => p.slotId === "confirmed");
        expect(all.map((p) => p.value)).toEqual([1, 1, 1, 1]);

        const open = mount({ compiled: confirmed });
        await open.push(flagged(four));
        const out = open.drain();
        expect(
            out.plots.filter((p) => p.slotId === "confirmed").map((p) => [p.bar, p.value]),
        ).toEqual([
            [0, 1],
            [1, 1],
            [2, 1],
            [3, 0],
        ]);
        expect([out.fromBar, out.toBar]).toEqual([0, 3]);
        expect(open.exportSnapshot()).toMatchObject({ barIndex: 2, lastBarTime: 2 * MINUTE });
    });

    it("goes on with ticks and the close, like a replay", async () => {
        const replay = await play(mount({ compiled: confirmed }), [history(four)]);
        const live = await play(mount({ compiled: confirmed }), [
            flagged([...four.slice(0, 3), bar(3, 99)]),
            tick(bar(3, 41)),
            close(bar(3, 40)),
        ]);
        expect(live).toEqual(replay);
        expect(live["done@3"]).toBe(4);
    });

    it("is only an open bar when the batch has one bar", async () => {
        const runner = mount({ compiled: confirmed });
        expect(await play(runner, [flagged([bar(0, 10)])])).toMatchObject({ "confirmed@0": 0 });
        expect(runner.exportSnapshot()?.barIndex).toBe(-1);
        expect(await play(runner, [flagged([])])).toEqual({});
    });

    it("replaces the old open bar on a re-seed", async () => {
        const runner = mount({ compiled: confirmed });
        await play(runner, [flagged(four)]);
        expect(await play(runner, [flagged([bar(0, 11), bar(1, 21)])])).toEqual({
            "close@0": 11,
            "confirmed@0": 1,
            "done@0": 1,
            "close@1": 21,
            "confirmed@1": 0,
            "done@1": 1,
        });
    });

    it("reports a flagged bar that is not newer than the bar before it", async () => {
        const runner = mount({ compiled: confirmed });
        await runner.push(flagged([bar(0, 10), bar(1, 20), bar(1, 21)]));
        const out = runner.drain();
        expect(out.diagnostics.map((d) => d.code)).toEqual(["stale-bar-event"]);
        expect(out.plots.filter((p) => p.slotId === "close").map((p) => p.value)).toEqual([10, 20]);
    });
});

describe("barstate of every kind of step", () => {
    type Row = "isnew" | "ishistory" | "isrealtime" | "isconfirmed" | "islast" | "isfirst";
    const ROWS: ReadonlyArray<Row> = [
        "isnew",
        "ishistory",
        "isrealtime",
        "isconfirmed",
        "islast",
        "isfirst",
    ];
    /** The true fields of every step, in order; the same for a dependency and a sibling. */
    async function steps(
        events: ReadonlyArray<CandleEvent>,
        snapshot?: StateSnapshot,
    ): Promise<string[]> {
        const seen: Record<string, string[]> = { primary: [], dep: [], sibling: [] };
        const watch = (name: string): CompiledScriptObject =>
            script(name, ({ barstate }) => {
                const flags = barstate as unknown as Record<Row, boolean>;
                seen[name]?.push(ROWS.filter((row) => flags[row]).join(" "));
            });
        const runner = mount({
            compiled: {
                primary: watch("primary"),
                dependencies: [{ localId: "dep", compiled: watch("dep") }],
                siblings: [{ exportName: "sibling", compiled: watch("sibling") }],
            },
        });
        if (snapshot !== undefined) runner.importSnapshot(snapshot);
        for (const event of events) await runner.push(event);
        expect(seen.dep).toEqual(seen.primary);
        expect(seen.sibling).toEqual(seen.primary);
        const closed = runner.exportSnapshot();
        if (closed !== null) snapshots.push(closed);
        return seen.primary ?? [];
    }
    const snapshots: StateSnapshot[] = [];
    const HISTORY = "isnew ishistory isconfirmed";
    const FIRST_TICK = "isnew isrealtime islast";
    const LATER_TICK = "isrealtime islast";
    const CLOSE = "isnew isconfirmed islast";
    const PRE_CLOSE = "isnew isrealtime isconfirmed islast";
    const seed = history([bar(0, 1), bar(1, 2)]);
    const first = [`${HISTORY} isfirst`, HISTORY];

    it.each([
        ["a close without ticks", [close(bar(2, 3))], [CLOSE]],
        [
            "ticks, then the close",
            [tick(bar(2, 3)), tick(bar(2, 4)), close(bar(2, 5))],
            [FIRST_TICK, LATER_TICK, CLOSE],
        ],
        [
            "a bar finished by a newer tick",
            [tick(bar(2, 3)), tick(bar(3, 4))],
            [FIRST_TICK, CLOSE, FIRST_TICK],
        ],
        ["a pre-close run", [{ ...close(bar(2, 3)), forming: true as const }], [PRE_CLOSE]],
        [
            "an open last history bar",
            [
                { ...history([bar(2, 3), bar(3, 4)]), lastBarForming: true as const },
                tick(bar(3, 5)),
            ],
            [HISTORY, FIRST_TICK, LATER_TICK],
        ],
        [
            "a history batch that confirms the open bar",
            [tick(bar(2, 3)), history([bar(2, 4)])],
            [FIRST_TICK, HISTORY],
        ],
    ])("after history: %s", async (_name, events, expected) => {
        expect(await steps([seed, ...events])).toEqual([...first, ...expected]);
    });

    it("says isfirst on every step of bar 0", async () => {
        expect(await steps([tick(bar(0, 1)), tick(bar(0, 2)), close(bar(0, 3))])).toEqual(
            [FIRST_TICK, LATER_TICK, CLOSE].map((row) => `${row} isfirst`),
        );
    });

    it("goes on after a restore as if nothing had happened", async () => {
        snapshots.length = 0;
        await steps([seed]);
        const [snapshot] = snapshots;
        expect(
            await steps(
                [tick(bar(2, 3)), tick(bar(2, 4)), close(bar(2, 5)), close(bar(3, 6))],
                snapshot,
            ),
        ).toEqual([FIRST_TICK, LATER_TICK, CLOSE, CLOSE]);
    });
});

describe("forming bar: history", () => {
    const closes = script("closes", ({ bar: b, plot }) => {
        plot("close", b.close.current);
        plot("prev", b.close[1]);
    });

    it("confirms the open bar and goes on", async () => {
        const picture = await play(mount({ compiled: closes }), [
            history([bar(0, 10)]),
            tick(bar(1, 99)),
            history([bar(1, 20), bar(2, 30)]),
        ]);
        expect(picture).toMatchObject({ "close@1": 20, "close@2": 30, "prev@2": 20 });
    });

    it("re-seeds when it overlaps closed bars, the open bar included", async () => {
        const runner = mount({ compiled: closes });
        await play(runner, [history([bar(0, 10)]), tick(bar(1, 99))]);
        expect(await play(runner, [history([bar(0, 11), bar(1, 21)])])).toEqual({
            "close@0": 11,
            "prev@0": null,
            "close@1": 21,
            "prev@1": 11,
        });
        expect(runner.exportSnapshot()?.snapshotVersion).toBe(2);
    });

    it("re-seeds when the ticks came before any history", async () => {
        const runner = mount({ compiled: closes });
        await play(runner, [tick(bar(2, 99))]);
        expect(await play(runner, [history([bar(0, 10), bar(1, 20)]), tick(bar(2, 30))])).toEqual({
            "close@0": 10,
            "prev@0": null,
            "close@1": 20,
            "prev@1": 10,
            "close@2": 30,
            "prev@2": 20,
        });
    });

    it("cannot insert bars before the open one and says so", async () => {
        const runner = mount({ compiled: closes });
        await play(runner, [history([bar(0, 10)]), tick(bar(3, 99))]);
        await runner.push(history([bar(1, 1), bar(2, 2), bar(3, 40)]));
        const out = runner.drain();
        expect(out.diagnostics.map((d) => d.code)).toEqual(["stale-bar-event", "stale-bar-event"]);
        expect(out.plots.map((p) => [p.slotId, p.bar, p.value])).toEqual([
            ["close", 1, 40],
            ["prev", 1, 10],
        ]);
    });

    it("finishes a secondary stream's open bar", async () => {
        const runner = mount({ compiled: SECURITY });
        const picture = await play(runner, [
            tick(bar(0, 5, "1D"), "1D"),
            history([bar(0, 6, "1D"), bar(1, 7, "1D")], "1D"),
            history([bar(0, 10), bar(1, 20)]),
        ]);
        expect(picture).toMatchObject({ "daily@1": 7, "daily-1@1": 6 });
    });

    it("takes a secondary history as given, without an expression on the feed", async () => {
        const dataOnly = script(
            "data-only",
            ({ plot, request }) => {
                plot("daily", request.security("data", { interval: "1D" }).close.current);
            },
            { requestedIntervals: ["1D"] },
        );
        const runner = mount({ compiled: dataOnly });
        await play(runner, [
            history([bar(0, 5, "1D"), bar(0, 6, "1D")], "1D"),
            tick(bar(1, 7, "1D"), "1D"),
            tick(bar(2, 8, "1D"), "1D"),
        ]);
        expect(runner.exportSnapshot()?.streams["1D"]?.filled).toBe(3);
        expect(await play(runner, [history([bar(0, 10), bar(1, 20)])])).toEqual({
            "daily@0": 6,
            "daily@1": 7,
        });
    });
});

describe("forming bar: snapshots", () => {
    const persisted = script(
        "persisted",
        ({ bar: b, plot, request, state, ta }) => {
            const count = state.int("count", 0);
            count.value += 1;
            const sum = state.series("sum", 0);
            sum.value = (Number.isFinite(sum[1]) ? sum[1] : 0) + b.close.current;
            state.array("list", 4).push(b.close.current);
            plot("count", count.value);
            plot("sum", sum.current);
            plot("list", state.array("list", 4).sum());
            plot("prev", b.close[1]);
            plot("sma", ta.sma("sma", b.close, 3).current);
            plot("ema", ta.ema("ema", b.close, 3).current);
            plot("rsi", ta.rsi("rsi", b.close, 2).current);
            plot("daily", request.security("data", { interval: "1D" }).close.current);
            plot(
                "expr",
                request.security("expr", { interval: "1D" }, (d) => d.close.current + 1).current,
            );
        },
        SECURITY.manifest,
    );
    const clone = (snapshot: StateSnapshot | null): StateSnapshot =>
        JSON.parse(JSON.stringify(snapshot)) as StateSnapshot;

    it.each(LIVE_PATHS)("restores at every event of a live feed: %s", async (path) => {
        const events = securityEvents(path);
        const uninterrupted = await play(mount({ compiled: persisted }), events);
        for (let cut = 1; cut < events.length; cut += 1) {
            const picture: Picture = new Map();
            const before = mount({ compiled: persisted });
            await play(before, events.slice(0, cut), picture);
            const after = mount({ compiled: persisted });
            after.importSnapshot(clone(before.exportSnapshot()));
            // A snapshot holds closed bars, so the host sends each open bar again.
            const open = new Map(events.slice(0, cut).map((event) => [event.streamKey, event]));
            const again = ["1D", undefined].flatMap((key) => open.get(key) ?? []);
            const resumed = [...again.filter(({ kind }) => kind === "tick"), ...events.slice(cut)];
            expect(await play(after, resumed, picture)).toEqual(uninterrupted);
        }
    });

    it("holds closed bars only: the same snapshot before and during an open bar", async () => {
        const events = securityEvents("closes").slice(0, 9);
        const runner = mount({ compiled: persisted });
        await play(runner, events);
        const before = JSON.stringify(runner.exportSnapshot());
        for (const [i, close_] of [70, 1, 44].entries()) {
            await play(runner, [tick(bar(20, close_, "1D"), "1D"), tick(bar(20, close_ + i))]);
            expect(JSON.stringify(runner.exportSnapshot())).toBe(before);
        }
        // Taking it disturbs nothing: the open bar goes on.
        expect(await play(runner, [close(bar(20, 50))])).toMatchObject({ "daily@6": 44 });
    });

    it("has no bar while the first one is open", async () => {
        const runner = mount({ compiled: README });
        await play(runner, [tick(bar(5, 10))]);
        expect(runner.exportSnapshot()).toMatchObject({
            snapshotVersion: 2,
            lastBarTime: 0,
            barIndex: -1,
        });
    });

    it("commits once: a forming close on a copy, the real close on the original", async () => {
        const original = mount({ compiled: README });
        await play(original, [history(BARS.slice(0, 3))]);
        const copy = mount({ compiled: README });
        copy.importSnapshot(clone(original.exportSnapshot()));

        const early = { ...bar(3, 39), closeTime: undefined };
        expect(await play(copy, [{ ...close(early), forming: true }])).toMatchObject({
            "count@3": 4,
        });
        expect(await play(original, [close(bar(3, 40))])).toMatchObject({
            "ema@3": 32,
            "count@3": 4,
        });
        expect(original.exportSnapshot()?.barIndex).toBe(3);
    });

    it("keeps support and resistance zones on closed bars", async () => {
        const zones = script("zones", ({ plot, ta }) => {
            plot("index", ta.supportResistanceZones("zones").frame.index);
        });
        const runner = mount({ compiled: zones });
        expect(await play(runner, [history(BARS.slice(0, 3)), tick(bar(3, 90))])).toMatchObject({
            "index@2": 2,
            "index@3": 2,
        });
        const restored = mount({ compiled: zones });
        restored.importSnapshot(clone(runner.exportSnapshot()));
        for (const target of [runner, restored]) {
            expect(await play(target, [tick(bar(3, 91)), close(bar(3, 40))])).toEqual({
                "index@3": 3,
            });
        }
    });

    it("persists on the tick that closed a bar, not on other ticks", async () => {
        const saved: StateSnapshot[] = [];
        const store: PersistentStateStore = {
            load: async () => null,
            save: async (snapshot) => {
                saved.push(snapshot);
            },
            clear: async () => undefined,
        };
        const runner = mount({
            compiled: README,
            persistentStateStore: store,
            persistenceIntervalMs: 0,
        });
        await play(runner, [tick(bar(0, 10)), tick(bar(0, 11))]);
        expect(saved).toEqual([]);
        await runner.onBarTick(bar(1, 20));
        expect(saved.map((s) => [s.lastBarTime, s.barIndex, s.snapshotVersion])).toEqual([
            [0, 0, 2],
        ]);
        await runner.push(close(bar(0, 10)));
        expect(saved).toHaveLength(1);
    });
});

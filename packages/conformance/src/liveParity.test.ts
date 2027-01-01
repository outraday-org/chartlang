// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

// Live equals reload, for every call in the registry: a script fed with ticks must
// leave the same picture as one fed with closed bars only.

import { readFileSync } from "node:fs";

import { type CandleEvent, capabilities } from "@invinite-org/chartlang-adapter-kit";
import type { Capabilities, RunnerEmissions } from "@invinite-org/chartlang-adapter-kit";
import { type Bar, DRAWING_KINDS, STATEFUL_PRIMITIVES } from "@invinite-org/chartlang-core";
import { describe, expect, it } from "vitest";

import { compile } from "../../compiler/src/api.js";
import {
    type CreateScriptRunnerArgs,
    type ScriptRunner,
    createScriptRunner,
} from "../../runtime/src/createScriptRunner.js";
import { LIVE_ONLY_SCENARIOS } from "./__fixtures__/liveScenarios.js";
import { TA_READS } from "./__fixtures__/taReads.js";
import { generateGoldenBars } from "./fixtures/generateGoldenBars.js";
import {
    type Scenario,
    mergeCapabilities,
    resolveOverrideMap,
    resolveSecondaryStreams,
    withCompiledScenario,
} from "./runConformanceSuite.js";
import { ALL_SCENARIOS } from "./scenarios/index.js";

const ROOT = new URL("../../../", import.meta.url);

const CAPABILITIES: Capabilities = {
    plots: new Set([
        ...capabilities.allPhase5Plots(),
        "candle",
        "ohlc-bar",
        "horizontal-histogram",
    ]),
    drawings: new Set(DRAWING_KINDS),
    alerts: new Set(["log", "toast", "badge"]),
    alertConditions: true,
    logs: true,
    orders: true,
    inputs: new Set([
        "int",
        "float",
        "bool",
        "string",
        "enum",
        "color",
        "source",
        "time",
        "price",
        "symbol",
        "interval",
        "session",
        "external-series",
    ]),
    intervals: ["1m", "5m", "1h", "1D", "1W"].map((value) => ({ value, label: value, group: "t" })),
    multiTimeframe: true,
    multiSymbol: true,
    subPanes: 4,
    symInfoFields: new Set(["ticker", "mintick", "timezone", "session", "type"]),
    maxDrawingsPerScript: { lines: 200, labels: 200, boxes: 200, polylines: 200, other: 200 },
    maxLookback: 5_000,
    maxTickHz: 10,
};

function random(seed: number): () => number {
    let state = seed;
    return () => {
        state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;
        return state / 4_294_967_296;
    };
}

/** Golden bars with a gap in time, a bar without volume and two broken rows. */
const BARS: ReadonlyArray<Bar> = generateGoldenBars()
    .slice(0, 300)
    .map((bar, i) => {
        const time = i < 210 ? bar.time : bar.time + 5 * 86_400_000;
        if (i === 190 || i === 230) return { ...bar, time, volume: 0 };
        if (i === 221) return { ...bar, time, volume: Number.NaN };
        if (i === 241) return { ...bar, time, close: Number.NaN };
        return { ...bar, time };
    });

type Feed = Readonly<{ bar: Bar; streamKey?: string }>;
/**
 * `closes`: the reference. `ticks, close`: 1 to 4 ticks, then the close. `ticks
 * only`: no close, the next bar finishes the last one. `mixed`: either of these or
 * a bare close per bar, with late events in between.
 */
type Path = "closes" | "ticks, close" | "ticks only" | "mixed";
const LIVE_PATHS: ReadonlyArray<Path> = ["ticks, close", "ticks only", "mixed"];

const event = (kind: "tick" | "close", { bar, streamKey }: Feed): CandleEvent => ({
    kind,
    bar,
    ...(streamKey === undefined ? {} : { streamKey }),
});

/** Another price for the same bar, far enough off to trip conditions. */
function disturbed({ bar, streamKey }: Feed, next: () => number): Feed {
    const close = bar.open * (0.9 + 0.2 * next());
    return {
        ...(streamKey === undefined ? {} : { streamKey }),
        bar: {
            ...bar,
            close: next() < 0.05 ? Number.NaN : close,
            high: Math.max(bar.open, close) * 1.01,
            low: Math.min(bar.open, close) * 0.99,
            volume: Math.round(bar.volume * next()),
        },
    };
}

/**
 * With a second stream the main bars always get their close. Without one, a bar is
 * finished when the next one starts, and the other stream has moved on by then: the
 * two event orders are different inputs, not a live run and its reload.
 */
function liveEvents(path: Path, feeds: ReadonlyArray<Feed>, seed: number): CandleEvent[] {
    if (path === "closes") return feeds.map((feed) => event("close", feed));
    const next = random(seed);
    const closed = new Map<string | undefined, Feed>();
    const lastOf = new Map(feeds.map((feed) => [feed.streamKey, feed]));
    const events: CandleEvent[] = [];
    const many = lastOf.size > 1;
    for (const feed of feeds) {
        const late = closed.get(feed.streamKey);
        if (path === "mixed" && late !== undefined && next() < 0.2) {
            events.push(event(next() < 0.5 ? "tick" : "close", disturbed(late, next)));
        }
        const bare = path === "mixed" && next() < 0.3;
        const ticks = bare ? 0 : 1 + Math.floor(next() * 4);
        for (let i = 0; i < ticks; i += 1) events.push(event("tick", disturbed(feed, next)));
        // Nothing follows a stream's last bar, so only its close can finish it.
        const isLast = lastOf.get(feed.streamKey) === feed;
        const closes =
            bare ||
            isLast ||
            (many && feed.streamKey === undefined) ||
            path === "ticks, close" ||
            (path === "mixed" && next() < 0.5);
        if (!closes || next() < 0.5) events.push(event("tick", feed));
        if (closes) events.push(event("close", feed));
        if (closes) closed.set(feed.streamKey, feed);
    }
    return events;
}

/** What an adapter is left with, and what each bar's last step said. */
class Picture {
    readonly plots = new Map<string, string>();
    readonly drawings = new Map<string, string>();
    readonly messages = new Map<number, string>();
    /** The drawings after each close: a wrong one may be right again at the end. */
    readonly drawingsAtClose = new Map<number, string>();

    noteClose(bar: number): void {
        this.drawingsAtClose.set(bar, JSON.stringify([...this.drawings].sort()));
    }

    absorb(out: RunnerEmissions): void {
        // An ignored event runs no step.
        if (out.diagnostics.some(({ code }) => code === "stale-bar-event")) return;
        for (const plot of out.plots) {
            const key = `${plot.slotId}@${plot.bar}`;
            if (plot.value === null && plot.colorValue === null) this.plots.delete(key);
            else this.plots.set(key, JSON.stringify(plot));
        }
        for (const { handleId, op, drawingKind, state, z, pane } of out.drawings) {
            if (op === "remove") this.drawings.delete(handleId);
            else this.drawings.set(handleId, JSON.stringify({ drawingKind, state, z, pane }));
        }
        for (let bar = out.fromBar; bar <= out.toBar; bar += 1) {
            const own = <T extends { readonly bar: number | null }>(all: ReadonlyArray<T>): T[] =>
                all.filter((entry) => entry.bar === bar);
            const said = [out.alerts, out.alertConditions, out.orders, out.logs].map((channel) =>
                own(channel as ReadonlyArray<{ readonly bar: number | null }>),
            );
            this.messages.set(bar, JSON.stringify(said));
        }
    }

    /** One line per difference to `other`, cut short. */
    diff(other: Picture): string[] {
        const lines: string[] = [];
        for (const part of ["plots", "drawings", "messages"] as const) {
            const mine: ReadonlyMap<string | number, string> = this[part];
            const theirs: ReadonlyMap<string | number, string> = other[part];
            for (const key of new Set([...mine.keys(), ...theirs.keys()])) {
                if (mine.get(key) === theirs.get(key)) continue;
                lines.push(`${part} ${key}: ${theirs.get(key)} instead of ${mine.get(key)}`);
            }
        }
        // Not every run closes every bar with a `close`.
        for (const [bar, mine] of this.drawingsAtClose) {
            const theirs = other.drawingsAtClose.get(bar) ?? mine;
            if (theirs !== mine) lines.push(`drawings after bar ${bar}: ${theirs} not ${mine}`);
        }
        return lines;
    }
}

type Mount = Omit<CreateScriptRunnerArgs, "now">;
const mount = (args: Mount): ScriptRunner => createScriptRunner({ ...args, now: () => 0 });

async function draw(runner: ScriptRunner, events: ReadonlyArray<CandleEvent>): Promise<Picture> {
    const picture = new Picture();
    for (const next of events) {
        await runner.push(next);
        const out = runner.drain();
        picture.absorb(out);
        if (next.kind === "close" && next.streamKey === undefined) picture.noteClose(out.toBar);
    }
    return picture;
}

const inline = (id: string, inlineSource: string): Scenario => ({
    id,
    title: id,
    inlineSource,
    intervalCount: 1,
    assertions: [],
});

/** `state.tick.*` counts ticks on purpose, so it cannot equal a replay. */
const countsTicks = (source: string): boolean =>
    /state\.tick\b|\btick\.(int|float|bool|string)/.test(source);

/** Main bars with every secondary bar in front of the main bar it starts with. */
function interleave(
    bars: ReadonlyArray<Bar>,
    secondaries: ReadonlyArray<Readonly<{ streamKey: string; bars: ReadonlyArray<Bar> }>>,
): Feed[] {
    return bars.flatMap((bar, i) => {
        const since = i === 0 ? Number.NEGATIVE_INFINITY : (bars[i - 1]?.time ?? 0);
        const due = secondaries.flatMap(({ streamKey, bars: own }) =>
            own
                .filter(({ time }) => time > since && time <= bar.time)
                .map((secondary) => ({ bar: secondary, streamKey })),
        );
        return [...due, { bar }];
    });
}

describe("live equals reload: every ta.* primitive", () => {
    const SEEDED = 180;
    const BATCH = 30;
    const batches = Array.from({ length: Math.ceil(TA_READS.length / BATCH) }, (_, i) =>
        TA_READS.slice(i * BATCH, (i + 1) * BATCH),
    );
    const source = (reads: typeof TA_READS): string => {
        const scripts = reads.map(([call, members], i) => {
            const plots = (members.length === 0 ? [""] : members.map((m) => `["${m}"]`)).map(
                (member) => `plot(read${member});`,
            );
            const head = i === 0 ? "export default" : `export const read${i} =`;
            return `${head} defineIndicator({ name: ${JSON.stringify(call)}, apiVersion: 1,
                compute({ bar, ta, plot, time }) { const read = ${call}; ${plots.join(" ")} void ta; void time; } });`;
        });
        return `import { defineIndicator } from "@invinite-org/chartlang-core";\n${scripts.join("\n")}`;
    };

    it("has a call for every primitive of the registry", () => {
        const read = new Set(TA_READS.flatMap(([call]) => call.match(/ta\.\w+/g) ?? []));
        const names = [...STATEFUL_PRIMITIVES].map(({ name }) => name);
        expect(names.filter((name) => name.startsWith("ta.") && !read.has(name))).toEqual([]);
    });

    it.each(batches.map((reads, i) => [i, reads] as const))(
        "batch %i",
        async (index, reads) => {
            await withCompiledScenario(
                inline(`parity-ta-${index}`, source(reads)),
                compile,
                async ({ compiled }) => {
                    const args = { compiled, capabilities: CAPABILITIES };
                    const seed: CandleEvent = { kind: "history", bars: BARS.slice(0, SEEDED) };
                    const feeds = BARS.slice(SEEDED).map((bar) => ({ bar }));
                    const expected = await draw(mount(args), [
                        seed,
                        ...liveEvents("closes", feeds, 0),
                    ]);
                    const replay = await draw(mount(args), [{ kind: "history", bars: BARS }]);
                    expect(expected.diff(replay)).toEqual([]);

                    for (const path of LIVE_PATHS) {
                        const live = await draw(mount(args), [
                            seed,
                            ...liveEvents(path, feeds, index + 1),
                        ]);
                        expect(expected.diff(live).slice(0, 10), path).toEqual([]);
                    }

                    // The open bar: many ticks look like their last one alone.
                    const next = random(index);
                    for (const open of [SEEDED, 211, 260]) {
                        const history: CandleEvent = { kind: "history", bars: BARS.slice(0, open) };
                        const feed = { bar: BARS[open] as Bar };
                        const ticks = [1, 2, 3].map(() => event("tick", disturbed(feed, next)));
                        const once = await draw(mount(args), [history, ...ticks.slice(-1)]);
                        const many = await draw(mount(args), [history, ...ticks]);
                        // The opening tick alone sets `open`; here all ticks share it.
                        expect(once.diff(many).slice(0, 10), `open bar ${open}`).toEqual([]);
                        // A reload that says its last bar is open ends up the same.
                        const last = ticks[2];
                        if (last?.kind !== "tick") throw new Error("expected a tick");
                        const reload = await draw(mount(args), [
                            {
                                kind: "history",
                                bars: [...BARS.slice(0, open), last.bar],
                                lastBarForming: true,
                            },
                        ]);
                        expect(many.diff(reload).slice(0, 10), `reload at ${open}`).toEqual([]);
                    }
                },
            );
        },
        120_000,
    );
});

async function drawScenario(
    scenario: Scenario,
    paths: ReadonlyArray<Path>,
    seed: number,
): Promise<Picture[]> {
    return withCompiledScenario(scenario, compile, async ({ compiled, plotSlotIds }) => {
        const { plotOverrides, externalSeriesFeeds } = scenario;
        const args: Mount = {
            compiled,
            capabilities: mergeCapabilities(CAPABILITIES, scenario.capabilitiesOverride),
            symInfo: { ticker: "TEST", type: "equity", mintick: 0.01 },
            ...(plotOverrides === undefined
                ? {}
                : { plotOverrides: resolveOverrideMap(plotOverrides, plotSlotIds) }),
            ...(externalSeriesFeeds === undefined ? {} : { externalSeriesFeeds }),
        };
        const bars = BARS.slice(0, Math.min(scenario.candleLimit ?? 60, 60));
        const feeds = interleave(bars, resolveSecondaryStreams(scenario));
        const pictures: Picture[] = [];
        for (const path of paths) {
            pictures.push(await draw(mount(args), liveEvents(path, feeds, seed)));
        }
        return pictures;
    });
}

describe("live equals reload: every other registry call", () => {
    const scenarios = [...LIVE_ONLY_SCENARIOS, ...ALL_SCENARIOS];
    const sourceOf = (scenario: Scenario): string =>
        [
            scenario.inlineSource ?? readFileSync(new URL(scenario.scriptPath ?? "", ROOT), "utf8"),
            ...Object.values(scenario.additionalSources ?? {}),
        ].join("\n");
    /**
     * Keeps its label in a module variable and touches it again 100 bars later. The
     * runtime cannot put a module variable back, so to it the label looks given up.
     */
    const KEEPS_A_HANDLE = "draw-handle-remove";
    const compared = scenarios.filter(
        (scenario) => scenario.id !== KEEPS_A_HANDLE && !countsTicks(sourceOf(scenario)),
    );

    it("has a script for every call of the registry", () => {
        const sources = compared.map(sourceOf).join("\n");
        const missing = [...STATEFUL_PRIMITIVES]
            .map(({ name }) => name)
            .filter((name) => !name.startsWith("ta.") && !name.startsWith("state.tick."))
            .filter((name) => {
                // Scripts destructure `signal` from `compute`, where it is optional.
                const called = name.replace("defineAlertCondition.signal", "signal?.");
                return !new RegExp(
                    `\\b${called.replace(/[.?]/g, "\\$&")}(\\.\\w+)*(<[^>]*>)?\\(`,
                ).test(sources);
            });
        expect(missing).toEqual([]);
    });

    const PARTS = 8;
    it.each(Array.from({ length: PARTS }, (_, part) => part))(
        "part %i",
        async (part) => {
            const failures: string[] = [];
            for (const [i, scenario] of compared.entries()) {
                if (i % PARTS !== part) continue;
                // A module variable lives as long as its module: one import per run.
                const paths = ["closes", ...LIVE_PATHS] as const;
                const groups = /^let /m.test(sourceOf(scenario)) ? paths.map((p) => [p]) : [paths];
                const pictures = await Promise.all(
                    groups.map((group) => drawScenario(scenario, group, i + 1)),
                );
                const [expected, ...live] = pictures.flat();
                live.forEach((picture, index) => {
                    const [first] = expected?.diff(picture) ?? [];
                    if (first === undefined) return;
                    failures.push(`${scenario.id} (${LIVE_PATHS[index]}): ${first.slice(0, 400)}`);
                });
            }
            expect(failures).toEqual([]);
        },
        180_000,
    );
});

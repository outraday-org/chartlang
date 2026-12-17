// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { readFile } from "node:fs/promises";
import {
    createCanvas2dAdapter,
    runRendererLoop,
} from "../../../examples/canvas2d-adapter/src/createCanvas2dAdapter.js";
import { MockCanvasContext } from "@invinite-org/chartlang-adapter-kit/canvas";
import { compile } from "../../compiler/src/api.js";
import { ZONE_RESOURCE_CASES } from "../../runtime/src/structures/__fixtures__/zone-resources.js";
import { ZONE_HOST_SOURCE } from "../../runtime/src/structures/__fixtures__/zone-script.js";
import {
    SATURATED_ZONE_OPTIONS,
    SATURATED_ZONE_STAGES,
    saturatedZoneFixture,
    zoneFixture,
} from "../../runtime/src/structures/__fixtures__/zones.js";
import { capabilities } from "@invinite-org/chartlang-adapter-kit";
import type { Capabilities } from "@invinite-org/chartlang-adapter-kit";
import type { Bar, ScriptManifest } from "@invinite-org/chartlang-core";
import { feedKey } from "@invinite-org/chartlang-core";
import { describe, expect, it } from "vitest";

import { createWorkerBoot, type WorkerBootScope } from "./createWorkerBoot.js";
import { createWorkerHost } from "./createWorkerHost.js";
import type { HostCompiledScript, WorkerLike } from "./types.js";

/**
 * Wire a `MessageChannel`-backed `WorkerLike` (port1) into the main-side host
 * and a `WorkerBootScope` (port2) into the boot factory. The `addEventListener`
 * shape on `MessagePort` requires `.start()` to begin delivery, which we call
 * once during setup.
 */
function pair(): { worker: WorkerLike; scope: WorkerBootScope } {
    const ch = new MessageChannel();
    ch.port1.start();
    ch.port2.start();
    const worker: WorkerLike = {
        // The host subscribes to both "message" and "error" — `MessagePort`
        // only exposes "message" delivery, so the "error" subscription is a
        // silent no-op (matches production where browsers fire `error` only
        // for the parent `Worker`, not the wrapped port). Without this guard
        // the host's error listener would receive every message event.
        addEventListener(type, listener) {
            if (type !== "message") return;
            ch.port1.addEventListener("message", (ev) => {
                listener(ev as MessageEvent<unknown>);
            });
        },
        postMessage(msg) {
            ch.port1.postMessage(msg);
        },
        terminate() {
            ch.port1.close();
            ch.port2.close();
        },
    };
    const scope: WorkerBootScope = {
        addEventListener(_type, listener) {
            ch.port2.addEventListener("message", (ev) => {
                void listener(ev as MessageEvent<never>);
            });
        },
        postMessage(msg) {
            ch.port2.postMessage(msg);
        },
    };
    return { worker, scope };
}

function makeCapabilities(): Capabilities {
    return {
        plots: capabilities.allLines(),
        drawings: new Set(),
        alerts: new Set(),
        alertConditions: false,
        logs: false,
        inputs: new Set(),
        intervals: [],
        multiTimeframe: false,
        multiSymbol: false,
        subPanes: 0,
        symInfoFields: new Set(),
        maxDrawingsPerScript: { lines: 0, labels: 0, boxes: 0, polylines: 0, other: 0 },
        maxLookback: 5_000,
        maxTickHz: 10,
    };
}

function manifest(): ScriptManifest {
    return {
        apiVersion: 1,
        kind: "indicator",
        name: "constant-plot",
        inputs: {},
        capabilities: ["indicators"],
        requestedIntervals: [],
        userPickableInterval: false,
        seriesCapacities: { ohlcv: 16 },
        maxLookback: 0,
    };
}

/**
 * A minimal compiled script that plots `42` on every bar. The compute body
 * mirrors what the Phase-1 compiler would emit: an inlined slotId on every
 * stateful primitive call.
 */
const CONSTANT_PLOT_SOURCE = `
export default {
    manifest: ${JSON.stringify(manifest())},
    compute: (ctx) => {
        ctx.plot("integration.chart.ts:1:1#0", 42, {});
    },
};
`;

function bar(time: number, close: number): Bar {
    return {
        time,
        open: close,
        high: close,
        low: close,
        close,
        volume: 1,
        symbol: "X",
        interval: "1m",
    };
}

function mtfCapabilities(): Capabilities {
    return {
        ...makeCapabilities(),
        intervals: [
            { value: "1m", label: "1 minute", group: "minute" },
            { value: "1D", label: "1 day", group: "daily" },
        ],
        multiTimeframe: true,
    };
}

function exprManifest(): ScriptManifest {
    return {
        ...manifest(),
        name: "htf-expr",
        requestedIntervals: ["1D"],
        seriesCapacities: { ohlcv: 64 },
        maxLookback: 63,
        securityExpressions: [{ slotId: "expr.chart.ts:1:1#0", interval: "1D", paramName: "bar" }],
    };
}

// The compiled module the compiler would emit for the expression form: the
// callsite carries an injected slotId, and the callback's `ta.ema` carries its
// own injected slotId. It also plots a same-length MAIN-clock EMA so the test
// can prove the weekly value differs from the main-clock value.
const HTF_EXPR_SOURCE = `
export default {
    manifest: ${JSON.stringify(exprManifest())},
    compute: (ctx) => {
        const weekly = ctx.request.security(
            "expr.chart.ts:1:1#0",
            { interval: "1D" },
            (bar) => ctx.ta.ema("expr.chart.ts:1:1#0/ema", bar.close, 3),
        );
        const mainEma = ctx.ta.ema("expr.chart.ts:2:1#0", ctx.bar.close, 3);
        ctx.plot("expr.chart.ts:3:1#0", weekly.current, {});
        ctx.plot("expr.chart.ts:4:1#0", mainEma.current, {});
    },
};
`;

function dailyBar(time: number, close: number): Bar {
    return {
        time,
        open: close,
        high: close + 1,
        low: close - 1,
        close,
        volume: 10,
        symbol: "X",
        interval: "1D",
    };
}

function multiSymbolCapabilities(): Capabilities {
    return {
        ...mtfCapabilities(),
        // A different-symbol feed needs BOTH gates open.
        multiSymbol: true,
    };
}

function twoSymbolManifest(): ScriptManifest {
    return {
        ...manifest(),
        name: "spy-qqq-ratio",
        // The composite feeds the runtime registers (one secondary stream per
        // distinct symbol@interval). `requestedIntervals` stays the main-symbol
        // HTF projection (empty here — neither symbol is the chart's own).
        requestedIntervals: [],
        requestedFeeds: [
            { symbol: "AMEX:SPY", interval: "1D" },
            { symbol: "NASDAQ:QQQ", interval: "1D" },
        ],
        seriesCapacities: { ohlcv: 16 },
        maxLookback: 0,
    };
}

// Data-form two-symbol script: reads SPY and QQQ daily closes and plots each
// plus their ratio. The compiler would inline the slotId on each callsite.
const TWO_SYMBOL_SOURCE = `
export default {
    manifest: ${JSON.stringify(twoSymbolManifest())},
    compute: (ctx) => {
        const spy = ctx.request.security("ratio.chart.ts:1:1#0", { symbol: "AMEX:SPY", interval: "1D" });
        const qqq = ctx.request.security("ratio.chart.ts:2:1#0", { symbol: "NASDAQ:QQQ", interval: "1D" });
        ctx.plot("ratio.chart.ts:3:1#0", spy.close.current, {});
        ctx.plot("ratio.chart.ts:4:1#0", qqq.close.current, {});
        ctx.plot("ratio.chart.ts:5:1#0", spy.close.current / qqq.close.current, {});
    },
};
`;

function symbolBar(time: number, close: number, symbol: string): Bar {
    return {
        time,
        open: close,
        high: close + 1,
        low: close - 1,
        close,
        volume: 10,
        symbol,
        interval: "1D",
    };
}

describe("host-worker integration", () => {
    it("boots the request.security expression form and aligns a weekly EMA", async () => {
        const { worker, scope } = pair();
        createWorkerBoot(scope);
        const host = createWorkerHost({
            capabilities: mtfCapabilities(),
            workerLike: worker,
        });

        const compiled: HostCompiledScript = {
            moduleSource: HTF_EXPR_SOURCE,
            manifest: exprManifest(),
        };
        await host.load(compiled);

        // Four daily closes precede the main bars, then a few main closes.
        await host.push({
            kind: "history",
            bars: [10, 20, 30, 40].map((c, i) => dailyBar(i * 86_400_000, c)),
            streamKey: "1D",
        });
        await host.push({
            kind: "history",
            bars: [
                bar(4 * 86_400_000, 40),
                bar(4 * 86_400_000 + 60_000, 41),
                bar(4 * 86_400_000 + 120_000, 42),
                bar(4 * 86_400_000 + 180_000, 43),
            ],
        });
        await new Promise((r) => setTimeout(r, 20));

        const drained = await host.drain();
        const weeklyPlots = drained.plots.filter((p) => p.slotId === "expr.chart.ts:3:1#0");
        const mainPlots = drained.plots.filter((p) => p.slotId === "expr.chart.ts:4:1#0");
        const weeklyHead = weeklyPlots[weeklyPlots.length - 1].value;
        const mainHead = mainPlots[mainPlots.length - 1].value;

        // Pine EMA(3) over weekly [10,20,30,40] heads at 31.25; finite and
        // distinct from the same-length main-clock EMA(3), which heads at
        // 42.125 over [40..43].
        expect(Number.isFinite(weeklyHead)).toBe(true);
        expect(weeklyHead).toBeCloseTo(31.25, 6);
        expect(Number.isFinite(mainHead)).toBe(true);
        expect(weeklyHead).not.toBeCloseTo(mainHead, 3);
        expect(drained.diagnostics).toEqual([]);

        host.dispose();
    });

    it("loads a two-symbol data-form script and routes each composite stream", async () => {
        const { worker, scope } = pair();
        createWorkerBoot(scope);
        const host = createWorkerHost({
            capabilities: multiSymbolCapabilities(),
            workerLike: worker,
        });

        const compiled: HostCompiledScript = {
            moduleSource: TWO_SYMBOL_SOURCE,
            manifest: twoSymbolManifest(),
        };
        await host.load(compiled);

        // Two distinct secondary streams, each tagged with the composite feed
        // key built from the SAME `feedKey` helper the runtime keys on.
        await host.push({
            kind: "history",
            bars: [400, 410].map((c, i) => symbolBar(i * 86_400_000, c, "AMEX:SPY")),
            streamKey: feedKey("AMEX:SPY", "1D"),
        });
        await host.push({
            kind: "history",
            bars: [300, 305].map((c, i) => symbolBar(i * 86_400_000, c, "NASDAQ:QQQ")),
            streamKey: feedKey("NASDAQ:QQQ", "1D"),
        });
        await host.push({
            kind: "history",
            bars: [bar(86_400_000, 100), bar(86_400_000 + 60_000, 101)],
        });
        await new Promise((r) => setTimeout(r, 20));

        const drained = await host.drain();
        const spyHead = drained.plots.filter((p) => p.slotId === "ratio.chart.ts:3:1#0").at(-1);
        const qqqHead = drained.plots.filter((p) => p.slotId === "ratio.chart.ts:4:1#0").at(-1);
        const ratioHead = drained.plots.filter((p) => p.slotId === "ratio.chart.ts:5:1#0").at(-1);

        // Both symbol streams produced finite, DISTINCT values; the ratio is
        // their quotient — proving the two composite streams did not cross-talk.
        expect(spyHead?.value).toBeCloseTo(410, 6);
        expect(qqqHead?.value).toBeCloseTo(305, 6);
        expect(spyHead?.value).not.toBeCloseTo(qqqHead?.value ?? Number.NaN, 3);
        expect(ratioHead?.value).toBeCloseTo(410 / 305, 6);
        expect(drained.diagnostics).toEqual([]);

        host.dispose();
    });

    it("round-trips a constant-plot script through load + push + drain", async () => {
        const { worker, scope } = pair();
        createWorkerBoot(scope);
        const host = createWorkerHost({
            capabilities: makeCapabilities(),
            workerLike: worker,
        });

        const compiled: HostCompiledScript = {
            moduleSource: CONSTANT_PLOT_SOURCE,
            manifest: manifest(),
        };
        await host.load(compiled);

        // History warms the runner — a bulk push is one event followed by
        // one drain, and onHistory accumulates every bar's emissions across
        // the walk (PLAN §6.1 "everything since last drain"), so three
        // history bars yield three plots.
        await host.push({
            kind: "history",
            bars: [bar(1, 1), bar(2, 2), bar(3, 3)],
        });
        await new Promise((r) => setTimeout(r, 20));

        const historyDrain = await host.drain();
        expect(historyDrain.plots).toHaveLength(3);
        for (const plot of historyDrain.plots) {
            expect(plot.value).toBe(42);
            expect(plot.slotId).toBe("integration.chart.ts:1:1#0");
        }

        // A subsequent close advances the runner; drain returns exactly the
        // new bar's plot.
        await host.push({ kind: "close", bar: bar(4, 4) });
        await new Promise((r) => setTimeout(r, 10));
        const tickDrain = await host.drain();
        expect(tickDrain.plots).toHaveLength(1);
        expect(tickDrain.plots[0].bar).toBe(historyDrain.plots[2].bar + 1);

        host.dispose();
    });

    it("rejects load() when the bundle cannot be imported", async () => {
        const { worker, scope } = pair();
        createWorkerBoot(scope);
        const host = createWorkerHost({
            capabilities: makeCapabilities(),
            workerLike: worker,
        });
        const compiled: HostCompiledScript = {
            moduleSource: `throw new Error("bundle blew up");`,
            manifest: manifest(),
        };
        await expect(host.load(compiled)).rejects.toThrow("bundle blew up");
        host.dispose();
    });

    it("surfaces a runtime throw through onWorkerError", async () => {
        const { worker, scope } = pair();
        createWorkerBoot(scope);
        let lastError: string | null = null;
        const host = createWorkerHost({
            capabilities: makeCapabilities(),
            workerLike: worker,
            onWorkerError: (m) => {
                lastError = m;
            },
        });
        const compiled: HostCompiledScript = {
            moduleSource: `
                export default {
                    manifest: ${JSON.stringify(manifest())},
                    compute: () => { throw new Error("compute boom"); },
                };
            `,
            manifest: manifest(),
        };
        await host.load(compiled);
        await host.push({ kind: "close", bar: bar(1, 1) });
        await new Promise((r) => setTimeout(r, 20));
        expect(lastError).toBe("compute boom");
        host.dispose();
    });
});

describe("supportResistanceZones source Worker boot", () => {
    it("matches uninterrupted vs imported histories and terminal breaks", async () => {
        const compiled = await compile(ZONE_HOST_SOURCE, {
            apiVersion: 1,
            sourcePath: "zones-host.chart.ts",
        });
        const firstPair = pair();
        const resumedPair = pair();
        createWorkerBoot(firstPair.scope);
        createWorkerBoot(resumedPair.scope);
        const first = createWorkerHost({
            capabilities: { ...makeCapabilities(), alerts: new Set(["default"]) },
            workerLike: firstPair.worker,
        });
        const resumed = createWorkerHost({
            capabilities: { ...makeCapabilities(), alerts: new Set(["default"]) },
            workerLike: resumedPair.worker,
        });
        try {
            await first.load(compiled);
            await resumed.load(compiled);
            const fixture = zoneFixture(90).map(({ closed: _closed, ...entry }) => ({
                ...entry,
                symbol: "X",
                interval: "1m",
                volume: 1,
            }));
            for (const entry of fixture.slice(0, 80))
                await first.push({ kind: "close", bar: entry });
            await first.drain();
            const snapshot = await first.exportSnapshot();
            if (snapshot === null) throw new Error("zone host snapshot missing");
            await resumed.importSnapshot(JSON.parse(JSON.stringify(snapshot)));
            for (const entry of [
                ...fixture.slice(80),
                { ...fixture[89], time: 90 * 60000, open: 80, high: 81, low: 79, close: 80 },
            ]) {
                for (const host of [first, resumed]) await host.push({ kind: "close", bar: entry });
                expect(await resumed.drain()).toEqual(await first.drain());
            }
            const firstSnapshot = await first.exportSnapshot();
            const secondSnapshot = await resumed.exportSnapshot();
            expect(secondSnapshot?.snapshot.primary).toEqual(firstSnapshot?.snapshot.primary);
            expect(secondSnapshot?.snapshot.streams).toEqual(firstSnapshot?.snapshot.streams);
        } finally {
            first.dispose();
            resumed.dispose();
        }
    }, 60000);
});

describe("supportResistanceZones secondary closed clock", () => {
    it("projects one scalar, ignores secondary ticks, and replays a bounded backlog after reconnect", async () => {
        const source = `import { defineIndicator, request, ta, plot } from "@invinite-org/chartlang-core";
        export default defineIndicator({ name: "Secondary zones", apiVersion: 1, compute({ request, ta, plot }) {
            const lower = request.security({ interval: "1D" }, () => ta.supportResistanceZones({ lookback: 64, leftBars: 1, rightBars: 1, atrLength: 3, minTouches: 2, touchSpacing: 4, minSpan: 4 }).support1.lower.current);
            plot(lower, { title: "Secondary support" });
        } });`;
        const compiled = await compile(source, {
            apiVersion: 1,
            sourcePath: "zones-secondary.chart.ts",
        });
        expect(compiled.manifest.securityExpressions).toHaveLength(1);
        expect(
            Object.keys(compiled.manifest.seriesCapacities).some((key) => key.startsWith("sr:")),
        ).toBe(false);
        const firstPair = pair();
        const secondPair = pair();
        createWorkerBoot(firstPair.scope);
        createWorkerBoot(secondPair.scope);
        const first = createWorkerHost({
            capabilities: mtfCapabilities(),
            workerLike: firstPair.worker,
        });
        const restarted = createWorkerHost({
            capabilities: mtfCapabilities(),
            workerLike: secondPair.worker,
        });
        const day = 86400000;
        const secondary = zoneFixture(100).map(({ closed: _closed, ...entry }, index) => ({
            ...entry,
            time: index * day,
            closeTime: (index + 1) * day,
            symbol: "X",
            interval: "1D",
            volume: 1,
        }));
        const main = {
            ...secondary[99],
            time: 100 * day,
            closeTime: 100 * day + 60000,
            interval: "1m",
        };
        try {
            await first.load(compiled);
            await restarted.load(compiled);
            await first.push({ kind: "history", streamKey: "1D", bars: secondary });
            await first.push({ kind: "close", bar: main });
            const initial = await first.drain();
            expect(initial.plots[0]?.value).toBeTypeOf("number");
            const snapshot = await first.exportSnapshot();
            if (snapshot === null) throw new Error("secondary snapshot missing");
            await restarted.importSnapshot(snapshot);
            await first.push({
                kind: "tick",
                streamKey: "1D",
                bar: { ...secondary[99], close: 1, low: 1 },
            });
            await first.push({ kind: "close", bar: { ...main, time: main.time + 60000 } });
            expect((await first.drain()).plots[0]?.value).toBe(initial.plots[0]?.value);
            await restarted.push({ kind: "close", bar: { ...main, time: main.time + 60000 } });
            // Private fold state is deliberately NOT snapshot-exact. Its first
            // capture uses only the bounded restored secondary stream, never the main clock.
            expect((await restarted.drain()).plots[0]?.value).toBeTypeOf("number");
        } finally {
            first.dispose();
            restarted.dispose();
        }
    }, 60000);
});

describe("supportResistanceZones real reference adapter", () => {
    it("removes and restores automatic rectangles/labels without ghosts, including identity replacement and reconnect", async () => {
        const source = await readFile(
            new URL("../../../examples/scripts/support-resistance-zones.chart.ts", import.meta.url),
            "utf8",
        );
        const compiled = await compile(source, {
            apiVersion: 1,
            sourcePath: "support-resistance-zones.chart.ts",
        });
        // Eight formation + eight confirmed rectangles, eight labels.
        expect(compiled.manifest.maxDrawings).toEqual({
            lines: 0,
            boxes: 16,
            labels: 8,
            polylines: 0,
            other: 0,
        });
        const fixture = saturatedZoneFixture().map(({ closed: _closed, ...entry }) => ({
            ...entry,
            symbol: "X",
            interval: "1m",
            volume: 1,
        }));
        const caps: Capabilities = {
            ...makeCapabilities(),
            drawings: new Set(["rectangle", "text"]),
            inputs: new Set(["int", "float", "enum"]),
            maxDrawingsPerScript: { lines: 0, boxes: 16, labels: 8, polylines: 0, other: 0 },
        };
        const bootPair = pair();
        createWorkerBoot(bootPair.scope);
        const ctx = new MockCanvasContext();
        const states: boolean[] = [];
        const labelCounts: number[] = [];
        async function* candles() {
            for (const entry of fixture) {
                ctx.calls.length = 0;
                yield { kind: "close", bar: entry } as const;
                const labels = ctx.calls.filter(
                    (call) => call.kind === "fillText" && call.text.includes("close-confirmed"),
                ).length;
                labelCounts.push(labels);
                const visible = labels > 0;
                if (states.at(-1) !== visible) states.push(visible);
            }
        }
        const adapter = createCanvas2dAdapter({
            canvas: { width: 640, height: 320 },
            ctx,
            capabilities: caps,
            workerLike: bootPair.worker,
            candleSource: candles(),
            resolveInputs: () => SATURATED_ZONE_OPTIONS,
        });
        try {
            await adapter.host.load(compiled);
            await runRendererLoop(adapter);
            expect(states.slice(0, 4)).toEqual([false, true, false, true]);
            expect(labelCounts[SATURATED_ZONE_STAGES.formed]).toBe(8);
            expect(labelCounts[SATURATED_ZONE_STAGES.cleared]).toBe(0);
            expect(labelCounts[SATURATED_ZONE_STAGES.reformed]).toBe(8);
            expect(Math.max(...labelCounts)).toBe(8);
            console.info(
                JSON.stringify({
                    measurement: "source-worker-real-adapter-zone-saturation",
                    bars: fixture.length,
                    maxLabels: Math.max(...labelCounts),
                    stageLabels: Object.values(SATURATED_ZONE_STAGES).map(
                        (stage) => labelCounts[stage],
                    ),
                    limits: adapter.host.limits,
                }),
            );
            const checkpoint = await adapter.host.exportSnapshot();
            if (checkpoint === null) throw new Error("render checkpoint missing");
            const reconnectPair = pair();
            createWorkerBoot(reconnectPair.scope);
            const reconnectCtx = new MockCanvasContext();
            const reconnect = createCanvas2dAdapter({
                canvas: { width: 640, height: 320 },
                ctx: reconnectCtx,
                capabilities: caps,
                workerLike: reconnectPair.worker,
                candleSource: candles(),
                resolveInputs: () => SATURATED_ZONE_OPTIONS,
            });
            try {
                await reconnect.host.load(compiled);
                await reconnect.host.importSnapshot(checkpoint);
                await reconnect.host.push({
                    kind: "close",
                    bar: {
                        ...fixture[SATURATED_ZONE_STAGES.reformed],
                        time: fixture.length * 60000,
                    },
                });
                const emissions = await reconnect.host.drain();
                reconnect.onEmissions(emissions);
                expect(
                    reconnectCtx.calls.filter(
                        (call) => call.kind === "fillText" && call.text.includes("close-confirmed"),
                    ),
                ).toHaveLength(8);
                expect(emissions.diagnostics).toEqual([]);
            } finally {
                reconnect.dispose();
            }
        } finally {
            adapter.dispose();
        }
    }, 60000);
});

describe("supportResistanceZones source Worker resource measurements", () => {
    for (const fixture of ZONE_RESOURCE_CASES)
        it(`${fixture.name}: unchanged host limits and bounded state`, async () => {
            const compiled = await compile(
                `import { defineIndicator, ta, plot } from "@invinite-org/chartlang-core";
            export default defineIndicator({ name: "Zone resources", apiVersion: 1, compute({ ta, plot }) {
                const sr = ta.supportResistanceZones(${JSON.stringify(fixture.options)}); plot(sr.support1.lower);
            } });`,
                { apiVersion: 1, sourcePath: "zone-resources.chart.ts" },
            );
            const bootPair = pair();
            createWorkerBoot(bootPair.scope);
            const errors: string[] = [];
            const overshoots: unknown[] = [];
            const host = createWorkerHost({
                capabilities: makeCapabilities(),
                workerLike: bootPair.worker,
                onWorkerError: (message) => errors.push(message),
                onStepOvershoot: (event) => overshoots.push(event),
            });
            try {
                await host.load(compiled);
                const started = performance.now();
                let maxRoundTripMs = 0;
                let drops = 0;
                for (const entry of zoneFixture(fixture.count)) {
                    const index = entry.time / 60000;
                    const period = fixture.name === "maximum" ? 512 : 40;
                    const close = 100 + 10 * Math.sin((index * 2 * Math.PI) / period);
                    const stepStarted = performance.now();
                    await host.push({
                        kind: "close",
                        bar: {
                            time: entry.time,
                            open: close,
                            high: close + 1,
                            low: close - 1,
                            close,
                            volume: 1,
                            symbol: "X",
                            interval: "1m",
                        },
                    });
                    const emissions = await host.drain();
                    maxRoundTripMs = Math.max(maxRoundTripMs, performance.now() - stepStarted);
                    drops += emissions.diagnostics.length;
                }
                const elapsedMs = performance.now() - started;
                const snapshot = await host.exportSnapshot();
                expect(snapshot).not.toBeNull();
                expect(errors).toEqual([]);
                expect(drops).toBe(0);
                console.info(
                    JSON.stringify({
                        measurement: "source-worker-only-not-shipped-or-quickjs",
                        fixture: fixture.name,
                        bars: fixture.count,
                        elapsedMs: Math.round(elapsedMs * 100) / 100,
                        maxRoundTripMs: Math.round(maxRoundTripMs * 100) / 100,
                        overshoots: overshoots.length,
                        drops,
                        snapshotBytes: Buffer.byteLength(JSON.stringify(snapshot)),
                        limits: host.limits,
                    }),
                );
            } finally {
                host.dispose();
            }
        }, 60000);
});

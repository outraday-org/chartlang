// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { capabilities } from "@invinite-org/chartlang-adapter-kit";
import type {
    AdapterSymInfo,
    CandleEvent,
    Capabilities,
    PlotOverride,
} from "@invinite-org/chartlang-adapter-kit";
import type { Bar, ScriptManifest } from "@invinite-org/chartlang-core";
import { feedKey } from "@invinite-org/chartlang-core";
import { compile } from "@invinite-org/chartlang-compiler";
import { createWorkerBoot, createWorkerHost } from "@invinite-org/chartlang-host-worker";
import type {
    HostCompiledScript,
    WorkerBootScope,
    WorkerLike,
} from "@invinite-org/chartlang-host-worker";
import { buildBundleFromModule, createScriptRunner } from "@invinite-org/chartlang-runtime";
import type { CompiledModuleExport } from "@invinite-org/chartlang-runtime";
import { describe, expect, it } from "vitest";

import { createQuickJsHost } from "./createQuickJsHost.js";

type ScriptFixture = Readonly<{
    name: string;
    source: string;
    manifest: ScriptManifest;
    /** Defaults to `bars(10)`. */
    bars?: ReadonlyArray<Bar>;
    /** `session` and `timezone` get declared, along with every plot kind. */
    symInfo?: AdapterSymInfo;
}>;

function makeCapabilities(): Capabilities {
    return {
        plots: capabilities.allLines(),
        drawings: capabilities.allPhase3Drawings(),
        alerts: new Set(["default"]),
        alertConditions: false,
        logs: false,
        inputs: new Set(),
        intervals: [],
        multiTimeframe: false,
        multiSymbol: false,
        subPanes: 0,
        symInfoFields: new Set(),
        maxDrawingsPerScript: { lines: 10, labels: 10, boxes: 10, polylines: 10, other: 10 },
        maxLookback: 5_000,
        maxTickHz: 10,
    };
}

function manifest(name: string): ScriptManifest {
    return {
        apiVersion: 1,
        kind: "indicator",
        name,
        inputs: {},
        capabilities: ["indicators"],
        requestedIntervals: [],
        userPickableInterval: false,
        seriesCapacities: { ohlcv: 32 },
        maxLookback: 10,
    };
}

function bars(count: number): ReadonlyArray<Bar> {
    return Array.from({ length: count }, (_, index) => {
        const close = index + 1;
        const open = close - 0.5;
        const high = close + 1;
        const low = close - 1;
        return {
            time: index + 1,
            open,
            high,
            low,
            close,
            hl2: (high + low) / 2,
            hlc3: (high + low + close) / 3,
            ohlc4: (open + high + low + close) / 4,
            hlcc4: (high + low + close + close) / 4,
            volume: close * 100,
            symbol: "X",
            interval: "1m",
        };
    });
}

function pair(): { worker: WorkerLike; scope: WorkerBootScope } {
    const ch = new MessageChannel();
    ch.port1.start();
    ch.port2.start();
    return {
        worker: {
            addEventListener(_type, listener) {
                ch.port1.addEventListener("message", (ev) => listener(ev as MessageEvent<unknown>));
            },
            postMessage(msg) {
                ch.port1.postMessage(msg);
            },
            terminate() {
                ch.port1.close();
                ch.port2.close();
            },
        },
        scope: {
            addEventListener(_type, listener) {
                ch.port2.addEventListener("message", (ev) => {
                    void listener(ev as MessageEvent<never>);
                });
            },
            postMessage(msg) {
                ch.port2.postMessage(msg);
            },
        },
    };
}

function source(m: ScriptManifest, compute: string): string {
    return `
export default {
    manifest: ${JSON.stringify(m)},
    compute: ${compute},
};
`;
}

// Around the New York open in January and July 2026, then both sides of the
// 2026-03-08 and 2026-11-01 clock changes.
const NEW_YORK_BARS: ReadonlyArray<Bar> = [
    Date.UTC(2026, 0, 15, 14, 29),
    Date.UTC(2026, 0, 15, 14, 30),
    Date.UTC(2026, 2, 8, 6, 59),
    Date.UTC(2026, 2, 8, 7, 0),
    Date.UTC(2026, 6, 15, 13, 29),
    Date.UTC(2026, 6, 15, 13, 30),
    Date.UTC(2026, 10, 1, 5, 59),
    Date.UTC(2026, 10, 1, 6, 0),
].map((time, index) => ({ ...bars(1)[0], time, close: index + 1 }));

const NEW_YORK_FIXTURE: ScriptFixture = {
    name: "New York time and session",
    manifest: manifest("New York time and session"),
    bars: NEW_YORK_BARS,
    source: source(
        manifest("New York time and session"),
        `({ bar, time, session, plot }) => {
            const ny = "America/New_York";
            const t = bar.time;
            plot("parity.ny:1:1#0", time.hour(t, ny), {});
            plot("parity.ny:1:2#0", session.isOpen(t, "0930-1600", ny) ? 1 : 0, {});
            plot("parity.ny:1:3#0", time.timestamp(time.year(t, ny), time.month(t, ny),
                time.dayofmonth(t, ny), 2, 30, 0, ny), {});
        }`,
    ),
};

const NEW_YORK_PROFILE_FIXTURE: ScriptFixture = {
    name: "New York session volume profile",
    manifest: manifest("New York session volume profile"),
    symInfo: { session: "0930-1600", timezone: "America/New_York" },
    // The minute before, at and after 09:30 New York time, winter and summer.
    bars: [Date.UTC(2026, 0, 15, 14, 30), Date.UTC(2026, 6, 15, 13, 30)]
        .flatMap((open) => [open - 60_000, open, open + 60_000])
        .map((time, index) => ({ ...bars(6)[index], time })),
    source: source(
        manifest("New York session volume profile"),
        `({ ta, plot }) => {
            const vp = ta.sessionVolumeProfile("parity.svp:1:1#0", { rowSize: 12 });
            plot("parity.svp:1:2#0", vp.poc, {});
            plot("parity.svp:1:3#0", vp.buckets.reduce((sum, b) => sum + b.volume, 0), {});
        }`,
    ),
};

/** The shared capabilities, widened by what a fixture's `symInfo` needs. */
function hostOptions(fixture: ScriptFixture): {
    capabilities: Capabilities;
    symInfo?: AdapterSymInfo;
} {
    const base = makeCapabilities();
    const { symInfo } = fixture;
    if (symInfo === undefined) return { capabilities: base };
    return {
        capabilities: {
            ...base,
            plots: capabilities.allPhase5Plots(),
            symInfoFields: new Set(["session", "timezone"]),
        },
        symInfo,
    };
}

const FIXTURES: ReadonlyArray<ScriptFixture> = [
    NEW_YORK_FIXTURE,
    NEW_YORK_PROFILE_FIXTURE,
    {
        name: "constant plot",
        manifest: manifest("constant plot"),
        source: source(
            manifest("constant plot"),
            `({ bar, plot }) => { plot("parity.constant:1:1#0", bar.close, {}); }`,
        ),
    },
    {
        name: "ema",
        manifest: manifest("ema"),
        source: source(
            manifest("ema"),
            `({ bar, ta, plot }) => {
                const ema = ta.ema("parity.ema:1:1#0", bar.close, 3);
                plot("parity.ema:1:2#0", ema, {});
            }`,
        ),
    },
    {
        name: "bb",
        manifest: manifest("bb"),
        source: source(
            manifest("bb"),
            `({ bar, ta, plot }) => {
                const bb = ta.bb("parity.bb:1:1#0", bar.close, 3);
                plot("parity.bb:1:2#0", bb.upper, {});
                plot("parity.bb:1:3#0", bb.middle, {});
                plot("parity.bb:1:4#0", bb.lower, {});
            }`,
        ),
    },
    {
        name: "alert",
        manifest: manifest("alert"),
        source: source(
            manifest("alert"),
            `({ bar, alert }) => {
                if (bar.close >= 5) alert("parity.alert:1:1#0", "threshold", {});
            }`,
        ),
    },
    {
        name: "draw line",
        manifest: manifest("draw line"),
        source: source(
            manifest("draw line"),
            `({ bar, draw }) => {
                draw.line(
                    "parity.draw:1:1#0",
                    { time: bar.time, price: bar.low },
                    { time: bar.time, price: bar.high },
                    { color: "#3b82f6" },
                );
            }`,
        ),
    },
];

async function runWorker(fixture: ScriptFixture): Promise<string> {
    const { worker, scope } = pair();
    createWorkerBoot(scope);
    const host = createWorkerHost({
        ...hostOptions(fixture),
        workerLike: worker,
    });
    const compiled: HostCompiledScript = {
        moduleSource: fixture.source,
        manifest: fixture.manifest,
    };
    await host.load(compiled);
    await host.push({ kind: "history", bars: fixture.bars ?? bars(10) });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const emissions = await host.drain();
    host.dispose();
    return JSON.stringify(emissions);
}

// Parity, not speed: the default 1 ms budget is wall-clock and covers a whole
// history push, so whether it aborts depends on machine load.
const PARITY_STEP_BUDGET_MS = 1_000;

async function runQuickJs(fixture: ScriptFixture): Promise<string> {
    const host = createQuickJsHost({
        ...hostOptions(fixture),
        limits: { maxStepMs: PARITY_STEP_BUDGET_MS },
    });
    await host.load({
        moduleSource: fixture.source,
        manifest: fixture.manifest,
    });
    await host.push({ kind: "history", bars: fixture.bars ?? bars(10) });
    const emissions = await host.drain();
    host.dispose();
    return JSON.stringify(emissions);
}

async function runInProcess(fixture: ScriptFixture): Promise<string> {
    const url = `data:text/javascript;charset=utf-8,${encodeURIComponent(fixture.source)}`;
    const module = (await import(/* @vite-ignore */ url)) as CompiledModuleExport;
    const runner = createScriptRunner({
        compiled: buildBundleFromModule(module),
        ...hostOptions(fixture),
    });
    await runner.push({ kind: "history", bars: fixture.bars ?? bars(10) });
    const emissions = runner.drain();
    await runner.dispose();
    return JSON.stringify(emissions);
}

const OVERRIDE_FIXTURE: ScriptFixture = {
    name: "plot overrides",
    manifest: manifest("plot overrides"),
    source: source(
        manifest("plot overrides"),
        `({ bar, plot }) => {
            plot("parity.ovr:1:1#0", bar.close, {});
            plot("parity.ovr:1:2#0", bar.high, {});
        }`,
    ),
};

// Mount-time overrides keyed by the fixture's literal slot ids (resolved via
// the host constructor's `resolvePlotOverrides` opt). Slot 1 is hidden; slot 2
// is recolored + thickened. The runtime bakes these into the emission
// (`visible` / `color` / `style.lineWidth`), so the drained JSON must be
// byte-identical across both hosts.
const OVERRIDE_MAP: Readonly<Record<string, PlotOverride>> = {
    "parity.ovr:1:1#0": { visible: false },
    "parity.ovr:1:2#0": { color: "#ff0000", lineWidth: 3 },
};

function resolveOverrides(): Readonly<Record<string, PlotOverride>> {
    return OVERRIDE_MAP;
}

function externalSeriesManifest(): ScriptManifest {
    return {
        ...manifest("external series"),
        inputs: {
            feed: {
                kind: "external-series",
                name: "feed",
                schema: { kind: "external-series-schema" },
            },
        },
    };
}

const EXTERNAL_SERIES_FIXTURE: ScriptFixture = {
    name: "external series",
    manifest: externalSeriesManifest(),
    source: source(
        externalSeriesManifest(),
        `({ inputs, plot }) => {
            plot("parity.external:1:1#0", inputs.feed.current, {});
        }`,
    ),
};

function resolveExternalSeries(): Readonly<
    Record<string, { readonly values: ReadonlyArray<number> }>
> {
    return { feed: { values: [10, 20, 30] } };
}

async function runWorkerWithOverrides(): Promise<string> {
    const { worker, scope } = pair();
    createWorkerBoot(scope);
    const host = createWorkerHost({
        capabilities: makeCapabilities(),
        workerLike: worker,
        resolvePlotOverrides: resolveOverrides,
    });
    await host.load({ moduleSource: OVERRIDE_FIXTURE.source, manifest: OVERRIDE_FIXTURE.manifest });
    await host.push({ kind: "history", bars: bars(10) });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const emissions = await host.drain();
    host.dispose();
    return JSON.stringify(emissions);
}

async function runQuickJsWithOverrides(): Promise<string> {
    const host = createQuickJsHost({
        capabilities: makeCapabilities(),
        resolvePlotOverrides: resolveOverrides,
    });
    await host.load({ moduleSource: OVERRIDE_FIXTURE.source, manifest: OVERRIDE_FIXTURE.manifest });
    await host.push({ kind: "history", bars: bars(10) });
    const emissions = await host.drain();
    host.dispose();
    return JSON.stringify(emissions);
}

async function runWorkerWithExternalSeries(): Promise<string> {
    const { worker, scope } = pair();
    createWorkerBoot(scope);
    const host = createWorkerHost({
        capabilities: { ...makeCapabilities(), inputs: new Set(["external-series"]) },
        workerLike: worker,
        resolveExternalSeries,
    });
    await host.load({
        moduleSource: EXTERNAL_SERIES_FIXTURE.source,
        manifest: EXTERNAL_SERIES_FIXTURE.manifest,
    });
    await host.push({ kind: "close", bar: bars(1)[0] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const initial = await host.drain();
    host.setExternalSeries({ other: { values: [99, 99] } });
    await host.push({ kind: "close", bar: bars(2)[1] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const cleared = await host.drain();
    host.setExternalSeries({ feed: { values: [1, 2, 33] } });
    await host.push({ kind: "close", bar: bars(3)[2] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const restored = await host.drain();
    host.dispose();
    return JSON.stringify([initial, cleared, restored]);
}

async function runQuickJsWithExternalSeries(): Promise<string> {
    const host = createQuickJsHost({
        capabilities: { ...makeCapabilities(), inputs: new Set(["external-series"]) },
        resolveExternalSeries,
    });
    await host.load({
        moduleSource: EXTERNAL_SERIES_FIXTURE.source,
        manifest: EXTERNAL_SERIES_FIXTURE.manifest,
    });
    await host.push({ kind: "close", bar: bars(1)[0] });
    const initial = await host.drain();
    host.setExternalSeries({ other: { values: [99, 99] } });
    await host.push({ kind: "close", bar: bars(2)[1] });
    const cleared = await host.drain();
    host.setExternalSeries({ feed: { values: [1, 2, 33] } });
    await host.push({ kind: "close", bar: bars(3)[2] });
    const restored = await host.drain();
    host.dispose();
    return JSON.stringify([initial, cleared, restored]);
}

async function runWorkerWithReseed(): Promise<string> {
    const { worker, scope } = pair();
    createWorkerBoot(scope);
    const host = createWorkerHost({
        capabilities: { ...makeCapabilities(), inputs: new Set(["external-series"]) },
        workerLike: worker,
    });
    await host.load({
        moduleSource: EXTERNAL_SERIES_FIXTURE.source,
        manifest: EXTERNAL_SERIES_FIXTURE.manifest,
    });
    // First seed with NO feeds → three NaN-valued plots at bars 0..2.
    await host.push({ kind: "history", bars: bars(3) });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const firstSeed = await host.drain();
    // Swap in real feed values, then re-push the SAME history → re-seed:
    // the bars replay from bar 0 with the live feed map (not appended).
    host.setExternalSeries({ feed: { values: [100, 200, 300] } });
    await host.push({ kind: "history", bars: bars(3) });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const reseeded = await host.drain();
    host.dispose();
    return JSON.stringify([firstSeed, reseeded]);
}

async function runQuickJsWithReseed(): Promise<string> {
    const host = createQuickJsHost({
        capabilities: { ...makeCapabilities(), inputs: new Set(["external-series"]) },
    });
    await host.load({
        moduleSource: EXTERNAL_SERIES_FIXTURE.source,
        manifest: EXTERNAL_SERIES_FIXTURE.manifest,
    });
    await host.push({ kind: "history", bars: bars(3) });
    const firstSeed = await host.drain();
    host.setExternalSeries({ feed: { values: [100, 200, 300] } });
    await host.push({ kind: "history", bars: bars(3) });
    const reseeded = await host.drain();
    host.dispose();
    return JSON.stringify([firstSeed, reseeded]);
}

function multiSymbolCapabilities(): Capabilities {
    return {
        ...makeCapabilities(),
        intervals: [
            { value: "1m", label: "1 minute", group: "minute" },
            { value: "1D", label: "1 day", group: "daily" },
        ],
        // A different-symbol feed needs BOTH gates open.
        multiTimeframe: true,
        multiSymbol: true,
    };
}

function twoSymbolManifest(): ScriptManifest {
    return {
        ...manifest("spy-qqq-ratio"),
        requestedIntervals: [],
        requestedFeeds: [
            { symbol: "AMEX:SPY", interval: "1D" },
            { symbol: "NASDAQ:QQQ", interval: "1D" },
        ],
        seriesCapacities: { ohlcv: 16 },
        maxLookback: 0,
    };
}

const TWO_SYMBOL_FIXTURE: ScriptFixture = {
    name: "spy-qqq-ratio",
    manifest: twoSymbolManifest(),
    source: source(
        twoSymbolManifest(),
        `({ request, plot }) => {
            const spy = request.security("ratio:1:1#0", { symbol: "AMEX:SPY", interval: "1D" });
            const qqq = request.security("ratio:2:1#0", { symbol: "NASDAQ:QQQ", interval: "1D" });
            plot("ratio:3:1#0", spy.close.current, {});
            plot("ratio:4:1#0", qqq.close.current, {});
            plot("ratio:5:1#0", spy.close.current / qqq.close.current, {});
        }`,
    ),
};

function symbolBar(time: number, close: number, symbol: string): Bar {
    return {
        time,
        open: close,
        high: close + 1,
        low: close - 1,
        close,
        hl2: close,
        hlc3: close,
        ohlc4: close,
        hlcc4: close,
        volume: 10,
        symbol,
        interval: "1D",
    };
}

const SPY_HISTORY = [400, 410].map((c, i) => symbolBar(i * 86_400_000, c, "AMEX:SPY"));
const QQQ_HISTORY = [300, 305].map((c, i) => symbolBar(i * 86_400_000, c, "NASDAQ:QQQ"));
const MAIN_HISTORY = [
    symbolBar(86_400_000, 100, "X"),
    symbolBar(86_400_000 + 60_000, 101, "X"),
].map((b) => ({ ...b, interval: "1m" }));

async function runWorkerTwoSymbol(): Promise<string> {
    const { worker, scope } = pair();
    createWorkerBoot(scope);
    const host = createWorkerHost({
        capabilities: multiSymbolCapabilities(),
        workerLike: worker,
    });
    await host.load({
        moduleSource: TWO_SYMBOL_FIXTURE.source,
        manifest: TWO_SYMBOL_FIXTURE.manifest,
    });
    await host.push({ kind: "history", bars: SPY_HISTORY, streamKey: feedKey("AMEX:SPY", "1D") });
    await host.push({ kind: "history", bars: QQQ_HISTORY, streamKey: feedKey("NASDAQ:QQQ", "1D") });
    await host.push({ kind: "history", bars: MAIN_HISTORY });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const emissions = await host.drain();
    host.dispose();
    return JSON.stringify(emissions);
}

async function runQuickJsTwoSymbol(): Promise<string> {
    const host = createQuickJsHost({ capabilities: multiSymbolCapabilities() });
    await host.load({
        moduleSource: TWO_SYMBOL_FIXTURE.source,
        manifest: TWO_SYMBOL_FIXTURE.manifest,
    });
    await host.push({ kind: "history", bars: SPY_HISTORY, streamKey: feedKey("AMEX:SPY", "1D") });
    await host.push({ kind: "history", bars: QQQ_HISTORY, streamKey: feedKey("NASDAQ:QQQ", "1D") });
    await host.push({ kind: "history", bars: MAIN_HISTORY });
    const emissions = await host.drain();
    host.dispose();
    return JSON.stringify(emissions);
}

// `makeCapabilities()` is the pre-`orders` baseline every other fixture pins
// byte-for-byte, so the order fixture gets its own bag rather than widening it:
// `orders: true` plus the two plot kinds the runtime's auto-markers lower to.
function orderCapabilities(): Capabilities {
    return {
        ...makeCapabilities(),
        plots: capabilities.union(capabilities.allLines(), new Set(["arrow", "label"] as const)),
        orders: true,
    };
}

const ORDERS_FIXTURE: ScriptFixture = {
    name: "orders",
    manifest: manifest("orders"),
    source: source(
        manifest("orders"),
        `({ bar, order, plot }) => {
            plot("parity.ord:1:1#0", bar.close, {});
            if (bar.close.current === 3) order.buy("parity.ord:2:1#0", { qty: 2, label: "Long" });
            if (bar.close.current === 7) order.close("parity.ord:3:1#0", { marker: false });
        }`,
    ),
};

async function runWorkerWithOrders(): Promise<string> {
    const { worker, scope } = pair();
    createWorkerBoot(scope);
    const host = createWorkerHost({
        capabilities: orderCapabilities(),
        workerLike: worker,
    });
    await host.load({ moduleSource: ORDERS_FIXTURE.source, manifest: ORDERS_FIXTURE.manifest });
    await host.push({ kind: "history", bars: bars(10) });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const emissions = await host.drain();
    host.dispose();
    return JSON.stringify(emissions);
}

async function runQuickJsWithOrders(): Promise<string> {
    const host = createQuickJsHost({ capabilities: orderCapabilities() });
    await host.load({ moduleSource: ORDERS_FIXTURE.source, manifest: ORDERS_FIXTURE.manifest });
    await host.push({ kind: "history", bars: bars(10) });
    const emissions = await host.drain();
    host.dispose();
    return JSON.stringify(emissions);
}

// A 1D NASDAQ bar bucketed on the UTC day boundary. `start + 1D` would put its
// close at midnight UTC; the venue really closes 16:00 America/New_York, and on
// the 29th (a half day) at 13:00. The host states the instant on the bar, so
// both membranes — host-worker's structured clone and host-quickjs's JSON —
// have to carry the field for `time.timeClose(bar.time)` to see it.
const CLOSE_TIME_FIXTURE: ScriptFixture = {
    name: "host close time",
    manifest: manifest("host close time"),
    source: source(
        manifest("host close time"),
        `({ bar, time, plot }) => {
            plot("parity.closeTime:1:1#0", time.timeClose(bar.time), {});
        }`,
    ),
};

const CLOSE_TIME_BARS: ReadonlyArray<Bar> = [
    {
        time: Date.UTC(2024, 10, 27),
        open: 100,
        high: 101,
        low: 99,
        close: 100.5,
        volume: 1_000,
        symbol: "TQQQ",
        interval: "1D",
        closeTime: Date.UTC(2024, 10, 27, 21),
    },
    {
        time: Date.UTC(2024, 10, 29),
        open: 100,
        high: 101,
        low: 99,
        close: 100.5,
        volume: 1_000,
        symbol: "TQQQ",
        interval: "1D",
        closeTime: Date.UTC(2024, 10, 29, 18),
    },
    // No `closeTime` — proves the pre-existing `start + interval` fallback is
    // untouched on the very same feed.
    {
        time: Date.UTC(2024, 11, 2),
        open: 100,
        high: 101,
        low: 99,
        close: 100.5,
        volume: 1_000,
        symbol: "TQQQ",
        interval: "1D",
    },
];

const EXPECTED_CLOSES: ReadonlyArray<number> = [
    Date.UTC(2024, 10, 27, 21),
    Date.UTC(2024, 10, 29, 18),
    Date.UTC(2024, 11, 2) + 86_400_000,
];

// The shared `makeCapabilities()` declares no intervals, which leaves
// `timeframe.inSeconds` unresolved and would make the `start + interval`
// fallback NaN — hiding the very branch the third bar exists to prove. These
// runners declare the daily interval so the fallback is a real instant.
function closeTimeCapabilities(): Capabilities {
    return {
        ...makeCapabilities(),
        intervals: [{ value: "1D", label: "1 day", group: "daily" }],
    };
}

async function runWorkerCloseTimes(): Promise<ReadonlyArray<number | null>> {
    const { worker, scope } = pair();
    createWorkerBoot(scope);
    const host = createWorkerHost({ capabilities: closeTimeCapabilities(), workerLike: worker });
    await host.load({
        moduleSource: CLOSE_TIME_FIXTURE.source,
        manifest: CLOSE_TIME_FIXTURE.manifest,
    });
    await host.push({ kind: "history", bars: CLOSE_TIME_BARS });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const emissions = await host.drain();
    host.dispose();
    return emissions.plots.map((plotEmission) => plotEmission.value);
}

async function runQuickJsCloseTimes(): Promise<ReadonlyArray<number | null>> {
    const host = createQuickJsHost({ capabilities: closeTimeCapabilities() });
    await host.load({
        moduleSource: CLOSE_TIME_FIXTURE.source,
        manifest: CLOSE_TIME_FIXTURE.manifest,
    });
    await host.push({ kind: "history", bars: CLOSE_TIME_BARS });
    const emissions = await host.drain();
    host.dispose();
    return emissions.plots.map((plotEmission) => plotEmission.value);
}

describe("host-quickjs integration parity", () => {
    for (const fixture of FIXTURES) {
        it(`matches host-worker and in-process emissions for ${fixture.name}`, async () => {
            const worker = await runWorker(fixture);
            await expect(runQuickJs(fixture)).resolves.toBe(worker);
            await expect(runInProcess(fixture)).resolves.toBe(worker);
        });
    }

    it("follows daylight saving in New York inside QuickJS", async () => {
        const drained = JSON.parse(await runQuickJs(NEW_YORK_FIXTURE)) as {
            plots: ReadonlyArray<{ slotId: string; value: number | null }>;
            diagnostics: ReadonlyArray<unknown>;
        };
        const values = (slotId: string) =>
            drained.plots.filter((p) => p.slotId === slotId).map((p) => p.value);
        expect(values("parity.ny:1:1#0")).toEqual([9, 9, 1, 3, 9, 9, 1, 1]);
        expect(values("parity.ny:1:2#0")).toEqual([0, 1, 0, 0, 0, 1, 0, 0]);
        // 02:30 local; on 2026-03-08 it does not exist and becomes 03:30 EDT.
        const [january, march, july, november] = [
            Date.UTC(2026, 0, 15, 7, 30),
            Date.UTC(2026, 2, 8, 7, 30),
            Date.UTC(2026, 6, 15, 6, 30),
            Date.UTC(2026, 10, 1, 7, 30),
        ];
        expect(values("parity.ny:1:3#0")).toEqual(
            [january, march, july, november].flatMap((t) => [t, t]),
        );
        expect(drained.diagnostics).toEqual([]);
    });

    it("resets the session volume profile at 09:30 New York time inside QuickJS", async () => {
        const drained = JSON.parse(await runQuickJs(NEW_YORK_PROFILE_FIXTURE)) as {
            plots: ReadonlyArray<{ slotId: string; value: number | null }>;
            diagnostics: ReadonlyArray<unknown>;
        };
        const counted = drained.plots.filter((p) => p.slotId === "parity.svp:1:3#0");
        // Bar volumes are 100..600. The bar at the start counts nowhere; the
        // July bar before the start sees only the session of the day before.
        const volumes = [100, 0, 300, 400, 0, 600];
        expect(counted).toHaveLength(volumes.length);
        counted.forEach((p, i) => expect(p.value).toBeCloseTo(volumes[i], 6));
        expect(drained.diagnostics).toEqual([]);
    });

    it("matches host-worker emissions for mount-time plot overrides", async () => {
        const quickjs = await runQuickJsWithOverrides();
        const worker = await runWorkerWithOverrides();
        expect(quickjs).toBe(worker);
        // Sanity: the overrides actually baked into the wire (not a no-op match).
        const drained = JSON.parse(quickjs) as {
            plots: ReadonlyArray<{
                slotId: string;
                visible?: boolean;
                color: string | null;
                style: { lineWidth?: number };
            }>;
        };
        const hidden = drained.plots.find((p) => p.slotId === "parity.ovr:1:1#0");
        const recolored = drained.plots.find((p) => p.slotId === "parity.ovr:1:2#0");
        expect(hidden?.visible).toBe(false);
        expect(recolored?.color).toBe("#ff0000");
        expect(recolored?.style.lineWidth).toBe(3);
    });

    it("matches host-worker emissions for the orders channel and its auto-markers", async () => {
        const quickjs = await runQuickJsWithOrders();
        const worker = await runWorkerWithOrders();
        expect(quickjs).toBe(worker);

        // Sanity: the channel and the courtesy markers actually rode the wire
        // (not a no-op match on two empty arrays).
        const drained = JSON.parse(quickjs) as {
            orders: ReadonlyArray<{
                slotId: string;
                action: string;
                qty: number | null;
                label: string;
                bar: number;
                dedupeKey: string;
            }>;
            plots: ReadonlyArray<{
                slotId: string;
                bar: number;
                value: number | null;
                color: string | null;
                style: { kind: string; direction?: string; text?: string; position?: string };
            }>;
        };
        expect(drained.orders.map((o) => [o.action, o.bar, o.qty, o.label])).toEqual([
            ["buy", 2, 2, "Long"],
            ["close", 6, null, ""],
        ]);
        expect(drained.orders.every((o) => o.dedupeKey.length > 0)).toBe(true);
        // `marker: false` on the close suppressed its plots; the buy drew an
        // up arrow at the bar low plus a label below it.
        const markers = drained.plots.filter((p) => p.slotId.startsWith("parity.ord:"));
        expect(
            markers
                .filter((p) => p.slotId.includes("#marker") || p.slotId.includes("#label"))
                .map((p) => [p.slotId, p.bar, p.value, p.color, p.style.kind]),
        ).toEqual([
            ["parity.ord:2:1#0#marker", 2, 2, "#26a69a", "arrow"],
            ["parity.ord:2:1#0#label", 2, 2, "#26a69a", "label"],
        ]);
    });

    it("matches host-worker emissions for external-series load and whole-map replacement", async () => {
        const quickjs = await runQuickJsWithExternalSeries();
        const worker = await runWorkerWithExternalSeries();
        expect(quickjs).toBe(worker);
        const drained = JSON.parse(quickjs) as ReadonlyArray<{
            plots: ReadonlyArray<{ value: number | null }>;
        }>;
        expect(drained[0]?.plots[0]?.value).toBe(10);
        expect(drained[1]?.plots[0]?.value).toBeNull();
        expect(drained[2]?.plots[0]?.value).toBe(33);
    });

    it("matches host-worker emissions for a history re-seed after setExternalSeries", async () => {
        const quickjs = await runQuickJsWithReseed();
        const worker = await runWorkerWithReseed();
        expect(quickjs).toBe(worker);
        const drained = JSON.parse(quickjs) as ReadonlyArray<{
            plots: ReadonlyArray<{ bar: number; value: number | null }>;
        }>;
        // First seed: NaN feeds → three null plots at bars 0..2.
        expect(drained[0]?.plots.map((p) => p.bar)).toEqual([0, 1, 2]);
        expect(drained[0]?.plots.map((p) => p.value)).toEqual([null, null, null]);
        // Re-seed: real feeds replay from bar 0 (NOT appended at 3..5).
        expect(drained[1]?.plots.map((p) => p.bar)).toEqual([0, 1, 2]);
        expect(drained[1]?.plots.map((p) => p.value)).toEqual([100, 200, 300]);
    });

    it("matches host-worker emissions for a two-symbol composite-stream script", async () => {
        const quickjs = await runQuickJsTwoSymbol();
        const worker = await runWorkerTwoSymbol();
        expect(quickjs).toBe(worker);
        // Sanity: both composite streams routed to finite, DISTINCT values and
        // the ratio is their quotient (the streams did not cross-talk).
        const drained = JSON.parse(quickjs) as {
            plots: ReadonlyArray<{ slotId: string; value: number }>;
            diagnostics: ReadonlyArray<unknown>;
        };
        const head = (slotId: string): number | undefined =>
            drained.plots.filter((p) => p.slotId === slotId).at(-1)?.value;
        expect(head("ratio:3:1#0")).toBeCloseTo(410, 6);
        expect(head("ratio:4:1#0")).toBeCloseTo(305, 6);
        expect(head("ratio:5:1#0")).toBeCloseTo(410 / 305, 6);
        expect(drained.diagnostics).toEqual([]);
    });

    it("mounts a §22.10 multi-export bundle and forwards sibling plots with `export:` prefix", async () => {
        // The dispatcher's moduleSourceToScript rewriter captures named
        // exports onto a host-visible global map; `loadCompiled` builds
        // a `CompiledScriptBundle` the runtime walks. Sibling plots
        // forward through with the runtime's `export:<name>/` prefix.
        const primaryManifest: ScriptManifest = {
            ...manifest("primary"),
            exportName: "default",
            isDrawn: true,
        };
        const siblingManifest: ScriptManifest = {
            ...manifest("sibling"),
            exportName: "sibling",
            isDrawn: true,
        };
        const moduleSource = `
export const sibling = {
    manifest: ${JSON.stringify(siblingManifest)},
    compute: ({ plot }) => {
        plot("sibling.chart.ts:1:1#0", 42, { title: "sibling-plot" });
    },
};
export default {
    manifest: ${JSON.stringify(primaryManifest)},
    compute: () => {},
};
export const __manifest = ${JSON.stringify([primaryManifest, siblingManifest])};
`;
        const host = createQuickJsHost({ capabilities: makeCapabilities() });
        await host.load({ moduleSource, manifest: primaryManifest });
        await host.push({ kind: "close", bar: bars(1)[0] });
        const emissions = await host.drain();
        host.dispose();
        const exportPrefixed = emissions.plots.filter((p) =>
            p.slotId.startsWith("export:sibling/"),
        );
        expect(exportPrefixed.length).toBeGreaterThan(0);
        expect(exportPrefixed[0]?.value).toBe(42);
    });

    it("loads compiled multi-export and composition modules like the module import does", async () => {
        const indicator = (title: string, value: string): string => `defineIndicator({
    name: "${title}",
    apiVersion: 1,
    compute({ bar, plot, ta }) {
        plot(${value}, { title: "${title}" });
    },
});
`;
        const { moduleSource, manifest: compiledManifest } = await compile(
            `import { defineIndicator } from "@invinite-org/chartlang-core";
const base = ${indicator("base", "ta.sma(bar.close, 3)")}
export const named = ${indicator("named", `base.output("base")[2]`)}
export default ${indicator("main", `base.output("base")`)}`,
            { apiVersion: 1, sourcePath: "composition.chart.ts" },
        );
        const capabilitiesBag = makeCapabilities();
        const host = createQuickJsHost({
            capabilities: capabilitiesBag,
            limits: { maxStepMs: 5_000 },
        });
        await host.load({ moduleSource, manifest: compiledManifest });
        const url = `data:text/javascript,${encodeURIComponent(moduleSource)}`;
        const direct = createScriptRunner({
            compiled: buildBundleFromModule(
                (await import(/* @vite-ignore */ url)) as CompiledModuleExport,
            ),
            capabilities: capabilitiesBag,
        });
        for (const bar of bars(12)) {
            await host.push({ kind: "close", bar });
            await direct.onBarClose(bar);
            const { plots } = await host.drain();
            expect(plots).toEqual(direct.drain().plots);
            expect(plots.map((plot) => plot.title).sort()).toEqual(["main", "named"]);
            if (bar === bars(12)[11]) expect(plots.every((p) => p.value !== null)).toBe(true);
        }
        host.dispose();
    });

    it("carries Bar.closeTime across both host membranes into time.timeClose", async () => {
        const [quickjs, worker] = await Promise.all([
            runQuickJsCloseTimes(),
            runWorkerCloseTimes(),
        ]);
        // host-quickjs serialises the push frame as JSON; host-worker structured-
        // clones it. Neither rebuilds the bar field-by-field, so the optional
        // fact must arrive intact on both — and the last bar, which carries no
        // fact, must still take the `start + interval` fallback.
        expect(quickjs).toEqual(EXPECTED_CLOSES);
        expect(worker).toEqual(EXPECTED_CLOSES);
    });

    it("carries a close's forming flag across both host membranes into barstate", async () => {
        const script = {
            moduleSource: source(
                manifest("forming"),
                `({ barstate, plot }) => {
                    plot("forming:1:1#0", barstate.isrealtime ? 1 : 0, {});
                    plot("forming:2:1#0", barstate.isconfirmed ? 1 : 0, {});
                }`,
            ),
            manifest: manifest("forming"),
        };
        const { worker, scope } = pair();
        createWorkerBoot(scope);
        const hosts = [
            createWorkerHost({ capabilities: makeCapabilities(), workerLike: worker }),
            createQuickJsHost({ capabilities: makeCapabilities() }),
        ];
        const [closed, forming] = bars(2) as [Bar, Bar];
        for (const host of hosts) {
            await host.load(script);
            for (const [event, expected] of [
                [{ kind: "close", bar: closed }, [0, 1]],
                [{ kind: "close", bar: forming, forming: true }, [1, 1]],
            ] as ReadonlyArray<[CandleEvent, number[]]>) {
                await host.push(event);
                await new Promise((resolve) => setTimeout(resolve, 0));
                const { plots } = await host.drain();
                expect(plots.map((plot) => plot.value)).toEqual(expected);
            }
            host.dispose();
        }
    });
});

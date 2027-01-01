// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

// A tick plots, the next tick of the same bar does not: every example adapter must
// end up with the picture of a run without the first tick.

import type {
    CandleEvent,
    PlotEmission,
    RunnerEmissions,
} from "@invinite-org/chartlang-adapter-kit";
import type { Bar } from "@invinite-org/chartlang-core";
import type { ScriptHost } from "@invinite-org/chartlang-host-worker";
import { describe, expect, it } from "vitest";

import {
    createCanvas2dAdapter,
    redraw,
    runRendererLoop as runCanvas2d,
} from "../examples/canvas2d-adapter/src/index.js";
import { MockCanvas2DContext } from "../examples/canvas2d-adapter/src/testing.js";
import { createEChartsAdapter, runEChartsLoop } from "../examples/echarts-adapter/src/index.js";
import { MockECharts } from "../examples/echarts-adapter/src/testing.js";
import { createKonvaAdapter, runKonvaLoop } from "../examples/konva-adapter/src/index.js";
import { MockKonva } from "../examples/konva-adapter/src/testing.js";
import {
    createLightweightChartsAdapter,
    runRendererLoop as runLwc,
} from "../examples/lightweight-charts-adapter/src/createLightweightChartsAdapter.js";
import { MockLwcApi } from "../examples/lightweight-charts-adapter/src/testing.js";
import {
    createUplotAdapter,
    runUplotLoop,
} from "../examples/uplot-adapter/src/createUplotAdapter.js";
import { makeMockUplotFactory } from "../examples/uplot-adapter/src/testing.js";
import { applyEmissions } from "../examples/webgl-adapter/src/ingest.js";
import { createAdapterState } from "../examples/webgl-adapter/src/state.js";

const COLOR = "#123456";
type Shape = Partial<PlotEmission> & Readonly<{ style: PlotEmission["style"] }>;
const SHAPES: Readonly<Record<string, Shape>> = {
    line: { style: { kind: "line", lineWidth: 1, lineStyle: "solid" } },
    "line with a colour per bar": {
        style: { kind: "line", lineWidth: 1, lineStyle: "solid" },
        colorValue: "#abcdef",
    },
    histogram: { style: { kind: "histogram", baseline: 0 } },
    area: { style: { kind: "area", lineWidth: 1, lineStyle: "solid", fillAlpha: 0.2 } },
    "filled band": { style: { kind: "filled-band", upper: 30, lower: 10, alpha: 0.2 } },
    "horizontal line": { style: { kind: "horizontal-line", lineWidth: 1, lineStyle: "solid" } },
    triangle: { style: { kind: "shape", shape: "triangle-up", size: 8, location: "below" } },
    circle: { style: { kind: "shape", shape: "circle", size: 8, location: "below" } },
    "candle override": { style: { kind: "candle-override", bull: COLOR, bear: COLOR } },
    "bar override": { style: { kind: "bar-override", color: COLOR } },
    background: { style: { kind: "bg-color", color: COLOR }, colorValue: COLOR },
    "bar colour": { style: { kind: "bar-color", color: COLOR }, colorValue: COLOR },
};

const bar = (index: number, close: number): Bar =>
    ({
        time: 1_700_000_000_000 + index * 60_000,
        open: 11,
        high: Math.max(11, close) + 1,
        low: 9,
        close,
        volume: 5,
        symbol: "X",
        interval: "1m",
    }) as Bar;

const plotAt = (shape: Shape, index: number, value: number): PlotEmission =>
    ({
        kind: "plot",
        slotId: "s#0",
        title: "p",
        bar: index,
        time: bar(index, 1).time,
        value,
        color: COLOR,
        meta: {},
        pane: "overlay",
        ...shape,
    }) as PlotEmission;

type Step = Readonly<{ event: CandleEvent; plots: ReadonlyArray<PlotEmission> }>;

/** Bar 1 has the plot or not; bar 3 has it in its first tick alone. */
function steps(shape: Shape, older: boolean, withTick: boolean): Step[] {
    const history: Step[] = [0, 1, 2].map((index) => ({
        event: { kind: "close", bar: bar(index, 12 + index) },
        plots: older && index === 1 ? [plotAt(shape, index, 12)] : [],
    }));
    const shown = plotAt(shape, 3, 30);
    const takenBack = { ...shown, value: null, colorValue: null };
    return [
        ...history,
        ...(withTick
            ? [{ event: { kind: "tick", bar: bar(3, 30) } as const, plots: [shown] }]
            : []),
        { event: { kind: "tick", bar: bar(3, 14) }, plots: withTick ? [takenBack] : [] },
        { event: { kind: "close", bar: bar(3, 14) }, plots: [] },
    ];
}

const drainOf = ({ plots }: Step): RunnerEmissions => ({
    plots,
    drawings: [],
    alerts: [],
    alertConditions: [],
    orders: [],
    logs: [],
    diagnostics: [],
    fromBar: 0,
    toBar: 0,
});

function hostOf(all: ReadonlyArray<Step>): ScriptHost {
    let next = 0;
    return {
        load: async () => undefined,
        push: async () => undefined,
        drain: async () => {
            next += 1;
            return drainOf(all[next - 1] as Step);
        },
        dispose: () => undefined,
    } as unknown as ScriptHost;
}

async function* candles(all: ReadonlyArray<Step>): AsyncIterable<CandleEvent> {
    for (const { event } of all) yield event;
}

const text = (value: unknown): string =>
    JSON.stringify(value, (_key, entry) => (entry instanceof Map ? [...entry] : entry));
const size = { width: 400, height: 200 };

const ADAPTERS: Readonly<Record<string, (all: ReadonlyArray<Step>) => Promise<string>>> = {
    async canvas2d(all) {
        const ctx = new MockCanvas2DContext();
        const adapter = createCanvas2dAdapter({
            canvas: size as never,
            ctx: ctx as never,
            candleSource: candles(all),
            host: hostOf(all),
        });
        await runCanvas2d(adapter);
        ctx.calls.length = 0;
        redraw(adapter);
        return text(ctx.calls);
    },
    async echarts(all) {
        const chart = new MockECharts();
        const adapter = createEChartsAdapter({
            echartsFactory: () => chart,
            candleSource: candles(all),
            host: hostOf(all),
        } as never);
        await runEChartsLoop(adapter);
        return text(chart.calls.filter((call) => text(call).includes("setOption")).at(-1));
    },
    async konva(all) {
        const konva = new MockKonva();
        const adapter = createKonvaAdapter({
            konva,
            stage: size,
            candleSource: candles(all),
            host: hostOf(all),
        } as never);
        await runKonvaLoop(adapter);
        const roots = konva.roots as unknown as ReadonlyArray<{ type: string; children: unknown }>;
        return text(roots.find(({ type }) => type === "Stage")?.children);
    },
    async uplot(all) {
        const { factory, instances } = makeMockUplotFactory();
        const adapter = createUplotAdapter({
            target: {},
            ...size,
            candleSource: candles(all),
            uplotFactory: factory,
            host: hostOf(all),
        } as never);
        await runUplotLoop(adapter);
        return instances
            .map((plot) => {
                const records = plot.records as unknown as ReadonlyArray<{ data?: unknown }>;
                const { data } = records.filter((record) => record.data).at(-1) ?? {};
                const calls = plot.ctx.calls.length;
                plot.runDraw();
                // A series keeps its row when its only point is gone.
                const rows = (data as ReadonlyArray<ReadonlyArray<unknown>>).filter((row) =>
                    row.some((value) => value !== null),
                );
                return text([rows, plot.ctx.calls.slice(calls)]);
            })
            .join("\n");
    },
    async "lightweight-charts"(all) {
        const chart = new MockLwcApi();
        const adapter = createLightweightChartsAdapter({
            chartApi: chart,
            candleSource: candles(all),
            host: hostOf(all),
        } as never);
        await runLwc(adapter);
        // What each series shows: its last word per point, without the empty ones.
        const points = new Map<string, unknown>();
        let price: unknown = null;
        let markers: unknown = [];
        for (const call of chart.calls as ReadonlyArray<Record<string, unknown>>) {
            const { kind, seriesId, time, value } = call;
            if (kind === "update") {
                const key = `${String(seriesId)}@${String(time)}`;
                if (value === null || value === undefined) points.delete(key);
                if (value !== null) points.set(key, { ...call, seq: undefined });
            }
            if (kind === "setData" && call.points === 0) {
                for (const key of points.keys()) {
                    if (key.startsWith(`${String(seriesId)}@`)) points.delete(key);
                }
            }
            if (kind === "createPriceLine" || kind === "applyPriceLineOptions") price = call.price;
            if (kind === "removePriceLine") price = null;
            if (kind === "setMarkers") markers = call.markers;
        }
        return text([[...points.values()].map((point) => text(point)).sort(), price, markers]);
    },
    async webgl(all) {
        const state = createAdapterState();
        for (const step of all) applyEmissions(state, drainOf(step));
        const { plotSeries, hlines, plotOverlays } = state;
        // `seq` counts what was ingested, not what is shown.
        return text([plotSeries, hlines, plotOverlays]).replace(/"seq":\d+/g, "");
    },
};

describe.each(Object.keys(ADAPTERS))("%s", (name) => {
    const draw = ADAPTERS[name] as (all: ReadonlyArray<Step>) => Promise<string>;

    it.each(Object.keys(SHAPES))("takes back a %s", async (kind) => {
        const shape = SHAPES[kind] as Shape;
        for (const older of [false, true]) {
            const live = await draw(steps(shape, older, true));
            expect(live).toBe(await draw(steps(shape, older, false)));
        }
    });

    it("keeps one point of a bar that many ticks plot", async () => {
        const shape = SHAPES.line as Shape;
        const close: Step = {
            event: { kind: "close", bar: bar(0, 14) },
            plots: [plotAt(shape, 0, 14)],
        };
        const tick: Step = {
            event: { kind: "tick", bar: bar(0, 30) },
            plots: [plotAt(shape, 0, 30)],
        };
        expect(await draw([tick, tick, close])).toBe(await draw([close]));
    });
});

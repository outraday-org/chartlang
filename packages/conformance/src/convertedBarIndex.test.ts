// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { capabilities } from "@invinite-org/chartlang-adapter-kit";
import type { Capabilities, CandleEvent } from "@invinite-org/chartlang-adapter-kit";
import { compile } from "@invinite-org/chartlang-compiler";
import type { Bar } from "@invinite-org/chartlang-core";
import { convert } from "@invinite-org/chartlang-pine-converter";
import { buildBundleFromModule, createScriptRunner } from "@invinite-org/chartlang-runtime";
import type { RunnerEmissions } from "@invinite-org/chartlang-adapter-kit";
import { describe, expect, it } from "vitest";

const CAPABILITIES: Capabilities = {
    plots: capabilities.allPhase5Plots(),
    drawings: new Set(["polyline"]),
    alerts: new Set(),
    alertConditions: false,
    logs: false,
    inputs: new Set(),
    intervals: [],
    multiTimeframe: false,
    subPanes: 2,
    symInfoFields: new Set(),
    maxDrawingsPerScript: { lines: 0, labels: 0, boxes: 0, polylines: 5, other: 0 },
    maxLookback: 100,
    maxTickHz: 10,
};

const timeOf = (index: number): number => 1_700_000_000_000 + index * 60_000;

const bar = (index: number): Bar => ({
    time: timeOf(index),
    open: 10 + index,
    high: 12 + index,
    low: 9 + index,
    close: 11 + index,
    volume: 5,
    symbol: "X",
    interval: "1m",
});

async function drainsOf(
    pine: string,
    events: ReadonlyArray<CandleEvent>,
): Promise<RunnerEmissions[]> {
    const { output, diagnostics } = convert(pine);
    expect(diagnostics.filter(({ severity }) => severity === "error")).toEqual([]);
    const compiled = await compile(output ?? "", { apiVersion: 1, sourcePath: "pine.chart.ts" });
    const runner = createScriptRunner({
        compiled: buildBundleFromModule(
            await import(
                `data:text/javascript;base64,${Buffer.from(compiled.moduleSource).toString("base64")}`
            ),
        ),
        capabilities: CAPABILITIES,
    });
    const drains: RunnerEmissions[] = [];
    for (const event of events) {
        await runner.push(event);
        drains.push(runner.drain());
    }
    return drains;
}

const valuesOf = (drains: ReadonlyArray<RunnerEmissions>): ReadonlyArray<unknown> =>
    drains.flatMap(({ plots }) => plots.map((plot) => plot.value));

const PLOT = `//@version=6
indicator("index")
plot(bar_index)
`;

const closes = (count: number): CandleEvent[] =>
    Array.from({ length: count }, (_, index) => ({ kind: "close", bar: bar(index) }));

describe("a converted bar_index", () => {
    it("counts the bars from 0, loaded or live", async () => {
        expect(valuesOf(await drainsOf(PLOT, closes(5)))).toEqual([0, 1, 2, 3, 4]);
        const history = { kind: "history", bars: [0, 1, 2].map(bar) } as const;
        expect(valuesOf(await drainsOf(PLOT, [history, { kind: "close", bar: bar(3) }]))).toEqual([
            0, 1, 2, 3,
        ]);
    });

    it("counts a bar once, however many ticks it has", async () => {
        const events = [0, 1, 2].flatMap((index): CandleEvent[] => [
            { kind: "tick", bar: bar(index) },
            { kind: "tick", bar: bar(index) },
            { kind: "close", bar: bar(index) },
        ]);
        expect(valuesOf(await drainsOf(PLOT, events))).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2]);
    });

    it("can be calculated with", async () => {
        const everyThird = `//@version=6
indicator("third")
plot(bar_index % 3 == 0 ? 1 : 0)
`;
        expect(valuesOf(await drainsOf(everyThird, closes(7)))).toEqual([1, 0, 0, 1, 0, 0, 1]);
    });

    it("anchors chart.point.from_index on the bar it names", async () => {
        const polyline = `//@version=6
indicator("points", overlay=true)
var pts = array.new<chart.point>()
if barstate.islast
    array.push(pts, chart.point.from_index(bar_index, low))
    array.push(pts, chart.point.from_index(bar_index - 2, high))
    array.push(pts, chart.point.from_index(1, close))
    polyline.new(pts)
`;
        const drawings = (await drainsOf(polyline, closes(6))).flatMap((drain) => drain.drawings);
        const last = drawings[drawings.length - 1];
        const state = last.state as { anchors: ReadonlyArray<{ time: number }> };
        expect(state.anchors.map(({ time }) => time)).toEqual([timeOf(5), timeOf(3), timeOf(1)]);
    });
});

// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

// The bar buffers of a compiled file follow its deepest reader, whichever
// export, private producer or volume profile that is. Compiled, loaded and run
// end to end.

import { capabilities } from "@invinite-org/chartlang-adapter-kit";
import type { Bar } from "@invinite-org/chartlang-core";
import { describe, expect, it } from "vitest";

import { compile } from "../../compiler/src/api.js";
import { createScriptRunner } from "../../runtime/src/createScriptRunner.js";
import { type CompiledModuleExport, buildBundleFromModule } from "../../runtime/src/loadBundle.js";

const BARS: ReadonlyArray<Bar> = Array.from({ length: 30 }, (_, i) => ({
    time: (i + 1) * 60_000,
    open: i,
    high: i,
    low: i,
    close: i,
    volume: 1,
    symbol: "TEST",
    interval: "1m",
}));

const plots = (title: string, value: string): string => `defineIndicator({
    name: "${title}",
    apiVersion: 1,
    compute({ bar, plot }) {
        plot(${value}, { title: "${title}" });
    },
});
`;

/** The last value of every plot, by title. */
async function lastValues(
    source: string,
    bars: ReadonlyArray<Bar> = BARS,
): Promise<Record<string, number | null>> {
    const { moduleSource } = await compile(
        `import { type Series, defineIndicator } from "@invinite-org/chartlang-core";\n${source}`,
        { apiVersion: 1, sourcePath: "history.chart.ts" },
    );
    const url = `data:text/javascript,${encodeURIComponent(moduleSource)}`;
    const module = (await import(/* @vite-ignore */ url)) as CompiledModuleExport;
    const runner = createScriptRunner({
        compiled: buildBundleFromModule(module),
        capabilities: {
            plots: capabilities.allLines(),
            drawings: new Set(),
            alerts: new Set(),
            alertConditions: false,
            logs: false,
            inputs: new Set(),
            intervals: [],
            multiTimeframe: false,
            subPanes: 0,
            symInfoFields: new Set(),
            maxDrawingsPerScript: { lines: 0, labels: 0, boxes: 0, polylines: 0, other: 0 },
            maxLookback: 5000,
            maxTickHz: 10,
        },
    });
    await runner.onHistory(bars);
    const last = runner.drain().plots.filter((plot) => plot.bar === bars.length - 1);
    return Object.fromEntries(last.map((plot) => [plot.title, plot.value]));
}

describe("history of a multi-export file", { timeout: 60_000 }, () => {
    it("serves a named export that reads further back than the default", async () => {
        const source = `export const deep = ${plots("deep", "bar.close[10]")}
export default ${plots("main", "bar.close")}`;
        expect(await lastValues(source)).toEqual({ deep: 19, main: 29 });
    });

    it("serves a private producer and a file-level helper", async () => {
        const source = `const back = (s: Series<number>) => s[20];
const producer = ${plots("value", "bar.close[10]")}
export const helped = ${plots("helped", "back(bar.close)")}
export default ${plots("main", `producer.output("value")`)}`;
        expect(await lastValues(source)).toEqual({ helped: 9, main: 19 });
    });
});

describe("history of a volume profile", { timeout: 60_000 }, () => {
    // 09:00 to 13:59 UTC, one unit of volume a minute.
    const start = Date.UTC(2026, 0, 5, 9);
    const bars = Array.from({ length: 300 }, (_, i): Bar => {
        const close = 100 + Math.sin(i);
        const time = start + i * 60_000;
        return { ...(BARS[0] as Bar), time, open: close, close, high: close + 1, low: close - 1 };
    });
    const at = (index: number): number => start + index * 60_000;

    // The bar at a session start or an anchor belongs to neither window's first
    // profile; the anchored window counts it from the next bar on.
    it.each([
        ["sessionVolumeProfile", `{ sessionStart: ${at(50)} }`, 249],
        ["anchoredVolumeProfile", `{ anchor: ${at(50)} }`, 250],
        ["fixedRangeVolumeProfile", `{ from: ${at(20)}, to: ${at(219)} }`, 200],
        ["visibleRangeVolumeProfile", "{}", 100],
    ])("ta.%s covers its whole window in a script that never looks back", async (name, opts, n) => {
        const total = `ta.${name}(${opts}).buckets.reduce((sum, bucket) => sum + bucket.volume, 0)`;
        const source = `export default ${plots("volume", total).replace("{ bar, plot }", "{ ta, plot }")}`;
        expect((await lastValues(source, bars)).volume).toBeCloseTo(n, 6);
    });
});

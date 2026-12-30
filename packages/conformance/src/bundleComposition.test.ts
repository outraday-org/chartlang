// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

// A composed file must compute what the same formulas give in one script. Each
// case is compiled, loaded and run next to its hand-inlined equivalent.

import { capabilities } from "@invinite-org/chartlang-adapter-kit";
import { describe, expect, it } from "vitest";

import { compile } from "../../compiler/src/api.js";
import { createScriptRunner } from "../../runtime/src/createScriptRunner.js";
import { type CompiledModuleExport, buildBundleFromModule } from "../../runtime/src/loadBundle.js";
import { generateGoldenBars } from "./fixtures/generateGoldenBars.js";

const BARS = generateGoldenBars().slice(0, 120);
const LENGTH = "inputs: { length: input.int(3, { min: 1, max: 50 }) },";
const AVERAGE = "ta.sma(bar.close, inputs.length as number)";

const plots = (title: string, value: string, inputs = ""): string => `defineIndicator({
    name: "${title}",
    apiVersion: 1,
    ${inputs}
    compute({ bar, inputs, plot, ta }) {
        plot(${value}, { title: "${title}" });
    },
});
`;

/** The same, with the whole context at hand for a helper. */
const withContext = (title: string, value: string): string => `defineIndicator({
    name: "${title}",
    apiVersion: 1,
    compute(ctx) {
        const { plot } = ctx;
        plot(${value}, { title: "${title}" });
    },
});
`;

type Series = ReadonlyArray<number | null>;

async function run(
    body: string,
    imported?: string,
): Promise<{ series: Record<string, Series>; diagnostics: ReadonlyArray<string> }> {
    const head = `import { type ComputeContext, defineIndicator, input } from "@invinite-org/chartlang-core";\n`;
    const { moduleSource } = await compile(
        `${imported === undefined ? "" : `import producer from "./producer.chart";\n`}${head}${body}`,
        {
            apiVersion: 1,
            sourcePath: "composition.chart.ts",
            ...(imported === undefined
                ? {}
                : { inMemoryChartSources: { "./producer.chart": `${head}${imported}` } }),
        },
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
            inputs: new Set(["int"]),
            intervals: [],
            multiTimeframe: false,
            subPanes: 0,
            symInfoFields: new Set(),
            maxDrawingsPerScript: { lines: 0, labels: 0, boxes: 0, polylines: 0, other: 0 },
            maxLookback: 5000,
            maxTickHz: 10,
        },
    });
    await runner.onHistory(BARS);
    const { plots: emitted, diagnostics } = runner.drain();
    const series: Record<string, (number | null)[]> = {};
    for (const { title, value } of emitted) {
        series[title] ??= [];
        series[title].push(value);
    }
    return { series, diagnostics: diagnostics.map((d) => d.code) };
}

type Case = Readonly<{
    body: string;
    imported?: string;
    /** Title to the inlined formula. */
    expected: Readonly<Record<string, string>>;
}>;

const CASES: Readonly<Record<string, Case>> = {
    "a named export that is also a dependency": {
        body: `export const slow = ${plots("slow", "ta.ema(bar.close, 26)")}
export default ${plots("main", `slow.output("slow")[2]`)}`,
        expected: { slow: "ta.ema(bar.close, 26)", main: "ta.ema(bar.close, 26)[2]" },
    },
    "two aliases of one same-file producer": {
        body: `const base = ${plots("line", AVERAGE, LENGTH)}
const fast = base.withInputs({ length: 5 });
const slow = base.withInputs({ length: 20 });
export default ${plots("main", `fast.output("line").current - slow.output("line").current`)}`,
        expected: { main: "ta.sma(bar.close, 5).current - ta.sma(bar.close, 20).current" },
    },
    "two aliases of one imported producer": {
        imported: `export default ${plots("line", AVERAGE, LENGTH)}`,
        body: `const fast = producer.withInputs({ length: 5 });
const slow = producer.withInputs({ length: 20 });
export default ${plots("main", `fast.output("line").current - slow.output("line").current`)}`,
        expected: { main: "ta.sma(bar.close, 5).current - ta.sma(bar.close, 20).current" },
    },
    "an imported producer without an alias": {
        imported: `export default ${plots("line", AVERAGE, LENGTH)}`,
        body: `export default ${plots("main", `producer.output("line")`)}`,
        expected: { main: "ta.sma(bar.close, 3)" },
    },
    "a producer only a named export reads": {
        body: `const base = ${plots("line", "ta.ema(bar.close, 9)")}
export const named = ${plots("named", `base.output("line")`)}
export default ${plots("main", "bar.close")}`,
        expected: { named: "ta.ema(bar.close, 9)", main: "bar.close" },
    },
    "a producer that reads a producer, whatever the reading order": {
        body: `const base = ${plots("line", "ta.ema(bar.close, 9)")}
const mid = ${plots("mid", `base.output("line").current * 2`)}
export default ${plots("main", `mid.output("mid").current + base.output("line").current`)}`,
        expected: { main: "ta.ema(bar.close, 9).current * 2 + ta.ema(bar.close, 9).current" },
    },
    "a named export reading a later one": {
        body: `export const first = ${plots("first", `second.output("second")[1]`)}
export const second = ${plots("second", "ta.ema(bar.close, 9)")}
export default ${plots("main", "bar.close")}`,
        expected: { first: "ta.ema(bar.close, 9)[1]", second: "ta.ema(bar.close, 9)" },
    },
    "a helper that two exports call": {
        body: `const smooth = ({ bar, ta }: ComputeContext, length: number) => ta.ema(bar.close, length);
export const named = ${withContext("named", "smooth(ctx, 9)")}
export default ${withContext("main", "smooth(ctx, 21)")}`,
        expected: { named: "ta.ema(bar.close, 9)", main: "ta.ema(bar.close, 21)" },
    },
};

describe("composed files compute what their inlined form does", { timeout: 60_000 }, () => {
    it.each(Object.entries(CASES))("%s", async (_name, { body, imported, expected }) => {
        const composed = await run(body, imported);
        expect(composed.diagnostics).toEqual([]);
        for (const [title, formula] of Object.entries(expected)) {
            const { series } = await run(`export default ${plots(title, formula)}`);
            expect(series[title]).toHaveLength(BARS.length);
            expect(series[title]?.at(-1)).toEqual(expect.any(Number));
            expect(composed.series[title]).toEqual(series[title]);
        }
    });
});

// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { describe, expect, it } from "vitest";

import { type TransformAndAnalyseOptions, compile, transformAndAnalyse } from "../api.js";
import { mergeHistory } from "./producerHistory.js";

const HEAD = `import { type Series, defineIndicator, input, ta } from "@invinite-org/chartlang-core";\n`;

function indicator(name: string, value: string, inputs = ""): string {
    return `defineIndicator({
    name: "${name}",
    apiVersion: 1,
    ${inputs}
    compute({ bar, inputs, plot, ta }) {
        plot(${value}, { title: "v" });
    },
});
`;
}

function history(source: string, resolveProducer?: TransformAndAnalyseOptions["resolveProducer"]) {
    const result = transformAndAnalyse(HEAD + source, {
        sourcePath: "demo.chart.ts",
        ...(resolveProducer === undefined ? {} : { resolveProducer }),
    });
    expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    return [result.manifest, ...(result.siblings ?? [])].map((m) => [
        m.maxLookback,
        m.seriesCapacities.dynamicFallback ?? 0,
    ]);
}

describe("mergeHistory", () => {
    it("takes the deepest reader and leaves other scripts' zone pins out", () => {
        const own = { maxLookback: 3, seriesCapacities: { "sr:a": 1 } };
        expect(mergeHistory(own, [])).toEqual(own);
        expect(
            mergeHistory(own, [
                { maxLookback: 9, seriesCapacities: { "sr:b": 1 } },
                { maxLookback: 2, seriesCapacities: { dynamicFallback: 5000 } },
            ]),
        ).toEqual({ maxLookback: 9, seriesCapacities: { "sr:a": 1, dynamicFallback: 5000 } });
    });
});

describe("history of a multi-export file", () => {
    it("keeps each export's own depth when nothing is shared", () => {
        expect(
            history(
                `export const deep = ${indicator("Deep", "bar.close[10]")}export default ${indicator("Main", "bar.close[2]")}`,
            ),
        ).toEqual([
            [2, 0],
            [10, 0],
        ]);
    });

    it("keeps every export's own maxBarsBack", () => {
        const file = (named: string, main: string) =>
            transformAndAnalyse(
                `${HEAD}export const a = ${indicator("A", "bar.close", named)}export default ${indicator("Main", "bar.close", main)}`,
                { sourcePath: "demo.chart.ts" },
            );
        const deep = file("maxBarsBack: 300,", "");
        expect(deep.manifest.maxBarsBack).toBeUndefined();
        expect(deep.siblings?.[0]?.maxBarsBack).toBe(300);
        const main = file("", "maxBarsBack: 40,");
        expect(main.manifest.maxBarsBack).toBe(40);
        expect(main.siblings?.[0]).not.toHaveProperty("maxBarsBack");
    });

    it("adds the private producers an export consumes, chains included", () => {
        const source = `const base = ${indicator("Base", "bar.close[30]")}
const mid = ${indicator("Mid", `base.output("v")[7]`)}
export const other = ${indicator("Other", "bar.close[1]")}
export default ${indicator("Main", `mid.output("v").current + base.output("v").current`)}`;
        expect(history(source)).toEqual([
            [30, 0],
            [1, 0],
        ]);
    });

    it("measures a producer with its own inputs, through a withInputs alias", () => {
        const loop =
            "(() => { let sum = 0; for (let i = 0; i <= (inputs.len as number); i++) sum += bar.close[i]; return sum; })()";
        const source = `const base = ${indicator("Base", loop, "inputs: { len: input.int(5, { min: 1, max: 40 }) },")}
const long = base.withInputs({});
export const other = ${indicator("Other", "bar.close")}
export default ${indicator("Main", `long.output("v")`)}`;
        expect(history(source)).toEqual([
            [40, 0],
            [0, 0],
        ]);
    });

    it("counts a consumed named export for its consumer", () => {
        const source = `export const deep = ${indicator("Deep", "bar.close[12]")}
export default ${indicator("Main", `deep.output("v")`)}`;
        expect(history(source)).toEqual([
            [12, 0],
            [12, 0],
        ]);
    });

    it("counts file-level helpers for every export", () => {
        const source = `const back = (s: Series<number>) => s[25];
const pick = (s: Series<number>, n: number) => s[n];
export const a = ${indicator("A", "back(bar.close)")}
export default ${indicator("Main", "pick(bar.close, 3)")}`;
        expect(history(source)).toEqual([
            [25, 5000],
            [25, 5000],
        ]);
    });
});

describe("history of a cross-file producer", () => {
    const consumer = `import base from "./base.chart";
${HEAD}const trend = base.withInputs({});
export default ${indicator("Main", `trend.output("v")`)}`;

    it("comes from the producer's compiled manifest", async () => {
        for (const [value, expected] of [
            ["bar.close[15]", { maxLookback: 15, seriesCapacities: {} }],
            [
                "bar.close[Math.floor(+bar.open)]",
                { maxLookback: 0, seriesCapacities: { dynamicFallback: 5000 } },
            ],
        ] as const) {
            const { manifest } = await compile(consumer, {
                apiVersion: 1,
                sourcePath: "demo.chart.ts",
                inMemoryChartSources: {
                    "./base.chart": `${HEAD}export default ${indicator("Base", value)}`,
                },
            });
            expect(manifest).toMatchObject(expected);
        }
        // Two full compiles; the default 5 s is not enough on a loaded machine.
    }, 60_000);

    it("counts as none when the resolver does not supply it", () => {
        const snapshot = {
            name: "Base",
            outputs: [{ title: "v", kind: "series-number" }],
            inputs: {},
        };
        const result = transformAndAnalyse(consumer, {
            sourcePath: "demo.chart.ts",
            inMemoryChartImports: ["./base.chart"],
            resolveProducer: () => snapshot,
        });
        expect(result.diagnostics).toEqual([]);
        expect(result.manifest).toMatchObject({ maxLookback: 0, seriesCapacities: {} });
    });
});

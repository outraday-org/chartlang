// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { resolveWarmup } from "@invinite-org/chartlang-core";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { transformAndAnalyse } from "../api.js";

/** Calls with placeholders for a length and, where there is one, a source. */
const CALLS = [
    "ta.sma(<source>, <length>)",
    "ta.hma(<source>, <length>)",
    "ta.tema(<source>, <length>)",
    "ta.rsi(<source>, <length>)",
    "ta.macd(<source>, { slowLength: <length> }).hist",
    "ta.stochRsi(<source>, { stochLength: <length> }).k",
    "ta.sma(<source>, 3)[<length>]",
    "ta.adx(<length>)",
];

const callArb = fc.constantFrom(...CALLS);
const lengthArb = fc.integer({ min: 1, max: 300 });

/** The bars each script needs. All of them share one file, and so one type check. */
function barsOf(
    scripts: ReadonlyArray<ReadonlyArray<string>>,
    inputs?: Readonly<Record<string, unknown>>,
): ReadonlyArray<number> {
    const define = (statements: ReadonlyArray<string>): string => `defineIndicator({
    name: "p", apiVersion: 1, inputs: { len: input.int(10) },
    compute({ bar, ta, plot, inputs }) {
        plot(inputs.len);
        ${statements.map((statement) => `plot(${statement});`).join("\n")}
    } });`;
    const { siblings = [] } = transformAndAnalyse(
        `import { defineIndicator, input } from "@invinite-org/chartlang-core";
${scripts.map((statements, index) => `export const s${index} = ${define(statements)}`).join("\n")}
export default ${define([])}`,
        { sourcePath: "property.chart.ts" },
    );
    expect(siblings).toHaveLength(scripts.length);
    return siblings.map((manifest) => {
        const need = resolveWarmup(manifest, inputs);
        if (need === null) throw new Error("the compiler declared no warmup");
        expect(need.complete).toBe(true);
        return need.bars;
    });
}

const fill = (call: string, source: string, length: number | string): string =>
    call.replace("<source>", source).replace("<length>", `${length}`);

const nested = (outer: string, inner: string, length: number | string): string =>
    fill(outer, fill(inner, "bar.close", 7), length);

const batchOf = <T>(arb: fc.Arbitrary<T>) => fc.array(arb, { minLength: 10, maxLength: 10 });

describe("extractWarmup: properties", () => {
    it("grows with every length", () => {
        fc.assert(
            fc.property(batchOf(fc.tuple(callArb, callArb, lengthArb, lengthArb)), (batch) => {
                const needs = (pick: (a: number, b: number) => number) =>
                    barsOf(batch.map(([outer, inner, a, b]) => [nested(outer, inner, pick(a, b))]));
                const long = needs(Math.max);
                needs(Math.min).forEach((short, index) => {
                    expect(long[index]).toBeGreaterThanOrEqual(short);
                });
            }),
            { numRuns: 5 },
        );
    }, 60_000);

    it("is never lowered by an unrelated call", () => {
        fc.assert(
            fc.property(batchOf(fc.tuple(callArb, callArb, callArb, lengthArb)), (batch) => {
                const calls = batch.map(([outer, inner, , length]) => nested(outer, inner, length));
                const both = barsOf(
                    batch.map(([, , extra], index) => [
                        calls[index] ?? "",
                        fill(extra, "bar.open", 20),
                    ]),
                );
                barsOf(calls.map((call) => [call])).forEach((alone, index) => {
                    expect(both[index]).toBeGreaterThanOrEqual(alone);
                });
            }),
            { numRuns: 5 },
        );
    }, 60_000);

    it("answers an input length like the same constant, or more", () => {
        const calls = CALLS.filter((call) => !call.includes("[<length>]"));
        fc.assert(
            fc.property(lengthArb, (length) => {
                const fixed = barsOf(calls.map((call) => [fill(call, "bar.close", length)]));
                const viaInput = barsOf(
                    calls.map((call) => [fill(call, "bar.close", "inputs.len")]),
                    { len: length },
                );
                calls.forEach((call, index) => {
                    if (call.includes("hma")) {
                        expect(viaInput[index]).toBeGreaterThanOrEqual(fixed[index] ?? Number.NaN);
                    } else {
                        expect(viaInput[index], call).toBe(fixed[index]);
                    }
                });
            }),
            { numRuns: 5 },
        );
    }, 60_000);
});

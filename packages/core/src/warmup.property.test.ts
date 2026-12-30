// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { input } from "./input/index.js";
import type { InputSchema, WarmupExpr } from "./types.js";
import { MAX_WARMUP_BARS, resolveWarmup } from "./warmup.js";

const INPUTS: InputSchema = { a: input.int(10), b: input.int(3), f: input.float(1.5) };

const exprArb = fc.letrec<{ expr: WarmupExpr }>((tie) => ({
    expr: fc.oneof(
        { maxDepth: 4 },
        fc.integer({ min: -50, max: 500 }),
        fc.record({ op: fc.constant("input" as const), key: fc.constantFrom("a", "b", "f") }),
        fc.record({
            op: fc.constantFrom("add" as const, "max" as const),
            args: fc.array(tie("expr"), { maxLength: 4 }),
        }),
        fc.record({
            op: fc.constant("mul" as const),
            by: fc.double({ min: 0, max: 4, noNaN: true }),
            arg: tie("expr"),
        }),
    ),
})).expr;

const overridesArb = fc.record({
    a: fc.integer({ min: -100, max: 1_000 }),
    b: fc.integer({ min: -100, max: 1_000 }),
    f: fc.double({ min: -100, max: 1_000, noNaN: true }),
});

describe("resolveWarmup properties", () => {
    it("answers an integer in [1, MAX_WARMUP_BARS] for every valid expression", () => {
        fc.assert(
            fc.property(
                exprArb,
                overridesArb,
                fc.nat(6_000),
                fc.nat(6_000),
                (offset, overrides, maxLookback, maxBarsBack) => {
                    const r = resolveWarmup(
                        {
                            inputs: INPUTS,
                            maxLookback,
                            maxBarsBack,
                            warmup: { offset, complete: true },
                        },
                        overrides,
                    );
                    expect(r?.complete).toBe(true);
                    expect(Number.isInteger(r?.bars)).toBe(true);
                    expect(r?.bars).toBeGreaterThanOrEqual(1);
                    expect(r?.bars).toBeLessThanOrEqual(MAX_WARMUP_BARS);
                },
            ),
            { seed: 42 },
        );
    });

    it("never shrinks when an input grows", () => {
        fc.assert(
            fc.property(
                exprArb,
                overridesArb,
                fc.constantFrom("a" as const, "b" as const, "f" as const),
                fc.nat(1_000),
                (offset, overrides, key, growth) => {
                    const manifest = {
                        inputs: INPUTS,
                        maxLookback: 0,
                        warmup: { offset, complete: true },
                    };
                    const before = resolveWarmup(manifest, overrides);
                    const after = resolveWarmup(manifest, {
                        ...overrides,
                        [key]: overrides[key] + growth,
                    });
                    expect(after?.bars).toBeGreaterThanOrEqual(before?.bars ?? Number.NaN);
                },
            ),
            { seed: 43 },
        );
    });

    it("survives a JSON round trip unchanged", () => {
        fc.assert(
            fc.property(exprArb, overridesArb, fc.boolean(), (offset, overrides, complete) => {
                const manifest = {
                    inputs: INPUTS,
                    maxLookback: 0,
                    warmup: { offset, complete },
                };
                expect(resolveWarmup(JSON.parse(JSON.stringify(manifest)), overrides)).toEqual(
                    resolveWarmup(manifest, overrides),
                );
            }),
            { seed: 44 },
        );
    });

    it("never throws for arbitrary JSON", () => {
        // Raw JSON in every field, plus near-valid shapes that get past the
        // first checks.
        const json = fc.jsonValue();
        const node = fc.record(
            {
                op: fc.constantFrom("input", "add", "max", "mul", "sub"),
                key: fc.oneof(fc.constantFrom("a", "__proto__"), json),
                args: fc.oneof(fc.array(json), json),
                by: json,
                arg: json,
            },
            { requiredKeys: ["op"] },
        );
        const manifestArb = fc.oneof(
            json,
            fc.record({
                inputs: fc.oneof(fc.record({ a: json }), json),
                maxLookback: json,
                maxBarsBack: json,
                warmup: fc.oneof(
                    fc.record({ offset: fc.oneof(node, json), complete: fc.boolean() }),
                    json,
                ),
            }),
        );
        fc.assert(
            fc.property(manifestArb, json, (manifest, overrides) => {
                const r = resolveWarmup(
                    JSON.parse(JSON.stringify(manifest)),
                    JSON.parse(JSON.stringify(overrides)),
                );
                if (r === null) return;
                expect(Number.isInteger(r.bars)).toBe(true);
                expect(r.bars).toBeGreaterThanOrEqual(1);
                expect(r.bars).toBeLessThanOrEqual(MAX_WARMUP_BARS);
            }),
            { seed: 45, numRuns: 1_000 },
        );
    });
});

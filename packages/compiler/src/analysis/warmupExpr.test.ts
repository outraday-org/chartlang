// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { WarmupExpr } from "@invinite-org/chartlang-core";
import { describe, expect, it } from "vitest";

import { addWarmup, limitWarmup, maxWarmup, scaleWarmup } from "./warmupExpr.js";

const a: WarmupExpr = { op: "input", key: "a" };
const b: WarmupExpr = { op: "input", key: "b" };

describe("addWarmup", () => {
    it("folds constants and returns a plain number", () => {
        expect(addWarmup([])).toBe(0);
        expect(addWarmup([14, 9, -1])).toBe(22);
    });

    it("puts the constant last and drops it when it is zero", () => {
        expect(addWarmup([-1, a])).toEqual({ op: "add", args: [a, -1] });
        expect(addWarmup([a, 1, -1])).toEqual(a);
    });

    it("flattens nested sums, merges equal terms and orders the rest", () => {
        expect(addWarmup([addWarmup([b, 2]), a, a])).toEqual({
            op: "add",
            args: [{ op: "mul", by: 2, arg: a }, b, 2],
        });
    });
});

describe("scaleWarmup", () => {
    it("distributes over a sum and vanishes at zero", () => {
        expect(scaleWarmup(addWarmup([a, -1]), 3)).toEqual({
            op: "add",
            args: [{ op: "mul", by: 3, arg: a }, -3],
        });
        expect(scaleWarmup(a, 0)).toBe(0);
        expect(scaleWarmup(scaleWarmup(a, 4), 0.25)).toEqual(a);
    });
});

describe("maxWarmup", () => {
    it("folds constants and unwraps a single argument", () => {
        expect(maxWarmup([])).toBe(0);
        expect(maxWarmup([3, 9, 5])).toBe(9);
        expect(maxWarmup([a, a])).toEqual(a);
    });

    it("flattens, keeps the larger of two shifted terms, and orders arguments", () => {
        const expected = { op: "max", args: [a, b, 9] };
        expect(maxWarmup([9, b, maxWarmup([a, 3])])).toEqual(expected);
        expect(maxWarmup([maxWarmup([3, a]), addWarmup([b, -1]), b, 9])).toEqual(expected);
    });

    it("stays one term inside a sum", () => {
        const longest = maxWarmup([a, b]);
        expect(addWarmup([longest, 5, longest])).toEqual({
            op: "add",
            args: [{ op: "mul", by: 2, arg: longest }, 5],
        });
    });
});

describe("limitWarmup", () => {
    const inputs = (count: number): WarmupExpr[] =>
        Array.from({ length: count }, (_, index) => ({ op: "input", key: `k${index}` }));

    it("keeps an expression of 64 nodes", () => {
        const warmup = { offset: maxWarmup(inputs(63)), complete: true };
        expect(limitWarmup(warmup)).toBe(warmup);
    });

    it("replaces a larger one with its constant lower bound", () => {
        expect(limitWarmup({ offset: maxWarmup([...inputs(63), 7]), complete: true })).toEqual({
            offset: 7,
            complete: false,
        });
        const nested = addWarmup([scaleWarmup(maxWarmup([a, 10]), 2), maxWarmup(inputs(60)), 4]);
        expect(limitWarmup({ offset: nested, complete: true })).toEqual({
            offset: 24,
            complete: false,
        });
        expect(limitWarmup({ offset: addWarmup([...inputs(64), -9]), complete: true })).toEqual({
            offset: 0,
            complete: false,
        });
    });
});

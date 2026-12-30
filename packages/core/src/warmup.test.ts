// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { describe, expect, it } from "vitest";

import { input } from "./input/index.js";
import type { InputSchema, ScriptManifest, WarmupExpr } from "./types.js";
import { MAX_WARMUP_BARS, resolveWarmup } from "./warmup.js";

type Manifest = Parameters<typeof resolveWarmup>[0];

const INPUTS: InputSchema = {
    len: input.int(20, { min: 5, max: 50 }),
    mult: input.float(2.5),
    price: input.price(3),
    pick: input.enum(21, [8, 21]),
    on: input.bool(true),
};

const LEN: WarmupExpr = { op: "input", key: "len" };

function manifest(offset: WarmupExpr, extra: Partial<Manifest> = {}): Manifest {
    return { inputs: INPUTS, maxLookback: 0, warmup: { offset, complete: true }, ...extra };
}

/** A manifest as a consumer reads it back from storage: nothing is checked. */
function stored(value: unknown): Manifest {
    return JSON.parse(JSON.stringify(value));
}

function bars(offset: WarmupExpr, inputs?: Readonly<Record<string, unknown>>): number | undefined {
    return resolveWarmup(manifest(offset), inputs)?.bars;
}

function nested(depth: number): WarmupExpr {
    let expr: WarmupExpr = 7;
    for (let i = 0; i < depth; i++) expr = { op: "add", args: [expr] };
    return expr;
}

describe("resolveWarmup operators", () => {
    it.each<[string, WarmupExpr, number]>([
        ["constant", 19, 20],
        ["input", LEN, 21],
        ["add", { op: "add", args: [13, 8] }, 22],
        ["add with a negative constant", { op: "add", args: [LEN, -1] }, 20],
        ["max", { op: "max", args: [3, 40, 7] }, 41],
        ["mul", { op: "mul", by: 2, arg: LEN }, 41],
        ["mul by zero", { op: "mul", by: 0, arg: LEN }, 1],
        ["fractional result, rounded up", { op: "mul", by: 1.25, arg: 5 }, 8],
        ["add without arguments", { op: "add", args: [] }, 1],
        ["max without arguments", { op: "max", args: [] }, 1],
        ["negative final offset", -5, 1],
    ])("%s", (_name, offset, expected) => {
        expect(resolveWarmup(manifest(offset))).toEqual({
            bars: expected,
            complete: true,
            capped: false,
        });
    });

    it("clamps only the final offset, not a negative intermediate", () => {
        const negativeMax: WarmupExpr = { op: "max", args: [-5, -3] };
        expect(bars({ op: "add", args: [10, negativeMax] })).toBe(8);
    });

    it("counts an overflow as 0 and stops calling the answer complete", () => {
        const overflow: WarmupExpr = { op: "mul", by: 10, arg: Number.MAX_VALUE };
        expect(resolveWarmup(manifest({ op: "add", args: [overflow, 4] }))).toEqual({
            bars: 5,
            complete: false,
            capped: false,
        });
    });
});

describe("resolveWarmup input values", () => {
    it.each<[string, unknown, number]>([
        ["inside min/max", 30, 31],
        ["above max, used as given", 100, 101],
        ["below min, used as given", 2, 3],
        ["non-integer for an int", 7.5, 21],
        ["numeric string", "9", 21],
        ["NaN", Number.NaN, 21],
        ["Infinity", Number.POSITIVE_INFINITY, 21],
        ["null", null, 21],
        ["undefined", undefined, 21],
    ])("int override %s", (_name, len, expected) => {
        expect(resolveWarmup(manifest(LEN), { len })).toEqual({
            bars: expected,
            complete: true,
            capped: false,
        });
    });

    it("takes a fractional override for a float and falls back on a wrong type", () => {
        const offset: WarmupExpr = { op: "input", key: "mult" };
        expect(bars(offset, { mult: 7.5 })).toBe(9);
        expect(bars(offset, { mult: "7.5" })).toBe(4);
        expect(bars(offset, { mult: Number.POSITIVE_INFINITY })).toBe(4);
    });

    it("ignores overrides that are inherited or belong to another key", () => {
        expect(bars(LEN, Object.create({ len: 40 }))).toBe(21);
        expect(bars(LEN, { other: 40 })).toBe(21);
    });

    it.each(["missing", "toString", "price", "pick", "on"])(
        "input %s is not a length: contributes 0 and is incomplete",
        (key) => {
            const offset: WarmupExpr = { op: "add", args: [4, { op: "input", key }] };
            expect(resolveWarmup(manifest(offset), { [key]: 30 })).toEqual({
                bars: 5,
                complete: false,
                capped: false,
            });
        },
    );

    it.each([null, "20", undefined])("default %s is no number: incomplete", (defaultValue) => {
        const broken = stored({
            inputs: { len: { kind: "int", defaultValue } },
            maxLookback: 0,
            warmup: { offset: LEN, complete: true },
        });
        expect(resolveWarmup(broken)).toEqual({ bars: 1, complete: false, capped: false });
        expect(resolveWarmup(broken, { len: 9 })).toEqual({
            bars: 10,
            complete: true,
            capped: false,
        });
    });
});

describe("resolveWarmup bar count", () => {
    it("counts maxLookback like the offset and maxBarsBack as a total", () => {
        expect(resolveWarmup(manifest(19, { maxLookback: 100 }))?.bars).toBe(101);
        expect(resolveWarmup(manifest(19, { maxBarsBack: 300 }))?.bars).toBe(300);
        expect(resolveWarmup(manifest(19, { maxLookback: 5, maxBarsBack: 10 }))?.bars).toBe(20);
    });

    it("caps at MAX_WARMUP_BARS and says so only above it", () => {
        expect(MAX_WARMUP_BARS).toBe(5_000);
        expect(resolveWarmup(manifest(4_999))).toEqual({
            bars: 5_000,
            complete: true,
            capped: false,
        });
        expect(resolveWarmup(manifest(5_000))).toEqual({
            bars: 5_000,
            complete: true,
            capped: true,
        });
    });

    it("distinguishes absent, incomplete and zero", () => {
        const absent: Manifest = { inputs: {}, maxLookback: 50, maxBarsBack: 300 };
        expect(resolveWarmup(absent)).toBeNull();
        expect(
            resolveWarmup({ ...absent, maxBarsBack: 0, warmup: { offset: 0, complete: false } }),
        ).toEqual({ bars: 51, complete: false, capped: false });
        expect(resolveWarmup(manifest(0))).toEqual({ bars: 1, complete: true, capped: false });
    });
});

describe("resolveWarmup with untrusted manifests", () => {
    it.each<[string, unknown]>([
        ["null", null],
        ["a number", 19],
        ["an array", []],
        ["no complete", { offset: 19 }],
        ["a non-boolean complete", { offset: 19, complete: "yes" }],
        ["no offset", { complete: true }],
        ["a string offset", { offset: "19", complete: true }],
        ["a null offset", { offset: null, complete: true }],
        ["an unknown op", { offset: { op: "sub", args: [1, 2] }, complete: true }],
        ["an input without a key", { offset: { op: "input" }, complete: true }],
        ["add without args", { offset: { op: "add" }, complete: true }],
        ["max with an object as args", { offset: { op: "max", args: {} }, complete: true }],
        ["a malformed argument", { offset: { op: "max", args: [1, "2"] }, complete: true }],
        ["a negative mul.by", { offset: { op: "mul", by: -1, arg: 3 }, complete: true }],
        ["a string mul.by", { offset: { op: "mul", by: "2", arg: 3 }, complete: true }],
        ["mul without arg", { offset: { op: "mul", by: 2 }, complete: true }],
    ])("answers null for %s", (_name, warmup) => {
        expect(resolveWarmup(stored({ inputs: {}, maxLookback: 0, warmup }))).toBeNull();
    });

    it("answers null for numbers JSON cannot hold", () => {
        expect(resolveWarmup(manifest(Number.NaN))).toBeNull();
        expect(resolveWarmup(manifest({ op: "mul", by: Number.NaN, arg: 1 }))).toBeNull();
    });

    it("accepts 64 levels of nesting and rejects 65", () => {
        expect(bars(nested(64))).toBe(8);
        expect(resolveWarmup(manifest(nested(65)))).toBeNull();
        expect(resolveWarmup(manifest(nested(10_000)))).toBeNull();
    });

    it("folds argument lists too long to spread", () => {
        const args: ReadonlyArray<WarmupExpr> = new Array<number>(300_000).fill(3);
        expect(bars({ op: "max", args })).toBe(4);
    });

    it("tolerates a stored manifest that is null or lacks the other fields", () => {
        expect(resolveWarmup(stored(null))).toBeNull();
        expect(resolveWarmup(stored({ warmup: { offset: LEN, complete: true } }))).toEqual({
            bars: 1,
            complete: false,
            capped: false,
        });
        expect(
            resolveWarmup(
                stored({
                    inputs: null,
                    maxLookback: "9",
                    maxBarsBack: null,
                    warmup: { offset: 2, complete: true },
                }),
            )?.bars,
        ).toBe(3);
    });
});

describe("resolveWarmup accepts a full ScriptManifest", () => {
    it("reads only the fields it needs", () => {
        const full: ScriptManifest = {
            apiVersion: 1,
            kind: "indicator",
            name: "demo",
            inputs: INPUTS,
            capabilities: ["indicators"],
            requestedIntervals: [],
            userPickableInterval: false,
            seriesCapacities: { dynamicFallback: 5_000 },
            maxLookback: 0,
            warmup: { offset: LEN, complete: true },
        };
        // The dynamic fallback is a buffer size, so it does not raise the need.
        expect(resolveWarmup(full, { len: 200 })?.bars).toBe(201);
    });
});

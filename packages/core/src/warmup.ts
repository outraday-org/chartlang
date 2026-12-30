// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { ScriptManifest } from "./types.js";

/**
 * Upper limit of the `bars` that `resolveWarmup` answers. A script that needs more
 * resolves to exactly this many, with `capped: true`.
 *
 * @since 1.20
 * @stable
 * @example
 *     import { MAX_WARMUP_BARS } from "@invinite-org/chartlang-core";
 *     const longest: number = MAX_WARMUP_BARS; // 5000
 *     void longest;
 */
export const MAX_WARMUP_BARS = 5_000;

/** Deepest allowed node of a `WarmupExpr`, the root being 0. */
const MAX_EXPR_DEPTH = 64;

/**
 * The history a script needs for one set of inputs, as answered by
 * `resolveWarmup`.
 *
 * @since 1.20
 * @stable
 * @example
 *     const r: ResolvedWarmup = { bars: 20, complete: true, capped: false };
 *     void r;
 */
export type ResolvedWarmup = Readonly<{
    /** Total bars needed, the current one included: an integer in `[1, MAX_WARMUP_BARS]`. */
    bars: number;
    /** `false`: `bars` is only a lower bound. */
    complete: boolean;
    /** The uncapped need exceeded {@link MAX_WARMUP_BARS}. */
    capped: boolean;
}>;

type Evaluated = Readonly<{ value: number; complete: boolean }>;

// A plain literal on purpose: a top-level `Object.freeze(...)` call cannot be
// tree-shaken and would end up in every compiled script and the dispatcher.
const UNKNOWN: Evaluated = { value: 0, complete: false };

/**
 * Turn a manifest's `warmup` declaration into a bar count for the inputs in
 * use. Hosts size the history they load before the first bar they care about
 * from `bars`.
 *
 * Three answers are distinct: `null` (the manifest declares nothing usable, so
 * the need is unknown), `complete: false` (`bars` is a lower bound), and
 * `complete: true` (`bars` is enough; `1` means no history at all).
 *
 * Input values resolve as in the runtime: an override of the right type is used
 * as given, even outside the descriptor's `min` / `max`; anything else falls
 * back to `defaultValue`. The runtime also ignores overrides for input kinds
 * the adapter does not list in `Capabilities.inputs`; this function cannot see
 * capabilities, so leave such overrides out of `inputs`.
 *
 * Manifests may come from storage: a malformed `warmup` answers `null`, never
 * an exception. Pure.
 *
 * @since 1.20
 * @stable
 * @example
 *     import { input, resolveWarmup } from "@invinite-org/chartlang-core";
 *     const manifest = {
 *         inputs: { length: input.int(20) },
 *         maxLookback: 0,
 *         warmup: { offset: { op: "input", key: "length" }, complete: true },
 *     } as const;
 *     const need = resolveWarmup(manifest, { length: 252 });
 *     void need; // { bars: 253, complete: true, capped: false }
 */
export function resolveWarmup(
    manifest: Pick<ScriptManifest, "warmup" | "maxLookback" | "maxBarsBack" | "inputs">,
    inputs?: Readonly<Record<string, unknown>>,
): ResolvedWarmup | null {
    const warmup = ownValue(manifest, "warmup");
    if (!isRecord(warmup) || typeof warmup.complete !== "boolean") return null;
    const offset = evaluate(warmup.offset, manifest.inputs, inputs, 0);
    if (offset === null) return null;

    // `maxLookback` counts bars before the current one, like `offset`;
    // `maxBarsBack` is already a total.
    const before = Math.max(offset.value, finiteOrZero(manifest.maxLookback), 0);
    const bars = Math.ceil(Math.max(before + 1, finiteOrZero(manifest.maxBarsBack)));
    return {
        bars: Math.min(bars, MAX_WARMUP_BARS),
        complete: warmup.complete && offset.complete,
        capped: bars > MAX_WARMUP_BARS,
    };
}

/** `null` marks a malformed expression. */
function evaluate(
    expr: unknown,
    descriptors: unknown,
    overrides: unknown,
    depth: number,
): Evaluated | null {
    if (depth > MAX_EXPR_DEPTH) return null;
    if (typeof expr === "number") {
        return Number.isFinite(expr) ? { value: expr, complete: true } : null;
    }
    if (!isRecord(expr)) return null;
    switch (expr.op) {
        case "input":
            return typeof expr.key === "string"
                ? inputValue(expr.key, descriptors, overrides)
                : null;
        case "mul": {
            const { by } = expr;
            if (typeof by !== "number" || !Number.isFinite(by) || by < 0) return null;
            const arg = evaluate(expr.arg, descriptors, overrides, depth + 1);
            return arg === null ? null : finite(arg.value * by, arg.complete);
        }
        case "add":
        case "max": {
            if (!Array.isArray(expr.args)) return null;
            // Folded in a loop: spreading a huge stored array into `Math.max`
            // would throw a RangeError.
            let value: number | null = null;
            let complete = true;
            for (const item of expr.args) {
                const arg = evaluate(item, descriptors, overrides, depth + 1);
                if (arg === null) return null;
                complete = complete && arg.complete;
                if (value === null) value = arg.value;
                else value = expr.op === "add" ? value + arg.value : Math.max(value, arg.value);
            }
            return finite(value ?? 0, complete);
        }
        default:
            return null;
    }
}

/**
 * The value `inputs.<key>` has in the running script. Mirrors the `int` /
 * `float` arms of `packages/runtime/src/inputs/resolveInputs.ts`; no other kind
 * is a length.
 */
function inputValue(key: string, descriptors: unknown, overrides: unknown): Evaluated {
    const descriptor = ownValue(descriptors, key);
    if (!isRecord(descriptor)) return UNKNOWN;
    const { kind, defaultValue } = descriptor;
    if (kind !== "int" && kind !== "float") return UNKNOWN;
    const override = ownValue(overrides, key);
    const accepted = kind === "int" ? Number.isInteger(override) : Number.isFinite(override);
    const value = accepted ? override : defaultValue;
    return typeof value === "number" ? finite(value, true) : UNKNOWN;
}

/** An overflow counts as 0, which is then no longer an exact answer. */
function finite(value: number, complete: boolean): Evaluated {
    return Number.isFinite(value) ? { value, complete } : UNKNOWN;
}

function finiteOrZero(value: unknown): number {
    return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function ownValue(record: unknown, key: string): unknown {
    return isRecord(record) && Object.hasOwn(record, key) ? record[key] : undefined;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
    return typeof value === "object" && value !== null;
}

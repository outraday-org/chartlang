// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import {
    SUPPORT_RESISTANCE_LIMITS as LIMITS,
    SUPPORT_RESISTANCE_DEFAULT_TOLERANCE_PERCENT,
    SUPPORT_RESISTANCE_DEFAULTS,
} from "@invinite-org/chartlang-core";
import type {
    NormalizedSupportResistanceOptions,
    SupportResistanceOptions,
} from "@invinite-org/chartlang-core";

/** Closed refusal vocabulary for invalid options or malformed/incompatible snapshots.
 * @since 1.16
 * @example
 * ```ts
 * const code: SupportResistanceErrorCode = "snapshot-malformed";
 * ```
 */
export type SupportResistanceErrorCode =
    | "invalid-options"
    | "snapshot-malformed"
    | "snapshot-oversized"
    | "snapshot-version"
    | "snapshot-options";
/** Named option/snapshot refusal from the context-free engine.
 * @since 1.16
 * @example
 * ```ts
 * const refusal = new SupportResistanceError("snapshot-malformed");
 * ```
 */
export class SupportResistanceError extends Error {
    constructor(readonly code: SupportResistanceErrorCode) {
        super(code);
        this.name = "SupportResistanceError";
    }
}
export { SUPPORT_RESISTANCE_DEFAULTS } from "@invinite-org/chartlang-core";
/** Plain own-data record check used before reading untrusted option or snapshot bags.
 * @since 1.16
 * @internal
 * @example
 * ```ts
 * const plain = isPlainRecord({ lookback: 252 }); // true
 * ```
 */
export function isPlainRecord(value: unknown): value is Record<string, unknown> {
    return (
        typeof value === "object" &&
        value !== null &&
        !Array.isArray(value) &&
        Object.getPrototypeOf(value) === Object.prototype
    );
}
const SETTING_KEYS = [
    "lookback",
    "leftBars",
    "rightBars",
    "atrLength",
    "minTouches",
    "touchSpacing",
    "minSpan",
    "maxZones",
    "correctionBars",
    "minWidthAtr",
    "breakBufferAtr",
] as const satisfies readonly (keyof NormalizedSupportResistanceOptions)[];
/** Compare two normalized option sets field by field, including the active mode tolerance.
 * @since 1.16
 * @internal
 * @example
 * ```ts
 * const defaults = normalizeSupportResistanceOptions();
 * const same = sameSupportResistanceOptions(defaults, normalizeSupportResistanceOptions({})); // true
 * ```
 */
export function sameSupportResistanceOptions(
    first: NormalizedSupportResistanceOptions,
    second: NormalizedSupportResistanceOptions,
): boolean {
    if (SETTING_KEYS.some((key) => first[key] !== second[key])) return false;
    if (first.mode === "atr")
        return second.mode === "atr" && first.toleranceAtr === second.toleranceAtr;
    return second.mode === "percent" && first.tolerancePercent === second.tolerancePercent;
}
function numberIn(value: unknown, min: number, max: number, integer: boolean): value is number {
    return (
        typeof value === "number" &&
        Number.isFinite(value) &&
        value >= min &&
        value <= max &&
        (!integer || Number.isInteger(value))
    );
}
/** One validator for creation, batch and restore. Reject foreign mode fields.
 * @since 1.16
 * @example
 * ```ts
 * const options = normalizeSupportResistanceOptions({ mode: "percent", tolerancePercent: 0.5 });
 * ```
 */
export function normalizeSupportResistanceOptions(
    input?: SupportResistanceOptions,
): NormalizedSupportResistanceOptions {
    return readOptions(input === undefined ? {} : input);
}
/** Validate unknown formation settings and refuse incompatible mode fields.
 * @since 1.16
 * @internal
 * @example
 * ```ts
 * const options = readOptions({ mode: "atr", toleranceAtr: 1 });
 * ```
 */
export function readOptions(input: unknown): NormalizedSupportResistanceOptions {
    if (!isPlainRecord(input)) throw new SupportResistanceError("invalid-options");
    const bag = input;
    const defaults = SUPPORT_RESISTANCE_DEFAULTS;
    const integer = (key: keyof typeof defaults, bounds: readonly [number, number]): number => {
        const value = bag[key] === undefined ? defaults[key] : bag[key];
        if (!numberIn(value, bounds[0], bounds[1], true))
            throw new SupportResistanceError("invalid-options");
        return value;
    };
    const scalar = (key: string, fallback: number, min: number, max: number): number => {
        const value = bag[key] === undefined ? fallback : bag[key];
        if (!numberIn(value, min, max, false)) throw new SupportResistanceError("invalid-options");
        return value;
    };
    const common = {
        lookback: integer("lookback", LIMITS.lookback),
        leftBars: integer("leftBars", LIMITS.pivot),
        rightBars: integer("rightBars", LIMITS.pivot),
        atrLength: integer("atrLength", LIMITS.atrLength),
        minTouches: integer("minTouches", LIMITS.minTouches),
        touchSpacing: integer("touchSpacing", LIMITS.touchSpacing),
        minSpan: integer("minSpan", LIMITS.minSpan),
        maxZones: integer("maxZones", LIMITS.maxZones),
        correctionBars: integer("correctionBars", LIMITS.correctionBars),
        minWidthAtr: scalar("minWidthAtr", defaults.minWidthAtr, ...LIMITS.minWidthAtr),
        breakBufferAtr: scalar("breakBufferAtr", defaults.breakBufferAtr, ...LIMITS.breakBufferAtr),
    };
    if (
        common.leftBars + common.rightBars + 1 > common.lookback ||
        common.atrLength > common.lookback ||
        common.minSpan + common.rightBars >= common.lookback ||
        (common.minTouches - 1) * common.touchSpacing + common.rightBars >= common.lookback
    )
        throw new SupportResistanceError("invalid-options");
    const mode = bag.mode === undefined ? "atr" : bag.mode;
    const allowed = new Set([
        ...Object.keys(common),
        "mode",
        mode === "atr" ? "toleranceAtr" : "tolerancePercent",
    ]);
    if (Object.keys(bag).some((key) => !allowed.has(key)))
        throw new SupportResistanceError("invalid-options");
    if (mode === "atr")
        return Object.freeze({
            ...common,
            mode,
            toleranceAtr: scalar("toleranceAtr", defaults.toleranceAtr, ...LIMITS.toleranceAtr),
        });
    if (mode === "percent")
        return Object.freeze({
            ...common,
            mode,
            tolerancePercent: scalar(
                "tolerancePercent",
                SUPPORT_RESISTANCE_DEFAULT_TOLERANCE_PERCENT,
                ...LIMITS.tolerancePercent,
            ),
        });
    throw new SupportResistanceError("invalid-options");
}

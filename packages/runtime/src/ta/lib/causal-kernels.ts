// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

/** Context-free pivot kernel. Age zero is newest, strict left/non-strict right.
 * @since 1.16
 * @formula Context-free strict-left/non-strict-right confirmed pivot kernel; age zero is newest.
 * @stable
 * @internal
 * @example
 * ```ts
 * const window = [2, 4, 2];
 * const high = confirmedPivot((age) => window[age], 1, 1, "high");
 * ```
 */
export function confirmedPivot(
    at: (age: number) => number,
    left: number,
    right: number,
    side: "high" | "low",
): number {
    const center = at(right);
    if (!Number.isFinite(center)) return Number.NaN;
    for (let age = 0; age <= left + right; age += 1) {
        if (age === right) continue;
        const value = at(age);
        if (!Number.isFinite(value)) return Number.NaN;
        const strict = age > right;
        if (
            side === "high"
                ? strict
                    ? value >= center
                    : value > center
                : strict
                  ? value <= center
                  : value < center
        )
            return Number.NaN;
    }
    return center;
}

/** First bar has no previous close; its TR is high-low.
 * @since 1.16
 * @formula Scalar true range; without a previous close the first range is high minus low.
 * @stable
 * @internal
 * @example
 * ```ts
 * const range = scalarTrueRange(101, 99, 100); // 2
 * ```
 */
export function scalarTrueRange(high: number, low: number, previous: number): number {
    return Number.isFinite(previous)
        ? Math.max(high - low, Math.abs(high - previous), Math.abs(low - previous))
        : high - low;
}

/** Shared SMA seed including the current sample, for ATR's length-th close.
 * @since 1.16
 * @formula Include the current sample in the initial arithmetic mean for Wilder smoothing.
 * @stable
 * @internal
 * @example
 * ```ts
 * const seed = wilderSeed(20, 10, 3); // 10
 * ```
 */
export function wilderSeed(sumBefore: number, sample: number, length: number): number {
    return (sumBefore + sample) / length;
}

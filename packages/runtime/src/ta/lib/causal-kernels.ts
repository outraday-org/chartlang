// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

/** Context-free pivot kernel. Age zero is newest, strict left/non-strict right. */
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

/** First bar has no previous close; its TR is high-low. */
export function scalarTrueRange(high: number, low: number, previous: number): number {
    return Number.isFinite(previous)
        ? Math.max(high - low, Math.abs(high - previous), Math.abs(low - previous))
        : high - low;
}

/** Shared SMA seed including the current sample, for ATR's length-th close. */
export function wilderSeed(sumBefore: number, sample: number, length: number): number {
    return (sumBefore + sample) / length;
}

// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// Ported from ../invinite/src/components/trading-chart/indicators/lib/volume-profile/bucketize-volume.ts
//   @ 3234c8c0c3f9880d9d1e3a3ee63ebd55ddd535f4.
// Translated, not transcribed — ReadonlyArray<number> inputs, JSDoc, runtime.
// See packages/runtime/src/ta/CLAUDE.md for the port convention.

import type {
    BucketizedVolume,
    VolumeProfileBar,
    VolumeProfileBucket,
    VolumeProfileRow,
    VolumeSplit,
} from "./types.js";

/**
 * Distribute each bar's volume across overlapping price buckets and
 * return the Phase 5 `horizontal-histogram` bucket shape.
 *
 * @formula PLAN §9.2 — share = volume * overlap([bar.low, bar.high], bucket) / max(high - low, eps).
 * @since 0.5
 * @internal
 * @stable
 * @example
 *     // const buckets = bucketizeVolume(bars, new Float64Array([100, 101]), "total");
 */
export function bucketizeVolume(
    bars: ReadonlyArray<VolumeProfileBar>,
    bucketEdges: ArrayLike<number>,
    volumeSplit: VolumeSplit,
): ReadonlyArray<VolumeProfileBucket> {
    return bucketizeVolumeDetailed(bars, bucketEdges, volumeSplit).buckets;
}

/**
 * Detailed bucketization retaining row bounds, directional volume,
 * total volume, and POC index for value-area/profile computation.
 *
 * @formula PLAN §9.2 — same overlap weighting as {@link bucketizeVolume}.
 * @since 0.5
 * @internal
 * @stable
 * @example
 *     // const detailed = bucketizeVolumeDetailed(bars, edges, "upDown");
 */
export function bucketizeVolumeDetailed(
    bars: ReadonlyArray<VolumeProfileBar>,
    bucketEdges: ArrayLike<number>,
    volumeSplit: VolumeSplit,
): BucketizedVolume {
    const bucketCount = bucketEdges.length - 1;
    if (bucketCount <= 0) return { buckets: [], pocIdx: -1, rows: [], totalVolume: 0 };

    const upPerBucket = new Float64Array(bucketCount);
    const downPerBucket = new Float64Array(bucketCount);

    for (const { open, high, low, close, volume } of bars) {
        addBarVolume(open, high, low, close, volume, bucketEdges, upPerBucket, downPerBucket);
    }
    return summariseBuckets(bucketEdges, upPerBucket, downPerBucket, volumeSplit);
}

/**
 * Add one bar's volume to the buckets its high-low range overlaps, in
 * proportion to the overlap. Bars without a positive volume, with a price that
 * is not finite, or with an empty or inverted range add nothing: a NaN share
 * would silently corrupt the profile.
 *
 * This is the inner loop of a profile over thousands of bars and QuickJS
 * interprets it. Hence plain numbers instead of a bar object, comparisons
 * instead of `Number.isFinite`, and a computed first bucket.
 *
 * @formula  bucket += volume * overlap(bucket, bar) / (high - low)
 * @since 1.20
 * @internal
 * @stable
 * @example
 *     // addBarVolume(open, high, low, close, volume, edges, upPerBucket, downPerBucket);
 */
export function addBarVolume(
    open: number,
    high: number,
    low: number,
    close: number,
    volume: number,
    bucketEdges: ArrayLike<number>,
    upPerBucket: Float64Array,
    downPerBucket: Float64Array,
): void {
    if (!(volume > 0 && volume < Number.POSITIVE_INFINITY)) return;
    const span = high - low;
    if (!(span > 0 && span < Number.POSITIVE_INFINITY)) return;
    const body = close - open;
    // `x - x` is 0 for a finite `x` and NaN for every other.
    if (body - body !== 0) return;

    const target = body >= 0 ? upPerBucket : downPerBucket;
    const bucketCount = target.length;
    const first = bucketEdges[0];
    const guess = Math.floor(((low - first) / (bucketEdges[bucketCount] - first)) * bucketCount);
    // The guess assumes equal buckets and may be off by rounding; the two loops
    // settle it on the first bucket that ends above `low` for any edges.
    let b = guess > 0 ? Math.min(guess, bucketCount - 1) : 0;
    while (b > 0 && bucketEdges[b] > low) b -= 1;
    while (b < bucketCount && bucketEdges[b + 1] <= low) b += 1;

    for (; b < bucketCount; b += 1) {
        const edgeLow = bucketEdges[b];
        if (edgeLow >= high) return;
        const edgeHigh = bucketEdges[b + 1];
        const overlap = (edgeHigh < high ? edgeHigh : high) - (edgeLow > low ? edgeLow : low);
        if (overlap > 0) target[b] += (volume * overlap) / span;
    }
}

/**
 * Turn per-bucket up / down volume into rows, buckets and the point of control.
 *
 * @formula  poc = argmax(volume), the lowest bucket on a tie
 * @since 1.20
 * @internal
 * @stable
 * @example
 *     // const { buckets, pocIdx } = summariseBuckets(edges, up, down, "upDown");
 */
export function summariseBuckets(
    bucketEdges: ArrayLike<number>,
    upPerBucket: Float64Array,
    downPerBucket: Float64Array,
    volumeSplit: VolumeSplit,
): BucketizedVolume {
    const bucketCount = upPerBucket.length;
    const rows = new Array<VolumeProfileRow>(bucketCount);
    const buckets = new Array<VolumeProfileBucket>(bucketCount);
    let totalVolume = 0;
    let pocIdx = -1;
    let pocVolume = -1;

    for (let b = 0; b < bucketCount; b += 1) {
        const rawUp = upPerBucket[b];
        const rawDown = downPerBucket[b];
        const split = splitVolume(rawUp, rawDown, volumeSplit);
        const low = bucketEdges[b];
        const high = bucketEdges[b + 1];
        const mid = (low + high) / 2;

        rows[b] = {
            downVolume: split.downVolume,
            high,
            low,
            mid,
            upVolume: split.upVolume,
            volume: split.volume,
        };
        buckets[b] = { price: mid, volume: split.volume };
        totalVolume += split.volume;
        if (split.volume > pocVolume) {
            pocVolume = split.volume;
            pocIdx = b;
        }
    }

    return { buckets, pocIdx, rows, totalVolume };
}

function splitVolume(
    rawUp: number,
    rawDown: number,
    volumeSplit: VolumeSplit,
): { upVolume: number; downVolume: number; volume: number } {
    switch (volumeSplit) {
        case "total": {
            const volume = rawUp + rawDown;
            return { downVolume: 0, upVolume: volume, volume };
        }
        case "delta": {
            const upVolume = Math.max(0, rawUp - rawDown);
            const downVolume = Math.max(0, rawDown - rawUp);
            return { downVolume, upVolume, volume: upVolume + downVolume };
        }
        case "upDown":
            return { downVolume: rawDown, upVolume: rawUp, volume: rawUp + rawDown };
    }
}

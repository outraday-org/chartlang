// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { OhlcvBuffers } from "../../../streamState.js";
import { buildBucketEdges } from "./bucketEdges.js";
import { addBarVolume, summariseBuckets } from "./bucketizeVolume.js";
import {
    type VolumeProfileCore,
    type VolumeProfileSnapshot,
    emptyVolumeProfileSnapshot,
    resolveVolumeProfileSnapshot,
    singlePriceSnapshot,
} from "./scaffold.js";
import { VOLUME_PROFILE_MAX_BUCKETS } from "./tooHeavy.js";
import { DEFAULT_TICK_SIZE, type VolumeProfileBar, type VolumeProfileConfig } from "./types.js";
import { computeValueArea } from "./valueArea.js";

/**
 * The volume of every bar of a window but the last one, per bucket. Lets the
 * next bar add itself instead of walking the whole window again, which is what
 * keeps a profile over thousands of bars affordable inside QuickJS.
 *
 * `priceMin` / `priceMax` span the last bar too, because the bucket edges do;
 * `baseMin` / `baseMax` leave it out, so a tick can still narrow the range.
 *
 * @formula N/A — internal volume-profile bookkeeping.
 * @since 1.20
 * @internal
 * @stable
 * @example
 *     // core.tally = { from, rowSize, count: 389, lastTime, headTime, ... };
 */
export type ProfileTally = {
    readonly from: number;
    readonly rowSize: number;
    readonly priceMin: number;
    readonly priceMax: number;
    readonly edges: Float64Array;
    readonly up: Float64Array;
    readonly down: Float64Array;
    baseMin: number;
    baseMax: number;
    /** Last finite close and all volume: the result when no bar fills a bucket. */
    baseClose: number;
    baseVolume: number;
    /** Bars in `up` / `down`, and the time of the newest of them. */
    count: number;
    lastTime: number;
    /** Time of the bar that was the stream head when the tally was last used. */
    headTime: number;
};

function barAt(ohlcv: OhlcvBuffers, lookback: number): VolumeProfileBar {
    return {
        close: ohlcv.close.at(lookback),
        high: ohlcv.high.at(lookback),
        low: ohlcv.low.at(lookback),
        open: ohlcv.open.at(lookback),
        time: ohlcv.time.at(lookback),
        volume: ohlcv.volume.at(lookback),
    };
}

/**
 * The buffered bars from the first one that is not `before` the window up to
 * the time `to`, oldest first. Bar times ascend, so the walk stops at the start
 * of the window instead of crossing the whole buffer.
 *
 * @formula N/A — internal volume-profile slot scaffolding.
 * @since 1.20
 * @internal
 * @stable
 * @example
 *     // const bars = collectProfileBars(ctx.stream.ohlcv, (time) => time < from, to);
 */
export function collectProfileBars(
    ohlcv: OhlcvBuffers,
    before: (time: number) => boolean,
    to: number,
): ReadonlyArray<VolumeProfileBar> {
    const bars: VolumeProfileBar[] = [];
    for (let lookback = 0; lookback < ohlcv.close.length; lookback += 1) {
        const time = ohlcv.time.at(lookback);
        if (before(time)) break;
        if (time <= to) bars.push(barAt(ohlcv, lookback));
    }
    return bars.reverse();
}

/** Bars from the head back to the start of the window. Bar times ascend. */
function windowLength(ohlcv: OhlcvBuffers, before: (time: number) => boolean): number {
    let inside = 0;
    let outside = ohlcv.time.length;
    while (inside < outside) {
        const lookback = (inside + outside) >>> 1;
        if (before(ohlcv.time.at(lookback))) outside = lookback;
        else inside = lookback + 1;
    }
    return inside;
}

/** Add one bar to the base of `tally`. */
function addToBase(
    tally: ProfileTally,
    open: number,
    high: number,
    low: number,
    close: number,
    volume: number,
): void {
    const span = high - low;
    // `x - x` is 0 for a finite `x` and NaN for every other.
    if (span - span === 0) {
        if (low < tally.baseMin) tally.baseMin = low;
        if (high > tally.baseMax) tally.baseMax = high;
    }
    if (close - close === 0) {
        tally.baseClose = close;
        if (volume > 0 && volume < Number.POSITIVE_INFINITY) tally.baseVolume += volume;
    }
    addBarVolume(open, high, low, close, volume, tally.edges, tally.up, tally.down);
}

/** Bring `tally` up to the bar before the head, or answer `false` when it cannot follow. */
function advanceTally(tally: ProfileTally, ohlcv: OhlcvBuffers, isTick: boolean): boolean {
    if (isTick) return tally.headTime === ohlcv.time.at(0);
    // The previous head joins the base. With the new head the window must still
    // fit the buffer, or its oldest bar has been dropped.
    if (tally.headTime !== ohlcv.time.at(1)) return false;
    if (tally.count > 0 && tally.lastTime !== ohlcv.time.at(2)) return false;
    if (tally.count + 2 > ohlcv.close.capacity) return false;
    addToBase(
        tally,
        ohlcv.open.at(1),
        ohlcv.high.at(1),
        ohlcv.low.at(1),
        ohlcv.close.at(1),
        ohlcv.volume.at(1),
    );
    tally.count += 1;
    tally.lastTime = tally.headTime;
    tally.headTime = ohlcv.time.at(0);
    return true;
}

/** Whether the edges of `tally` are those of its base plus the head. */
function edgesHold(tally: ProfileTally, ohlcv: OhlcvBuffers): boolean {
    const range = rangeWithHead(tally.baseMin, tally.baseMax, ohlcv.high.at(0), ohlcv.low.at(0));
    return range.priceMin === tally.priceMin && range.priceMax === tally.priceMax;
}

function rangeWithHead(
    baseMin: number,
    baseMax: number,
    high: number,
    low: number,
): Readonly<{ priceMin: number; priceMax: number }> {
    if (!Number.isFinite(low) || !Number.isFinite(high)) {
        return { priceMin: baseMin, priceMax: baseMax };
    }
    return { priceMin: Math.min(baseMin, low), priceMax: Math.max(baseMax, high) };
}

/** Tally the newest `length` bars from scratch. */
function buildTally(
    ohlcv: OhlcvBuffers,
    length: number,
    from: number,
    rowSize: number,
): ProfileTally | null {
    // Also true for a NaN row count, e.g. one computed from a cold indicator.
    if (!(rowSize <= VOLUME_PROFILE_MAX_BUCKETS)) return null;
    const highs = ohlcv.high.latest(length);
    const lows = ohlcv.low.latest(length);
    const count = length - 1;
    let baseMin = Number.POSITIVE_INFINITY;
    let baseMax = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < count; i += 1) {
        const high = highs[i];
        const low = lows[i];
        const span = high - low;
        if (span - span !== 0) continue;
        if (low < baseMin) baseMin = low;
        if (high > baseMax) baseMax = high;
    }
    const { priceMin, priceMax } = rangeWithHead(baseMin, baseMax, highs[count], lows[count]);
    // The full pass owns this special result, like the one for too many rows.
    if (priceMax <= priceMin) return null;
    const edges = buildBucketEdges(priceMin, priceMax, "numberOfRows", rowSize, DEFAULT_TICK_SIZE);
    const tally: ProfileTally = {
        from,
        rowSize,
        priceMin,
        priceMax,
        edges,
        up: new Float64Array(edges.length - 1),
        down: new Float64Array(edges.length - 1),
        baseMin,
        baseMax,
        baseClose: Number.NaN,
        baseVolume: 0,
        count,
        lastTime: ohlcv.time.at(1),
        headTime: ohlcv.time.at(0),
    };
    const opens = ohlcv.open.latest(length);
    const closes = ohlcv.close.latest(length);
    const volumes = ohlcv.volume.latest(length);
    for (let i = 0; i < count; i += 1) {
        addToBase(tally, opens[i], highs[i], lows[i], closes[i], volumes[i]);
    }
    return tally;
}

/** The profile of the base plus the head. */
function profileOf(
    tally: ProfileTally,
    ohlcv: OhlcvBuffers,
    valueAreaPct: number,
    bucketColor: string | undefined,
): VolumeProfileSnapshot {
    const close = ohlcv.close.at(0);
    const volume = ohlcv.volume.at(0);
    const up = tally.up.slice();
    const down = tally.down.slice();
    addBarVolume(
        ohlcv.open.at(0),
        ohlcv.high.at(0),
        ohlcv.low.at(0),
        close,
        volume,
        tally.edges,
        up,
        down,
    );
    const { buckets, pocIdx, rows, totalVolume } = summariseBuckets(
        tally.edges,
        up,
        down,
        "upDown",
    );
    if (totalVolume <= 0) {
        const hasClose = Number.isFinite(close);
        const added = hasClose && Number.isFinite(volume) && volume > 0 ? volume : 0;
        return (
            singlePriceSnapshot(
                hasClose ? close : tally.baseClose,
                tally.baseVolume + added,
                bucketColor,
            ) ?? emptyVolumeProfileSnapshot()
        );
    }
    const { poc, valHigh, valLow } = computeValueArea(rows, valueAreaPct, pocIdx);
    return {
        buckets:
            bucketColor === undefined
                ? buckets
                : buckets.map((bucket) => ({ ...bucket, color: bucketColor })),
        poc,
        valHigh,
        valLow,
    };
}

/**
 * The profile of a window that runs from a fixed start to the current bar,
 * which the caller has checked to be inside it. Equal, bit for bit, to
 * bucketizing the window from scratch, but a new bar inside the price range so
 * far costs one bar and not the whole window. Everything else (another start or
 * row count, a wider or narrower range, skipped calls, a full buffer) rebuilds.
 *
 * @formula N/A — incremental form of `resolveVolumeProfileSnapshot`.
 * @since 1.20
 * @internal
 * @stable
 * @example
 *     // const snapshot = resolveProfileWindow({
 *     //     core: slot, ohlcv, isTick, from, before: (time) => time < from,
 *     //     bucketColor: undefined, config: volumeProfileConfigFromOpts({}),
 *     // });
 */
export function resolveProfileWindow(args: {
    core: VolumeProfileCore;
    ohlcv: OhlcvBuffers;
    isTick: boolean;
    from: number;
    before: (time: number) => boolean;
    config: VolumeProfileConfig;
    bucketColor: string | undefined;
}): VolumeProfileSnapshot {
    const { core, ohlcv, isTick, from, before, config, bucketColor } = args;
    const current = core.tally;
    const follows =
        current !== null &&
        current.from === from &&
        current.rowSize === config.rowSize &&
        advanceTally(current, ohlcv, isTick) &&
        edgesHold(current, ohlcv);
    if (!follows) core.tally = buildTally(ohlcv, windowLength(ohlcv, before), from, config.rowSize);
    if (core.tally !== null) {
        return profileOf(core.tally, ohlcv, config.valueAreaPct, bucketColor);
    }
    const bars = collectProfileBars(ohlcv, before, ohlcv.time.at(0));
    return resolveVolumeProfileSnapshot({ bars, bucketColor, config });
}

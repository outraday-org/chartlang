// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type {
    Bar,
    BarViewport,
    Price,
    PriceSeries,
    Series,
    StreamSnapshot,
    VolumeSeries,
    WorldPoint,
} from "@invinite-org/chartlang-core";

import { resolveBarPoint } from "./barPoint.js";
import { finiteOrNull } from "./bufferSnapshot.js";
import { Float64RingBuffer } from "./ringBuffer.js";
import { makeSeriesView } from "./seriesView.js";

type DerivedBarValues = Readonly<{
    hl2: number;
    hlc3: number;
    ohlc4: number;
    hlcc4: number;
}>;

function deriveBarSources(rawBar: Bar): DerivedBarValues {
    return {
        hl2: (rawBar.high + rawBar.low) / 2,
        hlc3: (rawBar.high + rawBar.low + rawBar.close) / 3,
        ohlc4: (rawBar.open + rawBar.high + rawBar.low + rawBar.close) / 4,
        hlcc4: (rawBar.high + rawBar.low + rawBar.close + rawBar.close) / 4,
    };
}

/**
 * Runtime boundary for the host's optional absolute bar-close fact
 * (`Bar.closeTime`). The fact is accepted ONLY when it is finite AND strictly
 * after the bar it belongs to; anything else — absent, `NaN`, `Infinity`, at or
 * before the bar start — resolves to `undefined`, which makes
 * `time.timeClose` take its `t + interval` fallback.
 *
 * Ignoring is deliberate: a malformed host value must never be able to turn
 * `timeClose` into an arbitrary timestamp, and it must never throw inside the
 * feed path.
 *
 * `barTime` is passed separately because the tick path validates against the
 * LIVE bar start (`onBarTick` does not touch `time`), not against the tick
 * payload's own `time`.
 *
 * @since 1.13
 * @example
 *     // resolveHostCloseTime({ ...bar, closeTime: 5 }, 0); // 5
 *     // resolveHostCloseTime({ ...bar, closeTime: 0 }, 0); // undefined
 */
function resolveHostCloseTime(rawBar: Bar, barTime: number): number | undefined {
    const { closeTime } = rawBar;
    if (closeTime === undefined) return undefined;
    if (!Number.isFinite(closeTime)) return undefined;
    return closeTime > barTime ? closeTime : undefined;
}

/**
 * Runtime boundary for the host's optional per-bar VWAP (`Bar.vwap`).
 * Accepted ONLY when finite and strictly positive (`> 0`); absent, `null`,
 * `NaN`, non-finite, or `<= 0` legacy sentinels resolve to `undefined` so
 * `ta.vwap` / `ta.anchoredVwap` fall back to `hlc3`.
 */
function resolveHostVwap(rawBar: Bar): number | undefined {
    const { vwap } = rawBar;
    if (vwap === undefined || vwap === null) return undefined;
    if (!Number.isFinite(vwap) || vwap <= 0) return undefined;
    return vwap;
}

/**
 * The per-stream OHLCV ring-buffer set. Each field is a
 * `Float64RingBuffer` of identical capacity. Derived sources
 * (`hl2`, `hlc3`, `ohlc4`, `hlcc4`) are pre-computed by Task 6's
 * execution loop alongside the raw OHLCV fields so primitives can
 * read them as plain `Series<number>` without re-computing per
 * lookup.
 *
 * @since 0.1
 * @example
 *     // import { createStreamState } from "@invinite-org/chartlang-runtime";
 *     // const { ohlcv } = createStreamState({
 *     //     interval: "1D",
 *     //     capacity: 5,
 *     //     symbol: "AAPL",
 *     // });
 *     // ohlcv.close.capacity; // 5
 */
export type OhlcvBuffers = {
    readonly time: Float64RingBuffer;
    readonly open: Float64RingBuffer;
    readonly high: Float64RingBuffer;
    readonly low: Float64RingBuffer;
    readonly close: Float64RingBuffer;
    readonly volume: Float64RingBuffer;
    readonly vwap: Float64RingBuffer;
    readonly hl2: Float64RingBuffer;
    readonly hlc3: Float64RingBuffer;
    readonly ohlc4: Float64RingBuffer;
    readonly hlcc4: Float64RingBuffer;
};

/**
 * View of the current bar handed to `compute`. Identity stays stable across
 * the run. The OHLCV + derived price/volume fields are the stream's cached
 * number-coercible `Series` views (one identity per ring buffer) — they read
 * the live buffer head, so a script can both use `bar.close` as a scalar
 * (`bar.close * 2`) and index it (`bar.close[1]`) without the runtime copying
 * scalars per bar. `time` stays a mutable scalar (the timestamp axis the
 * emit/draw pipeline consumes as a raw number); `symbol` / `interval` are
 * constant strings for a given `StreamState`.
 *
 * Before the first bar the buffers are empty, so `bar.close[0]` / `+bar.close`
 * read `NaN` and `bar.close.length` is `0`.
 *
 * @since 0.1
 * @example
 *     // import { createStreamState } from "@invinite-org/chartlang-runtime";
 *     // const { bar } = createStreamState({
 *     //     interval: "1D",
 *     //     capacity: 5,
 *     //     symbol: "AAPL",
 *     // });
 *     // bar.symbol;       // "AAPL"
 *     // bar.interval;     // "1D"
 *     // +bar.close;       // NaN until the first bar
 *     // bar.close.length; // 0 until the first bar
 */
export type BarView = {
    time: number;
    open: PriceSeries;
    high: PriceSeries;
    low: PriceSeries;
    close: PriceSeries;
    volume: VolumeSeries;
    hl2: PriceSeries;
    hlc3: PriceSeries;
    ohlc4: PriceSeries;
    hlcc4: PriceSeries;
    /**
     * Optional host-supplied per-bar VWAP for the head bar, or `undefined` when
     * absent, `null`, non-finite, or `<= 0`.
     */
    vwap: number | undefined;
    symbol: string;
    interval: string;
    /**
     * The host's absolute close instant for the bar currently at the head, or
     * `undefined` when the host supplied none (or supplied a malformed one).
     * Written by every stream write path, cleared by a snapshot restore, and
     * deliberately NOT a ring buffer — it is a fact about the live bar, never a
     * series with lookback.
     * @since 1.13
     */
    closeTime: number | undefined;
    viewport: BarViewport;
    point(offset: number, price: Price): WorldPoint;
};

/**
 * The still-open bar at the head of a stream's rings. `time` is its start;
 * `closedTime` is the start of the last closed bar before it, `NaN` when it is
 * the stream's first bar (a one-slot ring cannot answer that any more).
 *
 * @since 1.22
 * @example
 *     const forming: FormingBar = { time: 120_000, closedTime: 60_000 };
 *     void forming;
 */
export type FormingBar = Readonly<{ time: number; closedTime: number }>;

/**
 * What a bar event does to the rings. `advance` appends a bar, otherwise the
 * head is replaced. `commit` closes the bar, otherwise it stays open.
 *
 * @since 1.22
 * @example
 *     const openingTick: BarStep = { advance: true, commit: false };
 *     void openingTick;
 */
export type BarStep = Readonly<{ advance: boolean; commit: boolean }>;

/**
 * Where a tick or close lands: it `opens` a new bar, `revises` the open one,
 * `supersedes` it (a newer bar, so the open one is finished first), or is
 * `stale` (its bar is closed, or older than the open one).
 *
 * @since 1.22
 * @example
 *     const placement: BarPlacement = "opens";
 *     void placement;
 */
export type BarPlacement = "opens" | "revises" | "supersedes" | "stale";

/**
 * Everything the runtime owns for a single interval stream — the OHLCV
 * ring buffers, the mutable `BarView`, cached `Series<number>` Proxies
 * for each source field (one identity per buffer for the lifetime of
 * the stream), and a `taSlots` map keyed by compiler-assigned slot id
 * that stateful primitives in Task 7 use as their hidden-state
 * scratchpad.
 *
 * Phase 1 ships single-stream scripts; secondary streams via
 * `request.security` arrive in Phase 5 and reuse this exact shape per
 * interval.
 *
 * @since 0.1
 * @example
 *     // import { createStreamState } from "@invinite-org/chartlang-runtime";
 *     // const stream = createStreamState({
 *     //     interval: "1D",
 *     //     capacity: 21,
 *     //     symbol: "AAPL",
 *     // });
 *     // stream.taSlots.size; // 0
 */
export type StreamState = {
    readonly interval: string;
    readonly ohlcv: OhlcvBuffers;
    readonly bar: BarView;
    readonly seriesViews: {
        readonly time: Series<number>;
        readonly open: Series<number>;
        readonly high: Series<number>;
        readonly low: Series<number>;
        readonly close: Series<number>;
        readonly volume: Series<number>;
        readonly hl2: Series<number>;
        readonly hlc3: Series<number>;
        readonly ohlc4: Series<number>;
        readonly hlcc4: Series<number>;
    };
    readonly taSlots: Map<string, unknown>;
    /** The open bar at the ring head, or `null` while every bar is closed. @since 1.22 */
    forming: FormingBar | null;
    serialiseSnapshot(): StreamSnapshot;
    restoreFromSnapshot(snapshot: StreamSnapshot): void;
};

const rawBufferKeys = ["time", "open", "high", "low", "close", "volume"] as const;

type RawBufferKey = (typeof rawBufferKeys)[number];

function rawBuffers(ohlcv: OhlcvBuffers): Readonly<Record<RawBufferKey, Float64RingBuffer>> {
    return {
        time: ohlcv.time,
        open: ohlcv.open,
        high: ohlcv.high,
        low: ohlcv.low,
        close: ohlcv.close,
        volume: ohlcv.volume,
    };
}

function valueAt(values: ReadonlyArray<number | null>, index: number): number {
    const value = values[index];
    return value === null || value === undefined ? Number.NaN : value;
}

function recomputeDerivedBuffers(ohlcv: OhlcvBuffers, snapshot: StreamSnapshot): void {
    const { headIndex, filled, buffers } = snapshot;
    const capacity = ohlcv.hl2.capacity;
    const derived = {
        hl2: new Array<number | null>(capacity),
        hlc3: new Array<number | null>(capacity),
        ohlc4: new Array<number | null>(capacity),
        hlcc4: new Array<number | null>(capacity),
    };
    for (let i = 0; i < capacity; i += 1) {
        const high = valueAt(buffers.high, i);
        const low = valueAt(buffers.low, i);
        const open = valueAt(buffers.open, i);
        const close = valueAt(buffers.close, i);
        derived.hl2[i] = Number.isNaN(high) || Number.isNaN(low) ? null : (high + low) / 2;
        derived.hlc3[i] =
            Number.isNaN(high) || Number.isNaN(low) || Number.isNaN(close)
                ? null
                : (high + low + close) / 3;
        derived.ohlc4[i] =
            Number.isNaN(open) || Number.isNaN(high) || Number.isNaN(low) || Number.isNaN(close)
                ? null
                : (open + high + low + close) / 4;
        derived.hlcc4[i] =
            Number.isNaN(high) || Number.isNaN(low) || Number.isNaN(close)
                ? null
                : (high + low + close + close) / 4;
    }
    ohlcv.hl2.restoreFromSnapshotBuffer({ headIndex, filled, values: derived.hl2 });
    ohlcv.hlc3.restoreFromSnapshotBuffer({ headIndex, filled, values: derived.hlc3 });
    ohlcv.ohlc4.restoreFromSnapshotBuffer({ headIndex, filled, values: derived.ohlc4 });
    ohlcv.hlcc4.restoreFromSnapshotBuffer({ headIndex, filled, values: derived.hlcc4 });
    ohlcv.vwap.restoreFromSnapshotBuffer({
        headIndex,
        filled,
        values: new Array<number | null>(capacity).fill(null),
    });
}

/**
 * Construct a fresh `StreamState`. The ring-buffer capacity is the
 * compiler-emitted `manifest.maxLookback + 1`
 * (caller must enforce `capacity >= 1`). All buffers start empty;
 * the `BarView` starts with `NaN` prices, `0` time and volume, and the
 * supplied `symbol` / `interval` constants. `taSlots` is an empty map.
 *
 * @since 0.1
 * @example
 *     // import { createStreamState } from "@invinite-org/chartlang-runtime";
 *     // const stream = createStreamState({
 *     //     interval: "5m",
 *     //     capacity: 12,
 *     //     symbol: "BTCUSD",
 *     // });
 *     // stream.bar.close;          // NaN
 *     // stream.ohlcv.close.length; // 0
 */
export function createStreamState(args: {
    interval: string;
    capacity: number;
    symbol: string;
}): StreamState {
    const { interval, capacity, symbol } = args;
    const ohlcv: OhlcvBuffers = {
        time: new Float64RingBuffer(capacity),
        open: new Float64RingBuffer(capacity),
        high: new Float64RingBuffer(capacity),
        low: new Float64RingBuffer(capacity),
        close: new Float64RingBuffer(capacity),
        volume: new Float64RingBuffer(capacity),
        vwap: new Float64RingBuffer(capacity),
        hl2: new Float64RingBuffer(capacity),
        hlc3: new Float64RingBuffer(capacity),
        ohlc4: new Float64RingBuffer(capacity),
        hlcc4: new Float64RingBuffer(capacity),
    };
    const seriesViews: StreamState["seriesViews"] = {
        time: makeSeriesView<number>(ohlcv.time),
        open: makeSeriesView<number>(ohlcv.open),
        high: makeSeriesView<number>(ohlcv.high),
        low: makeSeriesView<number>(ohlcv.low),
        close: makeSeriesView<number>(ohlcv.close),
        volume: makeSeriesView<number>(ohlcv.volume),
        hl2: makeSeriesView<number>(ohlcv.hl2),
        hlc3: makeSeriesView<number>(ohlcv.hlc3),
        ohlc4: makeSeriesView<number>(ohlcv.ohlc4),
        hlcc4: makeSeriesView<number>(ohlcv.hlcc4),
    };
    // The OHLCV + derived bar fields ARE the cached series views (one identity
    // per ring buffer): the views are number-coercible, so `bar.close` works
    // as a scalar (`+bar.close` / arithmetic reads the live head) and as an
    // index (`bar.close[1]` reads a prior bar). No per-bar scalar copy is
    // needed — the views read the buffer head directly, including mid-tick.
    const bar: BarView = {
        time: 0,
        open: seriesViews.open as PriceSeries,
        high: seriesViews.high as PriceSeries,
        low: seriesViews.low as PriceSeries,
        close: seriesViews.close as PriceSeries,
        volume: seriesViews.volume as VolumeSeries,
        hl2: seriesViews.hl2 as PriceSeries,
        hlc3: seriesViews.hlc3 as PriceSeries,
        ohlc4: seriesViews.ohlc4 as PriceSeries,
        hlcc4: seriesViews.hlcc4 as PriceSeries,
        vwap: undefined,
        symbol,
        interval,
        closeTime: undefined,
        viewport: Object.freeze({ fromTime: 0, toTime: 0 }),
        // Closes over the stream's time history + the live scalar `bar.time` /
        // `bar.interval` so offset-anchored drawings resolve against the real /
        // extrapolated time at compute time. The `WorldPoint` it returns is the
        // only persisted anchor frame — `bar.point` adds no new wire shape.
        point: (offset: number, price: Price): WorldPoint =>
            resolveBarPoint(ohlcv.time, bar.interval, bar.time, offset, price),
    };
    const stream: StreamState = {
        interval,
        ohlcv,
        bar,
        seriesViews,
        taSlots: new Map<string, unknown>(),
        forming: null,
        serialiseSnapshot(): StreamSnapshot {
            const { forming } = stream;
            const close = ohlcv.close.serialiseSnapshotBuffer();
            const buffers = rawBuffers(ohlcv);
            return Object.freeze({
                interval: bar.interval,
                headIndex: close.headIndex,
                filled: close.filled,
                buffers: Object.freeze({
                    time: buffers.time.serialiseSnapshotBuffer().values,
                    open: buffers.open.serialiseSnapshotBuffer().values,
                    high: buffers.high.serialiseSnapshotBuffer().values,
                    low: buffers.low.serialiseSnapshotBuffer().values,
                    close: close.values,
                    volume: buffers.volume.serialiseSnapshotBuffer().values,
                }),
                ...(forming === null
                    ? {}
                    : {
                          forming: Object.freeze({
                              time: forming.time,
                              closedTime: finiteOrNull(forming.closedTime),
                          }),
                      }),
            });
        },
        restoreFromSnapshot(snapshot: StreamSnapshot): void {
            const buffers = rawBuffers(ohlcv);
            for (const key of rawBufferKeys) {
                buffers[key].restoreFromSnapshotBuffer({
                    headIndex: snapshot.headIndex,
                    filled: snapshot.filled,
                    values: snapshot.buffers[key],
                });
            }
            recomputeDerivedBuffers(ohlcv, snapshot);
            // The OHLCV + derived `bar.*` fields are the series views over the
            // ring buffers just restored above, so they reflect the restored
            // head with no scalar copy. Only the scalar `time` / `interval`
            // need writing.
            const current = snapshot.headIndex;
            bar.time =
                snapshot.filled === 0 || current < 0 ? 0 : valueAt(snapshot.buffers.time, current);
            bar.interval = snapshot.interval;
            // The close fact belongs to the LIVE bar, not to the persisted
            // lookback state (it is absent from `StreamSnapshot` on purpose).
            // The next feed event re-supplies it.
            bar.closeTime = undefined;
            bar.vwap = undefined;
            stream.forming =
                snapshot.forming === undefined
                    ? null
                    : {
                          time: snapshot.forming.time,
                          closedTime: snapshot.forming.closedTime ?? Number.NaN,
                      };
        },
    };
    return stream;
}

/**
 * Append a finalised candle to a stream — extends the OHLCV ring buffers
 * by one bar and writes every field of the mutable `BarView` (including
 * `time` / `open`). Used by both the main close path and secondary
 * stream history.
 *
 * @since 0.5
 * @example
 *     // appendBarToStream(stream, rawBar);
 */
export function appendBarToStream(stream: StreamState, rawBar: Bar): void {
    const values = deriveBarSources(rawBar);
    const vwap = resolveHostVwap(rawBar);
    const { ohlcv, bar } = stream;
    ohlcv.time.append(rawBar.time);
    ohlcv.open.append(rawBar.open);
    ohlcv.high.append(rawBar.high);
    ohlcv.low.append(rawBar.low);
    ohlcv.close.append(rawBar.close);
    ohlcv.volume.append(rawBar.volume);
    ohlcv.vwap.append(vwap ?? Number.NaN);
    ohlcv.hl2.append(values.hl2);
    ohlcv.hlc3.append(values.hlc3);
    ohlcv.ohlc4.append(values.ohlc4);
    ohlcv.hlcc4.append(values.hlcc4);
    // OHLCV + derived bar fields read the buffer head live (they ARE the
    // series views), so only the scalar `time` / `symbol` / `interval` are
    // copied onto the `BarView`.
    bar.time = rawBar.time;
    bar.symbol = rawBar.symbol;
    bar.interval = rawBar.interval;
    bar.vwap = vwap;
    bar.closeTime = resolveHostCloseTime(rawBar, rawBar.time);
}

/**
 * Replace the head of every OHLCV ring buffer in a stream and write
 * every field of the `BarView`, `time` and `open` included. Used by the
 * close that confirms a bar opened by a tick.
 *
 * @since 0.5
 * @example
 *     // replaceStreamHead(stream, rawBar);
 */
export function replaceStreamHead(stream: StreamState, rawBar: Bar): void {
    const values = deriveBarSources(rawBar);
    const vwap = resolveHostVwap(rawBar);
    const { ohlcv, bar } = stream;
    ohlcv.time.replaceHead(rawBar.time);
    ohlcv.open.replaceHead(rawBar.open);
    ohlcv.high.replaceHead(rawBar.high);
    ohlcv.low.replaceHead(rawBar.low);
    ohlcv.close.replaceHead(rawBar.close);
    ohlcv.volume.replaceHead(rawBar.volume);
    ohlcv.vwap.replaceHead(vwap ?? Number.NaN);
    ohlcv.hl2.replaceHead(values.hl2);
    ohlcv.hlc3.replaceHead(values.hlc3);
    ohlcv.ohlc4.replaceHead(values.ohlc4);
    ohlcv.hlcc4.replaceHead(values.hlcc4);
    // See appendBarToStream — the OHLCV/derived views read the head live.
    bar.time = rawBar.time;
    bar.symbol = rawBar.symbol;
    bar.interval = rawBar.interval;
    bar.vwap = vwap;
    bar.closeTime = resolveHostCloseTime(rawBar, rawBar.time);
}

/**
 * Replace the head of the close-side OHLCV ring buffers (close, high,
 * low, volume, derived sources) for a tick within the in-progress bar.
 * `time` and `open` are intentionally untouched: the tick that opened the bar
 * set them. Mirrors the partial `BarView` update.
 *
 * @since 0.5
 * @example
 *     // replaceTickHead(stream, tickBar);
 */
export function replaceTickHead(stream: StreamState, rawBar: Bar): void {
    const values = deriveBarSources(rawBar);
    const vwap = resolveHostVwap(rawBar);
    const { ohlcv, bar } = stream;
    ohlcv.close.replaceHead(rawBar.close);
    ohlcv.high.replaceHead(rawBar.high);
    ohlcv.low.replaceHead(rawBar.low);
    ohlcv.volume.replaceHead(rawBar.volume);
    ohlcv.vwap.replaceHead(vwap ?? Number.NaN);
    ohlcv.hl2.replaceHead(values.hl2);
    ohlcv.hlc3.replaceHead(values.hlc3);
    ohlcv.ohlc4.replaceHead(values.ohlc4);
    ohlcv.hlcc4.replaceHead(values.hlcc4);
    // The close-side / derived `bar.*` fields are the series views over these
    // buffers, so replacing the buffer head is the whole update — no scalar
    // copy. `time` / `open` are intentionally untouched (tick invariant).
    // The close fact is neither, so a tick MAY revise the in-progress bar's
    // real close — validated against the live bar start, which the tick did not
    // move. `symbol` / `interval` are the same bar's, but a restored stream does
    // not know them until an event says so.
    bar.symbol = rawBar.symbol;
    bar.interval = rawBar.interval;
    bar.vwap = vwap;
    bar.closeTime = resolveHostCloseTime(rawBar, bar.time);
}

/**
 * Start of the stream's last CLOSED bar, `NaN` when there is none.
 *
 * @since 1.22
 * @example
 *     // lastClosedTime(stream);
 */
export function lastClosedTime(stream: StreamState): number {
    return stream.forming === null ? stream.ohlcv.time.at(0) : stream.forming.closedTime;
}

/**
 * Classify a tick or close by its bar time.
 *
 * @since 1.22
 * @example
 *     // placeBarEvent(stream, bar.time); // "opens"
 */
export function placeBarEvent(stream: StreamState, time: number): BarPlacement {
    const { forming } = stream;
    if (forming !== null) {
        if (time === forming.time) return "revises";
        return time > forming.time ? "supersedes" : "stale";
    }
    if (stream.ohlcv.time.length === 0) return "opens";
    return time > stream.ohlcv.time.at(0) ? "opens" : "stale";
}

/**
 * Write one bar into a stream's rings. A tick that revises the open bar keeps
 * its `time` and `open`; the close that confirms it replaces the whole bar.
 *
 * @since 1.22
 * @example
 *     // applyBarToStream(stream, bar, { advance: true, commit: false });
 */
export function applyBarToStream(stream: StreamState, rawBar: Bar, step: BarStep): void {
    if (step.advance) {
        const closedTime = lastClosedTime(stream);
        appendBarToStream(stream, rawBar);
        stream.forming = step.commit ? null : { time: rawBar.time, closedTime };
        return;
    }
    if (!step.commit) {
        replaceTickHead(stream, rawBar);
        return;
    }
    replaceStreamHead(stream, rawBar);
    stream.forming = null;
}

/**
 * Refresh the stream's fallback visible range to the latest `limit`
 * bars ending at the current head.
 *
 * @since 0.5
 * @example
 *     // updateFallbackViewport(stream);
 */
export function updateFallbackViewport(stream: StreamState, limit = 100): void {
    const length = stream.ohlcv.time.length;
    if (length === 0) {
        stream.bar.viewport = Object.freeze({ fromTime: 0, toTime: 0 });
        return;
    }
    const lookback = Math.min(length - 1, Math.max(0, limit - 1));
    const fromTime = stream.ohlcv.time.at(lookback);
    const toTime = stream.ohlcv.time.at(0);
    stream.bar.viewport = Object.freeze({
        fromTime: Number.isFinite(fromTime) ? fromTime : toTime,
        toTime,
    });
}

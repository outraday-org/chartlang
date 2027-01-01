// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { CandleEvent } from "@invinite-org/chartlang-adapter-kit";
import type { Bar, RequestedFeed } from "@invinite-org/chartlang-core";
import { feedKey } from "@invinite-org/chartlang-core";

const MS_PER_SECOND = 1_000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;
const MS_PER_WEEK = 7 * MS_PER_DAY;
// Calendar months are uneven; the demo's resampler uses a ≈30-day bucket
// for `M` so the synthetic higher-timeframe stream stays deterministic.
const MS_PER_MONTH = 30 * MS_PER_DAY;

const UNIT_MS: Readonly<Record<string, number>> = {
    s: MS_PER_SECOND,
    m: MS_PER_MINUTE,
    h: MS_PER_HOUR,
    d: MS_PER_DAY,
    w: MS_PER_WEEK,
    M: MS_PER_MONTH,
};

const INTERVAL_PATTERN = /^(\d+)([smhdwM])$/;

/**
 * Parse a chartlang interval literal (`"30s"`, `"1h"`, `"1D"`, `"1W"`,
 * `"1M"`) into a bucket size in milliseconds. Units are matched
 * case-insensitively except `M` (month) vs `m` (minute), which follow
 * the chartlang interval convention. Returns `null` for an unparseable
 * literal so the caller can skip it.
 */
function intervalToBucketMs(interval: string): number | null {
    if (interval.length === 0) return null;
    // Normalise the unit case so `D`/`W` parse the same as `d`/`w`, while
    // `m` (minute) and `M` (month) keep their author-given casing.
    const match = INTERVAL_PATTERN.exec(normaliseUnit(interval));
    if (match === null) return null;
    const count = Number.parseInt(match[1] ?? "", 10);
    const unitMs = UNIT_MS[match[2] ?? ""];
    if (!Number.isFinite(count) || count <= 0 || unitMs === undefined) return null;
    return count * unitMs;
}

/** Fold every unit to lowercase except a trailing month marker (`M`). */
function normaliseUnit(interval: string): string {
    const unit = interval[interval.length - 1] ?? "";
    const body = interval.slice(0, -1);
    if (unit === "M" || unit === "m") {
        // `M` stays month; `m` stays minute — preserve the author's casing.
        return `${body}${unit}`;
    }
    return `${body}${unit.toLowerCase()}`;
}

/** Aggregate a non-empty run of source bars into one higher-timeframe bar. */
function aggregateBucket(bars: ReadonlyArray<Bar>, interval: string): Bar {
    const first = bars[0];
    const last = bars[bars.length - 1];
    if (first === undefined || last === undefined) {
        throw new Error("aggregateBucket requires a non-empty bucket");
    }
    let high = first.high;
    let low = first.low;
    let volume = 0;
    for (const bar of bars) {
        if (bar.high > high) high = bar.high;
        if (bar.low < low) low = bar.low;
        volume += bar.volume;
    }
    const open = first.open;
    const close = last.close;
    // No `point` method: input bars are streamed to the worker host via
    // `postMessage`, and a function is not structured-cloneable (it throws
    // `DataCloneError`). The runtime injects the real `point` on its own
    // `BarView`, so input bars stay plain serialisable data — exactly like
    // the `bars.json` main history (which carries no `point` either).
    return {
        // No-lookahead: the higher-timeframe bar is only known at its
        // close, so it is timestamped at the LAST constituent bar.
        time: last.time,
        open,
        high,
        low,
        close,
        volume,
        symbol: first.symbol,
        interval,
        hl2: (high + low) / 2,
        hlc3: (high + low + close) / 3,
        ohlc4: (open + high + low + close) / 4,
        hlcc4: (high + low + close + close) / 4,
    } as Bar;
}

/** Mutable accumulator for the higher-timeframe bucket currently open. */
type BucketState = { key: number; bars: Bar[] };

/**
 * Wrap a main candle source so that, as bars flow through, it synthesises
 * each requested higher-timeframe stream **live** and weaves the secondary
 * `close` events into the output.
 *
 * The demo has no real higher-timeframe feed, so this buckets the main bars
 * (`Math.floor(time / bucketMs)`) and emits one aggregated secondary
 * `close` (tagged with `streamKey = interval`) each time a bucket rolls
 * over — i.e. when a bar opens a *new* bucket, the just-completed bucket is
 * flushed. Doing this on the live stream (not just an up-front resample of
 * the static history) is what keeps the higher-timeframe series advancing
 * once `Play` starts pushing fresh bars; a one-shot resample would freeze
 * the weekly line at the last historical bucket.
 *
 * Like {@link createMultiStreamCandlePump}, a `history` batch is **split**
 * so each secondary close is interleaved at the right point — without the
 * split a monolithic batch defers every secondary flush to the batch's last
 * timestamp and the cap-1 secondary ring buffer keeps only the final bar,
 * leaving the higher-timeframe series all-NaN across the replay. Completed
 * buckets are timestamped at their last constituent bar (no-lookahead) and
 * the in-progress bucket is intentionally NOT flushed: a week's close is
 * only known once the next week opens. Intervals whose literal cannot be
 * parsed are skipped. `tick` events pass through untouched — a provisional
 * in-bar update must not roll a higher-timeframe bucket (the demo emits no
 * ticks, but the guard keeps the contract honest).
 *
 * @since 0.5
 * @example
 *     import { createResamplingCandlePump } from "./secondaryStreams";
 *     const source = createResamplingCandlePump(mainSource, ["1W"]);
 *     // `source` yields the main events plus woven weekly `close` events.
 */
export function createResamplingCandlePump(
    main: AsyncIterable<CandleEvent>,
    intervals: ReadonlyArray<string>,
): AsyncIterable<CandleEvent> {
    const sizes: Array<{ interval: string; bucketMs: number }> = [];
    for (const interval of intervals) {
        const bucketMs = intervalToBucketMs(interval);
        if (bucketMs !== null) sizes.push({ interval, bucketMs });
    }
    return {
        async *[Symbol.asyncIterator](): AsyncIterator<CandleEvent> {
            const open = new Map<string, BucketState>();

            // Fold one main bar into each interval's open bucket, returning a
            // secondary `close` for every bucket the bar rolled over. The
            // completed bucket excludes the rolling bar, so its aggregate
            // stays no-lookahead (timestamped at its own last constituent).
            function rollover(bar: Bar): CandleEvent[] {
                const closes: CandleEvent[] = [];
                for (const { interval, bucketMs } of sizes) {
                    const key = Math.floor(bar.time / bucketMs);
                    const cur = open.get(interval);
                    if (cur === undefined) {
                        open.set(interval, { key, bars: [bar] });
                    } else if (key !== cur.key) {
                        closes.push({
                            kind: "close",
                            bar: aggregateBucket(cur.bars, interval),
                            // The chart's own symbol at a higher timeframe:
                            // `feedKey(undefined, iv) === iv`, byte-identical to
                            // the pre-multi-symbol wire.
                            streamKey: feedKey(undefined, interval),
                        });
                        open.set(interval, { key, bars: [bar] });
                    } else {
                        cur.bars.push(bar);
                    }
                }
                return closes;
            }

            for await (const event of main) {
                if (event.kind === "history") {
                    let chunk: Bar[] = [];
                    for (const bar of event.bars) {
                        const closes = rollover(bar);
                        if (closes.length > 0) {
                            if (chunk.length > 0) {
                                yield { kind: "history", bars: chunk };
                                chunk = [];
                            }
                            for (const close of closes) yield close;
                        }
                        chunk.push(bar);
                    }
                    // The last chunk ends with the batch's last bar, so it takes the flag.
                    if (chunk.length > 0) yield { ...event, bars: chunk };
                    continue;
                }
                if (event.kind === "close") {
                    for (const close of rollover(event.bar)) yield close;
                    yield event;
                    continue;
                }
                yield event;
            }
        },
    };
}

// Deterministic per-symbol seed so a second instrument's synthetic series is
// stable across reloads (the demo has no real multi-symbol feed). A small hash
// of the ticker offsets + scales the chart-symbol close into a distinct,
// repeatable series.
function symbolSeed(symbol: string): { offset: number; scale: number } {
    let hash = 0;
    for (let i = 0; i < symbol.length; i += 1) {
        hash = (hash * 31 + symbol.charCodeAt(i)) >>> 0;
    }
    return { offset: (hash % 50) - 25, scale: 0.5 + ((hash >> 8) % 100) / 100 };
}

/**
 * Wrap a main candle source so that, for every requested **different-symbol**
 * feed, it synthesises a deterministic secondary stream from the main bars and
 * weaves the secondary `close` events in — tagged with the composite
 * {@link feedKey} the runtime keys on (`"<symbol>@<interval>"`).
 *
 * The demo has no real multi-symbol feed, so each non-chart-symbol feed is a
 * stable per-ticker transform of the chart-symbol close (offset + scale derived
 * from a hash of the ticker), bucketed into the feed's interval exactly like
 * {@link createResamplingCandlePump}. Chart-symbol feeds (no `symbol`, or the
 * chart's own ticker) are left to the interval-only resampler — this pump only
 * handles the genuinely different symbols, keeping the single-symbol wire
 * byte-identical.
 *
 * @since 1.2
 * @example
 *     import { createMultiSymbolCandlePump } from "./secondaryStreams";
 *     const source = createMultiSymbolCandlePump(mainSource, "AAPL", [
 *         { symbol: "AMEX:SPY", interval: "1D" },
 *     ]);
 *     // `source` yields the main events plus woven `AMEX:SPY@1D` closes.
 */
export function createMultiSymbolCandlePump(
    main: AsyncIterable<CandleEvent>,
    chartSymbol: string,
    feeds: ReadonlyArray<RequestedFeed>,
): AsyncIterable<CandleEvent> {
    const symbolFeeds: Array<{ symbol: string; bucketMs: number; key: string }> = [];
    // A DIFFERENT symbol on the chart's OWN timeframe (`interval: ""`) is "that
    // instrument on the chart clock" — a 1:1 passthrough, NOT a higher-timeframe
    // bucket. `intervalToBucketMs("")` is `null` (it is reserved for genuine
    // HTFs), so these feeds are routed here and emit one synthetic close per main
    // bar, keyed `feedKey(symbol, "")` to match the runtime's secondary lookup.
    const passthroughFeeds: Array<{ symbol: string; key: string }> = [];
    for (const feed of feeds) {
        // Skip chart-symbol feeds — the interval-only resampler (or, for `""`,
        // the runtime's main passthrough) owns those.
        if (feed.symbol === undefined || feed.symbol === chartSymbol) continue;
        if (feed.interval === "") {
            passthroughFeeds.push({ symbol: feed.symbol, key: feedKey(feed.symbol, "") });
            continue;
        }
        const bucketMs = intervalToBucketMs(feed.interval);
        if (bucketMs !== null) {
            symbolFeeds.push({
                symbol: feed.symbol,
                bucketMs,
                key: feedKey(feed.symbol, feed.interval),
            });
        }
    }
    return {
        async *[Symbol.asyncIterator](): AsyncIterator<CandleEvent> {
            const open = new Map<string, BucketState>();

            // Build the synthetic secondary bar for one feed from a main bar.
            function syntheticBar(
                feed: { symbol: string; key: string },
                interval: string,
                src: Bar,
            ): Bar {
                const { offset, scale } = symbolSeed(feed.symbol);
                const shift = (v: number): number => v * scale + offset;
                const open_ = shift(src.open);
                const high = shift(src.high);
                const low = shift(src.low);
                const close = shift(src.close);
                return {
                    time: src.time,
                    open: open_,
                    high,
                    low,
                    close,
                    volume: src.volume,
                    symbol: feed.symbol,
                    interval,
                    hl2: (high + low) / 2,
                    hlc3: (high + low + close) / 3,
                    ohlc4: (open_ + high + low + close) / 4,
                    hlcc4: (high + low + close + close) / 4,
                } as Bar;
            }

            function rollover(srcBar: Bar): CandleEvent[] {
                const closes: CandleEvent[] = [];
                for (const feed of symbolFeeds) {
                    const synthetic = syntheticBar(feed, srcBar.interval, srcBar);
                    const bucketKey = Math.floor(srcBar.time / feed.bucketMs);
                    const cur = open.get(feed.key);
                    if (cur === undefined) {
                        open.set(feed.key, { key: bucketKey, bars: [synthetic] });
                    } else if (bucketKey !== cur.key) {
                        closes.push({
                            kind: "close",
                            bar: aggregateBucket(cur.bars, srcBar.interval),
                            streamKey: feed.key,
                        });
                        open.set(feed.key, { key: bucketKey, bars: [synthetic] });
                    } else {
                        cur.bars.push(synthetic);
                    }
                }
                // Empty-interval feeds are the chart's own clock: one synthetic
                // close per main bar, no bucketing/aggregation. Tagged `interval:
                // ""` so it matches `feedKey(symbol, "")` exactly.
                for (const feed of passthroughFeeds) {
                    closes.push({
                        kind: "close",
                        bar: syntheticBar(feed, "", srcBar),
                        streamKey: feed.key,
                    });
                }
                return closes;
            }

            for await (const event of main) {
                if (event.kind === "history") {
                    let chunk: Bar[] = [];
                    for (const srcBar of event.bars) {
                        const closes = rollover(srcBar);
                        if (closes.length > 0) {
                            if (chunk.length > 0) {
                                yield { kind: "history", bars: chunk };
                                chunk = [];
                            }
                            for (const close of closes) yield close;
                        }
                        chunk.push(srcBar);
                    }
                    // The last chunk ends with the batch's last bar, so it takes the flag.
                    if (chunk.length > 0) yield { ...event, bars: chunk };
                    continue;
                }
                if (event.kind === "close") {
                    for (const close of rollover(event.bar)) yield close;
                    yield event;
                    continue;
                }
                yield event;
            }
        },
    };
}

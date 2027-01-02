// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type {
    IntervalDescriptor,
    SecurityBar,
    SecurityExpr,
    Series,
} from "@invinite-org/chartlang-core";
import { feedKey, intervalToSeconds } from "@invinite-org/chartlang-core";

import type { RuntimeContext } from "../runtimeContext.js";
import type { Float64RingBuffer } from "../ringBuffer.js";
import type { StreamState } from "../streamState.js";
import { getOrAlign } from "./alignHtfSeriesCache.js";
import { pushOnce } from "./pushOnce.js";
import {
    type SecurityExprFailure,
    type SecurityExprRunner,
    ascendingValues,
    captureAndCatchUp,
    createSecurityExprRunner,
} from "./securityExprRunner.js";
import { type MountedSecurityRoster, type RosterExprRunner, alignedAge } from "./securityRoster.js";
import { ascendingBarsFor, makeConstantStringSeries } from "./streamBars.js";

type NumericSourceKey =
    | "time"
    | "open"
    | "high"
    | "low"
    | "close"
    | "volume"
    | "hl2"
    | "hlc3"
    | "ohlc4"
    | "hlcc4";

const NUMERIC_SOURCE_KEYS: ReadonlyArray<NumericSourceKey> = Object.freeze([
    "time",
    "open",
    "high",
    "low",
    "close",
    "volume",
    "hl2",
    "hlc3",
    "ohlc4",
    "hlcc4",
]);

function makeSeries<T>(current: T): Series<T> {
    return Object.freeze({ current, length: 0 }) as Series<T>;
}

/**
 * Build the all-NaN `SecurityBar` fallback for unsupported MTF paths.
 *
 * @since 0.4
 * @stable
 * @example
 *     const bar = makeNanSecurityBar();
 *     const close = bar.close.current;
 *     void close;
 */
export function makeNanSecurityBar(): SecurityBar {
    const nanNumberSeries = makeSeries(Number.NaN);
    const nanStringSeries = makeSeries("");
    return Object.freeze({
        time: nanNumberSeries,
        open: nanNumberSeries,
        high: nanNumberSeries,
        low: nanNumberSeries,
        close: nanNumberSeries,
        volume: nanNumberSeries,
        hl2: nanNumberSeries,
        hlc3: nanNumberSeries,
        ohlc4: nanNumberSeries,
        hlcc4: nanNumberSeries,
        symbol: nanStringSeries,
        interval: nanStringSeries,
    });
}

function seriesAscending(stream: StreamState, sourceKey: NumericSourceKey): ReadonlyArray<number> {
    const values: number[] = [];
    const source = stream.ohlcv[sourceKey];
    for (let age = source.length - 1; age >= 0; age -= 1) {
        values.push(source.at(age));
    }
    return values;
}

function alignmentKey(slotId: string, feed: string, sourceKey: NumericSourceKey): string {
    return `${slotId}|${feed}|${sourceKey}`;
}

/**
 * Resolve an interval value's duration in seconds, preferring the adapter's
 * registered {@link IntervalDescriptor} (so an `intervalSeconds` override is
 * honored) and falling back to a synthetic descriptor parsed from the bare
 * string. Returns `undefined` for the empty (chart-tf) sentinel or any value
 * `intervalToSeconds` cannot parse — callers treat `undefined` as "direction
 * unknown" and keep the coarser/equal default.
 */
function intervalSecondsForValue(ctx: RuntimeContext, value: string): number | undefined {
    if (value === "") return undefined;
    const registered = ctx.capabilities.intervals.find((descriptor) => descriptor.value === value);
    const descriptor: IntervalDescriptor = registered ?? { value, label: value, group: "" };
    try {
        return intervalToSeconds(descriptor);
    } catch {
        return undefined;
    }
}

/**
 * `true` when the secondary interval is strictly FINER than the main interval,
 * selecting the last-closed-sub-bar alignment branch.
 *
 * The MAIN interval is read at both `request.security` call sites from
 * `ctx.stream.bar.interval` — the main {@link StreamState}'s live bar interval,
 * the same source {@link makeMainPassthroughSecurityBar} reads — so no deeper
 * threading from the runtime context is needed. The secondary interval is the
 * call's own `interval` (data form) / `runner.interval` (expression form).
 * Comparison reuses core's `intervalToSeconds`. Any unknown duration (empty
 * sentinel, unparseable, or `intervalSeconds` throw) falls back to NOT finer, so
 * coarser/equal alignment stays byte-identical.
 */
function secondaryIsFinerThanMain(ctx: RuntimeContext, secondaryInterval: string): boolean {
    const mainSeconds = intervalSecondsForValue(ctx, ctx.stream.bar.interval);
    const secondarySeconds = intervalSecondsForValue(ctx, secondaryInterval);
    if (mainSeconds === undefined || secondarySeconds === undefined) return false;
    return secondarySeconds < mainSeconds;
}

function alignedSeries(
    ctx: RuntimeContext,
    slotId: string,
    feed: string,
    sourceKey: NumericSourceKey,
    secondary: StreamState,
    finer: boolean,
): ReadonlyArray<number> {
    const key = alignmentKey(slotId, feed, sourceKey);
    const existing = ctx.requestSecurityAlignments.get(key);
    if (existing !== undefined) return existing;
    const htfBars = ascendingBarsFor(ctx, secondary);
    const ltfBars = ascendingBarsFor(ctx, ctx.stream);
    const aligned = getOrAlign(htfBars, seriesAscending(secondary, sourceKey), ltfBars, finer);
    ctx.requestSecurityAlignments.set(key, aligned);
    return aligned;
}

/**
 * Wrap a reader of main-aligned values in the head-relative `Series<number>`
 * Proxy shape; `read(n)` is the value `n` main bars back, `length` the main
 * stream's bar count. Shared by the OHLCV `SecurityBar` fields and the
 * expression-output series.
 */
function makeMainAlignedProxy(ctx: RuntimeContext, read: (n: number) => number): Series<number> {
    const target = {
        get current() {
            return read(0);
        },
        get length() {
            return ctx.stream.ohlcv.close.length;
        },
    };
    return new Proxy(Object.freeze(target), {
        get(obj, prop, receiver) {
            if (typeof prop === "string") {
                const n = Number(prop);
                if (Number.isInteger(n) && n >= 0) return read(n);
            }
            return Reflect.get(obj, prop, receiver);
        },
    }) as Series<number>;
}

/**
 * The proxy over a producer of the latest main-aligned array. Reads re-run
 * `produce` (cheap — `getOrAlign` memoises per bar) and read from the tail.
 */
function makeAlignedSeriesProxy(
    ctx: RuntimeContext,
    produce: () => ReadonlyArray<number>,
): Series<number> {
    return makeMainAlignedProxy(ctx, (n) => {
        const aligned = produce();
        const value = aligned[aligned.length - 1 - n];
        return value === undefined ? Number.NaN : value;
    });
}

/**
 * The proxy over a ring that runs in step with `secondary`. Same rule as the
 * array form, looked up per read: the streams of a roster can be long. A bar
 * that was there and has left the ring is an error, not a silent `NaN`.
 */
function makeRingSeriesProxy(
    ctx: RuntimeContext,
    slotId: string,
    feed: string,
    secondary: StreamState,
    values: Float64RingBuffer,
    finer: boolean,
): Series<number> {
    return makeMainAlignedProxy(ctx, (n) => {
        const mainTimes = ctx.stream.ohlcv.time;
        const age = alignedAge(mainTimes, secondary.ohlcv.time, n, finer);
        if (age >= 0) return values.at(age);
        const first = ctx.securityRoster?.firstTimes.get(secondary) ?? Number.NaN;
        if (first <= mainTimes.at(n)) {
            const kept = secondary.ohlcv.time.capacity;
            pushOnce(
                ctx,
                "lookback-exceeded",
                slotId,
                feed,
                "security",
                `Feed "${feed}" keeps ${kept} bars, and the one ${n} chart bars back is older`,
            );
        }
        return Number.NaN;
    });
}

function makeAlignedNumberSeries(
    ctx: RuntimeContext,
    slotId: string,
    feed: string,
    sourceKey: NumericSourceKey,
    secondary: StreamState,
    finer: boolean,
): Series<number> {
    if (ctx.securityRoster !== undefined) {
        return makeRingSeriesProxy(ctx, slotId, feed, secondary, secondary.ohlcv[sourceKey], finer);
    }
    return makeAlignedSeriesProxy(ctx, () =>
        alignedSeries(ctx, slotId, feed, sourceKey, secondary, finer),
    );
}

function makeLiveSecurityBar(
    ctx: RuntimeContext,
    slotId: string,
    feed: string,
    secondary: StreamState,
): SecurityBar {
    // A roster stream knows its real interval also where the script asks for `""`.
    const finer = secondaryIsFinerThanMain(ctx, secondary.interval);
    const numeric = new Map<NumericSourceKey, Series<number>>();
    for (const key of NUMERIC_SOURCE_KEYS) {
        numeric.set(key, makeAlignedNumberSeries(ctx, slotId, feed, key, secondary, finer));
    }
    return Object.freeze({
        time: numeric.get("time") ?? makeSeries(Number.NaN),
        open: numeric.get("open") ?? makeSeries(Number.NaN),
        high: numeric.get("high") ?? makeSeries(Number.NaN),
        low: numeric.get("low") ?? makeSeries(Number.NaN),
        close: numeric.get("close") ?? makeSeries(Number.NaN),
        volume: numeric.get("volume") ?? makeSeries(Number.NaN),
        hl2: numeric.get("hl2") ?? makeSeries(Number.NaN),
        hlc3: numeric.get("hlc3") ?? makeSeries(Number.NaN),
        ohlc4: numeric.get("ohlc4") ?? makeSeries(Number.NaN),
        hlcc4: numeric.get("hlcc4") ?? makeSeries(Number.NaN),
        symbol: makeConstantStringSeries(secondary.bar.symbol),
        interval: makeConstantStringSeries(secondary.interval),
    });
}

/**
 * Build a {@link SecurityBar} view over the MAIN stream's own series for Pine's
 * empty-interval idiom (`request.security(syminfo.tickerid, "", x)` = "the
 * chart's own timeframe"). The chart symbol on the chart clock IS the main
 * stream, so this reuses the stream's existing O(1) head-relative
 * `seriesViews.*` (NO ascending-array rebuild) and pins the constant
 * symbol / interval from the live `bar`. The read is therefore the identity it
 * is in Pine / on TradingView — no secondary feed, no adapter capability.
 *
 * @since 1.6
 * @stable
 * @example
 *     // const bar = makeMainPassthroughSecurityBar(ctx);
 *     const idiom = "chart timeframe";
 *     void idiom;
 */
function makeMainPassthroughSecurityBar(ctx: RuntimeContext): SecurityBar {
    const v = ctx.stream.seriesViews;
    return Object.freeze({
        time: v.time,
        open: v.open,
        high: v.high,
        low: v.low,
        close: v.close,
        volume: v.volume,
        hl2: v.hl2,
        hlc3: v.hlc3,
        ohlc4: v.ohlc4,
        hlcc4: v.hlcc4,
        symbol: makeConstantStringSeries(ctx.stream.bar.symbol),
        interval: makeConstantStringSeries(ctx.stream.bar.interval),
    });
}

// The adapter does not advertise `multiSymbol`, so a `request.security` for a
// symbol other than the chart's own degrades to all-NaN — mirroring the
// `multiTimeframe` fallback message exactly, only naming the symbol gate.
const MULTI_SYMBOL_MSG =
    "Adapter declares multiSymbol: false; request.security for a different symbol returns NaN";

/** Under a roster the host's own list of feeds decides, in the stream lookup. */
function isKnownInterval(ctx: RuntimeContext, interval: string): boolean {
    return (
        interval === "" ||
        ctx.securityRoster !== undefined ||
        ctx.capabilities.intervals.some((descriptor) => descriptor.value === interval)
    );
}

function noStreamMessage(ctx: RuntimeContext, feed: string, interval: string): string {
    return ctx.securityRoster === undefined
        ? `Requested interval "${interval}" has no registered secondary stream`
        : `Requested feed "${feed}" is not one the host supplies: ${[...ctx.secondaryStreams.keys()].join(", ")}`;
}

function fallbackNaN(
    ctx: RuntimeContext,
    cacheKey: string,
    slotId: string,
    feed: string,
    code:
        | "unsupported-interval"
        | "multi-timeframe-not-supported"
        | "multi-symbol-not-supported"
        | "unknown-secondary-stream",
    message: string,
): SecurityBar {
    pushOnce(ctx, code, slotId, feed, "security", message);
    const bar = makeNanSecurityBar();
    ctx.requestSecurityBars.set(cacheKey, bar);
    return bar;
}

/**
 * Return the runtime `request.security` bar for a callsite and `(symbol,
 * interval)` feed. `symbol` is already chart-symbol resolved + collapsed by the
 * caller (`undefined` ⇒ the chart's own symbol), so the composite
 * {@link feedKey} collapses to the bare interval for the chart-symbol path —
 * keeping the cache key, secondary-stream lookup, and diagnostics
 * byte-identical to the pre-multi-symbol baseline.
 *
 * A non-`undefined` `symbol` is therefore always a DIFFERENT symbol: the gate
 * order is symbol (`multiSymbol`) → timeframe (`multiTimeframe`) →
 * `unsupported-interval` → `unknown-secondary-stream`, so a request that is
 * both a different symbol AND a different interval against `multiSymbol: false`
 * trips `multi-symbol-not-supported` first (one diagnostic, not both).
 *
 * @since 0.5
 * @stable
 * @example
 *     // const bar = makeSecurityBar(ctx, "slot#0", undefined, "1D");
 *     const requested = "1D";
 *     void requested;
 */
export function makeSecurityBar(
    ctx: RuntimeContext,
    slotId: string,
    symbol: string | undefined,
    interval: string,
): SecurityBar {
    const feed = feedKey(symbol, interval);
    const cacheKey = `${slotId}|${feed}`;
    const existing = ctx.requestSecurityBars.get(cacheKey);
    if (existing !== undefined) return existing;

    // Pine's empty-interval idiom: `request.security(syminfo.tickerid, "", x)` is
    // "the chart's own timeframe" — the chart symbol on the chart clock IS the main
    // stream, no secondary feed and no adapter capability required (core request.ts
    // §"empty interval"). Resolve it to a SecurityBar view over the main stream's
    // own series so the read is the identity it is in Pine / on TradingView. A
    // DIFFERENT symbol at the empty interval is "that instrument on the chart clock"
    // and stays on the multiSymbol secondary path below.
    if (symbol === undefined && interval === "") {
        const bar = makeMainPassthroughSecurityBar(ctx);
        ctx.requestSecurityBars.set(cacheKey, bar);
        return bar;
    }

    // Symbol gate precedes the timeframe gate: a different symbol is a strictly
    // larger ask than a higher timeframe of the chart's own symbol.
    if (symbol !== undefined && !ctx.capabilities.multiSymbol) {
        return fallbackNaN(
            ctx,
            cacheKey,
            slotId,
            feed,
            "multi-symbol-not-supported",
            MULTI_SYMBOL_MSG,
        );
    }

    if (!ctx.capabilities.multiTimeframe) {
        return fallbackNaN(
            ctx,
            cacheKey,
            slotId,
            feed,
            "multi-timeframe-not-supported",
            "Adapter declares multiTimeframe: false; request.security returns NaN",
        );
    }

    // `""` is Pine's "chart's own timeframe" sentinel — never a literal interval
    // an adapter lists, so validating it against `capabilities.intervals` is
    // wrong. For the CHART symbol + `""` the passthrough above already ran; a
    // DIFFERENT symbol + `""` ("that instrument on the chart clock") flows past
    // this gate and is gated only by the secondary-stream lookup below
    // (`unknown-secondary-stream` when none is registered, not the misleading
    // `unsupported-interval`).
    if (!isKnownInterval(ctx, interval)) {
        return fallbackNaN(
            ctx,
            cacheKey,
            slotId,
            feed,
            "unsupported-interval",
            `Requested interval "${interval}" is not in Capabilities.intervals`,
        );
    }

    const secondary = ctx.secondaryStreams.get(feed);
    if (secondary === undefined) {
        return fallbackNaN(
            ctx,
            cacheKey,
            slotId,
            feed,
            "unknown-secondary-stream",
            noStreamMessage(ctx, feed, interval),
        );
    }

    const bar = makeLiveSecurityBar(ctx, slotId, feed, secondary);
    ctx.requestSecurityBars.set(cacheKey, bar);
    return bar;
}

function makeNanNumberSeries(): Series<number> {
    return makeSeries(Number.NaN);
}

function resolveSecondaryOrDiagnose(
    ctx: RuntimeContext,
    slotId: string,
    feed: string,
    interval: string,
    isDifferentSymbol: boolean,
): StreamState | undefined {
    // Symbol gate precedes the timeframe gate, matching `makeSecurityBar`.
    if (isDifferentSymbol && !ctx.capabilities.multiSymbol) {
        pushOnce(ctx, "multi-symbol-not-supported", slotId, feed, "security", MULTI_SYMBOL_MSG);
        return undefined;
    }
    if (!ctx.capabilities.multiTimeframe) {
        pushOnce(
            ctx,
            "multi-timeframe-not-supported",
            slotId,
            feed,
            "security",
            "Adapter declares multiTimeframe: false; request.security returns NaN",
        );
        return undefined;
    }
    // `""` is the chart-timeframe sentinel (see `makeSecurityBar`) — always a
    // valid interval, never validated against `capabilities.intervals`.
    if (!isKnownInterval(ctx, interval)) {
        pushOnce(
            ctx,
            "unsupported-interval",
            slotId,
            feed,
            "security",
            `Requested interval "${interval}" is not in Capabilities.intervals`,
        );
        return undefined;
    }
    const secondary = ctx.secondaryStreams.get(feed);
    if (secondary === undefined) {
        pushOnce(
            ctx,
            "unknown-secondary-stream",
            slotId,
            feed,
            "security",
            noStreamMessage(ctx, feed, interval),
        );
    }
    return secondary;
}

/**
 * Return the main-aligned output series for an HTF expression callsite. The
 * runner's `output` buffer holds one sampled value per HTF bar; this aligns it
 * no-lookahead to the main timeline against the real secondary stream's
 * timestamps (so `output[i]` pairs with secondary ascending bar `i`). Reuses
 * the OHLCV alignment kernel via {@link getOrAlign}. Capability / interval /
 * stream fallbacks return an all-NaN series and push a deduped diagnostic,
 * matching {@link makeSecurityBar}. The returned Proxy identity is cached per
 * `slotId|feedKey` for the bar. `feed` is the composite key the caller built
 * from the resolved `(symbol, interval)`; `runner.interval` is the bare
 * interval used for the capability check and diagnostic text.
 *
 * `isDifferentSymbol` (`true` when the resolved symbol differs from the chart
 * symbol) gates the all-NaN `multi-symbol-not-supported` fallback BEFORE the
 * timeframe gate, mirroring {@link makeSecurityBar}'s order exactly.
 *
 * @since 0.7
 * @stable
 * @example
 *     // const trend = makeSecurityExprSeries(ctx, runner, "1W", false);
 *     const requested = "1W";
 *     void requested;
 */
export function makeSecurityExprSeries(
    ctx: RuntimeContext,
    runner: SecurityExprRunner,
    feed: string,
    isDifferentSymbol: boolean,
): Series<number> {
    const cacheKey = `${runner.slotId}|${feed}`;
    const cache = ctx.requestSecurityExprSeries;
    const existing = cache?.get(cacheKey);
    if (existing !== undefined) return existing;

    const secondary = resolveSecondaryOrDiagnose(
        ctx,
        runner.slotId,
        feed,
        runner.interval,
        isDifferentSymbol,
    );
    const finer = secondaryIsFinerThanMain(ctx, runner.interval);
    const series =
        secondary === undefined
            ? makeNanNumberSeries()
            : makeAlignedSeriesProxy(ctx, () =>
                  getOrAlign(
                      ascendingBarsFor(ctx, secondary),
                      ascendingValues(runner.output),
                      ascendingBarsFor(ctx, ctx.stream),
                      finer,
                  ),
              );
    cache?.set(cacheKey, series);
    return series;
}

/**
 * The expression form under a host's roster. The unit mounts on its first call,
 * with the symbol and interval the inputs have now; the manifest knows only
 * their defaults, and lists no unit at all for the chart's own timeframe. The
 * own symbol on the own timeframe folds the main stream.
 *
 * A bar on which the callback threw throws here, in the main step that reads it
 * or is the first after it: a value a script trades on is never a silent `NaN`.
 *
 * @since 1.23
 * @internal
 * @example
 *     // const trend = makeRosterExprSeries(ctx, roster, "s#0", "NASDAQ:QQQ", "", expr);
 */
export function makeRosterExprSeries(
    ctx: RuntimeContext,
    roster: MountedSecurityRoster,
    slotId: string,
    symbol: string | undefined,
    interval: string,
    expr: SecurityExpr,
): Series<number> {
    const feed = feedKey(symbol, interval);
    const source =
        feed === ""
            ? ctx.stream
            : resolveSecondaryOrDiagnose(ctx, slotId, feed, interval, symbol !== undefined);
    if (source === undefined) return makeNanNumberSeries();
    const key = `${ctx.slotIdPrefix ?? ""}${slotId}|${feed}`;
    const finer = secondaryIsFinerThanMain(ctx, source.interval);
    let runner = roster.runners.get(key);
    if (runner === undefined) {
        const mounted = createSecurityExprRunner({
            slotId,
            symbol: source.bar.symbol,
            interval: source === ctx.stream ? source.bar.interval : source.interval,
            capacity: ctx.stream.ohlcv.close.capacity,
            outputCapacity: source.ohlcv.close.capacity,
            parent: ctx,
        });
        runner = {
            ...mounted,
            failures: new Map(),
            series: makeRingSeriesProxy(ctx, slotId, feed, source, mounted.output, finer),
        };
        roster.runners.set(key, runner);
        roster.byFeed.set(feed, [...(roster.byFeed.get(feed) ?? []), runner]);
    }
    captureAndCatchUp(runner, expr, source);
    throwFailure(
        runner,
        source.ohlcv.time.at(alignedAge(ctx.stream.ohlcv.time, source.ohlcv.time, 0, finer)),
        ctx.stream.bar.time,
    );
    return runner.series;
}

// A main bar that reads a failed bar throws every time. A failed bar that no
// main bar reads itself (a weekend of crypto) still left its mark on the
// averages, so the first main bar after it throws, on every step of that bar.
function throwFailure(runner: RosterExprRunner, readTime: number, mainTime: number): void {
    let found: SecurityExprFailure | undefined;
    for (const [time, failure] of runner.failures) {
        if (!(time <= readTime)) continue;
        failure.thrownAt ??= mainTime;
        if (time === readTime || failure.thrownAt === mainTime) found ??= failure;
    }
    if (found !== undefined) throw found.error;
}

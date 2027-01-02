// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { Series } from "@invinite-org/chartlang-core";
import { feedKey } from "@invinite-org/chartlang-core";

import type { Float64RingBuffer } from "../ringBuffer.js";
import { type StreamState, createStreamState } from "../streamState.js";
import type { SecurityExprFailure, SecurityExprRunner } from "./securityExprRunner.js";

/**
 * One secondary feed a host supplies. `symbol` and `interval` are the strings
 * the SCRIPT passes to `request.security` with its current inputs (`symbol`
 * omitted: the chart's own instrument; `interval: ""`: the chart's own
 * timeframe). `barInterval` is the real interval of the feed's bars.
 *
 * @since 1.23
 * @stable
 * @example
 *     const feed: SecurityFeed = { symbol: "NASDAQ:QQQ", interval: "", barInterval: "1D" };
 *     void feed;
 */
export type SecurityFeed = Readonly<{
    symbol?: string;
    interval: string;
    barInterval: string;
}>;

/**
 * The feeds of a script as its host resolved them, instead of the ones the
 * compiled manifest lists (which know an input's default, not its value).
 *
 * @since 1.23
 * @stable
 * @example
 *     const roster: SecurityRoster = {
 *         feeds: [{ symbol: "NASDAQ:QQQ", interval: "", barInterval: "1D" }],
 *         ownSymbols: ["NASDAQ:TQQQ"],
 *     };
 *     void roster;
 */
export type SecurityRoster = Readonly<{
    feeds: ReadonlyArray<SecurityFeed>;
    /** Spellings that mean the chart's own instrument, besides its ticker and `""`. */
    ownSymbols: ReadonlyArray<string>;
    /**
     * Bars to keep per feed of another symbol (at least the script's own
     * lookback is kept). Such a feed can have more bars than the main stream
     * in the same span of time, and a host may feed it ahead.
     */
    foreignBars?: number;
}>;

/**
 * An expression unit under a roster, with the series its callsite returns.
 *
 * @since 1.23
 * @internal
 * @example
 *     // const unit = ctx.securityRoster?.runners.get("s#0|NASDAQ:QQQ@");
 */
export type RosterExprRunner = SecurityExprRunner &
    Readonly<{ failures: Map<number, SecurityExprFailure>; series: Series<number> }>;

/**
 * A mounted {@link SecurityRoster}. One object, shared by the primary script,
 * its dependencies and its named exports. Expression units mount on their first
 * call, so they follow the inputs; `runners` is keyed by callsite and feed.
 *
 * @since 1.23
 * @internal
 * @example
 *     // ctx.securityRoster?.byFeed.get("NASDAQ:QQQ@1W");
 */
export type MountedSecurityRoster = Readonly<{
    ownSymbols: ReadonlySet<string>;
    runners: Map<string, RosterExprRunner>;
    byFeed: Map<string, SecurityExprRunner[]>;
    /**
     * Time of the first bar each stream of ANOTHER symbol ever got (`NaN`: none
     * yet); later ones push it out of the ring. The own symbol's are not here:
     * its higher timeframes go into the warm-up ahead of the main bars and are
     * known to read `NaN` there.
     */
    firstTimes: Map<StreamState, number>;
}>;

/**
 * The symbol a request is keyed under: `undefined` for the chart's own
 * instrument (omitted, its ticker, or one of `ownSymbols`), else the string as
 * written. Strings are compared as they are; only the host knows aliases.
 *
 * @since 1.23
 * @internal
 * @example
 *     resolveFeedSymbol("NASDAQ:TQQQ", "TQQQ", new Set(["NASDAQ:TQQQ"])); // undefined
 */
export function resolveFeedSymbol(
    symbol: string | undefined,
    chartSymbol: string,
    ownSymbols?: ReadonlySet<string>,
): string | undefined {
    if (symbol === undefined || symbol === chartSymbol) return undefined;
    return ownSymbols?.has(symbol) === true ? undefined : symbol;
}

/**
 * Create the streams of a roster and its shared expression registry.
 *
 * @since 1.23
 * @internal
 * @example
 *     // const { streams, mounted } = mountSecurityRoster(roster, "TQQQ", 64);
 */
export function mountSecurityRoster(
    roster: SecurityRoster,
    chartSymbol: string,
    capacity: number,
): Readonly<{ streams: Map<string, StreamState>; mounted: MountedSecurityRoster }> {
    const ownSymbols = new Set([...roster.ownSymbols, ""]);
    const streams = new Map<string, StreamState>();
    const firstTimes = new Map<StreamState, number>();
    for (const feed of roster.feeds) {
        const symbol = resolveFeedSymbol(feed.symbol, chartSymbol, ownSymbols);
        // The own instrument on the own timeframe is the main stream.
        if (symbol === undefined && feed.interval === "") continue;
        const key = feedKey(symbol, feed.interval);
        if (streams.has(key)) continue;
        const stream = createStreamState({
            interval: feed.barInterval,
            capacity:
                symbol === undefined
                    ? capacity
                    : Math.max(capacity, roster.foreignBars ?? capacity),
            symbol: symbol ?? chartSymbol,
        });
        streams.set(key, stream);
        if (symbol !== undefined) firstTimes.set(stream, Number.NaN);
    }
    return {
        streams,
        mounted: { ownSymbols, runners: new Map(), byFeed: new Map(), firstTimes },
    };
}

/**
 * Age of the secondary bar that main bar `n` reads, `-1` for none. The rule of
 * `alignHtfSeriesToLtf` for one bar, without materialising either ring: the
 * newest secondary bar that opened at or before the main bar, or, for a `finer`
 * stream, before the next main bar.
 *
 * @since 1.23
 * @internal
 * @example
 *     // const age = alignedAge(main.ohlcv.time, secondary.ohlcv.time, 0, false);
 */
export function alignedAge(
    mainTimes: Float64RingBuffer,
    secondaryTimes: Float64RingBuffer,
    n: number,
    finer: boolean,
): number {
    if (n >= mainTimes.length) return -1;
    const bound = finer && n === 0 ? Number.POSITIVE_INFINITY : mainTimes.at(finer ? n - 1 : n);
    const visible = (age: number): boolean => {
        const time = secondaryTimes.at(age);
        return finer ? time < bound : time <= bound;
    };
    // Times fall with the age, and live the newest bar is the one.
    if (visible(0)) return 0;
    let low = 1;
    let high = secondaryTimes.length;
    while (low < high) {
        const middle = (low + high) >> 1;
        if (visible(middle)) high = middle;
        else low = middle + 1;
    }
    return low < secondaryTimes.length ? low : -1;
}

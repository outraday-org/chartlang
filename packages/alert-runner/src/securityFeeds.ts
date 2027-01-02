// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { type ScriptManifest, feedKey } from "@invinite-org/chartlang-core";
import type { SecurityFeed, SecurityRoster } from "@invinite-org/chartlang-host-quickjs";

import { AlertRunnerError } from "./errors.js";
import { intervalMs } from "./interval.js";
import type { AlertBar } from "./types.js";

/**
 * Bars kept per feed of another symbol. It can have more bars than the alert's
 * own symbol in the same span of time (crypto over a weekend), and the warm-up
 * feeds it up to one chunk ahead, so the script's own lookback is not enough.
 *
 * @since 1.6
 * @internal
 * @example
 *     void FOREIGN_FEED_BARS; // 5000
 */
export const FOREIGN_FEED_BARS = 5_000;

/** Bars another symbol may be fed ahead of the main bar that reads it. */
const MAX_BARS_AHEAD = 1_000;

/**
 * A stream the caller feeds: what its bars carry, and whether they are another
 * symbol's.
 *
 * @since 1.6
 * @internal
 * @example
 *     const stream: FeedStream = {
 *         key: "NASDAQ:QQQ@",
 *         symbol: "NASDAQ:QQQ",
 *         barInterval: "1D",
 *         foreign: true,
 *     };
 *     void stream;
 */
export type FeedStream = Readonly<{
    key: string;
    symbol: string;
    barInterval: string;
    foreign: boolean;
}>;

/**
 * `true` when a feed names another instrument than the alert's own.
 * `ownSymbols` must hold the alert's ticker.
 *
 * @since 1.6
 * @internal
 * @example
 *     isForeignFeed({ symbol: "QQQ", interval: "", barInterval: "1D" }, ["TQQQ"]); // true
 */
export function isForeignFeed(feed: SecurityFeed, ownSymbols: ReadonlyArray<string>): boolean {
    return feed.symbol !== undefined && feed.symbol !== "" && !ownSymbols.includes(feed.symbol);
}

function refuse(message: string): never {
    throw new AlertRunnerError("invalid-argument", message);
}

function assertFeed(feed: SecurityFeed, mainInterval: string, foreign: boolean): void {
    const what = `securityFeeds: ${JSON.stringify(feedKey(feed.symbol, feed.interval))}`;
    const ms = intervalMs(feed.barInterval);
    if (ms !== intervalMs(feed.interval === "" ? mainInterval : feed.interval)) {
        refuse(`${what} has bars of ${JSON.stringify(feed.barInterval)}`);
    }
    // A finer bar fed ahead in the warm-up would be read before its time.
    if (foreign && ms < intervalMs(mainInterval)) {
        refuse(`${what} is finer than the alert's interval ${JSON.stringify(mainInterval)}`);
    }
}

/**
 * The feeds of a runner: the roster for the runtime (absent without
 * `securityFeeds`) and the streams the caller may feed, by every key that names
 * them. Two spellings of the own symbol share one stream; the own symbol on the
 * alert's own timeframe is the main stream and takes no feed.
 *
 * @since 1.6
 * @internal
 * @example
 *     declare const manifest: Parameters<typeof resolveFeeds>[0]["manifest"];
 *     const { streams } = resolveFeeds({ manifest, interval: "1D", ticker: "TQQQ" });
 *     void streams.get("1W");
 */
export function resolveFeeds(
    opts: Readonly<{
        manifest: ScriptManifest;
        interval: string;
        ticker: string;
        securityFeeds?: ReadonlyArray<SecurityFeed> | undefined;
        ownSymbols?: ReadonlyArray<string> | undefined;
    }>,
): Readonly<{ roster?: SecurityRoster; streams: ReadonlyMap<string, FeedStream> }> {
    const { manifest, interval, ticker, securityFeeds } = opts;
    const streams = new Map<string, FeedStream>();
    if (securityFeeds === undefined) {
        if (opts.ownSymbols !== undefined) refuse("ownSymbols needs securityFeeds");
        for (const name of manifest.requestedIntervals) {
            streams.set(name, { key: name, symbol: ticker, barInterval: name, foreign: false });
        }
        return { streams };
    }
    const ownSymbols = [...new Set([ticker, ...(opts.ownSymbols ?? [])])];
    for (const feed of securityFeeds) {
        const foreign = isForeignFeed(feed, ownSymbols);
        assertFeed(feed, interval, foreign);
        const key = feedKey(foreign ? feed.symbol : undefined, feed.interval);
        if (key === "") continue;
        const stream = streams.get(key) ?? {
            key,
            symbol: foreign ? (feed.symbol as string) : ticker,
            barInterval: feed.barInterval,
            foreign,
        };
        streams.set(key, stream);
        streams.set(feedKey(feed.symbol, feed.interval), stream);
    }
    return {
        roster: { feeds: securityFeeds, ownSymbols, foreignBars: FOREIGN_FEED_BARS },
        streams,
    };
}

/**
 * End of the warm-up chunk of main bars that starts at `start`: `size` bars, or
 * fewer when another symbol has so many bars in that span that the first main
 * bar's value would leave the ring before it is read.
 *
 * @since 1.6
 * @internal
 * @example
 *     declare const bars: ReadonlyArray<AlertBar>;
 *     const end = chunkEnd(bars, 0, 25, []);
 *     void end;
 */
export function chunkEnd(
    bars: ReadonlyArray<AlertBar>,
    start: number,
    size: number,
    foreign: ReadonlyArray<Readonly<{ bars: ReadonlyArray<AlertBar>; next: number }>>,
): number {
    const first = (bars[start] as AlertBar).time;
    let end = Math.min(start + size, bars.length);
    for (const feed of foreign) {
        let ahead = feed.next;
        while (ahead < feed.bars.length && (feed.bars[ahead] as AlertBar).time <= first) ahead += 1;
        const limit = feed.bars[ahead + MAX_BARS_AHEAD]?.time ?? Number.POSITIVE_INFINITY;
        while (end - 1 > start && (bars[end - 1] as AlertBar).time >= limit) end -= 1;
    }
    return end;
}

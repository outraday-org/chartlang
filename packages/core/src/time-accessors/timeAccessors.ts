// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { Time } from "../types.js";

const sentinel = (name: string): never => {
    throw new Error(`${name} called outside an active script step`);
};

/**
 * Calendar accessors over a `Time` epoch (UTC ms since epoch). Each accessor
 * is a pure function of an explicit `Time` plus an optional IANA timezone
 * string; the default `tz` is the active mount's `syminfo.timezone`, falling
 * back to `"UTC"` when that is empty. Authors never touch `Date`/`Intl` (both
 * are banned on the script path) — the runtime owns the epoch math.
 *
 * Fixed offsets and the bundled exchange zones (e.g. `"America/New_York"`)
 * resolve with daylight saving; any other name counts as UTC plus a one-time
 * diagnostic.
 *
 * The runtime replaces this compile-time callable hole with a real namespace
 * through `ComputeContext.time`.
 *
 * @since 1.5
 * @stable
 * @example
 *     const ns: typeof time = time;
 *     void ns;
 */
export const time = Object.freeze({
    /**
     * Calendar year of `t` (e.g. `2024`).
     *
     * @since 1.5
     * @stable
     * @example
     *     const fn: typeof time.year = time.year;
     *     void fn;
     */
    year(_t: Time, _tz?: string): number {
        return sentinel("time.year");
    },

    /**
     * Calendar month of `t`, `1..12`.
     *
     * @since 1.5
     * @stable
     * @example
     *     const fn: typeof time.month = time.month;
     *     void fn;
     */
    month(_t: Time, _tz?: string): number {
        return sentinel("time.month");
    },

    /**
     * Day of the month of `t`, `1..31`.
     *
     * @since 1.5
     * @stable
     * @example
     *     const fn: typeof time.dayofmonth = time.dayofmonth;
     *     void fn;
     */
    dayofmonth(_t: Time, _tz?: string): number {
        return sentinel("time.dayofmonth");
    },

    /**
     * Day of the week of `t`, following Pine's convention `1=Sunday .. 7=Saturday`
     * (note: NOT the ISO `1=Monday` convention).
     *
     * @since 1.5
     * @stable
     * @example
     *     const fn: typeof time.dayofweek = time.dayofweek;
     *     void fn;
     */
    dayofweek(_t: Time, _tz?: string): number {
        return sentinel("time.dayofweek");
    },

    /**
     * Hour-of-day of `t`, `0..23`.
     *
     * @since 1.5
     * @stable
     * @example
     *     const fn: typeof time.hour = time.hour;
     *     void fn;
     */
    hour(_t: Time, _tz?: string): number {
        return sentinel("time.hour");
    },

    /**
     * Minute-of-hour of `t`, `0..59`.
     *
     * @since 1.5
     * @stable
     * @example
     *     const fn: typeof time.minute = time.minute;
     *     void fn;
     */
    minute(_t: Time, _tz?: string): number {
        return sentinel("time.minute");
    },

    /**
     * Second-of-minute of `t`, `0..59`.
     *
     * @since 1.5
     * @stable
     * @example
     *     const fn: typeof time.second = time.second;
     *     void fn;
     */
    second(_t: Time, _tz?: string): number {
        return sentinel("time.second");
    },

    /**
     * Build a `Time` (UTC ms epoch) from calendar fields. `month` is `1..12`
     * and `day` is `1..31`; `hour`/`minute`/`second` default to `0`. The
     * fields are interpreted in `tz` (default `syminfo.timezone`, fallback
     * `"UTC"`). A local time skipped by a clock change moves forward by the
     * skipped amount; a repeated one resolves to its first occurrence.
     *
     * @since 1.5
     * @stable
     * @example
     *     const fn: typeof time.timestamp = time.timestamp;
     *     void fn;
     */
    timestamp(
        _year: number,
        _month: number,
        _day: number,
        _hour?: number,
        _minute?: number,
        _second?: number,
        _tz?: string,
    ): Time {
        return sentinel("time.timestamp");
    },

    /**
     * Host-injected wall-clock time as a UTC ms epoch. The runtime reads the
     * active mount's `now` provider at call time; unlike the calendar accessors
     * this is intentionally not a deterministic function of bar data.
     *
     * @since 1.7
     * @stable
     * @example
     *     const fn: typeof time.now = time.now;
     *     void fn;
     */
    now(): Time {
        return sentinel("time.now");
    },

    /**
     * Close timestamp of the bar that starts at `t` — Pine's no-arg
     * `time_close()`. When `t` identifies the CURRENT bar and the host supplied
     * that bar's real close instant (`Bar.closeTime`), this returns that
     * instant, so a `1D` NASDAQ bar reports its 16:00 America/New_York close
     * and an early-close day reports 13:00. Otherwise it falls back to
     * `t + interval`, where the interval is the active bar's
     * `timeframe.inSeconds` the runtime reads internally (mirroring Pine's
     * "current bar's interval" without an explicit interval argument). A
     * historical `t`, an absent close fact and a malformed one all take that
     * fallback. `tz` is accepted for surface symmetry with the other `time.*`
     * accessors.
     *
     * @since 1.5
     * @stable
     * @example
     *     const fn: typeof time.timeClose = time.timeClose;
     *     void fn;
     */
    timeClose(_t: Time, _tz?: string): Time {
        return sentinel("time.timeClose");
    },
});

/**
 * Static type of the `time` namespace. Runtime implementations satisfy this
 * shape structurally when installed on `ComputeContext.time`.
 *
 * @since 1.5
 * @stable
 * @example
 *     const ns: TimeNamespace = time;
 *     void ns;
 */
export type TimeNamespace = typeof time;

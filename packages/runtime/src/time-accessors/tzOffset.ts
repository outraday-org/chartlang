// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
//
// The single source of the chartlang timezone determinism policy: UTC and
// explicit fixed offsets parse to a minute shift, exchange zones read the
// committed transition table (`tzTable.generated.ts`), and every other name
// resolves to UTC + a `dstUnsupported` flag — NEVER an `Intl` lookup (whose
// output varies by host ICU/tz-data version).

import { TZ_ALIASES, TZ_GAPS, TZ_TABLES } from "./tzTable.generated.js";

/** UTC-equivalent zone names that resolve to a zero offset. */
const UTC_ALIASES = new Set(["", "UTC", "ETC/UTC", "GMT", "Z"]);

/**
 * The resolution of a timezone string to a UTC offset in minutes.
 * `dstUnsupported` is `true` when the lookup does not know the name — callers
 * then use the `0` offset AND raise a one-time `tz-dst-unsupported` diagnostic.
 *
 * @since 1.5
 * @stable
 * @example
 *     // import type { ResolvedOffset } from "@invinite-org/chartlang-runtime";
 *     // const o: ResolvedOffset = { offsetMin: 0, dstUnsupported: false };
 */
export type ResolvedOffset = { readonly offsetMin: number; readonly dstUnsupported: boolean };

const UTC: ResolvedOffset = { offsetMin: 0, dstUnsupported: false };
const DST_UNSUPPORTED: ResolvedOffset = { offsetMin: 0, dstUnsupported: true };

// `+HH:MM` / `-HH:MM` / `+HHMM` / `+HH` — a leading sign then 1-2 hour digits
// and optional 2 minute digits.
const SIGNED_OFFSET = /^([+-])(\d{1,2})(?::?(\d{2}))?$/;
// `UTC±H[:MM]` / `GMT±H[:MM]` — the offset has the same sign as the number.
const UTC_PREFIXED = /^(?:UTC|GMT)([+-]\d{1,2}(?::?\d{2})?)$/;
// `Etc/GMT±H` — POSIX-style, the sign is INVERTED (`Etc/GMT-5` is UTC+5).
const ETC_GMT = /^ETC\/GMT([+-])(\d{1,2})$/;

function parseSignedOffset(value: string): number | null {
    const match = SIGNED_OFFSET.exec(value);
    if (match === null) return null;
    const hours = Number(match[2]);
    const minutes = match[3] === undefined ? 0 : Number(match[3]);
    if (hours > 23 || minutes > 59) return null;
    const magnitude = hours * 60 + minutes;
    return match[1] === "-" ? -magnitude : magnitude;
}

/**
 * Resolve a fixed-offset timezone string. UTC aliases and explicit fixed
 * offsets (`±HH:MM`, `UTC±H`, `Etc/GMT±H`) parse to integer minutes; any other
 * name, exchange zones included, returns the zero offset flagged
 * `dstUnsupported`. Use {@link offsetMinutesAt} to resolve any zone at an
 * instant. Pure — never calls `Intl`, so the result is byte-reproducible across
 * hosts.
 *
 * @since 1.5
 * @stable
 * @example
 *     // import { resolveOffsetMinutes } from "@invinite-org/chartlang-runtime";
 *     // resolveOffsetMinutes("+05:30"); // { offsetMin: 330, dstUnsupported: false }
 *     // resolveOffsetMinutes("America/New_York"); // { offsetMin: 0, dstUnsupported: true }
 */
export function resolveOffsetMinutes(tz: string): ResolvedOffset {
    const normalized = tz.trim().toUpperCase();
    if (UTC_ALIASES.has(normalized)) return UTC;

    const signed = parseSignedOffset(normalized);
    if (signed !== null) return { offsetMin: signed, dstUnsupported: false };

    const utcPrefixed = UTC_PREFIXED.exec(normalized);
    if (utcPrefixed !== null) {
        const minutes = parseSignedOffset(utcPrefixed[1]);
        if (minutes !== null) return { offsetMin: minutes, dstUnsupported: false };
    }

    const etcGmt = ETC_GMT.exec(normalized);
    if (etcGmt !== null) {
        const hours = Number(etcGmt[2]);
        if (hours <= 23) {
            // POSIX inverts the sign: `Etc/GMT-5` is UTC+5.
            const magnitude = hours * 60;
            return { offsetMin: etcGmt[1] === "-" ? magnitude : -magnitude, dstUnsupported: false };
        }
    }

    return DST_UNSUPPORTED;
}

const MINUTE_MS = 60_000;

/** One zone's decoded table. `offsets[i]` applies before transition `i`. */
type ZoneTable = Readonly<{
    /** UTC instants of the transitions, in ms. */
    utcMs: Float64Array;
    /** Wall-clock ms from which `localToUtcMs` uses the offset after transition `i`. */
    localMs: Float64Array;
    /** UTC offsets in minutes, one more than there are transitions. */
    offsets: Int16Array;
}>;

const decodedTables = new Map<string, ZoneTable>();

/** Decode the format documented on `TZ_TABLES`. */
function decodeTable(encoded: string): ZoneTable {
    const [offsetPart, states, gapPart] = encoded.split("|");
    const distinct = offsetPart.split(" ").map((offset) => Number.parseInt(offset, 36));
    const gaps = TZ_GAPS.split(" ");
    const count = gapPart.length / 2;
    const utcMs = new Float64Array(count);
    const localMs = new Float64Array(count);
    const offsets = new Int16Array(count + 1);
    offsets[0] = distinct[0];
    let atMin = 0;
    for (let i = 0; i < count; i += 1) {
        const period = i + 1;
        offsets[period] =
            period < states.length
                ? distinct[Number.parseInt(states[period], 36)]
                : offsets[period - 2];
        atMin += Number.parseInt(gaps[Number.parseInt(gapPart.slice(2 * i, 2 * i + 2), 36)], 36);
        utcMs[i] = atMin * MINUTE_MS;
        // The larger offset keeps the old one in force through a gap (shifting
        // the skipped time forward) and through an overlap (its first pass).
        localMs[i] = (atMin + Math.max(offsets[i], offsets[period])) * MINUTE_MS;
    }
    return { utcMs, localMs, offsets };
}

function findTable(tz: string): ZoneTable | undefined {
    const name = tz.trim().toUpperCase();
    const zone = TZ_ALIASES[name] ?? name;
    const known = decodedTables.get(zone);
    if (known !== undefined) return known;
    const encoded: string | undefined = TZ_TABLES[zone];
    if (encoded === undefined) return undefined;
    const table = decodeTable(encoded);
    decodedTables.set(zone, table);
    return table;
}

/** How many entries of the ascending `instants` are at or before `ms` (`NaN`: none). */
function countReached(instants: Float64Array, ms: number): number {
    let low = 0;
    let high = instants.length;
    while (low < high) {
        const middle = (low + high) >>> 1;
        if (instants[middle] <= ms) low = middle + 1;
        else high = middle;
    }
    return low;
}

/**
 * The UTC offset of `tz` at one instant. Exchange zones follow the bundled
 * transition table, which covers 1970-2050: earlier instants use the zone's
 * first offset, later ones its last, so dates after 2050 have no DST changes.
 * Fixed offsets resolve as in {@link resolveOffsetMinutes}. `dstUnsupported`
 * means the name is neither a fixed offset nor in the table. Names match
 * case-insensitively after trimming. Never throws: a `NaN` instant yields the
 * zone's first offset. Pure — no `Intl`, no `Date`.
 *
 * @since 1.19
 * @stable
 * @example
 *     // offsetMinutesAt("America/New_York", 1_767_225_600_000); // January 2026
 *     // → { offsetMin: -300, dstUnsupported: false }
 */
export function offsetMinutesAt(tz: string, utcMs: number): ResolvedOffset {
    const table = findTable(tz);
    if (table === undefined) return resolveOffsetMinutes(tz);
    return {
        offsetMin: table.offsets[countReached(table.utcMs, utcMs)],
        dstUnsupported: false,
    };
}

/**
 * Convert a wall-clock time in `tz` to UTC ms; the inverse of
 * {@link offsetMinutesAt}. `localMs` is the wall clock written as if it were
 * UTC. A time skipped by a forward change moves forward by the skipped amount
 * (02:30 becomes 03:30); a time that occurs twice resolves to its first
 * occurrence. A non-finite `localMs` yields `NaN`. Unknown names count as UTC
 * and are flagged `dstUnsupported`. Pure — no `Intl`, no `Date`.
 *
 * @since 1.19
 * @stable
 * @example
 *     // 09:30 on 2026-01-02 in New York is 14:30 UTC.
 *     // localToUtcMs("America/New_York", 1_767_346_200_000);
 *     // → { utcMs: 1_767_364_200_000, dstUnsupported: false }
 */
export function localToUtcMs(
    tz: string,
    localMs: number,
): Readonly<{ utcMs: number; dstUnsupported: boolean }> {
    const table = findTable(tz);
    const { offsetMin, dstUnsupported } =
        table === undefined
            ? resolveOffsetMinutes(tz)
            : {
                  offsetMin: table.offsets[countReached(table.localMs, localMs)],
                  dstUnsupported: false,
              };
    const utcMs = Number.isFinite(localMs) ? localMs - offsetMin * MINUTE_MS : Number.NaN;
    return { utcMs, dstUnsupported };
}

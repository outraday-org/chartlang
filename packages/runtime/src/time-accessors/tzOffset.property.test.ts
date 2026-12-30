// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { localToUtcMs, offsetMinutesAt } from "./tzOffset.js";
import { TZ_ALIASES, TZ_TABLES } from "./tzTable.generated.js";

const ZONES = [...Object.keys(TZ_TABLES), ...Object.keys(TZ_ALIASES)];
const MINUTE = 60_000;
const DAY = 1440 * MINUTE;

function offsetAt(zone: string, utcMs: number): number {
    return offsetMinutesAt(zone, utcMs).offsetMin;
}

/** Instants where the table changes offset between `from` and `to`. */
function transitionsBetween(zone: string, from: number, to: number): number[] {
    const found: number[] = [];
    for (let start = from; start < to; start += 5 * DAY) {
        let before = start;
        let after = start + 5 * DAY;
        const offset = offsetAt(zone, before);
        if (offsetAt(zone, after) === offset) continue;
        while (after - before > MINUTE) {
            const middle = before + Math.floor((after - before) / MINUTE / 2) * MINUTE;
            if (offsetAt(zone, middle) === offset) before = middle;
            else after = middle;
        }
        found.push(after);
    }
    return found;
}

/**
 * The round trip returns the instant itself, or, for the second pass of an
 * overlap, the earlier instant that shows the same wall clock.
 */
function expectRoundTrip(zone: string, utcMs: number): void {
    const localMs = utcMs + offsetAt(zone, utcMs) * MINUTE;
    const back = localToUtcMs(zone, localMs).utcMs;
    if (back === utcMs) return;
    expect(back, `${zone} at ${utcMs}`).toBeLessThan(utcMs);
    expect(back + offsetAt(zone, back) * MINUTE, `${zone} at ${utcMs}`).toBe(localMs);
}

function intlOffsetReader(zone: string): (utcMs: number) => number {
    const format = new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        hourCycle: "h23",
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
    });
    return (utcMs) => {
        const parts = new Map<string, number>();
        for (const { type, value } of format.formatToParts(utcMs)) parts.set(type, Number(value));
        const part = (type: string): number => parts.get(type) ?? Number.NaN;
        const local = Date.UTC(
            part("year"),
            part("month") - 1,
            part("day"),
            part("hour"),
            part("minute"),
        );
        return (local - utcMs) / MINUTE;
    };
}

describe("timezone round trip", () => {
    it("utc -> local -> utc is the identity outside overlaps (random instants)", () => {
        fc.assert(
            fc.property(
                fc.constantFrom(...ZONES),
                fc.integer({ min: 0, max: Date.UTC(2060, 0, 1) }),
                expectRoundTrip,
            ),
            { numRuns: 2_000 },
        );
    });

    it("holds around every transition of every zone", () => {
        for (const zone of ZONES) {
            for (const at of transitionsBetween(zone, 0, Date.UTC(2051, 0, 1))) {
                for (const minutes of [-90, -60, -30, -1, 0, 1, 30, 59, 60, 90]) {
                    expectRoundTrip(zone, at + minutes * MINUTE);
                }
            }
        }
    });
});

// The proof that the committed table is right: `tz:gate` cannot re-derive it on
// a Node with other tzdata. 2007-2024 is identical in every supported release.
describe("table matches Intl over 2007-2024", () => {
    const from = Date.UTC(2007, 0, 1);
    const to = Date.UTC(2025, 0, 1) - 5 * DAY;

    it.each(ZONES)("%s", (zone) => {
        const intlOffset = intlOffsetReader(zone);
        const instants: number[] = [];
        for (let at = from; at < to; at += 5 * DAY) instants.push(at);
        for (const at of transitionsBetween(zone, from, to)) instants.push(at - MINUTE, at);
        const mismatches = instants.filter((at) => offsetAt(zone, at) !== intlOffset(at));
        expect(mismatches).toEqual([]);
    });

    it("every zone at random instants", () => {
        fc.assert(
            fc.property(fc.integer({ min: from, max: to }), (at) => {
                const minute = at - (at % MINUTE);
                for (const zone of ZONES) {
                    expect(offsetAt(zone, minute), zone).toBe(intlOffsetReader(zone)(minute));
                }
            }),
        );
    });
});

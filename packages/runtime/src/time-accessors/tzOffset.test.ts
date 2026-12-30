// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { describe, expect, it } from "vitest";

import { localToUtcMs, offsetMinutesAt, resolveOffsetMinutes } from "./tzOffset.js";

describe("resolveOffsetMinutes — UTC aliases", () => {
    it.each(["", "UTC", "Etc/UTC", "GMT", "Z", "  utc  ", "z"])(
        "resolves %j to a zero offset",
        (tz) => {
            expect(resolveOffsetMinutes(tz)).toEqual({ offsetMin: 0, dstUnsupported: false });
        },
    );
});

describe("resolveOffsetMinutes — explicit fixed offsets", () => {
    it("parses +HH:MM", () => {
        expect(resolveOffsetMinutes("+05:30")).toEqual({ offsetMin: 330, dstUnsupported: false });
    });

    it("parses -HH:MM", () => {
        expect(resolveOffsetMinutes("-08:00")).toEqual({ offsetMin: -480, dstUnsupported: false });
    });

    it("parses +HHMM (no colon)", () => {
        expect(resolveOffsetMinutes("+0545")).toEqual({ offsetMin: 345, dstUnsupported: false });
    });

    it("parses +HH (hours only)", () => {
        expect(resolveOffsetMinutes("+5")).toEqual({ offsetMin: 300, dstUnsupported: false });
    });

    it("parses UTC±H", () => {
        expect(resolveOffsetMinutes("UTC+5")).toEqual({ offsetMin: 300, dstUnsupported: false });
        expect(resolveOffsetMinutes("GMT-3:30")).toEqual({
            offsetMin: -210,
            dstUnsupported: false,
        });
    });

    it("parses Etc/GMT±H with the inverted POSIX sign", () => {
        // Etc/GMT-5 is UTC+5.
        expect(resolveOffsetMinutes("Etc/GMT-5")).toEqual({
            offsetMin: 300,
            dstUnsupported: false,
        });
        expect(resolveOffsetMinutes("Etc/GMT+8")).toEqual({
            offsetMin: -480,
            dstUnsupported: false,
        });
    });
});

describe("resolveOffsetMinutes — rejected to UTC + dstUnsupported", () => {
    it.each([
        "America/New_York",
        "Europe/London",
        "Asia/Kolkata",
        "+25:00", // hour out of range
        "+05:99", // minute out of range
        "UTC+30", // UTC-prefixed hour out of range
        "Etc/GMT-30", // Etc hour out of range
        "garbage",
    ])("flags %j as DST-unsupported with a zero offset", (tz) => {
        expect(resolveOffsetMinutes(tz)).toEqual({ offsetMin: 0, dstUnsupported: true });
    });
});

const MINUTE = 60_000;
const NEW_YORK = "America/New_York";

function offsetAt(tz: string, utcMs: number): number {
    const { offsetMin, dstUnsupported } = offsetMinutesAt(tz, utcMs);
    expect(dstUnsupported).toBe(false);
    return offsetMin;
}

describe("offsetMinutesAt — exact transitions", () => {
    it.each([
        ["New York spring 2026", NEW_YORK, Date.UTC(2026, 2, 8, 7), -300, -240],
        ["New York autumn 2026", NEW_YORK, Date.UTC(2026, 10, 1, 6), -240, -300],
        ["London spring 2026", "Europe/London", Date.UTC(2026, 2, 29, 1), 0, 60],
        ["London autumn 2026", "Europe/London", Date.UTC(2026, 9, 25, 1), 60, 0],
        ["Sydney autumn 2026", "Australia/Sydney", Date.UTC(2026, 3, 4, 16), 660, 600],
        ["Sydney spring 2026", "Australia/Sydney", Date.UTC(2026, 9, 3, 16), 600, 660],
        // The US moved DST from April/October to March/November in 2007.
        ["New York spring 2006", NEW_YORK, Date.UTC(2006, 3, 2, 7), -300, -240],
        ["New York autumn 2006", NEW_YORK, Date.UTC(2006, 9, 29, 6), -240, -300],
        ["New York spring 2007", NEW_YORK, Date.UTC(2007, 2, 11, 7), -300, -240],
        ["New York autumn 2007", NEW_YORK, Date.UTC(2007, 10, 4, 6), -240, -300],
        ["Moscow 2011", "Europe/Moscow", Date.UTC(2011, 2, 26, 23), 180, 240],
        ["Moscow 2014", "Europe/Moscow", Date.UTC(2014, 9, 25, 22), 240, 180],
        ["Singapore 1981", "Asia/Singapore", Date.UTC(1981, 11, 31, 16), 450, 480],
        ["Vancouver 2026", "America/Vancouver", Date.UTC(2026, 2, 8, 10), -480, -420],
    ])("%s", (_name, tz, at, before, after) => {
        expect(offsetAt(tz, at - MINUTE)).toBe(before);
        expect(offsetAt(tz, at - 1)).toBe(before);
        expect(offsetAt(tz, at)).toBe(after);
        expect(offsetAt(tz, at + MINUTE)).toBe(after);
    });

    it("keeps Vancouver on UTC-7 after its last transition", () => {
        expect(offsetAt("America/Vancouver", Date.UTC(2026, 11, 15))).toBe(-420);
        expect(offsetAt("America/Vancouver", Date.UTC(2040, 0, 15))).toBe(-420);
    });

    it("answers a zone without DST", () => {
        expect(offsetAt("Asia/Kolkata", Date.UTC(2026, 0, 1))).toBe(330);
        expect(offsetAt("Asia/Kolkata", Date.UTC(2026, 6, 1))).toBe(330);
    });
});

describe("offsetMinutesAt — names", () => {
    it.each([
        ["US/Eastern", NEW_YORK],
        ["US/Central", "America/Chicago"],
        ["US/Mountain", "America/Denver"],
        ["US/Pacific", "America/Los_Angeles"],
        ["Asia/Calcutta", "Asia/Kolkata"],
        ["Europe/Copenhagen", "Europe/Berlin"],
        ["  america/new_york ", NEW_YORK],
    ])("%j answers like %s", (alias, zone) => {
        for (const at of [Date.UTC(2026, 0, 15), Date.UTC(2026, 6, 15)]) {
            expect(offsetAt(alias, at)).toBe(offsetAt(zone, at));
        }
    });

    it.each(["UTC", "", "+05:30", "UTC-3", "Etc/GMT-5"])("delegates fixed offset %j", (tz) => {
        expect(offsetMinutesAt(tz, 0)).toEqual(resolveOffsetMinutes(tz));
    });

    it.each(["Mars/Olympus", "constructor", "__proto__"])("flags unknown name %j", (tz) => {
        expect(offsetMinutesAt(tz, 0)).toEqual({ offsetMin: 0, dstUnsupported: true });
        expect(localToUtcMs(tz, 5)).toEqual({ utcMs: 5, dstUnsupported: true });
    });
});

describe("offsetMinutesAt — outside the table", () => {
    it("uses the first offset before 1970 and the last one after 2050", () => {
        expect(offsetAt(NEW_YORK, Date.UTC(1950, 6, 1))).toBe(-300);
        expect(offsetAt(NEW_YORK, Date.UTC(2050, 6, 1))).toBe(-240);
        expect(offsetAt(NEW_YORK, Date.UTC(2051, 6, 1))).toBe(-300);
    });

    it("never throws on a non-finite instant", () => {
        expect(offsetAt(NEW_YORK, Number.NaN)).toBe(-300);
        expect(offsetAt(NEW_YORK, Number.NEGATIVE_INFINITY)).toBe(-300);
        expect(offsetAt(NEW_YORK, Number.POSITIVE_INFINITY)).toBe(-300);
    });
});

describe("localToUtcMs", () => {
    it.each([
        ["winter", Date.UTC(2026, 0, 2, 9, 30), Date.UTC(2026, 0, 2, 14, 30)],
        ["summer", Date.UTC(2026, 6, 1, 9, 30), Date.UTC(2026, 6, 1, 13, 30)],
        ["last minute before the gap", Date.UTC(2026, 2, 8, 1, 59), Date.UTC(2026, 2, 8, 6, 59)],
        [
            "inside the gap, shifted to 03:30 EDT",
            Date.UTC(2026, 2, 8, 2, 30),
            Date.UTC(2026, 2, 8, 7, 30),
        ],
        ["first minute after the gap", Date.UTC(2026, 2, 8, 3), Date.UTC(2026, 2, 8, 7)],
        [
            "inside the overlap, first 01:30 (EDT)",
            Date.UTC(2026, 10, 1, 1, 30),
            Date.UTC(2026, 10, 1, 5, 30),
        ],
        ["first minute after the overlap", Date.UTC(2026, 10, 1, 2), Date.UTC(2026, 10, 1, 7)],
    ])("New York %s", (_name, local, utc) => {
        expect(localToUtcMs(NEW_YORK, local)).toEqual({ utcMs: utc, dstUnsupported: false });
    });

    it("subtracts a fixed offset", () => {
        expect(localToUtcMs("+05:30", 330 * MINUTE)).toEqual({ utcMs: 0, dstUnsupported: false });
    });

    it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
        "returns NaN for %d",
        (localMs) => {
            for (const tz of [NEW_YORK, "+05:30"]) {
                expect(localToUtcMs(tz, localMs)).toEqual({
                    utcMs: Number.NaN,
                    dstUnsupported: false,
                });
            }
        },
    );
});

// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { Bar } from "@invinite-org/chartlang-core";
import { describe, expect, it, vi } from "vitest";

import { harness } from "../ta/__fixtures__/runPrimitive.js";
import { makeSymInfoView, makeTimeframeView } from "../views/index.js";
import { buildTimeNamespace, createTimeNamespace } from "./timeAccessors.js";

// 2024-01-02T13:45:30Z — a Tuesday.
const FIXTURE = Date.UTC(2024, 0, 2, 13, 45, 30);

function utc() {
    return createTimeNamespace(
        () => "UTC",
        () => 0,
        () => 0,
        () => {},
    );
}

function withReporter() {
    const onDst = vi.fn();
    const time = createTimeNamespace(
        () => "UTC",
        () => 0,
        () => 0,
        onDst,
    );
    return { time, onDst };
}

describe("createTimeNamespace — calendar fields (UTC)", () => {
    const time = utc();

    it("reads each field of the fixture", () => {
        expect(time.year(FIXTURE)).toBe(2024);
        expect(time.month(FIXTURE)).toBe(1);
        expect(time.dayofmonth(FIXTURE)).toBe(2);
        expect(time.hour(FIXTURE)).toBe(13);
        expect(time.minute(FIXTURE)).toBe(45);
        expect(time.second(FIXTURE)).toBe(30);
    });

    it("returns Pine dayofweek (1=Sun..7=Sat)", () => {
        expect(time.dayofweek(FIXTURE)).toBe(3); // Tuesday
        expect(time.dayofweek(Date.UTC(2024, 0, 7))).toBe(1); // Sunday
        expect(time.dayofweek(Date.UTC(2024, 0, 6))).toBe(7); // Saturday
    });

    it("returns NaN for non-finite inputs on every accessor", () => {
        for (const t of [Number.NaN, Number.POSITIVE_INFINITY]) {
            expect(time.year(t)).toBeNaN();
            expect(time.month(t)).toBeNaN();
            expect(time.dayofmonth(t)).toBeNaN();
            expect(time.dayofweek(t)).toBeNaN();
            expect(time.hour(t)).toBeNaN();
            expect(time.minute(t)).toBeNaN();
            expect(time.second(t)).toBeNaN();
            expect(time.timeClose(t)).toBeNaN();
        }
    });
});

describe("createTimeNamespace — tz resolution", () => {
    it("falls back to the mount default then UTC", () => {
        const fromDefault = createTimeNamespace(
            () => "+02:00",
            () => 0,
            () => 0,
            () => {},
        );
        expect(fromDefault.hour(FIXTURE)).toBe(15); // 13:45Z + 2h

        const emptyDefault = createTimeNamespace(
            () => "",
            () => 0,
            () => 0,
            () => {},
        );
        expect(emptyDefault.hour(FIXTURE)).toBe(13); // empty default → UTC
    });

    it("an explicit fixed offset shifts the date across midnight", () => {
        const time = utc();
        // 2024-01-02T23:30Z in +01:00 → 2024-01-03T00:30 local.
        const t = Date.UTC(2024, 0, 2, 23, 30);
        expect(time.dayofmonth(t, "+01:00")).toBe(3);
        expect(time.hour(t, "+01:00")).toBe(0);
        expect(time.dayofweek(t, "+01:00")).toBe(4); // Wednesday
    });

    it("an unlisted zone falls back to UTC and flags onDstUnsupported", () => {
        const { time, onDst } = withReporter();
        expect(time.hour(FIXTURE, "Antarctica/Troll")).toBe(13); // UTC fallback
        expect(onDst).toHaveBeenCalledWith("Antarctica/Troll");
    });

    it("a bundled zone uses the offset at the instant and flags nothing", () => {
        const { time, onDst } = withReporter();
        const ny = "America/New_York";
        expect(time.hour(Date.UTC(2026, 0, 15, 14, 30), ny)).toBe(9); // EST
        expect(time.hour(Date.UTC(2026, 6, 15, 14, 30), ny)).toBe(10); // EDT
        // 2026-03-08: 01:59 EST is followed by 03:00 EDT.
        expect(time.hour(Date.UTC(2026, 2, 8, 6, 59), ny)).toBe(1);
        expect(time.hour(Date.UTC(2026, 2, 8, 7, 0), ny)).toBe(3);
        // 2026-11-01: 01:59 EDT is followed by 01:00 EST.
        expect(time.hour(Date.UTC(2026, 10, 1, 5, 59), ny)).toBe(1);
        expect(time.hour(Date.UTC(2026, 10, 1, 6, 0), ny)).toBe(1);
        expect(time.hour(Date.UTC(2026, 10, 1, 7, 0), ny)).toBe(2);
        expect(onDst).not.toHaveBeenCalled();
    });

    it("reads the date and weekday in the bundled zone", () => {
        const time = utc();
        const t = Date.UTC(2026, 0, 5, 2, 0); // Monday 02:00Z, Sunday 21:00 in New York
        expect(time.dayofweek(t)).toBe(2);
        expect(time.dayofweek(t, "America/New_York")).toBe(1);
        expect(time.dayofmonth(t, "America/New_York")).toBe(4);
    });

    it("flags an unlisted zone even when t is non-finite", () => {
        const { time, onDst } = withReporter();
        const zone = "Antarctica/Troll";
        const reads = [
            () => time.year(Number.NaN, zone),
            () => time.dayofweek(Number.NaN, zone),
            () => time.timeClose(Number.NaN, zone),
            () => time.timestamp(2026, 13, 1, 0, 0, 0, zone),
        ];
        for (const [index, read] of reads.entries()) {
            expect(read()).toBeNaN();
            expect(onDst).toHaveBeenCalledTimes(index + 1);
        }
    });

    it("answers NaN without a flag for a bundled zone and a non-finite t", () => {
        const { time, onDst } = withReporter();
        for (const t of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
            expect(time.hour(t, "America/New_York")).toBeNaN();
            expect(time.dayofweek(t, "America/New_York")).toBeNaN();
        }
        expect(onDst).not.toHaveBeenCalled();
    });
});

describe("createTimeNamespace — timestamp", () => {
    const time = utc();

    it("round-trips against the accessors", () => {
        const t = time.timestamp(2024, 1, 2, 13, 45, 30);
        expect(t).toBe(FIXTURE);
        expect(time.year(t)).toBe(2024);
        expect(time.hour(t)).toBe(13);
    });

    it("defaults hour/minute/second to 0", () => {
        expect(time.timestamp(2024, 1, 2)).toBe(Date.UTC(2024, 0, 2));
    });

    it("applies the offset (fields are interpreted in tz)", () => {
        // 2024-01-02T00:00 local in +02:00 is 2023-01-01T22:00Z.
        expect(time.timestamp(2024, 1, 2, 0, 0, 0, "+02:00")).toBe(Date.UTC(2024, 0, 1, 22, 0, 0));
    });

    it("interprets the fields in a bundled zone at that date's offset", () => {
        const ny = "America/New_York";
        expect(time.timestamp(2026, 1, 15, 9, 30, 0, ny)).toBe(Date.UTC(2026, 0, 15, 14, 30));
        expect(time.timestamp(2026, 7, 15, 9, 30, 0, ny)).toBe(Date.UTC(2026, 6, 15, 13, 30));
    });

    it("moves a skipped local time forward and takes the first of a repeated one", () => {
        const ny = "America/New_York";
        // 02:30 does not exist on 2026-03-08; it becomes 03:30 EDT.
        const gap = time.timestamp(2026, 3, 8, 2, 30, 0, ny);
        expect(gap).toBe(Date.UTC(2026, 2, 8, 7, 30));
        expect(time.hour(gap, ny)).toBe(3);
        // 01:30 happens twice on 2026-11-01; the first pass is EDT.
        expect(time.timestamp(2026, 11, 1, 1, 30, 0, ny)).toBe(Date.UTC(2026, 10, 1, 5, 30));
    });

    it("returns NaN for out-of-range or non-integer fields", () => {
        expect(time.timestamp(2024, 13, 1)).toBeNaN(); // month
        expect(time.timestamp(2024, 0, 1)).toBeNaN(); // month < 1
        expect(time.timestamp(2024, 1, 32)).toBeNaN(); // day
        expect(time.timestamp(2024, 1, 0)).toBeNaN(); // day < 1
        expect(time.timestamp(2024, 1, 1, 24)).toBeNaN(); // hour
        expect(time.timestamp(2024, 1, 1, -1)).toBeNaN(); // hour < 0
        expect(time.timestamp(2024, 1, 1, 0, 60)).toBeNaN(); // minute
        expect(time.timestamp(2024, 1, 1, 0, -1)).toBeNaN(); // minute < 0
        expect(time.timestamp(2024, 1, 1, 0, 0, 60)).toBeNaN(); // second
        expect(time.timestamp(2024, 1, 1, 0, 0, -1)).toBeNaN(); // second < 0
        expect(time.timestamp(2024.5, 1, 1)).toBeNaN(); // non-integer
    });
});

describe("createTimeNamespace — timeClose", () => {
    it("returns bar start + interval", () => {
        const time = createTimeNamespace(
            () => "UTC",
            () => 60_000, // 1-minute interval in ms
            () => 0,
            () => {},
        );
        expect(time.timeClose(FIXTURE)).toBe(FIXTURE + 60_000);
    });

    it("flags an unlisted tz even though the close instant is tz-invariant", () => {
        const onDst = vi.fn();
        const time = createTimeNamespace(
            () => "UTC",
            () => 60_000,
            () => 0,
            onDst,
        );
        expect(time.timeClose(FIXTURE, "Europe/London")).toBe(FIXTURE + 60_000);
        expect(onDst).not.toHaveBeenCalled();
        expect(time.timeClose(FIXTURE, "Antarctica/Troll")).toBe(FIXTURE + 60_000);
        expect(onDst).toHaveBeenCalledWith("Antarctica/Troll");
    });
});

describe("createTimeNamespace — timeClose with a host-supplied bar close", () => {
    // A 1D NASDAQ bar bucketed on the UTC day boundary. `+ interval` puts its
    // close at midnight UTC; the venue really closes 16:00 America/New_York.
    const DAY_START = Date.UTC(2024, 10, 27);
    const DAY_MS = 86_400_000;
    const REGULAR_CLOSE = Date.UTC(2024, 10, 27, 21); // 16:00 ET
    const EARLY_CLOSE = Date.UTC(2024, 10, 29, 18); // 13:00 ET half day

    function daily(getBarCloseTime?: (t: number) => number | undefined) {
        return getBarCloseTime === undefined
            ? createTimeNamespace(
                  () => "UTC",
                  () => DAY_MS,
                  () => 0,
                  () => {},
              )
            : createTimeNamespace(
                  () => "UTC",
                  () => DAY_MS,
                  () => 0,
                  () => {},
                  getBarCloseTime,
              );
    }

    it("falls back to bar start + interval when no getter is supplied", () => {
        expect(daily().timeClose(DAY_START)).toBe(DAY_START + DAY_MS);
    });

    it("falls back when the getter answers undefined", () => {
        expect(daily(() => undefined).timeClose(DAY_START)).toBe(DAY_START + DAY_MS);
    });

    it("returns the host close for a regular 1D session", () => {
        expect(daily(() => REGULAR_CLOSE).timeClose(DAY_START)).toBe(REGULAR_CLOSE);
    });

    it("returns the host close for an early-close session", () => {
        const half = Date.UTC(2024, 10, 29);
        expect(daily((t) => (t === half ? EARLY_CLOSE : undefined)).timeClose(half)).toBe(
            EARLY_CLOSE,
        );
    });

    it("still answers NaN for a non-finite t without consulting the getter", () => {
        const getter = vi.fn(() => REGULAR_CLOSE);
        expect(daily(getter).timeClose(Number.NaN)).toBeNaN();
        expect(getter).not.toHaveBeenCalled();
    });
});

describe("createTimeNamespace — now", () => {
    it("reads the host clock getter at call time", () => {
        let current = 123_456;
        const time = createTimeNamespace(
            () => "UTC",
            () => 0,
            () => current,
            () => {},
        );
        expect(time.now()).toBe(123_456);
        current = 789_000;
        expect(time.now()).toBe(789_000);
    });
});

function oneBar(time: number): Bar {
    return {
        close: 100,
        high: 101,
        interval: "1m",
        low: 99,
        open: 100,
        symbol: "TEST",
        time,
        volume: 1,
    };
}

describe("buildTimeNamespace — install + diagnostic dedup", () => {
    it("defaults tz from syminfo.timezone and dedupes the unlisted-zone diagnostic", () => {
        const diagnostics = harness([oneBar(FIXTURE)], 8, (_bar, ctx) => {
            ctx.views.syminfo = makeSymInfoView({ timezone: "+02:00" }, new Set(["timezone"]));
            const time = buildTimeNamespace(ctx, () => 0);
            // Default tz (+02:00) shifts the hour.
            expect(time.hour(FIXTURE)).toBe(15);
            // Two unlisted-zone reads → exactly one diagnostic for that tz.
            time.year(FIXTURE, "Antarctica/Troll");
            time.month(FIXTURE, "Antarctica/Troll");
            // A different unlisted tz warns again; a bundled one never does.
            time.year(FIXTURE, "Mars/Olympus");
            time.year(FIXTURE, "Europe/London");
            return ctx.emissions.diagnostics;
        });
        const codes = diagnostics[0].filter((d) => d.code === "tz-dst-unsupported");
        expect(codes).toHaveLength(2);
        expect(codes[0].message).toBe(
            "Timezone `Antarctica/Troll` is not in this build's timezone table; calendar fields used UTC.",
        );
        expect(codes[0].slotId).toBeNull();
        expect(codes[1].message).toContain("Mars/Olympus");
    });

    it("defaults to a bundled syminfo.timezone, and an explicit tz wins", () => {
        const t = Date.UTC(2026, 6, 15, 14, 30);
        const out = harness([oneBar(t)], 8, (_bar, ctx) => {
            ctx.views.syminfo = makeSymInfoView(
                { timezone: "America/New_York" },
                new Set(["timezone"]),
            );
            const time = buildTimeNamespace(ctx, () => 0);
            const hours = [time.hour(t), time.hour(t, "Europe/London"), time.hour(t, "UTC")];
            return { hours, diagnostics: [...ctx.emissions.diagnostics] };
        });
        expect(out[0]).toEqual({ hours: [10, 15, 14], diagnostics: [] });
    });

    it("reads timeClose's interval from the live timeframe view", () => {
        const out = harness([oneBar(FIXTURE)], 8, (_bar, ctx) => {
            // Install a concrete 5-minute timeframe so inSeconds is finite.
            ctx.views.timeframe = makeTimeframeView("5m", {
                value: "5m",
                label: "5 minutes",
                group: "minute",
            });
            const time = buildTimeNamespace(ctx, () => 0);
            return time.timeClose(FIXTURE);
        });
        expect(out[0]).toBe(FIXTURE + 5 * 60 * 1000);
    });

    it("prefers the current bar's host close over the interval fallback", () => {
        const out = harness([oneBar(FIXTURE)], 8, (_bar, ctx) => {
            ctx.views.timeframe = makeTimeframeView("5m", {
                value: "5m",
                label: "5 minutes",
                group: "minute",
            });
            ctx.stream.bar.closeTime = FIXTURE + 999;
            const time = buildTimeNamespace(ctx, () => 0);
            return time.timeClose(FIXTURE);
        });
        expect(out[0]).toBe(FIXTURE + 999);
    });

    it("falls back for a timestamp that is not the current bar", () => {
        const out = harness([oneBar(FIXTURE)], 8, (_bar, ctx) => {
            ctx.views.timeframe = makeTimeframeView("5m", {
                value: "5m",
                label: "5 minutes",
                group: "minute",
            });
            ctx.stream.bar.closeTime = FIXTURE + 999;
            const time = buildTimeNamespace(ctx, () => 0);
            // A historical bar start — the close fact belongs to the head bar
            // only, so this must take the interval fallback.
            return time.timeClose(FIXTURE - 5 * 60 * 1000);
        });
        expect(out[0]).toBe(FIXTURE);
    });

    it("reads now from the injected runner clock", () => {
        let current = 1_700_000_000_000;
        const out = harness([oneBar(FIXTURE), oneBar(FIXTURE + 60_000)], 8, (_bar, ctx) => {
            const time = buildTimeNamespace(ctx, () => current);
            const value = time.now();
            current += 1;
            return value;
        });
        expect(out).toEqual([1_700_000_000_000, 1_700_000_000_001]);
    });
});

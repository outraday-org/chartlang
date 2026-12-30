// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { Bar } from "@invinite-org/chartlang-core";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { offsetMinutesAt } from "../time-accessors/index.js";
import { TZ_ALIASES, TZ_TABLES } from "../time-accessors/tzTable.generated.js";
import { harness } from "./__fixtures__/runPrimitive.js";
import { sessionBoundaryFromDescriptor, sessionVolumeProfile } from "./sessionVolumeProfile.js";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const arbTime = fc.integer({ min: 2 * DAY_MS, max: Date.UTC(2060, 0, 1) });
const arbStartMinutes = fc.integer({ min: 0, max: 1439 });

function sessionFrom(startMinutes: number): string {
    const hours = String(Math.floor(startMinutes / 60)).padStart(2, "0");
    return `${hours}${String(startMinutes % 60).padStart(2, "0")}-1600`;
}

const arbProfileBar: fc.Arbitrary<Bar> = fc
    .tuple(
        fc.double({ min: 50, max: 150, noNaN: true }),
        fc.double({ min: -1, max: 1, noNaN: true }),
        fc.integer({ min: 0, max: 10_000 }),
    )
    .map(([base, delta, volume]) => {
        const close = base + delta;
        return {
            close,
            high: close + 0.25,
            interval: "1m",
            low: close - 0.25,
            open: base,
            symbol: "T",
            time: 1_700_000_000_000,
            volume,
        };
    });

function withTimes(bars: ReadonlyArray<Bar>): Bar[] {
    return bars.map((bar, index) => ({
        ...bar,
        time: 1_700_000_000_000 + index * MINUTE_MS,
    }));
}

describe("ta.sessionVolumeProfile — property invariants", () => {
    it("conserves positive volume in the current session buckets", () => {
        fc.assert(
            fc.property(fc.array(arbProfileBar, { minLength: 4, maxLength: 40 }), (rawBars) => {
                const bars = withTimes(rawBars);
                const sessionStart = bars[0].time;
                const out = harness(bars, bars.length + 1, () => {
                    const result = sessionVolumeProfile("slot", { sessionStart });
                    return result.buckets;
                });
                const buckets = out[out.length - 1];
                if (buckets === undefined) throw new Error("missing property output");
                const bucketSum = buckets.reduce((sum, bucket) => sum + bucket.volume, 0);
                const volumeSum = bars
                    .slice(1)
                    .reduce(
                        (sum, bar) =>
                            sum + (Number.isFinite(bar.volume) && bar.volume > 0 ? bar.volume : 0),
                        0,
                    );
                expect(bucketSum).toBeCloseTo(volumeSum, 8);
            }),
            { numRuns: 25 },
        );
    });

    it("emits NaN at the first bar of a new session", () => {
        const bars: Bar[] = [];
        for (let i = 0; i < 8; i += 1) {
            const close = 100 + i;
            bars.push({
                close,
                high: close + 0.25,
                interval: "1m",
                low: close - 0.25,
                open: close,
                symbol: "T",
                time: 1_700_000_000_000 + i * MINUTE_MS,
                volume: 1_000,
            });
        }
        const secondSessionStart = bars[4].time;
        const out = harness(bars, 16, (_bar, _ctx) => {
            const sessionStart =
                _bar.time >= secondSessionStart ? secondSessionStart : bars[0].time;
            return sessionVolumeProfile("slot", { sessionStart }).poc.current;
        });
        expect(out[0]).toBeNaN();
        expect(out[4]).toBeNaN();
    });

    it("has monotonic non-decreasing POC under monotonic price input within one session", () => {
        const bars: Bar[] = [];
        for (let i = 0; i < 40; i += 1) {
            const close = 100 + i;
            bars.push({
                close,
                high: close + 0.25,
                interval: "1m",
                low: close - 0.25,
                open: close,
                symbol: "T",
                time: 1_700_000_000_000 + i * MINUTE_MS,
                volume: 1_000 + i,
            });
        }
        const out = harness(
            bars,
            64,
            () => sessionVolumeProfile("slot", { sessionStart: bars[0].time }).poc.current,
        ).filter(Number.isFinite);
        for (let i = 1; i < out.length; i += 1) {
            expect(out[i]).toBeGreaterThanOrEqual(out[i - 1]);
        }
    });
});

describe("sessionBoundaryFromDescriptor", () => {
    it("is at the local start, not after the bar and less than 25 hours before it", () => {
        fc.assert(
            fc.property(
                fc.constantFrom(...Object.keys(TZ_TABLES), ...Object.keys(TZ_ALIASES)),
                arbTime,
                arbStartMinutes,
                (tz, time, startMinutes) => {
                    const boundary =
                        sessionBoundaryFromDescriptor(time, sessionFrom(startMinutes), tz) ??
                        Number.NaN;
                    expect(boundary).toBeLessThanOrEqual(time);
                    expect(time - boundary).toBeLessThan(25 * HOUR_MS);
                    const local = boundary + offsetMinutesAt(tz, boundary).offsetMin * MINUTE_MS;
                    // A start the clocks skip moves forward by at most an hour.
                    const late = (((local - startMinutes * MINUTE_MS) % DAY_MS) + DAY_MS) % DAY_MS;
                    expect(late).toBeLessThanOrEqual(HOUR_MS);
                },
            ),
            { numRuns: 5_000 },
        );
    });

    it("goes back a second day when yesterday's start was skipped past midnight", () => {
        // Madrid went from 23:00 to 00:00 on 1974-04-13, so that day's 23:30
        // start moves to 00:30 on the 14th, after this bar at 00:15.
        const time = Date.UTC(1974, 3, 13, 22, 15);
        expect(sessionBoundaryFromDescriptor(time, "2330-1600", "Europe/Madrid")).toBe(
            Date.UTC(1974, 3, 12, 22, 30),
        );
    });

    it("equals the UTC-day formula without a timezone", () => {
        fc.assert(
            fc.property(arbTime, arbStartMinutes, (time, startMinutes) => {
                const today = Math.floor(time / DAY_MS) * DAY_MS + startMinutes * MINUTE_MS;
                expect(sessionBoundaryFromDescriptor(time, sessionFrom(startMinutes), "")).toBe(
                    time >= today ? today : today - DAY_MS,
                );
            }),
        );
    });
});

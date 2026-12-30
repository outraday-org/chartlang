// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { Time, TimeNamespace } from "@invinite-org/chartlang-core";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { createTimeNamespace } from "./timeAccessors.js";
import { offsetMinutesAt } from "./tzOffset.js";
import { TZ_ALIASES, TZ_TABLES } from "./tzTable.generated.js";

const ZONES = [...Object.keys(TZ_TABLES), ...Object.keys(TZ_ALIASES)];
const MINUTE = 60_000;
const DAY = 1440 * MINUTE;

const time = createTimeNamespace(
    () => "UTC",
    () => 0,
    () => 0,
    (tz) => {
        throw new Error(`bundled zone ${tz} was reported`);
    },
);

function rebuild(ns: TimeNamespace, t: Time, tz: string): Time {
    return ns.timestamp(
        ns.year(t, tz),
        ns.month(t, tz),
        ns.dayofmonth(t, tz),
        ns.hour(t, tz),
        ns.minute(t, tz),
        ns.second(t, tz),
        tz,
    );
}

/** Whether `t` is the second pass of a local time that occurs twice. */
function isRepeat(t: Time, tz: string): boolean {
    const offset = offsetMinutesAt(tz, t).offsetMin;
    // Transitions are at least 20 days apart, so one day back finds the last one.
    const drop = offsetMinutesAt(tz, t - DAY).offsetMin - offset;
    return drop > 0 && offsetMinutesAt(tz, t - drop * MINUTE).offsetMin !== offset;
}

describe("time.* round trip", () => {
    it("rebuilds any instant from its fields in every bundled zone", () => {
        fc.assert(
            fc.property(
                fc.constantFrom(...ZONES),
                fc.integer({ min: DAY / 1000, max: Date.UTC(2060, 0, 1) / 1000 }),
                (tz, second) => {
                    const t = second * 1000;
                    const rebuilt = rebuild(time, t, tz);
                    if (!isRepeat(t, tz)) {
                        expect(rebuilt).toBe(t);
                        return;
                    }
                    // The first pass shows the same wall clock.
                    expect(rebuilt).toBeLessThan(t);
                    expect(time.hour(rebuilt, tz)).toBe(time.hour(t, tz));
                    expect(time.minute(rebuilt, tz)).toBe(time.minute(t, tz));
                },
            ),
            { numRuns: 5_000 },
        );
    });
});

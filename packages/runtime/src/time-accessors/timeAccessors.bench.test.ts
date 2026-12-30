// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { describe, expect, it } from "vitest";

import { createTimeNamespace } from "./timeAccessors.js";
import { offsetMinutesAt } from "./tzOffset.js";

const FIXTURE = Date.UTC(2024, 0, 2, 13, 45, 30);

// THRESHOLD_MS — pure integer civil math is far cheaper than any TA bench.
// 100k time.year calls take ~3ms on M2; budget 200ms for CI Linux runners.
const THRESHOLD_MS = 200;

describe("time.year threshold", () => {
    it("runs 100 000 calls under threshold", () => {
        const time = createTimeNamespace(
            () => "UTC",
            () => 0,
            () => 0,
            () => {},
        );
        const start = performance.now();
        let sink = 0;
        for (let i = 0; i < 100_000; i += 1) {
            sink += time.year(FIXTURE + i * 60_000);
        }
        const elapsed = performance.now() - start;
        expect(Number.isFinite(sink)).toBe(true);
        expect(elapsed).toBeLessThan(THRESHOLD_MS);
    });
});

// A lookup is one map read plus about 8 search steps; 10k take ~2ms on M2.
const LOOKUP_THRESHOLD_MS = 100;

describe("offsetMinutesAt threshold", () => {
    it("looks up 10 000 bars under threshold", () => {
        const start = performance.now();
        let sink = 0;
        for (let i = 0; i < 10_000; i += 1) {
            sink += offsetMinutesAt("America/New_York", FIXTURE + i * 3_600_000).offsetMin;
        }
        const elapsed = performance.now() - start;
        expect(sink).toBeLessThan(0);
        expect(elapsed).toBeLessThan(LOOKUP_THRESHOLD_MS);
    });
});

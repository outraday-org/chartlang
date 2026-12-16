// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import { expect, it } from "vitest";
import { BENCH_BAR_COUNT, replayZonePrimitive } from "./__fixtures__/bench-support-resistance.js";

// Measured 2026-12-15: warmed median 6.275541 ms; ceil(median * 3) = 19.
// This local regression bound is not a QuickJS/Worker production budget.
const THRESHOLD_MS = 19;

it("measures the actual default TA callsite, separate from shipped-host budgets", () => {
    for (let warmup = 0; warmup < 3; warmup += 1) replayZonePrimitive();
    const measurements = Array.from({ length: 9 }, () => {
        const started = performance.now();
        expect(Number.isFinite(replayZonePrimitive())).toBe(true);
        return performance.now() - started;
    }).sort((first, second) => first - second);
    const medianMs = measurements[4] ?? Number.POSITIVE_INFINITY;
    console.info(
        JSON.stringify({
            measurement: "unit-ta-only-not-a-production-host-budget",
            bars: BENCH_BAR_COUNT,
            medianMs,
        }),
    );
    expect(medianMs).toBeLessThanOrEqual(THRESHOLD_MS);
});

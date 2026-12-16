// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import { harness } from "./runPrimitive.js";
import { supportResistanceZones } from "../supportResistanceZones.js";

export const BENCH_BAR_COUNT = 1000;
export const BENCH_REPLAY_SCALE = 4;
const MAX_BENCH_BAR_COUNT = BENCH_BAR_COUNT * BENCH_REPLAY_SCALE;
// Default compiler warmup (276) plus its current-head slot.
const BENCH_SERIES_CAPACITY = 277;
const bars = Array.from({ length: MAX_BENCH_BAR_COUNT }, (_, index) => {
    const close = 100 + 10 * Math.sin((index * 2 * Math.PI) / 40);
    return {
        time: index * 60000,
        open: close,
        high: close + 1,
        low: close - 1,
        close,
        volume: 1,
        symbol: "TEST",
        interval: "1m",
    };
});

const defaultBars = bars.slice(0, BENCH_BAR_COUNT);

/** Actual TA callsite, default settings and two formed sides, without host/renderer overhead. */
export function replayZonePrimitive(barCount = BENCH_BAR_COUNT): number {
    return replayZonePrimitiveResult(barCount).lastLower;
}

/** Return the actual output count so a scaling measurement cannot silently skip work. */
export function replayZonePrimitiveResult(barCount = BENCH_BAR_COUNT): Readonly<{
    outputCount: number;
    lastLower: number;
}> {
    if (!Number.isSafeInteger(barCount) || barCount < 1 || barCount > MAX_BENCH_BAR_COUNT)
        throw new Error("invalid-zone-benchmark-bar-count");
    const selectedBars = barCount === BENCH_BAR_COUNT ? defaultBars : bars.slice(0, barCount);
    const values = harness(
        selectedBars,
        BENCH_SERIES_CAPACITY,
        () => supportResistanceZones("bench").support1.lower.current,
    );
    return {
        outputCount: values.length,
        lastLower: values[values.length - 1] ?? Number.NaN,
    };
}

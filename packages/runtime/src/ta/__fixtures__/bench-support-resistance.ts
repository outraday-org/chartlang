// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import { harness } from "./runPrimitive.js";
import { supportResistanceZones } from "../supportResistanceZones.js";

export const BENCH_BAR_COUNT = 1000;
// Default compiler warmup (276) plus its current-head slot.
const BENCH_SERIES_CAPACITY = 277;
const bars = Array.from({ length: BENCH_BAR_COUNT }, (_, index) => {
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

/** Actual TA callsite, default settings and two formed sides, without host/renderer overhead. */
export function replayZonePrimitive(): number {
    const values = harness(
        bars,
        BENCH_SERIES_CAPACITY,
        () => supportResistanceZones("bench").support1.lower.current,
    );
    return values[values.length - 1] ?? Number.NaN;
}

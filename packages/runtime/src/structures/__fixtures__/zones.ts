// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import type { SupportResistanceBar, SupportResistanceOptions } from "@invinite-org/chartlang-core";

/** Pinned before transition implementation: first equal high qualifies, second does not. */
export const EQUAL_RIGHT_EXTREME = Object.freeze([2, 4, 4, 2]);
/** Both clusters eligible for 101; mean-distance tie must choose serial 1. */
export const CANDIDATE_TIE = Object.freeze({ centers: [100, 102], incoming: 101, chosenSerial: 1 });
/** Input-extrema resource fixtures are not drawing saturation; this feed is. */
export const SATURATED_ZONE_OPTIONS = {
    mode: "percent",
    lookback: 256,
    leftBars: 1,
    rightBars: 1,
    atrLength: 1,
    tolerancePercent: 0.001,
    minWidthAtr: 0.01,
    minTouches: 2,
    touchSpacing: 1,
    minSpan: 1,
    maxZones: 8,
    breakBufferAtr: 0,
    correctionBars: 1,
} as const satisfies SupportResistanceOptions;

export const SATURATED_ZONE_STAGES = {
    formed: 47,
    cleared: 50,
    reformed: 99,
} as const;

/** Four distinct support and four resistance clusters, then break and reform all. */
export function saturatedZoneFixture(): SupportResistanceBar[] {
    const bars: SupportResistanceBar[] = [];
    function append(high = 101, low = 99, close = 100): void {
        bars.push({
            time: bars.length * 60_000,
            open: close,
            high,
            low,
            close,
            closed: true,
        });
    }
    function formZones(): void {
        for (const price of [80, 84, 88, 92, 108, 112, 116, 120]) {
            for (let touch = 0; touch < 2; touch += 1) {
                append();
                append(price > 100 ? price : 101, price < 100 ? price : 99);
                append();
            }
        }
    }
    formZones();
    append(61, 59, 60);
    append(141, 139, 140);
    append();
    formZones();
    append();
    return bars;
}

/** Repeated lows at 90, highs at 110, no claimed market efficacy. */
export function zoneFixture(count = 120): SupportResistanceBar[] {
    return Array.from({ length: count }, (_, index) => {
        const close = [100, 105, 100, 95][index % 4];
        return {
            time: index * 60_000,
            open: close,
            high: close + 5,
            low: close - 5,
            close,
            closed: true,
        };
    });
}

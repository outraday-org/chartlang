// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import type { SupportResistanceOptions } from "@invinite-org/chartlang-core";

export const ZONE_RESOURCE_CASES: readonly {
    name: string;
    options: SupportResistanceOptions;
    count: number;
}[] = [
    {
        name: "minimum",
        count: 64,
        options: {
            mode: "atr",
            lookback: 16,
            leftBars: 1,
            rightBars: 1,
            atrLength: 1,
            minTouches: 2,
            touchSpacing: 1,
            minSpan: 1,
            maxZones: 1,
            correctionBars: 1,
        },
    },
    { name: "default", count: 1000, options: { mode: "atr" } },
    {
        name: "maximum",
        count: 8192,
        options: {
            mode: "percent",
            tolerancePercent: 20,
            lookback: 4096,
            leftBars: 64,
            rightBars: 64,
            atrLength: 256,
            minTouches: 16,
            touchSpacing: 1,
            minSpan: 4031,
            maxZones: 8,
            minWidthAtr: 10,
            breakBufferAtr: 10,
            correctionBars: 512,
        },
    },
];

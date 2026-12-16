# Support & Resistance Zones

Automatic causal zones from confirmed pivots, with tunable formation inputs, eight bounded rectangles and explicit absent-handle removal. Historical touches are evidence, not earlier availability.

[Try it live](https://chartlang.invinite.com/?script=support-resistance-zones#demo)

```ts
// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { defineIndicator, input, ta, draw, state } from "@invinite-org/chartlang-core";

// Eight fixed rectangle/text callsites; no draw/TA/state/alert calls in loops.
// Invalid combined settings are refused by name (e.g. a span beyond lookback).
// Geometry begins at confirmation, never at an older documentary touch anchor.
// The adapter must advertise rectangle/text and at least 8 boxes + 8 labels.
export default defineIndicator({
    name: "Support & Resistance Zones",
    apiVersion: 1,
    overlay: true,
    maxDrawings: { lines: 0, boxes: 8, labels: 8, polylines: 0, other: 0 },
    inputs: {
        lookback: input.int(252, { min: 16, max: 4096, title: "Lookback (closed bars)" }),
        leftBars: input.int(5, { min: 1, max: 64, title: "Pivot left bars" }),
        rightBars: input.int(5, { min: 1, max: 64, title: "Pivot confirmation delay (bars)" }),
        atrLength: input.int(14, { min: 1, max: 256, title: "Wilder ATR length" }),
        mode: input.enum("atr", ["atr", "percent"], { title: "Clustering mode" }),
        toleranceAtr: input.float(1, {
            min: 0.01,
            max: 10,
            title: "Clustering tolerance (ATR mode)",
        }),
        tolerancePercent: input.float(0.5, {
            min: 0.001,
            max: 20,
            title: "Clustering tolerance (% mode)",
        }),
        minWidthAtr: input.float(0.5, {
            min: 0.01,
            max: 10,
            title: "Minimum width (formation ATR)",
        }),
        minTouches: input.int(3, { min: 2, max: 16, title: "Minimum independent touches" }),
        touchSpacing: input.int(8, { min: 1, max: 512, title: "Touch spacing (bars)" }),
        minSpan: input.int(40, { min: 1, max: 4095, title: "Minimum touch span (bars)" }),
        maxZones: input.int(6, { min: 1, max: 8, title: "Visible zones (total)" }),
        breakBufferAtr: input.float(0.05, {
            min: 0,
            max: 10,
            title: "Confirmed break buffer (formation ATR)",
        }),
        correctionBars: input.int(128, {
            min: 1,
            max: 512,
            title: "Correction replay horizon (bars)",
        }),
    },
    compute({ bar, inputs, ta, draw, state }) {
        const formation = {
            lookback: inputs.lookback,
            leftBars: inputs.leftBars,
            rightBars: inputs.rightBars,
            atrLength: inputs.atrLength,
            minWidthAtr: inputs.minWidthAtr,
            minTouches: inputs.minTouches,
            touchSpacing: inputs.touchSpacing,
            minSpan: inputs.minSpan,
            maxZones: inputs.maxZones,
            breakBufferAtr: inputs.breakBufferAtr,
            correctionBars: inputs.correctionBars,
        };
        const sr = ta.supportResistanceZones(
            inputs.mode === "atr"
                ? { ...formation, mode: "atr", toleranceAtr: inputs.toleranceAtr }
                : { ...formation, mode: "percent", tolerancePercent: inputs.tolerancePercent },
        );
        // Revisit disappearing slots once to remove them, not every absent bar.
        const previousCount = state.int(0);
        const visitedCount = Math.max(previousCount.value, sr.frame.zones.length);
        previousCount.value = sr.frame.zones.length;
        if (visitedCount > 0) {
            const zone0 = sr.frame.zones[0];
            const start0 = {
                time: zone0?.confirmedAt ?? bar.time,
                price: zone0?.upper ?? bar.close.current,
            };
            const end0 = { time: bar.time, price: zone0?.lower ?? bar.close.current };
            const box0 = draw.rectangle(start0, end0, {
                stroke: "#64748b",
                fill: "#64748b",
                fillAlpha: 0.12,
            });
            const label0 = draw.text(
                end0,
                zone0?.side === "support" ? "S · close-confirmed" : "R · close-confirmed",
                { color: "#64748b" },
            );
            if (zone0 === undefined) {
                box0.remove();
                label0.remove();
            }
        }
        if (visitedCount > 1) {
            const zone1 = sr.frame.zones[1];
            const start1 = {
                time: zone1?.confirmedAt ?? bar.time,
                price: zone1?.upper ?? bar.close.current,
            };
            const end1 = { time: bar.time, price: zone1?.lower ?? bar.close.current };
            const box1 = draw.rectangle(start1, end1, {
                stroke: "#64748b",
                fill: "#64748b",
                fillAlpha: 0.12,
            });
            const label1 = draw.text(
                end1,
                zone1?.side === "support" ? "S · close-confirmed" : "R · close-confirmed",
                { color: "#64748b" },
            );
            if (zone1 === undefined) {
                box1.remove();
                label1.remove();
            }
        }
        if (visitedCount > 2) {
            const zone2 = sr.frame.zones[2];
            const start2 = {
                time: zone2?.confirmedAt ?? bar.time,
                price: zone2?.upper ?? bar.close.current,
            };
            const end2 = { time: bar.time, price: zone2?.lower ?? bar.close.current };
            const box2 = draw.rectangle(start2, end2, {
                stroke: "#64748b",
                fill: "#64748b",
                fillAlpha: 0.12,
            });
            const label2 = draw.text(
                end2,
                zone2?.side === "support" ? "S · close-confirmed" : "R · close-confirmed",
                { color: "#64748b" },
            );
            if (zone2 === undefined) {
                box2.remove();
                label2.remove();
            }
        }
        if (visitedCount > 3) {
            const zone3 = sr.frame.zones[3];
            const start3 = {
                time: zone3?.confirmedAt ?? bar.time,
                price: zone3?.upper ?? bar.close.current,
            };
            const end3 = { time: bar.time, price: zone3?.lower ?? bar.close.current };
            const box3 = draw.rectangle(start3, end3, {
                stroke: "#64748b",
                fill: "#64748b",
                fillAlpha: 0.12,
            });
            const label3 = draw.text(
                end3,
                zone3?.side === "support" ? "S · close-confirmed" : "R · close-confirmed",
                { color: "#64748b" },
            );
            if (zone3 === undefined) {
                box3.remove();
                label3.remove();
            }
        }
        if (visitedCount > 4) {
            const zone4 = sr.frame.zones[4];
            const start4 = {
                time: zone4?.confirmedAt ?? bar.time,
                price: zone4?.upper ?? bar.close.current,
            };
            const end4 = { time: bar.time, price: zone4?.lower ?? bar.close.current };
            const box4 = draw.rectangle(start4, end4, {
                stroke: "#64748b",
                fill: "#64748b",
                fillAlpha: 0.12,
            });
            const label4 = draw.text(
                end4,
                zone4?.side === "support" ? "S · close-confirmed" : "R · close-confirmed",
                { color: "#64748b" },
            );
            if (zone4 === undefined) {
                box4.remove();
                label4.remove();
            }
        }
        if (visitedCount > 5) {
            const zone5 = sr.frame.zones[5];
            const start5 = {
                time: zone5?.confirmedAt ?? bar.time,
                price: zone5?.upper ?? bar.close.current,
            };
            const end5 = { time: bar.time, price: zone5?.lower ?? bar.close.current };
            const box5 = draw.rectangle(start5, end5, {
                stroke: "#64748b",
                fill: "#64748b",
                fillAlpha: 0.12,
            });
            const label5 = draw.text(
                end5,
                zone5?.side === "support" ? "S · close-confirmed" : "R · close-confirmed",
                { color: "#64748b" },
            );
            if (zone5 === undefined) {
                box5.remove();
                label5.remove();
            }
        }
        if (visitedCount > 6) {
            const zone6 = sr.frame.zones[6];
            const start6 = {
                time: zone6?.confirmedAt ?? bar.time,
                price: zone6?.upper ?? bar.close.current,
            };
            const end6 = { time: bar.time, price: zone6?.lower ?? bar.close.current };
            const box6 = draw.rectangle(start6, end6, {
                stroke: "#64748b",
                fill: "#64748b",
                fillAlpha: 0.12,
            });
            const label6 = draw.text(
                end6,
                zone6?.side === "support" ? "S · close-confirmed" : "R · close-confirmed",
                { color: "#64748b" },
            );
            if (zone6 === undefined) {
                box6.remove();
                label6.remove();
            }
        }
        if (visitedCount > 7) {
            const zone7 = sr.frame.zones[7];
            const start7 = {
                time: zone7?.confirmedAt ?? bar.time,
                price: zone7?.upper ?? bar.close.current,
            };
            const end7 = { time: bar.time, price: zone7?.lower ?? bar.close.current };
            const box7 = draw.rectangle(start7, end7, {
                stroke: "#64748b",
                fill: "#64748b",
                fillAlpha: 0.12,
            });
            const label7 = draw.text(
                end7,
                zone7?.side === "support" ? "S · close-confirmed" : "R · close-confirmed",
                { color: "#64748b" },
            );
            if (zone7 === undefined) {
                box7.remove();
                label7.remove();
            }
        }
    },
});
```

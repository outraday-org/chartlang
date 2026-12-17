# Support & Resistance Zones

Automatic causal zones from confirmed pivots, with tunable formation inputs, up to eight zones drawn as 16 bounded rectangles (a faint dashed formation box from first touch to confirmation plus the confirmed box) with eight labels, and explicit absent-handle removal. Historical touches are evidence, not earlier availability. The example presets touchSpacing 4 and minSpan 15, tighter than the contract defaults of 8 and 40.

[Try it live](https://chartlang.invinite.com/?script=support-resistance-zones#demo)

```ts
// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { defineIndicator, input, ta, draw, state } from "@invinite-org/chartlang-core";

// Sixteen fixed rectangle callsites (8 formation + 8 confirmed) and 8 text callsites;
// no draw/TA/state/alert calls in loops.
// Invalid combined settings are refused by name (e.g. a span beyond lookback).
// Active zone geometry begins at confirmation; fainter dashed formation evidence spans
// firstTouch -> confirmedAt without backdating availability.
// The adapter must advertise rectangle/text and at least 16 boxes + 8 labels.
export default defineIndicator({
    name: "Support & Resistance Zones",
    apiVersion: 1,
    overlay: true,
    maxDrawings: { lines: 0, boxes: 16, labels: 8, polylines: 0, other: 0 },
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
        touchSpacing: input.int(4, { min: 1, max: 512, title: "Touch spacing (bars)" }),
        minSpan: input.int(15, { min: 1, max: 4095, title: "Minimum touch span (bars)" }),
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
            const formStart0 = {
                time: zone0?.firstTouch.time ?? bar.time,
                price: zone0?.upper ?? bar.close.current,
            };
            const formEnd0 = {
                time: zone0?.confirmedAt ?? bar.time,
                price: zone0?.lower ?? bar.close.current,
            };
            const formation0 = draw.rectangle(formStart0, formEnd0, {
                stroke: "#64748b",
                lineStyle: "dashed",
                fill: "#64748b",
                fillAlpha: 0.05,
            });
            const start0 = {
                time: zone0?.confirmedAt ?? bar.time,
                price: zone0?.upper ?? bar.close.current,
            };
            const end0 = { time: bar.time, price: zone0?.lower ?? bar.close.current };
            const box0 = draw.rectangle(start0, end0, {
                stroke: "#64748b",
                fill: "#64748b",
                fillAlpha: 0.14,
            });
            const labelAnchor0 = {
                time: zone0?.confirmedAt ?? bar.time,
                price:
                    zone0?.side === "support"
                        ? (zone0.lower ?? bar.close.current)
                        : (zone0?.upper ?? bar.close.current),
            };
            const label0 = draw.text(
                labelAnchor0,
                zone0?.side === "support" ? "S · close-confirmed" : "R · close-confirmed",
                {
                    color: "#64748b",
                    halign: "left",
                    valign: zone0?.side === "support" ? "top" : "bottom",
                },
            );
            if (zone0 === undefined || zone0.firstTouch.time >= zone0.confirmedAt) {
                formation0.remove();
            }
            if (zone0 === undefined) {
                box0.remove();
                label0.remove();
            }
        }
        if (visitedCount > 1) {
            const zone1 = sr.frame.zones[1];
            const formStart1 = {
                time: zone1?.firstTouch.time ?? bar.time,
                price: zone1?.upper ?? bar.close.current,
            };
            const formEnd1 = {
                time: zone1?.confirmedAt ?? bar.time,
                price: zone1?.lower ?? bar.close.current,
            };
            const formation1 = draw.rectangle(formStart1, formEnd1, {
                stroke: "#64748b",
                lineStyle: "dashed",
                fill: "#64748b",
                fillAlpha: 0.05,
            });
            const start1 = {
                time: zone1?.confirmedAt ?? bar.time,
                price: zone1?.upper ?? bar.close.current,
            };
            const end1 = { time: bar.time, price: zone1?.lower ?? bar.close.current };
            const box1 = draw.rectangle(start1, end1, {
                stroke: "#64748b",
                fill: "#64748b",
                fillAlpha: 0.14,
            });
            const labelAnchor1 = {
                time: zone1?.confirmedAt ?? bar.time,
                price:
                    zone1?.side === "support"
                        ? (zone1.lower ?? bar.close.current)
                        : (zone1?.upper ?? bar.close.current),
            };
            const label1 = draw.text(
                labelAnchor1,
                zone1?.side === "support" ? "S · close-confirmed" : "R · close-confirmed",
                {
                    color: "#64748b",
                    halign: "left",
                    valign: zone1?.side === "support" ? "top" : "bottom",
                },
            );
            if (zone1 === undefined || zone1.firstTouch.time >= zone1.confirmedAt) {
                formation1.remove();
            }
            if (zone1 === undefined) {
                box1.remove();
                label1.remove();
            }
        }
        if (visitedCount > 2) {
            const zone2 = sr.frame.zones[2];
            const formStart2 = {
                time: zone2?.firstTouch.time ?? bar.time,
                price: zone2?.upper ?? bar.close.current,
            };
            const formEnd2 = {
                time: zone2?.confirmedAt ?? bar.time,
                price: zone2?.lower ?? bar.close.current,
            };
            const formation2 = draw.rectangle(formStart2, formEnd2, {
                stroke: "#64748b",
                lineStyle: "dashed",
                fill: "#64748b",
                fillAlpha: 0.05,
            });
            const start2 = {
                time: zone2?.confirmedAt ?? bar.time,
                price: zone2?.upper ?? bar.close.current,
            };
            const end2 = { time: bar.time, price: zone2?.lower ?? bar.close.current };
            const box2 = draw.rectangle(start2, end2, {
                stroke: "#64748b",
                fill: "#64748b",
                fillAlpha: 0.14,
            });
            const labelAnchor2 = {
                time: zone2?.confirmedAt ?? bar.time,
                price:
                    zone2?.side === "support"
                        ? (zone2.lower ?? bar.close.current)
                        : (zone2?.upper ?? bar.close.current),
            };
            const label2 = draw.text(
                labelAnchor2,
                zone2?.side === "support" ? "S · close-confirmed" : "R · close-confirmed",
                {
                    color: "#64748b",
                    halign: "left",
                    valign: zone2?.side === "support" ? "top" : "bottom",
                },
            );
            if (zone2 === undefined || zone2.firstTouch.time >= zone2.confirmedAt) {
                formation2.remove();
            }
            if (zone2 === undefined) {
                box2.remove();
                label2.remove();
            }
        }
        if (visitedCount > 3) {
            const zone3 = sr.frame.zones[3];
            const formStart3 = {
                time: zone3?.firstTouch.time ?? bar.time,
                price: zone3?.upper ?? bar.close.current,
            };
            const formEnd3 = {
                time: zone3?.confirmedAt ?? bar.time,
                price: zone3?.lower ?? bar.close.current,
            };
            const formation3 = draw.rectangle(formStart3, formEnd3, {
                stroke: "#64748b",
                lineStyle: "dashed",
                fill: "#64748b",
                fillAlpha: 0.05,
            });
            const start3 = {
                time: zone3?.confirmedAt ?? bar.time,
                price: zone3?.upper ?? bar.close.current,
            };
            const end3 = { time: bar.time, price: zone3?.lower ?? bar.close.current };
            const box3 = draw.rectangle(start3, end3, {
                stroke: "#64748b",
                fill: "#64748b",
                fillAlpha: 0.14,
            });
            const labelAnchor3 = {
                time: zone3?.confirmedAt ?? bar.time,
                price:
                    zone3?.side === "support"
                        ? (zone3.lower ?? bar.close.current)
                        : (zone3?.upper ?? bar.close.current),
            };
            const label3 = draw.text(
                labelAnchor3,
                zone3?.side === "support" ? "S · close-confirmed" : "R · close-confirmed",
                {
                    color: "#64748b",
                    halign: "left",
                    valign: zone3?.side === "support" ? "top" : "bottom",
                },
            );
            if (zone3 === undefined || zone3.firstTouch.time >= zone3.confirmedAt) {
                formation3.remove();
            }
            if (zone3 === undefined) {
                box3.remove();
                label3.remove();
            }
        }
        if (visitedCount > 4) {
            const zone4 = sr.frame.zones[4];
            const formStart4 = {
                time: zone4?.firstTouch.time ?? bar.time,
                price: zone4?.upper ?? bar.close.current,
            };
            const formEnd4 = {
                time: zone4?.confirmedAt ?? bar.time,
                price: zone4?.lower ?? bar.close.current,
            };
            const formation4 = draw.rectangle(formStart4, formEnd4, {
                stroke: "#64748b",
                lineStyle: "dashed",
                fill: "#64748b",
                fillAlpha: 0.05,
            });
            const start4 = {
                time: zone4?.confirmedAt ?? bar.time,
                price: zone4?.upper ?? bar.close.current,
            };
            const end4 = { time: bar.time, price: zone4?.lower ?? bar.close.current };
            const box4 = draw.rectangle(start4, end4, {
                stroke: "#64748b",
                fill: "#64748b",
                fillAlpha: 0.14,
            });
            const labelAnchor4 = {
                time: zone4?.confirmedAt ?? bar.time,
                price:
                    zone4?.side === "support"
                        ? (zone4.lower ?? bar.close.current)
                        : (zone4?.upper ?? bar.close.current),
            };
            const label4 = draw.text(
                labelAnchor4,
                zone4?.side === "support" ? "S · close-confirmed" : "R · close-confirmed",
                {
                    color: "#64748b",
                    halign: "left",
                    valign: zone4?.side === "support" ? "top" : "bottom",
                },
            );
            if (zone4 === undefined || zone4.firstTouch.time >= zone4.confirmedAt) {
                formation4.remove();
            }
            if (zone4 === undefined) {
                box4.remove();
                label4.remove();
            }
        }
        if (visitedCount > 5) {
            const zone5 = sr.frame.zones[5];
            const formStart5 = {
                time: zone5?.firstTouch.time ?? bar.time,
                price: zone5?.upper ?? bar.close.current,
            };
            const formEnd5 = {
                time: zone5?.confirmedAt ?? bar.time,
                price: zone5?.lower ?? bar.close.current,
            };
            const formation5 = draw.rectangle(formStart5, formEnd5, {
                stroke: "#64748b",
                lineStyle: "dashed",
                fill: "#64748b",
                fillAlpha: 0.05,
            });
            const start5 = {
                time: zone5?.confirmedAt ?? bar.time,
                price: zone5?.upper ?? bar.close.current,
            };
            const end5 = { time: bar.time, price: zone5?.lower ?? bar.close.current };
            const box5 = draw.rectangle(start5, end5, {
                stroke: "#64748b",
                fill: "#64748b",
                fillAlpha: 0.14,
            });
            const labelAnchor5 = {
                time: zone5?.confirmedAt ?? bar.time,
                price:
                    zone5?.side === "support"
                        ? (zone5.lower ?? bar.close.current)
                        : (zone5?.upper ?? bar.close.current),
            };
            const label5 = draw.text(
                labelAnchor5,
                zone5?.side === "support" ? "S · close-confirmed" : "R · close-confirmed",
                {
                    color: "#64748b",
                    halign: "left",
                    valign: zone5?.side === "support" ? "top" : "bottom",
                },
            );
            if (zone5 === undefined || zone5.firstTouch.time >= zone5.confirmedAt) {
                formation5.remove();
            }
            if (zone5 === undefined) {
                box5.remove();
                label5.remove();
            }
        }
        if (visitedCount > 6) {
            const zone6 = sr.frame.zones[6];
            const formStart6 = {
                time: zone6?.firstTouch.time ?? bar.time,
                price: zone6?.upper ?? bar.close.current,
            };
            const formEnd6 = {
                time: zone6?.confirmedAt ?? bar.time,
                price: zone6?.lower ?? bar.close.current,
            };
            const formation6 = draw.rectangle(formStart6, formEnd6, {
                stroke: "#64748b",
                lineStyle: "dashed",
                fill: "#64748b",
                fillAlpha: 0.05,
            });
            const start6 = {
                time: zone6?.confirmedAt ?? bar.time,
                price: zone6?.upper ?? bar.close.current,
            };
            const end6 = { time: bar.time, price: zone6?.lower ?? bar.close.current };
            const box6 = draw.rectangle(start6, end6, {
                stroke: "#64748b",
                fill: "#64748b",
                fillAlpha: 0.14,
            });
            const labelAnchor6 = {
                time: zone6?.confirmedAt ?? bar.time,
                price:
                    zone6?.side === "support"
                        ? (zone6.lower ?? bar.close.current)
                        : (zone6?.upper ?? bar.close.current),
            };
            const label6 = draw.text(
                labelAnchor6,
                zone6?.side === "support" ? "S · close-confirmed" : "R · close-confirmed",
                {
                    color: "#64748b",
                    halign: "left",
                    valign: zone6?.side === "support" ? "top" : "bottom",
                },
            );
            if (zone6 === undefined || zone6.firstTouch.time >= zone6.confirmedAt) {
                formation6.remove();
            }
            if (zone6 === undefined) {
                box6.remove();
                label6.remove();
            }
        }
        if (visitedCount > 7) {
            const zone7 = sr.frame.zones[7];
            const formStart7 = {
                time: zone7?.firstTouch.time ?? bar.time,
                price: zone7?.upper ?? bar.close.current,
            };
            const formEnd7 = {
                time: zone7?.confirmedAt ?? bar.time,
                price: zone7?.lower ?? bar.close.current,
            };
            const formation7 = draw.rectangle(formStart7, formEnd7, {
                stroke: "#64748b",
                lineStyle: "dashed",
                fill: "#64748b",
                fillAlpha: 0.05,
            });
            const start7 = {
                time: zone7?.confirmedAt ?? bar.time,
                price: zone7?.upper ?? bar.close.current,
            };
            const end7 = { time: bar.time, price: zone7?.lower ?? bar.close.current };
            const box7 = draw.rectangle(start7, end7, {
                stroke: "#64748b",
                fill: "#64748b",
                fillAlpha: 0.14,
            });
            const labelAnchor7 = {
                time: zone7?.confirmedAt ?? bar.time,
                price:
                    zone7?.side === "support"
                        ? (zone7.lower ?? bar.close.current)
                        : (zone7?.upper ?? bar.close.current),
            };
            const label7 = draw.text(
                labelAnchor7,
                zone7?.side === "support" ? "S · close-confirmed" : "R · close-confirmed",
                {
                    color: "#64748b",
                    halign: "left",
                    valign: zone7?.side === "support" ? "top" : "bottom",
                },
            );
            if (zone7 === undefined || zone7.firstTouch.time >= zone7.confirmedAt) {
                formation7.remove();
            }
            if (zone7 === undefined) {
                box7.remove();
                label7.remove();
            }
        }
    },
});
```

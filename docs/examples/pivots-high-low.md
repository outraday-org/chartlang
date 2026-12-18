# Pivot Points High Low

ta.pivotsHighLow — swing highs and swing lows with independent per-side confirmation windows, up to eight recent pivot highs and eight recent pivot lows drawn as horizontal lines (solid while unbroken, dashed stopping at the first wick or close break) with price labels.

[Try it live](https://chartlang.invinite.com/?script=pivots-high-low#demo)

```ts
// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { defineIndicator, draw, input, state, ta } from "@invinite-org/chartlang-core";

// Sixteen fixed line callsites (8 pivot highs + 8 pivot lows) and sixteen fixed
// price-label callsites; no draw/TA/state calls inside loops.
// Unbroken pivot lines extend solid to the current bar; once broken (by wick or
// close per `breakRule`), the line freezes at the break bar and renders dashed.
export default defineIndicator({
    name: "Pivot Points High Low",
    apiVersion: 1,
    overlay: true,
    maxDrawings: { lines: 16, labels: 16, boxes: 0, polylines: 0, other: 0 },
    inputs: {
        highLeftLength: input.int(10, { min: 1, max: 64, title: "High left length" }),
        highRightLength: input.int(10, { min: 1, max: 64, title: "High right length" }),
        lowLeftLength: input.int(10, { min: 1, max: 64, title: "Low left length" }),
        lowRightLength: input.int(10, { min: 1, max: 64, title: "Low right length" }),
        breakRule: input.enum("wick", ["wick", "close"], { title: "Break rule" }),
    },
    compute({ bar, inputs, ta, state, draw }) {
        const pivots = ta.pivotsHighLow({
            highLeftLength: inputs.highLeftLength,
            highRightLength: inputs.highRightLength,
            lowLeftLength: inputs.lowLeftLength,
            lowRightLength: inputs.lowRightLength,
        });

        // Fixed ring of 8 recent pivot highs (startTime, price, breakTime).
        const highNext = state.int(0);
        const hTime0 = state.float(Number.NaN);
        const hPrice0 = state.float(Number.NaN);
        const hBreak0 = state.float(Number.NaN);
        const hTime1 = state.float(Number.NaN);
        const hPrice1 = state.float(Number.NaN);
        const hBreak1 = state.float(Number.NaN);
        const hTime2 = state.float(Number.NaN);
        const hPrice2 = state.float(Number.NaN);
        const hBreak2 = state.float(Number.NaN);
        const hTime3 = state.float(Number.NaN);
        const hPrice3 = state.float(Number.NaN);
        const hBreak3 = state.float(Number.NaN);
        const hTime4 = state.float(Number.NaN);
        const hPrice4 = state.float(Number.NaN);
        const hBreak4 = state.float(Number.NaN);
        const hTime5 = state.float(Number.NaN);
        const hPrice5 = state.float(Number.NaN);
        const hBreak5 = state.float(Number.NaN);
        const hTime6 = state.float(Number.NaN);
        const hPrice6 = state.float(Number.NaN);
        const hBreak6 = state.float(Number.NaN);
        const hTime7 = state.float(Number.NaN);
        const hPrice7 = state.float(Number.NaN);
        const hBreak7 = state.float(Number.NaN);

        // Fixed ring of 8 recent pivot lows (startTime, price, breakTime).
        const lowNext = state.int(0);
        const lTime0 = state.float(Number.NaN);
        const lPrice0 = state.float(Number.NaN);
        const lBreak0 = state.float(Number.NaN);
        const lTime1 = state.float(Number.NaN);
        const lPrice1 = state.float(Number.NaN);
        const lBreak1 = state.float(Number.NaN);
        const lTime2 = state.float(Number.NaN);
        const lPrice2 = state.float(Number.NaN);
        const lBreak2 = state.float(Number.NaN);
        const lTime3 = state.float(Number.NaN);
        const lPrice3 = state.float(Number.NaN);
        const lBreak3 = state.float(Number.NaN);
        const lTime4 = state.float(Number.NaN);
        const lPrice4 = state.float(Number.NaN);
        const lBreak4 = state.float(Number.NaN);
        const lTime5 = state.float(Number.NaN);
        const lPrice5 = state.float(Number.NaN);
        const lBreak5 = state.float(Number.NaN);
        const lTime6 = state.float(Number.NaN);
        const lPrice6 = state.float(Number.NaN);
        const lBreak6 = state.float(Number.NaN);
        const lTime7 = state.float(Number.NaN);
        const lPrice7 = state.float(Number.NaN);
        const lBreak7 = state.float(Number.NaN);

        const highSlots = [
            { time: hTime0, price: hPrice0, breakTime: hBreak0 },
            { time: hTime1, price: hPrice1, breakTime: hBreak1 },
            { time: hTime2, price: hPrice2, breakTime: hBreak2 },
            { time: hTime3, price: hPrice3, breakTime: hBreak3 },
            { time: hTime4, price: hPrice4, breakTime: hBreak4 },
            { time: hTime5, price: hPrice5, breakTime: hBreak5 },
            { time: hTime6, price: hPrice6, breakTime: hBreak6 },
            { time: hTime7, price: hPrice7, breakTime: hBreak7 },
        ];
        const lowSlots = [
            { time: lTime0, price: lPrice0, breakTime: lBreak0 },
            { time: lTime1, price: lPrice1, breakTime: lBreak1 },
            { time: lTime2, price: lPrice2, breakTime: lBreak2 },
            { time: lTime3, price: lPrice3, breakTime: lBreak3 },
            { time: lTime4, price: lPrice4, breakTime: lBreak4 },
            { time: lTime5, price: lPrice5, breakTime: lBreak5 },
            { time: lTime6, price: lPrice6, breakTime: lBreak6 },
            { time: lTime7, price: lPrice7, breakTime: lBreak7 },
        ];

        const highProbe = inputs.breakRule === "close" ? bar.close.current : bar.high.current;
        const lowProbe = inputs.breakRule === "close" ? bar.close.current : bar.low.current;

        // Check breaks on already-confirmed pivots before inserting any pivot
        // confirmed on this bar (confirmation guarantees prior bars did not break it).
        for (let i = 0; i < 8; i++) {
            const hs = highSlots[i];
            if (
                hs !== undefined &&
                !Number.isNaN(hs.price.value) &&
                Number.isNaN(hs.breakTime.value) &&
                highProbe > hs.price.value
            ) {
                hs.breakTime.value = bar.time;
            }
            const ls = lowSlots[i];
            if (
                ls !== undefined &&
                !Number.isNaN(ls.price.value) &&
                Number.isNaN(ls.breakTime.value) &&
                lowProbe < ls.price.value
            ) {
                ls.breakTime.value = bar.time;
            }
        }

        if (!Number.isNaN(pivots.high.current)) {
            const anchor = bar.point(-inputs.highRightLength, pivots.high.current);
            const target = highSlots[highNext.value];
            if (target !== undefined) {
                target.time.value = anchor.time;
                target.price.value = anchor.price;
                target.breakTime.value = Number.NaN;
            }
            highNext.value = (highNext.value + 1) % 8;
        }

        if (!Number.isNaN(pivots.low.current)) {
            const anchor = bar.point(-inputs.lowRightLength, pivots.low.current);
            const target = lowSlots[lowNext.value];
            if (target !== undefined) {
                target.time.value = anchor.time;
                target.price.value = anchor.price;
                target.breakTime.value = Number.NaN;
            }
            lowNext.value = (lowNext.value + 1) % 8;
        }

        const highColor = "#ef5350";
        const lowColor = "#26a69a";

        // Fixed pivot-high callsites (0..7)
        if (!Number.isNaN(hPrice0.value)) {
            const broken = !Number.isNaN(hBreak0.value);
            draw.line(
                { time: hTime0.value, price: hPrice0.value },
                { time: broken ? hBreak0.value : bar.time, price: hPrice0.value },
                { color: highColor, lineWidth: 1, lineStyle: broken ? "dashed" : "solid" },
            );
            draw.text({ time: hTime0.value, price: hPrice0.value }, hPrice0.value.toFixed(2), {
                color: highColor,
                halign: "center",
                valign: "bottom",
            });
        }
        if (!Number.isNaN(hPrice1.value)) {
            const broken = !Number.isNaN(hBreak1.value);
            draw.line(
                { time: hTime1.value, price: hPrice1.value },
                { time: broken ? hBreak1.value : bar.time, price: hPrice1.value },
                { color: highColor, lineWidth: 1, lineStyle: broken ? "dashed" : "solid" },
            );
            draw.text({ time: hTime1.value, price: hPrice1.value }, hPrice1.value.toFixed(2), {
                color: highColor,
                halign: "center",
                valign: "bottom",
            });
        }
        if (!Number.isNaN(hPrice2.value)) {
            const broken = !Number.isNaN(hBreak2.value);
            draw.line(
                { time: hTime2.value, price: hPrice2.value },
                { time: broken ? hBreak2.value : bar.time, price: hPrice2.value },
                { color: highColor, lineWidth: 1, lineStyle: broken ? "dashed" : "solid" },
            );
            draw.text({ time: hTime2.value, price: hPrice2.value }, hPrice2.value.toFixed(2), {
                color: highColor,
                halign: "center",
                valign: "bottom",
            });
        }
        if (!Number.isNaN(hPrice3.value)) {
            const broken = !Number.isNaN(hBreak3.value);
            draw.line(
                { time: hTime3.value, price: hPrice3.value },
                { time: broken ? hBreak3.value : bar.time, price: hPrice3.value },
                { color: highColor, lineWidth: 1, lineStyle: broken ? "dashed" : "solid" },
            );
            draw.text({ time: hTime3.value, price: hPrice3.value }, hPrice3.value.toFixed(2), {
                color: highColor,
                halign: "center",
                valign: "bottom",
            });
        }
        if (!Number.isNaN(hPrice4.value)) {
            const broken = !Number.isNaN(hBreak4.value);
            draw.line(
                { time: hTime4.value, price: hPrice4.value },
                { time: broken ? hBreak4.value : bar.time, price: hPrice4.value },
                { color: highColor, lineWidth: 1, lineStyle: broken ? "dashed" : "solid" },
            );
            draw.text({ time: hTime4.value, price: hPrice4.value }, hPrice4.value.toFixed(2), {
                color: highColor,
                halign: "center",
                valign: "bottom",
            });
        }
        if (!Number.isNaN(hPrice5.value)) {
            const broken = !Number.isNaN(hBreak5.value);
            draw.line(
                { time: hTime5.value, price: hPrice5.value },
                { time: broken ? hBreak5.value : bar.time, price: hPrice5.value },
                { color: highColor, lineWidth: 1, lineStyle: broken ? "dashed" : "solid" },
            );
            draw.text({ time: hTime5.value, price: hPrice5.value }, hPrice5.value.toFixed(2), {
                color: highColor,
                halign: "center",
                valign: "bottom",
            });
        }
        if (!Number.isNaN(hPrice6.value)) {
            const broken = !Number.isNaN(hBreak6.value);
            draw.line(
                { time: hTime6.value, price: hPrice6.value },
                { time: broken ? hBreak6.value : bar.time, price: hPrice6.value },
                { color: highColor, lineWidth: 1, lineStyle: broken ? "dashed" : "solid" },
            );
            draw.text({ time: hTime6.value, price: hPrice6.value }, hPrice6.value.toFixed(2), {
                color: highColor,
                halign: "center",
                valign: "bottom",
            });
        }
        if (!Number.isNaN(hPrice7.value)) {
            const broken = !Number.isNaN(hBreak7.value);
            draw.line(
                { time: hTime7.value, price: hPrice7.value },
                { time: broken ? hBreak7.value : bar.time, price: hPrice7.value },
                { color: highColor, lineWidth: 1, lineStyle: broken ? "dashed" : "solid" },
            );
            draw.text({ time: hTime7.value, price: hPrice7.value }, hPrice7.value.toFixed(2), {
                color: highColor,
                halign: "center",
                valign: "bottom",
            });
        }

        // Fixed pivot-low callsites (0..7)
        if (!Number.isNaN(lPrice0.value)) {
            const broken = !Number.isNaN(lBreak0.value);
            draw.line(
                { time: lTime0.value, price: lPrice0.value },
                { time: broken ? lBreak0.value : bar.time, price: lPrice0.value },
                { color: lowColor, lineWidth: 1, lineStyle: broken ? "dashed" : "solid" },
            );
            draw.text({ time: lTime0.value, price: lPrice0.value }, lPrice0.value.toFixed(2), {
                color: lowColor,
                halign: "center",
                valign: "top",
            });
        }
        if (!Number.isNaN(lPrice1.value)) {
            const broken = !Number.isNaN(lBreak1.value);
            draw.line(
                { time: lTime1.value, price: lPrice1.value },
                { time: broken ? lBreak1.value : bar.time, price: lPrice1.value },
                { color: lowColor, lineWidth: 1, lineStyle: broken ? "dashed" : "solid" },
            );
            draw.text({ time: lTime1.value, price: lPrice1.value }, lPrice1.value.toFixed(2), {
                color: lowColor,
                halign: "center",
                valign: "top",
            });
        }
        if (!Number.isNaN(lPrice2.value)) {
            const broken = !Number.isNaN(lBreak2.value);
            draw.line(
                { time: lTime2.value, price: lPrice2.value },
                { time: broken ? lBreak2.value : bar.time, price: lPrice2.value },
                { color: lowColor, lineWidth: 1, lineStyle: broken ? "dashed" : "solid" },
            );
            draw.text({ time: lTime2.value, price: lPrice2.value }, lPrice2.value.toFixed(2), {
                color: lowColor,
                halign: "center",
                valign: "top",
            });
        }
        if (!Number.isNaN(lPrice3.value)) {
            const broken = !Number.isNaN(lBreak3.value);
            draw.line(
                { time: lTime3.value, price: lPrice3.value },
                { time: broken ? lBreak3.value : bar.time, price: lPrice3.value },
                { color: lowColor, lineWidth: 1, lineStyle: broken ? "dashed" : "solid" },
            );
            draw.text({ time: lTime3.value, price: lPrice3.value }, lPrice3.value.toFixed(2), {
                color: lowColor,
                halign: "center",
                valign: "top",
            });
        }
        if (!Number.isNaN(lPrice4.value)) {
            const broken = !Number.isNaN(lBreak4.value);
            draw.line(
                { time: lTime4.value, price: lPrice4.value },
                { time: broken ? lBreak4.value : bar.time, price: lPrice4.value },
                { color: lowColor, lineWidth: 1, lineStyle: broken ? "dashed" : "solid" },
            );
            draw.text({ time: lTime4.value, price: lPrice4.value }, lPrice4.value.toFixed(2), {
                color: lowColor,
                halign: "center",
                valign: "top",
            });
        }
        if (!Number.isNaN(lPrice5.value)) {
            const broken = !Number.isNaN(lBreak5.value);
            draw.line(
                { time: lTime5.value, price: lPrice5.value },
                { time: broken ? lBreak5.value : bar.time, price: lPrice5.value },
                { color: lowColor, lineWidth: 1, lineStyle: broken ? "dashed" : "solid" },
            );
            draw.text({ time: lTime5.value, price: lPrice5.value }, lPrice5.value.toFixed(2), {
                color: lowColor,
                halign: "center",
                valign: "top",
            });
        }
        if (!Number.isNaN(lPrice6.value)) {
            const broken = !Number.isNaN(lBreak6.value);
            draw.line(
                { time: lTime6.value, price: lPrice6.value },
                { time: broken ? lBreak6.value : bar.time, price: lPrice6.value },
                { color: lowColor, lineWidth: 1, lineStyle: broken ? "dashed" : "solid" },
            );
            draw.text({ time: lTime6.value, price: lPrice6.value }, lPrice6.value.toFixed(2), {
                color: lowColor,
                halign: "center",
                valign: "top",
            });
        }
        if (!Number.isNaN(lPrice7.value)) {
            const broken = !Number.isNaN(lBreak7.value);
            draw.line(
                { time: lTime7.value, price: lPrice7.value },
                { time: broken ? lBreak7.value : bar.time, price: lPrice7.value },
                { color: lowColor, lineWidth: 1, lineStyle: broken ? "dashed" : "solid" },
            );
            draw.text({ time: lTime7.value, price: lPrice7.value }, lPrice7.value.toFixed(2), {
                color: lowColor,
                halign: "center",
                valign: "top",
            });
        }
    },
});
```

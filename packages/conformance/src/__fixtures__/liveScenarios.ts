// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

// Scripts whose ticks do what their closes do not: the live parity suite needs
// them, a replay-only suite would learn nothing from them.

import type { Bar } from "@invinite-org/chartlang-core";

import type { Scenario } from "../runConformanceSuite.js";

const script = (
    body: string,
): string => `import { defineIndicator } from "@invinite-org/chartlang-core";
export default defineIndicator({
    name: "live", apiVersion: 1, overlay: true,
    compute({ alert, bar, barstate, draw, order, plot, request, runtime, session, state, ta, time, barcolor, bgcolor, plotcandle, hline }) {
${body}
    },
});`;

const live = (id: string, inlineSource: string, rest: Partial<Scenario> = {}): Scenario => ({
    id: `live-${id}`,
    title: id,
    inlineSource,
    intervalCount: 1,
    assertions: [],
    ...rest,
});

const HOUR = 3_600_000;

/** Bars of one hour over the golden bars' span, deliberately unlike the chart's. */
function hourly(start: number, count: number): ReadonlyArray<Bar> {
    return Array.from({ length: count }, (_, i) => {
        const close = 100 + 7 * Math.sin(i);
        return {
            time: start + i * HOUR,
            open: 100,
            high: 108,
            low: 92,
            close,
            volume: 10 + i,
            symbol: "TEST",
            interval: "1h",
        } as Bar;
    });
}

export const LIVE_ONLY_SCENARIOS: ReadonlyArray<Scenario> = [
    live(
        "conditional-output",
        script(`
        const up = bar.close > bar.open;
        if (up) plot(bar.close, { title: "only up" });
        if (up) plot(ta.sma(bar.close, 3), { title: "conditional average" });
        if (up) bgcolor("#00ff00");
        if (!up) plotcandle(bar.open, bar.high, bar.low, bar.close);
        if (up) hline(100);
        if (up) alert("up");
        if (!up) order.sell({ qty: 1 }); else if (order.position().size < 0) order.close();`),
    ),
    live(
        "conditional-drawings",
        script(`
        const at = { time: bar.time, price: bar.close.current };
        // Made on some bars only, kept by its callsite afterwards.
        if (bar.close > bar.open) draw.text(at, "up");
        // Made once, then moved or removed by what the bar looks like.
        const line = draw.line({ time: bar.time, price: bar.open.current }, at, { color: "#111111" });
        if (bar.close > bar.high[1]) line.update({ style: { color: "#ff0000" } });
        if (bar.close < bar.low[1]) line.remove();`),
    ),
    live(
        "drawing-budget",
        script(`
        if (bar.close > bar.open) draw.line({ time: bar.time, price: 1 }, { time: bar.time, price: 2 });
        if (bar.close < bar.open) draw.line({ time: bar.time, price: 3 }, { time: bar.time, price: 4 });`),
        {
            capabilitiesOverride: {
                maxDrawingsPerScript: { lines: 1, labels: 1, boxes: 1, polylines: 1, other: 1 },
            },
        },
    ),
    live(
        "state",
        script(`
        const first = state.float(bar.close.current);
        const n = state.int(0); n.value += 1;
        const was = state.bool(false); const before = was.value; was.value = bar.close > bar.open;
        const word = state.string("a"); word.value = bar.close > bar.open ? "up" : "down";
        const tint = state.color("#000000"); tint.value = before ? "#00ff00" : "#ff0000";
        const sum = state.series(0); sum.value = (Number.isFinite(sum[1]) ? sum[1] : 0) + n.value;
        const flags = state.boolSeries(false); if (bar.close > bar.open) flags.value = true;
        const words = state.stringSeries("-"); if (bar.close > bar.open) words.value = word.value;
        const list = state.array(5); if (bar.close > bar.open) list.push(bar.close.current);
        const seen = state.map(20); seen.set(Math.round(bar.close.current), n.value);
        // First used in the middle of a run, on a tick or not.
        if (n.value > 7 && bar.close > bar.open) { const late = state.float(bar.close.current); plot(late.value, { title: "late" }); }
        plot(first.value, { title: "first", color: tint.value });
        plot(sum, { title: "sum" });
        plot(sum[1], { title: "sum before" });
        plot(flags[1] ? 1 : 0, { title: "flag" });
        plot(words[1].length + word.value.length, { title: "words" });
        plot(list.size === 0 ? NaN : list.avg(), { title: "list" });
        plot(seen.size, { title: "seen" });`),
    ),
    live(
        "barstate",
        script(`
        // The state is back to before the bar on every step, so the bar's last step
        // has to be new and confirmed again or this bar is never counted.
        const fresh = state.int(0); if (barstate.isnew) fresh.value += 1;
        const done = state.int(0); if (barstate.isconfirmed) done.value += 1;
        plot(fresh.value, { title: "new" });
        plot(done.value, { title: "confirmed" });
        plot((barstate.isfirst ? 1 : 0) + (barstate.isrealtime ? 2 : 0), { title: "flags" });`),
    ),
    live(
        "halt",
        script(`
        const n = state.int(0); n.value += 1;
        const mean = ta.ema(bar.close, 4);
        plot(bar.close, { title: "before the halt" });
        draw.text({ time: bar.time, price: bar.close.current }, "x");
        if (bar.close < bar.open) runtime.error("down");
        plot(mean, { title: "mean" });
        plot(n.value, { title: "count" });`),
    ),
    live(
        "clock-and-colours",
        script(`
        plot(time.year(bar.time) + time.month(bar.time) + time.dayofmonth(bar.time) + time.dayofweek(bar.time), { title: "date" });
        plot(time.hour(bar.time) + time.minute(bar.time) + time.second(bar.time), { title: "time of day" });
        plot(time.timeClose(bar.time) - time.timestamp(2023, 11, 14) + time.now(), { title: "close" });
        barcolor(bar.close > bar.open ? "#00ff00" : "#ff0000");
        if (bar.close > bar.open) runtime.log.info("up", { close: bar.close.current });`),
    ),
    live(
        "secondary",
        script(`
        const hour = request.security({ interval: "1h" });
        const mean = request.security({ interval: "1h" }, (b) => ta.ema(b.close, 3));
        const spread = request.security({ interval: "1h" }, (b) => ta.stdev(b.close, 4));
        plot(hour.close, { title: "hour" });
        plot(hour.close[1], { title: "hour before" });
        plot(ta.sma(hour.close, 4), { title: "on the chart clock" });
        plot(mean, { title: "mean" });
        plot(mean[1], { title: "mean before" });
        plot(spread, { title: "spread" });
        plot(request.lowerTf({ interval: "1h" }).current.length, { title: "bucket" });
        plot(time.hour(bar.time) + (session.isOpen(bar.time, "0930-1600", "UTC") ? 100 : 0), { title: "clock" });`),
        { secondaryCandles: { "1h": hourly(1_700_000_000_000, 200) }, intervalCount: 2 },
    ),
    live(
        "chain",
        `import { defineIndicator } from "@invinite-org/chartlang-core";
const inner = defineIndicator({
    name: "inner", apiVersion: 1, overlay: true,
    compute({ bar, plot, ta }) { if (bar.close > bar.open) plot(ta.ema(bar.close, 3), { title: "line" }); },
});
export const middle = defineIndicator({
    name: "middle", apiVersion: 1, overlay: true,
    compute({ alert, plot, ta, state }) {
        const line = inner.output("line");
        const n = state.int(0); if (line.current > line[1]) { n.value += 1; alert("rose"); }
        plot(ta.highest(line, 4), { title: "top" });
        plot(n.value, { title: "rises" });
    },
});
export default defineIndicator({
    name: "outer", apiVersion: 1, overlay: true,
    compute({ bar, plot, ta }) {
        const top = middle.output("top");
        plot(ta.sma(top, 3), { title: "smooth" });
        plot(top[1] - bar.close, { title: "distance" });
    },
});`,
    ),
    live(
        "second-export-draws",
        `import { defineIndicator } from "@invinite-org/chartlang-core";
const source = defineIndicator({
    name: "source", apiVersion: 1, overlay: true,
    compute({ bar, plot }) {
        if (bar.close > bar.open * 1.05) throw new Error("no value");
        plot(bar.close, { title: "line" });
    },
});
export const painter = defineIndicator({
    name: "painter", apiVersion: 1, overlay: true,
    compute({ bar, draw, plot }) {
        // Its line outlives the bar: a later bar's ticks may move it, its close may not.
        if (bar.close > bar.open) draw.line({ time: bar.time, price: 1 }, { time: bar.time, price: bar.close.current });
        if (bar.close < bar.open) plot(bar.close, { title: "down" });
    },
});
export default defineIndicator({
    name: "reader", apiVersion: 1, overlay: true,
    compute({ bar, draw, plot }) {
        plot(source.output("line").current, { title: "read" });
        if (bar.close < bar.open) draw.text({ time: bar.time, price: bar.close.current }, "down");
    },
});`,
    ),
];

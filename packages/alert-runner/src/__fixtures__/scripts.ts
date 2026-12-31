// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { compile } from "@invinite-org/chartlang-compiler";

import type { AlertBar, AlertRunnerCompiledScript } from "../types.js";

const cache = new Map<string, Promise<AlertRunnerCompiledScript>>();

/** Compile (once per source) a test script through the real compiler. */
export function compiled(
    source: string,
    sourcePath = "fixture.chart.ts",
): Promise<AlertRunnerCompiledScript> {
    const cacheKey = `${sourcePath}\n${source}`;
    let pending = cache.get(cacheKey);
    if (pending === undefined) {
        pending = compile(source, { apiVersion: 1, sourcePath }).then((c) => ({
            moduleSource: c.moduleSource,
            manifest: c.manifest,
        }));
        cache.set(cacheKey, pending);
    }
    return pending;
}

export const HOUR = 3_600_000;
export const T0 = 1_700_000_000_000 - (1_700_000_000_000 % HOUR);

/** Deterministic pseudo-random walk of hourly bars. */
export function walk(count: number, start = 0, interval = HOUR): AlertBar[] {
    const bars: AlertBar[] = [];
    let seed = 7;
    let close = 100;
    for (let i = 0; i < start + count; i += 1) {
        seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
        const open = close;
        close = Math.round((open + (seed / 2_147_483_648 - 0.5) * 4) * 100) / 100;
        if (i < start) continue;
        bars.push({
            time: T0 + i * interval,
            open,
            high: Math.max(open, close) + 0.5,
            low: Math.min(open, close) - 0.5,
            close,
            volume: 1_000 + (seed % 500),
        });
    }
    return bars;
}

/** Alerts on every bar whose close is above its open; carries the close. */
export const UP_BAR_ALERT = `import { defineIndicator } from "@invinite-org/chartlang-core";

export default defineIndicator({
    name: "Up bar",
    apiVersion: 1,
    overlay: true,
    compute({ bar, ta, alert }) {
        const fast = ta.ema(bar.close, 5);
        if (bar.close > bar.open) {
            alert("up " + bar.close, { severity: "warning", meta: { close: bar.close, fast: fast.current } });
        }
    },
});
`;

/** Two conditions; \`up\` fires on up bars, \`never\` never fires. */
export const CONDITIONS = `import { defineAlertCondition } from "@invinite-org/chartlang-core";

export default defineAlertCondition({
    name: "Conditions",
    apiVersion: 1,
    conditions: {
        up: { title: "Up", description: "Close above open.", defaultMessage: "{{ticker}} up" },
        never: { title: "Never", description: "Never fires.", defaultMessage: "never" },
    },
    compute({ bar, signal }) {
        signal?.("up", bar.close > bar.open);
        signal?.("never", false);
    },
});
`;

/** An int input with bounds, an enum and a source input. */
export const WITH_INPUTS = `import { defineIndicator, input } from "@invinite-org/chartlang-core";

export default defineIndicator({
    name: "Inputs",
    apiVersion: 1,
    overlay: true,
    inputs: {
        length: input.int(3, { min: 1, max: 50 }),
        mode: input.enum("above", ["above", "below"]),
        src: input.source("close"),
    },
    compute({ bar, ta, alert, inputs }) {
        const avg = ta.sma(bar.close, inputs.length);
        if (inputs.mode === "above" ? bar.close > avg.current : bar.close < avg.current) {
            alert("cross " + inputs.mode);
        }
    },
});
`;

/**
 * Plots and alerts `ta.sma(bar.close, <length>)` on every bar, `NaN` until it
 * is warm. `length` is source text: a literal or `inputs.length` (default 200).
 */
export function smaOf(length: string): string {
    return `import { defineIndicator, input } from "@invinite-org/chartlang-core";

export default defineIndicator({
    name: "Average",
    apiVersion: 1,
    overlay: true,
    inputs: { length: input.int(200, { min: 1, max: 3000 }) },
    compute({ bar, ta, alert, plot, inputs }) {
        const avg = ta.sma(bar.close, ${length}).current;
        plot(avg, { title: "Average" });
        alert("avg " + avg);
    },
});
`;
}

/** Loops forever on the bar after \`time\`. */
export function heavyAfter(time: number): string {
    return `import { defineIndicator } from "@invinite-org/chartlang-core";

export default defineIndicator({
    name: "Heavy",
    apiVersion: 1,
    overlay: true,
    compute({ bar, alert }) {
        let s = 0;
        if (bar.time > ${time}) {
            for (let i = 0; i < 100000000; i++) { s += i; }
        }
        if (s > 0) alert("never");
    },
});
`;
}

/** Reads a daily secondary stream through \`request.security\`. */
export const MTF = `import { defineIndicator } from "@invinite-org/chartlang-core";

export default defineIndicator({
    name: "MTF",
    apiVersion: 1,
    overlay: true,
    compute({ bar, request, alert }) {
        const daily = request.security({ interval: "1D" });
        if (bar.close > daily.close.current) alert("above daily close " + daily.close.current);
    },
});
`;

/** An EMA cross through `ta.crossover`, whose state a snapshot does not carry. */
export const CROSS = `import { defineIndicator } from "@invinite-org/chartlang-core";

export default defineIndicator({
    name: "Cross",
    apiVersion: 1,
    overlay: true,
    compute({ bar, ta, alert }) {
        const fast = ta.ema(bar.close, 3);
        const slow = ta.ema(bar.close, 8);
        if (ta.crossover(fast, slow).current) alert("cross up");
        if (ta.crossunder(fast, slow).current) alert("cross down");
    },
});
`;

/** Producer: a fast EMA (slot 0) and the up-bar gain, NaN on down bars (slot 1). */
export const PRODUCER = `import { defineIndicator } from "@invinite-org/chartlang-core";

export default defineIndicator({
    name: "Producer",
    apiVersion: 1,
    overlay: true,
    compute({ bar, ta, plot }) {
        const fast = ta.ema(bar.close, 4);
        plot(fast.current, { title: "Fast" });
        plot(bar.close > bar.open ? bar.close - bar.open : Number.NaN, { title: "Gain" });
    },
});
`;

/**
 * Consumer: reads an external series under the entry key `signal`, whose
 * descriptor name is `producer-feed`; plots it and its value two bars back,
 * alerts while the close is above it.
 */
export const CONSUMER = `import { defineIndicator, input } from "@invinite-org/chartlang-core";

export default defineIndicator({
    name: "Consumer",
    apiVersion: 1,
    overlay: true,
    inputs: {
        signal: input.externalSeries({ name: "producer-feed", schema: { kind: "external-series-schema" } }),
    },
    compute({ bar, inputs, alert, plot }) {
        const signal = inputs.signal;
        plot(signal.current, { title: "Seen" });
        plot(signal[2], { title: "Lag" });
        if (bar.close > signal.current) alert("above " + signal.current);
    },
});
`;

/** Middle of a nested chain: reads a producer, plots its 3-bar SMA. */
export const RELAY = `import { defineIndicator, input } from "@invinite-org/chartlang-core";

export default defineIndicator({
    name: "Relay",
    apiVersion: 1,
    overlay: true,
    inputs: {
        upstream: input.externalSeries({ name: "up", schema: { kind: "external-series-schema" } }),
    },
    compute({ inputs, ta, plot }) {
        plot(ta.sma(inputs.upstream, 3).current, { title: "Smoothed" });
    },
});
`;

/** Two external series under keys whose descriptor names collide. */
export const TWIN_FEEDS = `import { defineIndicator, input } from "@invinite-org/chartlang-core";

export default defineIndicator({
    name: "Twins",
    apiVersion: 1,
    overlay: true,
    inputs: {
        a: input.externalSeries({ name: "same", schema: { kind: "external-series-schema" } }),
        b: input.externalSeries({ name: "same", schema: { kind: "external-series-schema" } }),
    },
    compute({ inputs, plot }) {
        plot(inputs.a.current + inputs.b.current);
    },
});
`;

/**
 * The alert window of a converted TradingView script, reduced: fires once in
 * the last four minutes before the close, by the script's own clock. `extra`
 * is source text run on every bar.
 */
export function closeWindow(extra = ""): string {
    return `import { defineIndicator } from "@invinite-org/chartlang-core";

export default defineIndicator({
    name: "Close window",
    apiVersion: 1,
    overlay: true,
    compute({ bar, alert, barstate, ta, time, state }) {
        ${extra}
        const alerted = state.tick.bool(false);
        const until = time.timeClose(bar.time) - time.now();
        const win = 4 * 60 * 1000;
        const isWindow = until <= win && until > 0 && barstate.isrealtime;
        if (until > win) alerted.value = false;
        if (isWindow && !alerted.value) {
            alert("fire");
            alerted.value = true;
        }
    },
});
`;
}

/** Alerts on confirmed bars only. */
export const CONFIRMED_ALERT = `import { defineIndicator } from "@invinite-org/chartlang-core";

export default defineIndicator({
    name: "Confirmed",
    apiVersion: 1,
    overlay: true,
    compute({ alert, barstate }) {
        if (barstate.isconfirmed) alert("confirmed");
    },
});
`;

/** Plots 1 on a step with `barstate.isrealtime`, 0 otherwise. */
export const REALTIME_PLOT = `import { defineIndicator } from "@invinite-org/chartlang-core";

export default defineIndicator({
    name: "Realtime",
    apiVersion: 1,
    overlay: true,
    compute({ barstate, plot }) {
        plot(barstate.isrealtime ? 1 : 0, { title: "Realtime" });
    },
});
`;

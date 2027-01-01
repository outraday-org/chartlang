// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

// Live equals reload behind both hosts. The whole registry is covered in process by
// `packages/conformance/src/liveParity.test.ts`; this is the sample that proves the
// shipped worker code and the QuickJS dispatcher behave like it.

import { capabilities } from "@invinite-org/chartlang-adapter-kit";
import type { CandleEvent, Capabilities } from "@invinite-org/chartlang-adapter-kit";
import { compile } from "@invinite-org/chartlang-compiler";
import type { Bar } from "@invinite-org/chartlang-core";
import { createWorkerBoot, createWorkerHost } from "@invinite-org/chartlang-host-worker";
import type { ScriptHost, WorkerBootScope, WorkerLike } from "@invinite-org/chartlang-host-worker";
import { describe, expect, it } from "vitest";

import { createQuickJsHost } from "./createQuickJsHost.js";

const CALLS = [
    "ta.sma(bar.close, 5)",
    "ta.ema(bar.close, 5)",
    "ta.rsi(bar.close, 5)",
    "ta.stdev(bar.close, 6)",
    "ta.macd(bar.close, { fastLength: 3, slowLength: 7, signalLength: 4 }).hist",
    "ta.bb(bar.close, 6).upper",
    "ta.atr(5)",
    "ta.adx(4)",
    "ta.highest(bar.high, 6)",
    "ta.obv()",
    "ta.vwap()",
    "ta.psar().sar",
    "ta.supertrend({ length: 4 }).line",
    "ta.kama(bar.close, { length: 4 })",
    "ta.zigZag().value",
    "ta.pivotsHighLow().nearestUnbrokenHigh",
    "ta.sessionVolumeProfile().poc",
];

const SOURCE = `import { defineIndicator } from "@invinite-org/chartlang-core";
export default defineIndicator({
    name: "live parity", apiVersion: 1, overlay: true,
    compute({ alert, bar, draw, plot, state, ta }) {
${CALLS.map((call) => `        plot(${call});`).join("\n")}
        const sum = state.series(0);
        sum.value = (Number.isFinite(sum[1]) ? sum[1] : 0) + bar.close.current;
        plot(sum);
        if (bar.close > bar.open) alert("up");
        if (bar.close > bar.open) draw.text({ time: bar.time, price: bar.close.current }, "up");
    },
});`;

const CAPABILITIES: Capabilities = {
    plots: new Set([
        ...capabilities.allPhase5Plots(),
        "candle",
        "ohlc-bar",
        "horizontal-histogram",
    ]),
    drawings: capabilities.allPhase3Drawings(),
    alerts: new Set(["log"]),
    alertConditions: false,
    logs: false,
    orders: false,
    inputs: new Set(),
    intervals: [],
    multiTimeframe: false,
    multiSymbol: false,
    subPanes: 1,
    symInfoFields: new Set(),
    maxDrawingsPerScript: { lines: 10, labels: 10, boxes: 10, polylines: 10, other: 10 },
    maxLookback: 5_000,
    maxTickHz: 10,
};

function bar(i: number, close: number): Bar {
    return {
        time: 1_700_000_000_000 + i * 3_600_000,
        open: 100 + Math.cos(i),
        high: Math.max(101, close) + 1,
        low: Math.min(99, close) - 1,
        close,
        volume: 100 + (i % 7),
        symbol: "X",
        interval: "1h",
    } as Bar;
}
const BARS = Array.from({ length: 90 }, (_, i) => bar(i, 100 + 9 * Math.sin(i / 2.5)));
const SEEDED = 50;

function events(
    path: "closes" | "ticks, close" | "ticks only" | "open bar in history",
): CandleEvent[] {
    const opensInHistory = path === "open bar in history";
    const out: CandleEvent[] = [
        opensInHistory
            ? {
                  kind: "history",
                  bars: [...BARS.slice(0, SEEDED), bar(SEEDED, 130)],
                  lastBarForming: true,
              }
            : { kind: "history", bars: BARS.slice(0, SEEDED) },
    ];
    BARS.slice(SEEDED).forEach((next, i) => {
        const open = SEEDED + i;
        const isLast = open === BARS.length - 1;
        if (path !== "closes") {
            out.push({ kind: "tick", bar: bar(open, 120) }, { kind: "tick", bar: bar(open, 80) });
            out.push({ kind: "tick", bar: next });
        }
        if (path !== "ticks only" || isLast) out.push({ kind: "close", bar: next });
    });
    return out;
}

function workerHost(): ScriptHost {
    const { port1, port2 } = new MessageChannel();
    port1.start();
    port2.start();
    const workerLike: WorkerLike = {
        addEventListener(type, listener) {
            if (type !== "message") return;
            port1.addEventListener("message", (ev) => listener(ev as MessageEvent<unknown>));
        },
        postMessage: (message) => port1.postMessage(message),
        terminate() {
            port1.close();
            port2.close();
        },
    };
    const scope: WorkerBootScope = {
        addEventListener(_type, listener) {
            port2.addEventListener("message", (ev) => void listener(ev as MessageEvent<never>));
        },
        postMessage: (message) => port2.postMessage(message),
    };
    createWorkerBoot(scope);
    return createWorkerHost({ capabilities: CAPABILITIES, workerLike });
}

const quickJsHost = (): ScriptHost =>
    createQuickJsHost({ capabilities: CAPABILITIES, limits: { maxStepMs: 5_000 } });

async function picture(host: ScriptHost, feed: ReadonlyArray<CandleEvent>): Promise<unknown> {
    const { moduleSource, manifest } = await compile(SOURCE, {
        apiVersion: 1,
        sourcePath: "parity.chart.ts",
    });
    await host.load({ moduleSource, manifest });
    const plots = new Map<string, number | null>();
    const drawings = new Map<string, string>();
    const alerts = new Map<number, number>();
    for (const event of feed) {
        await host.push(event);
        const out = await host.drain();
        for (const { slotId, bar: index, value } of out.plots) {
            plots.set(`${slotId}@${index}`, value);
        }
        for (const { handleId, op, state } of out.drawings) {
            if (op === "remove") drawings.delete(handleId);
            else drawings.set(handleId, JSON.stringify(state));
        }
        for (let index = out.fromBar; index <= out.toBar; index += 1) {
            alerts.set(index, out.alerts.filter((alert) => alert.bar === index).length);
        }
    }
    host.dispose();
    return [plots, drawings, alerts].map((map) => Object.fromEntries(map));
}

describe("live equals reload behind the hosts", () => {
    it("worker and QuickJS agree with their own replay and with each other", async () => {
        const expected = await picture(workerHost(), events("closes"));
        expect(Object.keys((expected as object[])[0] ?? {})).toHaveLength(
            BARS.length * (CALLS.length + 2),
        );
        expect(await picture(quickJsHost(), events("closes"))).toEqual(expected);
        for (const path of ["ticks, close", "ticks only", "open bar in history"] as const) {
            expect(await picture(workerHost(), events(path)), `worker: ${path}`).toEqual(expected);
            expect(await picture(quickJsHost(), events(path)), `QuickJS: ${path}`).toEqual(
                expected,
            );
        }
    }, 60_000);
});

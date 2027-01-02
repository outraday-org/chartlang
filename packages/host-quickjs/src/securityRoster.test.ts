// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

// A host's own feed list (`securityRoster`) behind both hosts: a script with a
// dependency and a second export, each reading another symbol and its own as
// data and as expression, fed bar by bar, in one history, and with ticks.

import { capabilities } from "@invinite-org/chartlang-adapter-kit";
import type { CandleEvent, Capabilities } from "@invinite-org/chartlang-adapter-kit";
import { compile } from "@invinite-org/chartlang-compiler";
import type { Bar } from "@invinite-org/chartlang-core";
import { createWorkerBoot, createWorkerHost } from "@invinite-org/chartlang-host-worker";
import type { ScriptHost, WorkerBootScope, WorkerLike } from "@invinite-org/chartlang-host-worker";
import type { SecurityRoster } from "@invinite-org/chartlang-runtime";
import { describe, expect, it } from "vitest";

import { createQuickJsHost } from "./createQuickJsHost.js";

const READS = `
        const other = request.security({ symbol: "NASDAQ:QQQ", interval: "" });
        const average = request.security({ symbol: "NASDAQ:QQQ", interval: "" }, (b) => ta.ema(b.close, 4));
        const own = request.security({ symbol: "Chart", interval: "" }, (b) => ta.ema(b.close, 4));`;

const SOURCE = `import { defineIndicator } from "@invinite-org/chartlang-core";
const base = defineIndicator({
    name: "base", apiVersion: 1, overlay: true,
    compute({ plot, request, ta }) {${READS}
        plot(average.current + own.current, { title: "sum" });
    },
});
export const second = defineIndicator({
    name: "second", apiVersion: 1, overlay: true,
    compute({ plot, request, ta }) {${READS}
        plot(other.close.current);
        plot(average.current);
        plot(own.current);
    },
});
export default defineIndicator({
    name: "roster", apiVersion: 1, overlay: true,
    compute({ bar, plot, request, ta }) {${READS}
        plot(other.close.current);
        plot(average.current);
        plot(own.current);
        plot(ta.ema(bar.close, 4).current);
        plot(ta.ema(other.close.current, 4).current);
        plot(base.output("sum").current);
    },
});`;

const ROSTER: SecurityRoster = {
    feeds: [{ symbol: "NASDAQ:QQQ", interval: "", barInterval: "1D" }],
    ownSymbols: ["Chart"],
    // The whole history of the other symbol arrives before the main one.
    foreignBars: 100,
};

const CAPABILITIES: Capabilities = {
    plots: capabilities.allPhase5Plots(),
    drawings: new Set(),
    alerts: new Set(),
    alertConditions: false,
    logs: false,
    orders: false,
    inputs: new Set(),
    intervals: [{ value: "1D", label: "1D", group: "d" }],
    multiTimeframe: true,
    multiSymbol: true,
    subPanes: 1,
    symInfoFields: new Set(),
    maxDrawingsPerScript: { lines: 0, labels: 0, boxes: 0, polylines: 0, other: 0 },
    maxLookback: 5_000,
    maxTickHz: 10,
};

function bar(i: number, close: number, symbol: string): Bar {
    return {
        time: 1_700_000_000_000 + i * 86_400_000,
        open: close - 1,
        high: close + 1,
        low: close - 2,
        close,
        volume: 100,
        symbol,
        interval: "1D",
    } as Bar;
}
const COUNT = 40;
const MAIN = Array.from({ length: COUNT }, (_, i) => bar(i, 100 + 9 * Math.sin(i / 3), "TQQQ"));
const OTHER = Array.from({ length: COUNT }, (_, i) => bar(i, 300 + 30 * Math.cos(i / 4), "QQQ"));
const streamKey = "NASDAQ:QQQ@";

function events(path: "history" | "closes" | "ticks"): CandleEvent[] {
    if (path === "history") {
        return [
            { kind: "history", bars: OTHER, streamKey },
            { kind: "history", bars: MAIN },
        ];
    }
    return MAIN.flatMap((main, i): CandleEvent[] => {
        const other = OTHER[i] as Bar;
        const ticks: CandleEvent[] = [
            { kind: "tick", bar: bar(i, 290, "QQQ"), streamKey },
            { kind: "tick", bar: bar(i, 90, "TQQQ") },
            { kind: "tick", bar: bar(i, 120, "TQQQ") },
        ];
        return [
            ...(path === "ticks" ? ticks : []),
            { kind: "close", bar: other, streamKey },
            { kind: "close", bar: main },
        ];
    });
}

type Opts = Readonly<{ securityRoster?: SecurityRoster; onError: (message: string) => void }>;

function workerHost({ onError, ...opts }: Opts): ScriptHost {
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
    return createWorkerHost({
        capabilities: CAPABILITIES,
        symInfo: { ticker: "TQQQ" },
        workerLike,
        onWorkerError: onError,
        ...opts,
    });
}

function quickJsHost({ onError, ...opts }: Opts): ScriptHost {
    return createQuickJsHost({
        capabilities: CAPABILITIES,
        symInfo: { ticker: "TQQQ" },
        limits: { maxStepMs: 60_000 },
        onHostError: onError,
        ...opts,
    });
}

async function picture(
    create: (opts: Opts) => ScriptHost,
    path: Parameters<typeof events>[0],
    securityRoster: SecurityRoster = ROSTER,
): Promise<Readonly<{ plots: Record<string, number | null>; problems: string[] }>> {
    const { moduleSource, manifest } = await compile(SOURCE, {
        apiVersion: 1,
        sourcePath: "roster.chart.ts",
    });
    const problems: string[] = [];
    const host = create({ securityRoster, onError: (message) => problems.push(message) });
    await host.load({ moduleSource, manifest });
    const plots: Record<string, number | null> = {};
    for (const event of events(path)) {
        await host.push(event);
        const out = await host.drain();
        for (const { slotId, bar: index, value } of out.plots) plots[`${slotId}@${index}`] = value;
        problems.push(...out.diagnostics.map((d) => d.code));
    }
    host.dispose();
    return { plots, problems };
}

describe("securityRoster", () => {
    it("is read by every script of a file, the same in both hosts and on every path", async () => {
        const reference = await picture(workerHost, "closes");
        expect(reference.problems).toEqual([]);
        for (const path of ["history", "closes", "ticks"] as const) {
            expect(await picture(quickJsHost, path), `quickjs, ${path}`).toEqual(reference);
            expect(await picture(workerHost, path), `worker, ${path}`).toEqual(reference);
        }
        // Per bar: three plots of the second export, then the six of the default.
        const rows = Object.values(reference.plots);
        expect(rows).toHaveLength(9 * COUNT);
        for (let i = 0; i < COUNT; i += 1) {
            const [other, average, own, close, mean, chart, chartMean, otherMean, sum] = rows.slice(
                9 * i,
            ) as number[];
            expect(other).toBe(OTHER[i]?.close);
            expect(close).toBe(other);
            expect([average, own]).toEqual([mean, chart]);
            expect(chart).toBe(chartMean);
            expect(mean).toBe(otherMean);
            expect(sum).toBe((mean as number) + (chart as number));
        }
    }, 60_000);

    it("reports a symbol it does not list", async () => {
        const { problems } = await picture(quickJsHost, "closes", { ...ROSTER, feeds: [] });
        expect(new Set(problems)).toContain("unknown-secondary-stream");
    });
});

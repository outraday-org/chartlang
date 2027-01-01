// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import { Worker } from "node:worker_threads";
import { existsSync, readFileSync } from "node:fs";
import type { SupportResistanceFrame } from "@invinite-org/chartlang-core";
import { createCanvas2dAdapter } from "../../../examples/canvas2d-adapter/src/createCanvas2dAdapter.js";
import { MockCanvas2DContext } from "../../../examples/canvas2d-adapter/src/testing.js";
import { createSupportResistanceEngine } from "../../runtime/src/structures/structures.js";
import { describe, expect, it } from "vitest";
import { compile } from "../../compiler/src/api.js";
import { capabilities, type Capabilities } from "@invinite-org/chartlang-adapter-kit";
import { createScriptRunner } from "../../runtime/src/createScriptRunner.js";
import { buildBundleFromModule, type CompiledModuleExport } from "../../runtime/src/loadBundle.js";
import { ZONE_HOST_SOURCE } from "../../runtime/src/structures/__fixtures__/zone-script.js";
import {
    SATURATED_ZONE_OPTIONS,
    SATURATED_ZONE_STAGES,
    saturatedZoneFixture,
    zoneFixture,
} from "../../runtime/src/structures/__fixtures__/zones.js";
import { createWorkerHost } from "./createWorkerHost.js";
import type { WorkerLike } from "./types.js";

const boot = new URL("../dist/worker-boot.js", import.meta.url);
// An unbuilt artifact must not read as green. Opt into skipping explicitly.
const allowMissingArtifact = process.env.CHARTLANG_ALLOW_MISSING_HOST_ARTIFACTS === "1";
const artifactBuilt = existsSync(boot);
const skipArtifact = !artifactBuilt && allowMissingArtifact;
function requireArtifact(): void {
    if (!artifactBuilt)
        throw new Error(
            "host-worker artifact not built (dist/worker-boot.js) — run `pnpm --filter @invinite-org/chartlang-host-worker build` (or set CHARTLANG_ALLOW_MISSING_HOST_ARTIFACTS=1 to skip)",
        );
}
/** Formation evidence renders only when it spans time before confirmation. */
function paintedBoxes(frame: SupportResistanceFrame): number {
    const formation = frame.zones.filter((zone) => zone.firstTouch.time < zone.confirmedAt).length;
    return formation + frame.zones.length;
}
const caps: Capabilities = {
    plots: capabilities.allLines(),
    drawings: new Set(),
    alerts: new Set(["default"]),
    inputs: new Set(),
    intervals: [],
    alertConditions: false,
    logs: false,
    multiTimeframe: false,
    multiSymbol: false,
    subPanes: 0,
    symInfoFields: new Set(),
    maxDrawingsPerScript: { lines: 0, labels: 0, boxes: 0, polylines: 0, other: 0 },
    maxLookback: 5000,
    maxTickHz: 10,
};
async function artifactWorker(): Promise<WorkerLike> {
    const wrapper = `import { parentPort } from "node:worker_threads";
        globalThis.self = { addEventListener(_type, listener) { parentPort.on("message", data => listener({ data })); }, postMessage(data) { parentPort.postMessage(data); } };
        await import(${JSON.stringify(boot.href)}); parentPort.postMessage({ artifactReady: true });`;
    const worker = new Worker(new URL(`data:text/javascript,${encodeURIComponent(wrapper)}`));
    await new Promise<void>((resolve, reject) => {
        worker.once("message", () => resolve());
        worker.once("error", reject);
    });
    return {
        addEventListener(type, listener) {
            if (type === "message")
                worker.on("message", (data: unknown) =>
                    listener(new MessageEvent("message", { data })),
                );
        },
        postMessage(data) {
            worker.postMessage(data);
        },
        terminate() {
            void worker.terminate();
        },
    };
}

describe("supportResistanceZones actual Worker artifact", () => {
    it.skipIf(skipArtifact)(
        "paints formation and confirmed boxes plus labels through the real adapter, removes, replaces and restarts",
        async () => {
            requireArtifact();
            const source = readFileSync(
                new URL(
                    "../../../examples/scripts/support-resistance-zones.chart.ts",
                    import.meta.url,
                ),
                "utf8",
            );
            const compiled = await compile(source, {
                apiVersion: 1,
                sourcePath: "support-resistance-zones.chart.ts",
            });
            const loaded: CompiledModuleExport = await import(
                `data:text/javascript;base64,${Buffer.from(compiled.moduleSource).toString("base64")}`
            );
            const geometryCaps: Capabilities = {
                ...caps,
                drawings: new Set(["rectangle", "text"]),
                inputs: new Set(["int", "float", "enum"]),
                maxDrawingsPerScript: { lines: 0, labels: 8, boxes: 16, polylines: 0, other: 0 },
            };
            const node = createScriptRunner({
                compiled: buildBundleFromModule(loaded),
                capabilities: geometryCaps,
                resolveInputs: () => SATURATED_ZONE_OPTIONS,
            });
            const first = createWorkerHost({
                capabilities: geometryCaps,
                resolveInputs: () => SATURATED_ZONE_OPTIONS,
                workerLike: await artifactWorker(),
            });
            const resumed = createWorkerHost({
                capabilities: geometryCaps,
                resolveInputs: () => SATURATED_ZONE_OPTIONS,
                workerLike: await artifactWorker(),
            });
            async function* emptyCandles() {
                yield* [];
            }
            function adapterFor(host: typeof first) {
                const context = new MockCanvas2DContext();
                const adapter = createCanvas2dAdapter({
                    canvas: { width: 800, height: 600 },
                    ctx: context,
                    candleSource: emptyCandles(),
                    capabilities: geometryCaps,
                    host,
                });
                return { adapter, context };
            }
            const continuousPaint = adapterFor(first);
            const restartedPaint = adapterFor(resumed);
            const engine = createSupportResistanceEngine(SATURATED_ZONE_OPTIONS);
            const counts: { boxes: number; labels: number }[] = [];
            let originalIdentities: readonly string[] = [];
            let replacementObserved = false;
            let priorFirstIdentity: string | undefined;
            try {
                await first.load(compiled);
                await resumed.load(compiled);
                for (const [index, entry] of saturatedZoneFixture().entries()) {
                    engine.push(entry);
                    const frame = engine.frame();
                    const firstIdentity = frame.zones[0]?.id;
                    if (
                        priorFirstIdentity !== undefined &&
                        firstIdentity !== undefined &&
                        firstIdentity !== priorFirstIdentity
                    )
                        replacementObserved = true;
                    priorFirstIdentity = firstIdentity;
                    const { closed: _closed, ...bar } = entry;
                    const event = {
                        kind: "close",
                        bar: { ...bar, symbol: "X", interval: "1m", volume: 1 },
                    } as const;
                    await node.push(event);
                    await first.push(event);
                    const actual = await first.drain();
                    const expected = node.drain();
                    expect(actual.diagnostics).toEqual([]);
                    expect(actual).toEqual(expected);
                    const before = continuousPaint.context.calls.length;
                    continuousPaint.adapter.onEmissions(actual);
                    const calls = continuousPaint.context.calls.slice(before);
                    const count = {
                        boxes: calls.filter((call) => call.kind === "fill").length,
                        labels: calls.filter(
                            (call) =>
                                call.kind === "fillText" &&
                                (call.text === "S · close-confirmed" ||
                                    call.text === "R · close-confirmed"),
                        ).length,
                    };
                    // Count actual paint, not emitted creates: skipped remove calls
                    // would leave persistent adapter drawings and fail this equality.
                    expect(count).toEqual({
                        boxes: paintedBoxes(frame),
                        labels: frame.zones.length,
                    });
                    expect(count.boxes).toBeLessThanOrEqual(16);
                    expect(count.labels).toBeLessThanOrEqual(8);
                    counts.push(count);
                    if (index > SATURATED_ZONE_STAGES.formed) {
                        await resumed.push(event);
                        const restored = await resumed.drain();
                        expect(restored.diagnostics).toEqual([]);
                        const restartBefore = restartedPaint.context.calls.length;
                        restartedPaint.adapter.onEmissions(restored);
                        // A genuinely fresh adapter after restart, with no copied drawing map.
                        expect(restartedPaint.context.calls.slice(restartBefore)).toEqual(calls);
                    }
                    if (index === SATURATED_ZONE_STAGES.formed) {
                        originalIdentities = frame.zones.map((zone) => zone.id);
                        const snapshot = await first.exportSnapshot();
                        if (snapshot === null)
                            throw new Error("eight-zone artifact snapshot missing");
                        await resumed.importSnapshot(JSON.parse(JSON.stringify(snapshot)));
                    }
                    if (index === SATURATED_ZONE_STAGES.reformed)
                        expect(
                            frame.zones.every((zone) => !originalIdentities.includes(zone.id)),
                        ).toBe(true);
                }
                expect(counts[0]).toEqual({ boxes: 0, labels: 0 });
                expect(counts[SATURATED_ZONE_STAGES.formed]).toEqual({ boxes: 16, labels: 8 });
                expect(counts[SATURATED_ZONE_STAGES.cleared]).toEqual({ boxes: 0, labels: 0 });
                expect(counts[SATURATED_ZONE_STAGES.reformed]).toEqual({ boxes: 16, labels: 8 });
                expect(replacementObserved).toBe(true);
                console.info(
                    JSON.stringify({
                        measurement: "actual-worker-real-canvas-adapter-eight-live-zone-lifecycle",
                        processedBars: counts.length,
                        stageCounts: Object.values(SATURATED_ZONE_STAGES).map(
                            (stage) => counts[stage],
                        ),
                        replacementObserved,
                        freshAdapterRestart: true,
                        limits: first.limits,
                    }),
                );
            } finally {
                continuousPaint.adapter.dispose();
                restartedPaint.adapter.dispose();
                await node.dispose();
            }
        },
        60000,
    );
    it.skipIf(skipArtifact)(
        "executes the shipped boot in a real worker thread and resumes exactly",
        async () => {
            requireArtifact();
            const compiled = await compile(ZONE_HOST_SOURCE, {
                apiVersion: 1,
                sourcePath: "zones-host.chart.ts",
            });
            const loaded: CompiledModuleExport = await import(
                `data:text/javascript;base64,${Buffer.from(compiled.moduleSource).toString("base64")}`
            );
            const node = createScriptRunner({
                compiled: buildBundleFromModule(loaded),
                capabilities: caps,
            });
            const first = createWorkerHost({
                capabilities: caps,
                workerLike: await artifactWorker(),
            });
            const resumed = createWorkerHost({
                capabilities: caps,
                workerLike: await artifactWorker(),
            });
            try {
                await first.load(compiled);
                await resumed.load(compiled);
                const bars = zoneFixture(100).map(({ closed: _closed, ...entry }) => ({
                    ...entry,
                    symbol: "X",
                    interval: "1m",
                    volume: 1,
                }));
                for (const bar of bars.slice(0, 80)) {
                    await first.push({ kind: "close", bar });
                    await node.push({ kind: "close", bar });
                    expect(await first.drain()).toEqual(node.drain());
                }
                const snapshot = await first.exportSnapshot();
                if (snapshot === null) throw new Error("artifact snapshot missing");
                await resumed.importSnapshot(JSON.parse(JSON.stringify(snapshot)));
                for (const bar of [
                    ...bars.slice(80),
                    { ...bars[99], time: 100 * 60000, open: 80, high: 81, low: 79, close: 80 },
                ]) {
                    await node.push({ kind: "close", bar });
                    await first.push({ kind: "close", bar });
                    await resumed.push({ kind: "close", bar });
                    const expected = node.drain();
                    expect(await first.drain()).toEqual(expected);
                    expect(await resumed.drain()).toEqual(expected);
                }
            } finally {
                first.dispose();
                resumed.dispose();
                await node.dispose();
            }
        },
        60000,
    );
});

describe("the runtime inside the shipped worker", () => {
    it.skipIf(skipArtifact)("knows when a pivot high is broken", async () => {
        requireArtifact();
        const compiled = await compile(
            `import { defineIndicator } from "@invinite-org/chartlang-core";
export default defineIndicator({
    name: "break",
    apiVersion: 1,
    compute: ({ plot, ta }) => {
        const pivots = ta.pivotsHighLow({ leftLength: 1, rightLength: 1, breakRule: "wick" });
        plot(pivots.unbrokenHighBreak.current ? 1 : 0);
    },
});
`,
            { apiVersion: 1, sourcePath: "break.chart.ts" },
        );
        const host = createWorkerHost({ capabilities: caps, workerLike: await artifactWorker() });
        try {
            await host.load(compiled);
            // The high of 12 is a pivot once the third bar has closed; the last bar passes it.
            const breaks: unknown[] = [];
            for (const [index, high] of [10, 12, 9, 9, 13].entries()) {
                const time = (index + 1) * 60_000;
                const bar = { time, open: 8, high, low: 7, close: 8, volume: 1 };
                await host.push({ kind: "close", bar: { ...bar, symbol: "X", interval: "1m" } });
                breaks.push(...(await host.drain()).plots.map((plot) => plot.value));
            }
            expect(breaks).toEqual([0, 0, 0, 0, 1]);
        } finally {
            host.dispose();
        }
    });
});

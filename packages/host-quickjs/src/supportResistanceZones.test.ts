// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { getQuickJS } from "quickjs-emscripten";
import type { HostSnapshot } from "@invinite-org/chartlang-host-worker";
import type { RunnerEmissions } from "@invinite-org/chartlang-adapter-kit";
import { QuickJsStepAbortedError } from "./errors.js";
import type { ScriptHost } from "./types.js";
import { compile } from "@invinite-org/chartlang-compiler";
import { capabilities } from "@invinite-org/chartlang-adapter-kit";
import type { Capabilities, DrawingEmission } from "@invinite-org/chartlang-adapter-kit";
import { createScriptRunner } from "../../runtime/src/createScriptRunner.js";
import { type CompiledModuleExport, buildBundleFromModule } from "../../runtime/src/loadBundle.js";
import {
    SATURATED_ZONE_OPTIONS,
    SATURATED_ZONE_STAGES,
    saturatedZoneFixture,
    zoneFixture,
} from "../../runtime/src/structures/__fixtures__/zones.js";
import { ZONE_RESOURCE_CASES } from "../../runtime/src/structures/__fixtures__/zone-resources.js";
import { ZONE_HOST_SOURCE } from "../../runtime/src/structures/__fixtures__/zone-script.js";
import { createQuickJsHost } from "./createQuickJsHost.js";
import { DISPATCHER_SOURCE } from "./dispatcherSource.generated.js";

const builtDispatcher = new URL("../dist/dispatcher.js", import.meta.url);
const artifactReady =
    DISPATCHER_SOURCE.includes("ta.supportResistanceZones") &&
    existsSync(builtDispatcher) &&
    readFileSync(builtDispatcher, "utf8").includes("ta.supportResistanceZones");
// An unbuilt or stale artifact must not read as green. Opt into skipping explicitly.
const skipArtifact = !artifactReady && process.env.CHARTLANG_ALLOW_MISSING_HOST_ARTIFACTS === "1";
function requireArtifact(): void {
    if (!artifactReady)
        throw new Error(
            "host-quickjs artifact not built or stale (dist/dispatcher.js / dispatcherSource.generated.ts lack ta.supportResistanceZones) — run `pnpm --filter @invinite-org/chartlang-host-quickjs build` (or set CHARTLANG_ALLOW_MISSING_HOST_ARTIFACTS=1 to skip)",
        );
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

type TestArm = Readonly<{
    name: string;
    semantic: boolean;
    limits?: { maxStepMs: number };
}>;
// Task 2 §4 requires measuring/disclosing default-limit timeouts, not a
// scheduling-independent availability guarantee. The host contract explicitly
// charges descheduling to wall time. Never use the semantic allowance as evidence
// that the production-default venue completed these workloads.
const TEST_ARMS: readonly TestArm[] = [
    {
        name: "semantic conformance (test-only 1000ms)",
        semantic: true,
        limits: { maxStepMs: 1000 },
    },
    { name: "availability measurement (unchanged default 1ms)", semantic: false },
];
const overshootWarning = /^step overshoot \d+\.\d{2}ms$/;
const interruptMessages = new Set([
    "interrupted",
    "guest reply did not settle",
    "guest job queue stopped before the reply settled",
]);
const poisonProbeSnapshot: HostSnapshot = {
    key: null,
    snapshot: {
        lastBarTime: 0,
        barIndex: -1,
        streams: {},
        savedAt: 0,
        snapshotVersion: 2,
        primary: { slots: {} },
    },
};
const poisonProbeEvent = {
    kind: "close",
    bar: {
        time: 0,
        open: 100,
        high: 101,
        low: 99,
        close: 100,
        volume: 1,
        symbol: "X",
        interval: "1m",
    },
} as const;

async function assertTimeAbortContainment(host: ScriptHost, errors: string[]): Promise<void> {
    // Only documented interrupt transport messages may precede the refusal.
    // Ordinary script errors, OOM, diagnostics and step-budget aborts stay red.
    const failures = errors.filter((entry) => !overshootWarning.test(entry));
    expect(failures).toHaveLength(1);
    expect(interruptMessages.has(failures[0])).toBe(true);
    const refusal = { name: "QuickJsStepAbortedError", reason: "time" };
    await expect(host.drain()).rejects.toMatchObject(refusal);
    await expect(host.exportSnapshot()).rejects.toMatchObject(refusal);
    await expect(host.importSnapshot(poisonProbeSnapshot)).rejects.toMatchObject(refusal);
    const beforePush = errors.length;
    await host.push(poisonProbeEvent);
    expect(errors.slice(beforePush)).toEqual([
        "push after an aborted step: host is unusable, dispose and rebuild it",
    ]);
    // No partial emissions can escape even after a refused subsequent push.
    await expect(host.drain()).rejects.toMatchObject(refusal);
    const beforeDispose = errors.length;
    expect(() => host.dispose()).not.toThrow();
    expect(errors).toHaveLength(beforeDispose);
}

async function observedDrain(
    host: ScriptHost,
    errors: string[],
    arm: TestArm,
): Promise<RunnerEmissions | null> {
    try {
        return await host.drain();
    } catch (error) {
        // Catch ONLY at the guest drain boundary, never around parity assertions.
        if (arm.semantic || !(error instanceof QuickJsStepAbortedError) || error.reason !== "time")
            throw error;
        await assertTimeAbortContainment(host, errors);
        return null;
    }
}

function assertCompletedErrors(errors: string[], arm: TestArm): void {
    expect(arm.semantic ? errors : errors.filter((entry) => !overshootWarning.test(entry))).toEqual(
        [],
    );
}
function verdict(completed: boolean, timedOut: boolean, errors: string[], arm: TestArm): string {
    if (timedOut) return "TIMEOUT";
    if (!completed) return "FAIL";
    if (errors.length > 0) return "OVERSHOOT";
    return arm.semantic ? "PASS" : "COMPLETED";
}

for (const arm of TEST_ARMS)
    describe(`supportResistanceZones shipped QuickJS artifact: ${arm.name}`, () => {
        it.skipIf(skipArtifact)(
            "saturates sixteen rectangles (formation + confirmed) and eight labels, clears, reforms and resumes",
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
                const module: CompiledModuleExport = await import(
                    `data:text/javascript;base64,${Buffer.from(compiled.moduleSource).toString("base64")}`
                );
                const geometryCaps: Capabilities = {
                    ...caps,
                    drawings: new Set(["rectangle", "text"]),
                    inputs: new Set(["int", "float", "enum"]),
                    maxDrawingsPerScript: {
                        lines: 0,
                        labels: 8,
                        boxes: 16,
                        polylines: 0,
                        other: 0,
                    },
                };
                const errors: string[] = [];
                const first = createQuickJsHost({
                    capabilities: geometryCaps,
                    ...(arm.limits === undefined ? {} : { limits: arm.limits }),
                    resolveInputs: () => SATURATED_ZONE_OPTIONS,
                    onHostError: (message) => errors.push(message),
                });
                const resumed = createQuickJsHost({
                    capabilities: geometryCaps,
                    ...(arm.limits === undefined ? {} : { limits: arm.limits }),
                    resolveInputs: () => SATURATED_ZONE_OPTIONS,
                    onHostError: (message) => errors.push(message),
                });
                const node = createScriptRunner({
                    compiled: buildBundleFromModule(module),
                    capabilities: geometryCaps,
                    resolveInputs: () => SATURATED_ZONE_OPTIONS,
                });
                const guestDrawings = new Map<string, DrawingEmission>();
                const nodeDrawings = new Map<string, DrawingEmission>();
                const counts: { boxes: number; labels: number }[] = [];
                let processedBars = 0;
                let completed = false;
                let timedOut = false;
                function applyDrawings(
                    target: Map<string, DrawingEmission>,
                    incoming: readonly DrawingEmission[],
                ): void {
                    for (const drawing of incoming) {
                        if (drawing.op === "remove") target.delete(drawing.handleId);
                        else target.set(drawing.handleId, drawing);
                    }
                }
                try {
                    await first.load(compiled);
                    await resumed.load(compiled);
                    for (const [
                        index,
                        { closed: _closed, ...entry },
                    ] of saturatedZoneFixture().entries()) {
                        const event = {
                            kind: "close",
                            bar: { ...entry, volume: 1, symbol: "X", interval: "1m" },
                        } as const;
                        const host = index <= SATURATED_ZONE_STAGES.formed ? first : resumed;
                        await node.push(event);
                        await host.push(event);
                        const actual = await observedDrain(host, errors, arm);
                        if (actual === null) {
                            timedOut = true;
                            return;
                        }
                        const expected = node.drain();
                        expect(actual.diagnostics).toEqual([]);
                        applyDrawings(guestDrawings, actual.drawings);
                        applyDrawings(nodeDrawings, expected.drawings);
                        // Recreated handles after restore may say create instead of update;
                        // the live geometry and identity must still match the uninterrupted node.
                        expect(
                            [...guestDrawings].map(([id, drawing]) => [
                                id,
                                drawing.drawingKind,
                                drawing.state,
                            ]),
                        ).toEqual(
                            [...nodeDrawings].map(([id, drawing]) => [
                                id,
                                drawing.drawingKind,
                                drawing.state,
                            ]),
                        );
                        const live = [...guestDrawings.values()];
                        const count = {
                            boxes: live.filter((drawing) => drawing.drawingKind === "rectangle")
                                .length,
                            labels: live.filter((drawing) => drawing.drawingKind === "text").length,
                        };
                        expect(count.boxes).toBeLessThanOrEqual(16);
                        expect(count.labels).toBeLessThanOrEqual(8);
                        counts.push(count);
                        processedBars += 1;
                        if (index === SATURATED_ZONE_STAGES.formed) {
                            const snapshot = await first.exportSnapshot();
                            if (snapshot === null)
                                throw new Error("saturated zone snapshot missing");
                            await resumed.importSnapshot(JSON.parse(JSON.stringify(snapshot)));
                            guestDrawings.clear();
                        }
                    }
                    expect(counts[0]).toEqual({ boxes: 0, labels: 0 });
                    expect(counts[SATURATED_ZONE_STAGES.formed]).toEqual({ boxes: 16, labels: 8 });
                    expect(counts[SATURATED_ZONE_STAGES.cleared]).toEqual({ boxes: 0, labels: 0 });
                    expect(counts[SATURATED_ZONE_STAGES.reformed]).toEqual({
                        boxes: 16,
                        labels: 8,
                    });
                    assertCompletedErrors(errors, arm);
                    completed = true;
                } finally {
                    console.info(
                        JSON.stringify({
                            measurement: "actual-quickjs-eight-live-box-eight-live-label-lifecycle",
                            arm: arm.name,
                            expectedBars: saturatedZoneFixture().length,
                            processedBars,
                            maxBoxes: Math.max(0, ...counts.map((count) => count.boxes)),
                            maxLabels: Math.max(0, ...counts.map((count) => count.labels)),
                            stageCounts: Object.values(SATURATED_ZONE_STAGES).map(
                                (stage) => counts[stage] ?? null,
                            ),
                            errors,
                            limits: first.limits,
                            verdict: verdict(completed, timedOut, errors, arm),
                        }),
                    );
                    first.dispose();
                    resumed.dispose();
                    await node.dispose();
                }
            },
            60000,
        );
        for (const fixture of ZONE_RESOURCE_CASES)
            it.skipIf(skipArtifact)(
                `canonical rectangles and labels: ${fixture.name} at the explicit arm limits`,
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
                    const module: CompiledModuleExport = await import(
                        `data:text/javascript;base64,${Buffer.from(compiled.moduleSource).toString("base64")}`
                    );
                    const geometryCaps: Capabilities = {
                        ...caps,
                        drawings: new Set(["rectangle", "text"]),
                        inputs: new Set(["int", "float", "enum"]),
                        maxDrawingsPerScript: {
                            lines: 0,
                            labels: 8,
                            boxes: 8,
                            polylines: 0,
                            other: 0,
                        },
                    };
                    const errors: string[] = [];
                    const host = createQuickJsHost({
                        capabilities: geometryCaps,
                        ...(arm.limits === undefined ? {} : { limits: arm.limits }),
                        resolveInputs: () => fixture.options,
                        onHostError: (message) => errors.push(message),
                    });
                    const node = createScriptRunner({
                        compiled: buildBundleFromModule(module),
                        capabilities: geometryCaps,
                        resolveInputs: () => fixture.options,
                    });
                    let processedBars = 0;
                    let completed = false;
                    let timedOut = false;
                    try {
                        await host.load(compiled);
                        for (let index = 0; index < fixture.count; index += 1) {
                            const period = fixture.name === "maximum" ? 512 : 40;
                            const close = 100 + 10 * Math.sin((index * 2 * Math.PI) / period);
                            const event = {
                                kind: "close",
                                bar: {
                                    time: index * 60000,
                                    open: close,
                                    high: close + 1,
                                    low: close - 1,
                                    close,
                                    volume: 1,
                                    symbol: "X",
                                    interval: "1m",
                                },
                            } as const;
                            await node.push(event);
                            await host.push(event);
                            const actual = await observedDrain(host, errors, arm);
                            if (actual === null) {
                                timedOut = true;
                                return;
                            }
                            expect(actual.diagnostics).toEqual([]);
                            expect(actual).toEqual(node.drain());
                            processedBars += 1;
                        }
                        expect(processedBars).toBe(fixture.count);
                        assertCompletedErrors(errors, arm);
                        completed = true;
                    } finally {
                        console.info(
                            JSON.stringify({
                                measurement: "canonical-eight-box-eight-label-actual-quickjs",
                                arm: arm.name,
                                fixture: fixture.name,
                                processedBars,
                                expectedBars: fixture.count,
                                errors,
                                limits: host.limits,
                                verdict: verdict(completed, timedOut, errors, arm),
                            }),
                        );
                        host.dispose();
                        await node.dispose();
                    }
                },
                60000,
            );
        for (const fixture of ZONE_RESOURCE_CASES)
            it.skipIf(skipArtifact)(
                `built dispatcher: ${fixture.name} at the explicit arm limits`,
                async () => {
                    requireArtifact();
                    const compiled = await compile(
                        `import { defineIndicator, ta, plot } from "@invinite-org/chartlang-core";
                export default defineIndicator({ name: "Zone resources", apiVersion: 1, compute({ ta, plot }) {
                    const sr = ta.supportResistanceZones(${JSON.stringify(fixture.options)}); plot(sr.support1.lower);
                } });`,
                        { apiVersion: 1, sourcePath: "zone-resources.chart.ts" },
                    );
                    const module: CompiledModuleExport = await import(
                        `data:text/javascript;base64,${Buffer.from(compiled.moduleSource).toString("base64")}`
                    );
                    const errors: string[] = [];
                    const host = createQuickJsHost({
                        capabilities: caps,
                        ...(arm.limits === undefined ? {} : { limits: arm.limits }),
                        onHostError: (message) => errors.push(message),
                    });
                    const node = createScriptRunner({
                        compiled: buildBundleFromModule(module),
                        capabilities: caps,
                    });
                    const started = performance.now();
                    let processedBars = 0;
                    let completed = false;
                    let timedOut = false;
                    try {
                        await host.load(compiled);
                        for (const bar of zoneFixture(fixture.count)) {
                            const index = bar.time / 60000;
                            const period = fixture.name === "maximum" ? 512 : 40;
                            const close = 100 + 10 * Math.sin((index * 2 * Math.PI) / period);
                            const event = {
                                kind: "close",
                                bar: {
                                    time: bar.time,
                                    open: close,
                                    high: close + 1,
                                    low: close - 1,
                                    close,
                                    volume: 1,
                                    symbol: "X",
                                    interval: "1m",
                                },
                            } as const;
                            await node.push(event);
                            await host.push(event);
                            const actual = await observedDrain(host, errors, arm);
                            if (actual === null) {
                                timedOut = true;
                                return;
                            }
                            expect(actual.diagnostics).toEqual([]);
                            expect(actual).toEqual(node.drain());
                            processedBars += 1;
                        }
                        expect(processedBars).toBe(fixture.count);
                        expect(await host.exportSnapshot()).not.toBeNull();
                        assertCompletedErrors(errors, arm);
                        completed = true;
                    } finally {
                        console.info(
                            JSON.stringify({
                                measurement: "quickjs-zone-resources",
                                arm: arm.name,
                                expectedBars: fixture.count,
                                fixture: fixture.name,
                                processedBars,
                                verdict: verdict(completed, timedOut, errors, arm),
                                elapsedMs: performance.now() - started,
                                errors,
                                limits: host.limits,
                            }),
                        );
                        host.dispose();
                        await node.dispose();
                    }
                },
                60000,
            );
        // A skip is a BLOCKED artifact gate, never host parity. No generator/build is run by this test.
        it.skipIf(skipArtifact)(
            "built dispatcher: Node parity and snapshot resume",
            async () => {
                requireArtifact();
                const compiled = await compile(ZONE_HOST_SOURCE, {
                    apiVersion: 1,
                    sourcePath: "zones-host.chart.ts",
                });
                const module: CompiledModuleExport = await import(
                    `data:text/javascript;base64,${Buffer.from(compiled.moduleSource).toString("base64")}`
                );
                const node = createScriptRunner({
                    compiled: buildBundleFromModule(module),
                    capabilities: caps,
                });
                const errors: string[] = [];
                const first = createQuickJsHost({
                    capabilities: caps,
                    ...(arm.limits === undefined ? {} : { limits: arm.limits }),
                    onHostError: (entry) => errors.push(entry),
                });
                const resumed = createQuickJsHost({
                    capabilities: caps,
                    ...(arm.limits === undefined ? {} : { limits: arm.limits }),
                    onHostError: (entry) => errors.push(entry),
                });
                let processedBars = 0;
                let completed = false;
                let timedOut = false;
                try {
                    await first.load(compiled);
                    await resumed.load(compiled);
                    const fixture = zoneFixture(100).map(({ closed: _closed, ...bar }) => ({
                        ...bar,
                        symbol: "X",
                        interval: "1m",
                        volume: 1,
                    }));
                    for (const bar of fixture.slice(0, 80)) {
                        await first.push({ kind: "close", bar });
                        await node.push({ kind: "close", bar });
                        const actual = await observedDrain(first, errors, arm);
                        if (actual === null) {
                            timedOut = true;
                            return;
                        }
                        expect(actual).toEqual(node.drain());
                        processedBars += 1;
                    }
                    const snapshot = await first.exportSnapshot();
                    if (snapshot === null) throw new Error("zone snapshot missing");
                    await resumed.importSnapshot(JSON.parse(JSON.stringify(snapshot)));
                    for (const bar of [
                        ...fixture.slice(80),
                        {
                            ...fixture[99],
                            time: 100 * 60000,
                            open: 80,
                            high: 81,
                            low: 79,
                            close: 80,
                        },
                    ]) {
                        await node.push({ kind: "close", bar });
                        await first.push({ kind: "close", bar });
                        const expected = node.drain();
                        const actualFirst = await observedDrain(first, errors, arm);
                        if (actualFirst === null) {
                            timedOut = true;
                            return;
                        }
                        expect(actualFirst).toEqual(expected);
                        await resumed.push({ kind: "close", bar });
                        const actualResumed = await observedDrain(resumed, errors, arm);
                        if (actualResumed === null) {
                            timedOut = true;
                            return;
                        }
                        expect(actualResumed).toEqual(expected);
                        processedBars += 1;
                    }
                    expect(processedBars).toBe(101);
                    assertCompletedErrors(errors, arm);
                    completed = true;
                } finally {
                    console.info(
                        JSON.stringify({
                            measurement: "quickjs-node-parity-snapshot-resume",
                            arm: arm.name,
                            processedBars,
                            expectedBars: 101,
                            errors,
                            limits: first.limits,
                            verdict: verdict(completed, timedOut, errors, arm),
                        }),
                    );
                    first.dispose();
                    resumed.dispose();
                    await node.dispose();
                }
            },
            60000,
        );
    });

describe("QuickJS default wall-clock interruption containment", () => {
    it("a scheduling pause aborts ordinary SMA with reason time and exposes no partial emissions", async () => {
        const compiled = await compile(
            `import { defineIndicator, ta, plot } from "@invinite-org/chartlang-core";
            export default defineIndicator({ name: "Scheduler pause control", apiVersion: 1,
                compute({ bar, ta, plot }) { plot(ta.sma(bar.close, 2)); }
            });`,
            { apiVersion: 1, sourcePath: "scheduler-pause-control.chart.ts" },
        );
        const errors: string[] = [];
        let pushing = false;
        let injected = false;
        let clockOffsetMs = 0;
        const host = createQuickJsHost({
            capabilities: caps,
            onHostError: (entry) => errors.push(entry),
            quickJsLike: async () => {
                const module = await getQuickJS();
                return {
                    newRuntime() {
                        const runtime = module.newRuntime();
                        return {
                            setMemoryLimit: (limit: number) => runtime.setMemoryLimit(limit),
                            setInterruptHandler(callback: () => boolean) {
                                runtime.setInterruptHandler(() => {
                                    // Simulate descheduling immediately before the REAL
                                    // interrupt handler samples wall time. No fake guest,
                                    // changed production budget, sleep or timing lottery.
                                    if (pushing && !injected) {
                                        clockOffsetMs += 10;
                                        injected = true;
                                    }
                                    return callback();
                                });
                            },
                            newContext: () => runtime.newContext(),
                            executePendingJobs: () => runtime.executePendingJobs(),
                            hasPendingJob: () => runtime.hasPendingJob(),
                            dispose: () => runtime.dispose(),
                        };
                    },
                };
            },
        });
        const realNow = performance.now.bind(performance);
        const clock = vi
            .spyOn(performance, "now")
            .mockImplementation(() => realNow() + clockOffsetMs);
        let aborted = false;
        try {
            expect(host.limits.maxCpuMsPerStep).toBe(1);
            expect(host.limits.maxHeapBytes).toBe(64 * 1024 * 1024);
            await host.load(compiled);
            for (let index = 0; index < 128; index += 1) {
                pushing = true;
                await host.push({
                    ...poisonProbeEvent,
                    bar: { ...poisonProbeEvent.bar, time: index * 60000 },
                });
                pushing = false;
                const actual = await observedDrain(host, errors, TEST_ARMS[1]);
                if (actual === null) {
                    aborted = true;
                    break;
                }
                expect(actual.diagnostics).toEqual([]);
            }
            expect(injected).toBe(true);
            expect(aborted).toBe(true);
            console.info(
                JSON.stringify({
                    measurement: "ordinary-sma-controlled-scheduling-pause",
                    simulatedPauseMs: clockOffsetMs,
                    limits: host.limits,
                    reason: "time",
                    verdict: "TIMEOUT_CONTAINED",
                    errors,
                }),
            );
        } finally {
            pushing = false;
            clock.mockRestore();
            host.dispose();
        }
    }, 60000);
});

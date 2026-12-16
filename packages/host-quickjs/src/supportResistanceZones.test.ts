// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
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

const artifactReady =
    DISPATCHER_SOURCE.includes("ta.supportResistanceZones") &&
    existsSync(new URL("../dist/dispatcher.js", import.meta.url)) &&
    readFileSync(new URL("../dist/dispatcher.js", import.meta.url), "utf8").includes(
        "ta.supportResistanceZones",
    );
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

describe("supportResistanceZones shipped QuickJS artifact", () => {
    it.skipIf(!artifactReady)(
        "saturates eight automatic rectangles and labels, clears, reforms and resumes at unchanged limits",
        async () => {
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
                maxDrawingsPerScript: { lines: 0, labels: 8, boxes: 8, polylines: 0, other: 0 },
            };
            const errors: string[] = [];
            const first = createQuickJsHost({
                capabilities: geometryCaps,
                resolveInputs: () => SATURATED_ZONE_OPTIONS,
                onHostError: (message) => errors.push(message),
            });
            const resumed = createQuickJsHost({
                capabilities: geometryCaps,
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
                    const actual = await host.drain();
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
                        boxes: live.filter((drawing) => drawing.drawingKind === "rectangle").length,
                        labels: live.filter((drawing) => drawing.drawingKind === "text").length,
                    };
                    expect(count.boxes).toBeLessThanOrEqual(8);
                    expect(count.labels).toBeLessThanOrEqual(8);
                    counts.push(count);
                    processedBars += 1;
                    if (index === SATURATED_ZONE_STAGES.formed) {
                        const snapshot = await first.exportSnapshot();
                        if (snapshot === null) throw new Error("saturated zone snapshot missing");
                        await resumed.importSnapshot(JSON.parse(JSON.stringify(snapshot)));
                        guestDrawings.clear();
                    }
                }
                expect(counts[0]).toEqual({ boxes: 0, labels: 0 });
                expect(counts[SATURATED_ZONE_STAGES.formed]).toEqual({ boxes: 8, labels: 8 });
                expect(counts[SATURATED_ZONE_STAGES.cleared]).toEqual({ boxes: 0, labels: 0 });
                expect(counts[SATURATED_ZONE_STAGES.reformed]).toEqual({ boxes: 8, labels: 8 });
                expect(errors.filter((message) => !message.startsWith("step overshoot "))).toEqual(
                    [],
                );
                completed = true;
            } finally {
                console.info(
                    JSON.stringify({
                        measurement: "actual-quickjs-eight-live-box-eight-live-label-lifecycle",
                        processedBars,
                        maxBoxes: Math.max(0, ...counts.map((count) => count.boxes)),
                        maxLabels: Math.max(0, ...counts.map((count) => count.labels)),
                        stageCounts: Object.values(SATURATED_ZONE_STAGES).map(
                            (stage) => counts[stage] ?? null,
                        ),
                        errors,
                        limits: first.limits,
                        verdict: !completed ? "FAIL" : errors.length > 0 ? "OVERSHOOT" : "PASS",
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
        it.skipIf(!artifactReady)(
            `canonical rectangles and labels: ${fixture.name} at unchanged QuickJS limits`,
            async () => {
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
                const errors: string[] = [];
                const host = createQuickJsHost({
                    capabilities: {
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
                    },
                    resolveInputs: () => fixture.options,
                    onHostError: (message) => errors.push(message),
                });
                let processedBars = 0;
                try {
                    await host.load(compiled);
                    for (let index = 0; index < fixture.count; index += 1) {
                        const period = fixture.name === "maximum" ? 512 : 40;
                        const close = 100 + 10 * Math.sin((index * 2 * Math.PI) / period);
                        await host.push({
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
                        });
                        expect((await host.drain()).diagnostics).toEqual([]);
                        processedBars += 1;
                    }
                    expect(
                        errors.filter((message) => !message.startsWith("step overshoot ")),
                    ).toEqual([]);
                } finally {
                    console.info(
                        JSON.stringify({
                            measurement: "canonical-eight-box-eight-label-actual-quickjs",
                            fixture: fixture.name,
                            processedBars,
                            expectedBars: fixture.count,
                            errors,
                            limits: host.limits,
                            verdict:
                                processedBars !== fixture.count
                                    ? "FAIL"
                                    : errors.length > 0
                                      ? "OVERSHOOT"
                                      : "PASS",
                        }),
                    );
                    host.dispose();
                }
            },
            60000,
        );
    for (const fixture of ZONE_RESOURCE_CASES)
        it.skipIf(!artifactReady)(
            `built dispatcher: ${fixture.name} at unchanged QuickJS limits`,
            async () => {
                const compiled = await compile(
                    `import { defineIndicator, ta, plot } from "@invinite-org/chartlang-core";
                export default defineIndicator({ name: "Zone resources", apiVersion: 1, compute({ ta, plot }) {
                    const sr = ta.supportResistanceZones(${JSON.stringify(fixture.options)}); plot(sr.support1.lower);
                } });`,
                    { apiVersion: 1, sourcePath: "zone-resources.chart.ts" },
                );
                const errors: string[] = [];
                const host = createQuickJsHost({
                    capabilities: caps,
                    onHostError: (message) => errors.push(message),
                });
                const started = performance.now();
                let processedBars = 0;
                try {
                    await host.load(compiled);
                    for (const bar of zoneFixture(fixture.count)) {
                        const index = bar.time / 60000;
                        const period = fixture.name === "maximum" ? 512 : 40;
                        const close = 100 + 10 * Math.sin((index * 2 * Math.PI) / period);
                        await host.push({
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
                        });
                        expect((await host.drain()).diagnostics).toEqual([]);
                        processedBars += 1;
                    }
                    expect(await host.exportSnapshot()).not.toBeNull();
                    // The host documents slow-but-complete steps as warnings, not aborts.
                    // Preserve every warning in the measurement instead of misclassifying it.
                    expect(
                        errors.filter((message) => !message.startsWith("step overshoot ")),
                    ).toEqual([]);
                } finally {
                    console.info(
                        JSON.stringify({
                            measurement: "quickjs-default-limits",
                            fixture: fixture.name,
                            processedBars,
                            verdict:
                                processedBars !== fixture.count ||
                                errors.some((message) => !message.startsWith("step overshoot "))
                                    ? "FAIL"
                                    : errors.length > 0
                                      ? "OVERSHOOT"
                                      : "PASS",
                            elapsedMs: performance.now() - started,
                            errors,
                            limits: host.limits,
                        }),
                    );
                    host.dispose();
                }
            },
            60000,
        );
    // A skip is a BLOCKED artifact gate, never host parity. No generator/build is run by this test.
    it.skipIf(!artifactReady)(
        "built dispatcher: Node parity and snapshot resume at default host limits",
        async () => {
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
            const first = createQuickJsHost({ capabilities: caps });
            const resumed = createQuickJsHost({ capabilities: caps });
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
                    expect(await first.drain()).toEqual(node.drain());
                }
                const snapshot = await first.exportSnapshot();
                if (snapshot === null) throw new Error("zone snapshot missing");
                await resumed.importSnapshot(JSON.parse(JSON.stringify(snapshot)));
                for (const bar of [
                    ...fixture.slice(80),
                    { ...fixture[99], time: 100 * 60000, open: 80, high: 81, low: 79, close: 80 },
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

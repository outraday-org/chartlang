// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import { describe, expect, it } from "vitest";
import { capabilities } from "@invinite-org/chartlang-adapter-kit";
import type { Capabilities } from "@invinite-org/chartlang-adapter-kit";
import { defineIndicator } from "@invinite-org/chartlang-core";
import type { StateStoreKey } from "@invinite-org/chartlang-core";
import { createScriptRunner } from "../createScriptRunner.js";
import { inMemoryPersistentStateStore } from "../persistentStateStore.js";
import { zoneFixture } from "../structures/__fixtures__/zones.js";
import { plot as runtimePlot } from "../emit/plot.js";
import {
    assignSupportResistanceSelectors,
    createSupportResistanceSlot,
    supportResistanceZones,
} from "./supportResistanceZones.js";
import { createSupportResistanceEngine } from "../structures/structures.js";
import {
    restoreSupportResistanceSlot,
    serialiseSupportResistanceSlot,
} from "./support-resistance/persistence.js";

const opts = {
    lookback: 64,
    leftBars: 1,
    rightBars: 1,
    atrLength: 3,
    minTouches: 2,
    touchSpacing: 4,
    minSpan: 4,
} as const;
const caps: Capabilities = {
    plots: capabilities.allLines(),
    drawings: new Set(),
    alerts: new Set(),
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
const script = defineIndicator({
    name: "zones",
    apiVersion: 1,
    compute() {
        const result = supportResistanceZones("zones.chart.ts:1:1#0", opts);
        runtimePlot("zones.chart.ts:2:1#0", result.support1.lower);
    },
});
const compiled = {
    ...script,
    manifest: {
        ...script.manifest,
        maxLookback: 127,
        seriesCapacities: { ohlcv: 128, "sr:zones.chart.ts:1:1#0": 1 },
    },
};
const bars = zoneFixture(90).map(({ closed: _closed, ...entry }) => ({
    ...entry,
    symbol: "X",
    interval: "1m",
    volume: 1,
}));
const mount = () => createScriptRunner({ compiled, capabilities: caps, now: () => 0 });
const key: StateStoreKey = {
    scriptHash: "zones",
    compilerVersion: "test",
    apiVersion: 1,
    capabilitiesHash: "zones",
    symbol: "X",
    mainInterval: "1m",
    requestedIntervals: [],
};

describe("supportResistanceZones runner persistence", () => {
    it("materializes stable selector views lazily without losing prior history", () => {
        const engine = createSupportResistanceEngine(opts);
        const slot = createSupportResistanceSlot(engine, 128);
        for (const incoming of zoneFixture(60)) {
            const outcome = engine.push(incoming);
            if (outcome.kind !== "committed") throw new Error("fixture did not commit");
            assignSupportResistanceSelectors(slot, outcome.frame);
        }
        const selector = slot.outputs.support1;
        expect(slot.outputs.support1).toBe(selector);
        expect(slot.outputs.support1.lower).toBe(selector.lower);
        expect(selector.lower.length).toBe(60);
        const recorded = slot.buffers.get("support1");
        if (recorded === undefined) throw new Error("selector buffer missing");
        for (let age = 0; age < 60; age += 1) {
            expect(selector.lower[age]).toBe(recorded.lower.at(age));
            expect(selector.generation[age]).toBe(recorded.generation.at(age));
        }
    });
    it("explicit import/export resumes wrapped histories exactly", async () => {
        const first = mount();
        const second = mount();
        await first.onHistory(bars.slice(0, 70));
        const snapshot = first.exportSnapshot();
        expect(second.importSnapshot(JSON.parse(JSON.stringify(snapshot)))).toEqual({
            barIndex: 69,
        });
        first.drain();
        for (const bar of bars.slice(70)) {
            await first.onBarClose(bar);
            await second.onBarClose(bar);
            expect(second.drain()).toEqual(first.drain());
            expect(second.exportSnapshot()).toEqual(first.exportSnapshot());
        }
        await first.dispose();
        await second.dispose();
    });
    it("corrupt and missing zone slots are atomic before stream/cursor mutation", async () => {
        const populated = mount();
        const fresh = mount();
        await populated.onHistory(bars.slice(0, 70));
        const snapshot = populated.exportSnapshot();
        if (snapshot === null) throw new Error("test snapshot missing");
        const baseline = fresh.exportSnapshot();
        for (const slots of [
            {},
            { "ta:zones.chart.ts:1:1#0": { kind: "ta.supportResistanceZones", version: 99 } },
        ]) {
            expect(() => fresh.importSnapshot({ ...snapshot, primary: { slots } })).toThrow(
                /support-resistance-snapshot|state snapshot failed validation/,
            );
            expect(fresh.exportSnapshot()).toEqual(baseline);
        }
        const stream = Object.values(snapshot.streams)[0];
        if (stream === undefined) throw new Error("test stream missing");
        const corrupted = { ...stream, buffers: { ...stream.buffers, close: [] } };
        expect(() => fresh.importSnapshot({ ...snapshot, streams: { main: corrupted } })).toThrow(
            /support-resistance-snapshot-stream-invalid/,
        );
        expect(fresh.exportSnapshot()).toEqual(baseline);
        await fresh.onHistory(bars);
        const uninterrupted = mount();
        await uninterrupted.onHistory(bars);
        expect(fresh.exportSnapshot()).toEqual(uninterrupted.exportSnapshot());
        await populated.dispose();
        await fresh.dispose();
        await uninterrupted.dispose();
    });
    it("rejects erased selector heads atomically through the real runner import", async () => {
        const donor = mount();
        const target = mount();
        try {
            await donor.onHistory(bars.slice(0, 70));
            const snapshot = donor.exportSnapshot();
            if (snapshot === null) throw new Error("test snapshot missing");
            const slotKey = "ta:zones.chart.ts:1:1#0";
            const corrupted = restoreSupportResistanceSlot(snapshot.primary?.slots[slotKey]);
            expect(corrupted.assignments.size).toBeGreaterThan(0);
            corrupted.assignments = new Map();
            for (const channel of corrupted.buffers.values()) {
                channel.lower.replaceHead(Number.NaN);
                channel.upper.replaceHead(Number.NaN);
                channel.generation.replaceHead(Number.NaN);
                channel.active.replaceHead(0);
                channel.terminal.replaceHead(0);
            }
            const baseline = target.exportSnapshot();
            expect(() =>
                target.importSnapshot({
                    ...snapshot,
                    primary: {
                        ...snapshot.primary,
                        slots: {
                            ...snapshot.primary?.slots,
                            [slotKey]: serialiseSupportResistanceSlot(corrupted),
                        },
                    },
                }),
            ).toThrow(/support-resistance-snapshot-invalid/);
            expect(target.exportSnapshot()).toEqual(baseline);
            await target.onHistory(bars.slice(0, 70));
            expect(target.exportSnapshot()).toEqual(donor.exportSnapshot());
        } finally {
            await donor.dispose();
            await target.dispose();
        }
    });
    it("automatic warm-start refuses invalid required slots with a named diagnostic and remains replayable", async () => {
        const donor = mount();
        await donor.onHistory(bars.slice(0, 70));
        const snapshot = donor.exportSnapshot();
        if (snapshot === null) throw new Error("test snapshot missing");
        const store = inMemoryPersistentStateStore({ key });
        await store.save({ ...snapshot, primary: { slots: {} } });
        const restored = createScriptRunner({
            compiled,
            capabilities: caps,
            persistentStateStore: store,
            now: () => 0,
        });
        const baseline = restored.exportSnapshot();
        await restored.warmStart(bars[70].time);
        expect(restored.exportSnapshot()).toEqual(baseline);
        expect(
            restored
                .drain()
                .diagnostics.some((entry) =>
                    entry.message.includes("support-resistance-snapshot-missing-slot"),
                ),
        ).toBe(true);
        await restored.onHistory(bars);
        expect(restored.exportSnapshot()).toEqual(await fullSnapshot());
        await restored.dispose();
        await donor.dispose();
    });
});
async function fullSnapshot() {
    const runner = mount();
    await runner.onHistory(bars);
    const snapshot = runner.exportSnapshot();
    await runner.dispose();
    return snapshot;
}

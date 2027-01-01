// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { capabilities } from "@invinite-org/chartlang-adapter-kit";
import type { Capabilities } from "@invinite-org/chartlang-adapter-kit";
import { defineIndicator } from "@invinite-org/chartlang-core";
import type {
    Bar,
    FixedRangeVolumeProfileOpts,
    JsonValue,
    StateSnapshot,
} from "@invinite-org/chartlang-core";
import { describe, expect, it } from "vitest";

import { type ScriptRunner, createScriptRunner } from "../createScriptRunner.js";
import { validateSnapshot } from "../persistentStateStore.validate.js";
import type { RuntimeTaNamespace } from "./index.js";

const CAPACITY = 12;
const START = 1_700_000_000_000;
const SLOT_KEY = "ta:profile";

const CAPABILITIES: Capabilities = {
    plots: capabilities.allPhase5Plots(),
    drawings: new Set(),
    alerts: new Set(),
    alertConditions: false,
    logs: false,
    inputs: new Set(),
    intervals: [],
    multiTimeframe: false,
    subPanes: 0,
    symInfoFields: new Set(),
    maxDrawingsPerScript: { lines: 0, labels: 0, boxes: 0, polylines: 0, other: 0 },
    maxLookback: CAPACITY - 1,
    maxTickHz: 10,
};

const timeOf = (index: number): number => START + index * 60_000;

function bar(index: number): Bar {
    const close = 100 + Math.sin(index) * 7 + index / 3;
    return {
        time: timeOf(index),
        open: close - 0.3,
        high: close + 1.1,
        low: close - 0.9,
        close,
        volume: 1_000 + ((index * 37) % 11) * 90,
        symbol: "AAPL",
        interval: "1m",
    };
}

const RANGE: FixedRangeVolumeProfileOpts = { from: timeOf(3), to: timeOf(9), rowSize: 6 };

type Reading = Readonly<{ poc: number; previousPoc: number; valHigh: number; buckets: unknown }>;

function runnerReading(
    sink: Reading[],
    opts: (time: number) => FixedRangeVolumeProfileOpts = () => RANGE,
): ScriptRunner {
    const compiled = defineIndicator({
        name: "profile",
        apiVersion: 1,
        compute: ({ bar: now, ta }) => {
            const { fixedRangeVolumeProfile } = ta as unknown as RuntimeTaNamespace;
            const profile = fixedRangeVolumeProfile("profile", opts(now.time as number));
            sink.push({
                poc: profile.poc.current,
                previousPoc: profile.poc[1],
                valHigh: profile.valHigh.current,
                buckets: profile.buckets,
            });
        },
    });
    return createScriptRunner({
        compiled: {
            ...compiled,
            manifest: {
                ...compiled.manifest,
                maxLookback: CAPACITY - 1,
                seriesCapacities: { ohlcv: CAPACITY },
            },
        },
        capabilities: CAPABILITIES,
    });
}

async function closeBars(runner: ScriptRunner, from: number, to: number): Promise<void> {
    for (let index = from; index < to; index += 1) await runner.onBarClose(bar(index));
}

/** What a store hands back: text, not the objects of the first runner. */
const stored = (runner: ScriptRunner): StateSnapshot =>
    JSON.parse(JSON.stringify(runner.exportSnapshot()));

function withSlot(snapshot: StateSnapshot, slot: JsonValue | undefined): StateSnapshot {
    const { [SLOT_KEY]: _dropped, ...slots } = snapshot.primary.slots;
    return {
        ...snapshot,
        primary: {
            ...snapshot.primary,
            slots: slot === undefined ? slots : { ...slots, [SLOT_KEY]: slot },
        },
    };
}

const BARS = 40;

describe("ta.fixedRangeVolumeProfile after a snapshot", () => {
    it("goes on as if it had never stopped, wherever it was cut", async () => {
        const straight: Reading[] = [];
        await closeBars(runnerReading(straight), 0, BARS);
        // The range left the ring long ago, and the profile is still whole.
        expect(straight[BARS - 1].buckets).toEqual(straight[9].buckets);
        expect(straight[9].buckets).toHaveLength(6);

        for (let cut = 1; cut < BARS; cut += 1) {
            const readings: Reading[] = [];
            const first = runnerReading(readings);
            await closeBars(first, 0, cut);
            const resumed = runnerReading(readings);
            resumed.importSnapshot(stored(first));
            await closeBars(resumed, cut, BARS);
            expect(readings, `cut after ${cut} bars`).toEqual(straight);
        }
    });

    it("keeps an empty profile empty", async () => {
        const never = (): FixedRangeVolumeProfileOpts => ({
            from: timeOf(3) + 1,
            to: timeOf(3) + 2,
        });
        const readings: Reading[] = [];
        const first = runnerReading(readings, never);
        await closeBars(first, 0, 30);
        const resumed = runnerReading(readings, never);
        resumed.importSnapshot(stored(first));
        await closeBars(resumed, 30, 31);
        expect(readings[30]).toEqual(readings[29]);
        expect(readings[30].buckets).toEqual([]);
    });

    it("does not cost the script its snapshot when the range has no finite start", async () => {
        const first = runnerReading([], () => ({ ...RANGE, from: Number.NEGATIVE_INFINITY }));
        await closeBars(first, 0, 20);
        expect(first.exportSnapshot()).not.toBeNull();
        expect(stored(first).primary.slots[SLOT_KEY]).toMatchObject({ finished: null });
    });

    it("does not show the profile of another range after an input was changed", async () => {
        const first = runnerReading([]);
        await closeBars(first, 0, 20);
        for (const changed of [
            { ...RANGE, from: timeOf(14), to: timeOf(17) },
            { ...RANGE, from: timeOf(2) },
            { ...RANGE, rowSize: 3 },
            { ...RANGE, valueAreaPct: 0.5 },
        ]) {
            const fresh: Reading[] = [];
            const resumed: Reading[] = [];
            const control = runnerReading(fresh, () => changed);
            control.importSnapshot(withSlot(stored(first), undefined));
            const runner = runnerReading(resumed, () => changed);
            runner.importSnapshot(stored(first));
            await closeBars(control, 20, 22);
            await closeBars(runner, 20, 22);
            expect(resumed.map(({ buckets }) => buckets)).toEqual(
                fresh.map(({ buckets }) => buckets),
            );
        }
    });

    it("keeps the finished profile when only its colour changes", async () => {
        const coloured = (time: number): FixedRangeVolumeProfileOpts => ({
            ...RANGE,
            bucketColor: time > timeOf(9) ? "#111111" : "#222222",
        });
        const readings: Reading[] = [];
        const first = runnerReading(readings, coloured);
        await closeBars(first, 0, 25);
        const resumed = runnerReading(readings, coloured);
        resumed.importSnapshot(stored(first));
        await closeBars(resumed, 25, 26);
        expect(readings[25].buckets).toEqual(readings[9].buckets);
        expect(readings[25].buckets).toContainEqual(expect.objectContaining({ color: "#222222" }));
    });

    it("takes a snapshot without the profile, as an older runtime wrote it", async () => {
        const first = runnerReading([]);
        await closeBars(first, 0, 30);
        const readings: Reading[] = [];
        const resumed = runnerReading(readings);
        expect(resumed.importSnapshot(withSlot(stored(first), undefined))).toEqual({
            barIndex: 29,
        });
        await closeBars(resumed, 30, 31);
        expect(readings[0].buckets).toEqual([]);
    });

    it("writes what an older runtime accepts and passes over", async () => {
        const first = runnerReading([]);
        await closeBars(first, 0, 30);
        const snapshot = stored(first);
        expect(validateSnapshot(snapshot)).toBe(true);
        expect(snapshot.snapshotVersion).toBe(2);
        // An older runtime drops a slot of a kind it does not know.
        const unknown = { ...(snapshot.primary.slots[SLOT_KEY] as object), kind: "ta.unknown" };
        const readings: Reading[] = [];
        const resumed = runnerReading(readings);
        resumed.importSnapshot(withSlot(snapshot, unknown));
        await closeBars(resumed, 30, 31);
        expect(readings).toHaveLength(1);
    });

    it("starts the profile anew when its part of the snapshot is damaged", async () => {
        const first = runnerReading([]);
        await closeBars(first, 0, 30);
        const snapshot = stored(first);
        const slot = snapshot.primary.slots[SLOT_KEY] as Record<string, JsonValue>;
        const finished = slot.finished as Record<string, JsonValue>;
        const profile = finished.profile as Record<string, JsonValue>;
        const buffer = slot.pocBuffer as Record<string, JsonValue>;
        const damaged: ReadonlyArray<JsonValue> = [
            { ...slot, pocBuffer: 1 },
            { ...slot, pocBuffer: { ...buffer, headIndex: 99 } },
            { ...slot, finished: 1 },
            { ...slot, finished: { ...finished, from: "x" } },
            { ...slot, finished: { ...finished, profile: 1 } },
            { ...slot, finished: { ...finished, profile: { ...profile, poc: "x" } } },
            { ...slot, finished: { ...finished, profile: { ...profile, buckets: 1 } } },
            { ...slot, finished: { ...finished, profile: { ...profile, buckets: [1] } } },
            {
                ...slot,
                finished: {
                    ...finished,
                    profile: {
                        ...profile,
                        buckets: Array.from({ length: 100_000 }, () => ({ price: 1, volume: 1 })),
                    },
                },
            },
            {
                ...slot,
                finished: {
                    ...finished,
                    profile: { ...profile, buckets: [{ price: 1, volume: "x" }] },
                },
            },
            {
                ...slot,
                finished: {
                    ...finished,
                    profile: { ...profile, buckets: [{ price: 1, volume: 1, color: 1 }] },
                },
            },
        ];
        for (const broken of damaged) {
            const readings: Reading[] = [];
            const resumed = runnerReading(readings);
            resumed.importSnapshot(withSlot(snapshot, broken));
            await closeBars(resumed, 30, 31);
            expect(readings[0].buckets).toEqual([]);
        }
    });
});

// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import { describe, expect, it } from "vitest";
import type { SupportResistanceState } from "@invinite-org/chartlang-core";
import {
    createSupportResistanceEngine,
    normalizeSupportResistanceOptions,
    restoreSupportResistanceEngine,
} from "./structures.js";
import { ZONE_RESOURCE_CASES } from "./__fixtures__/zone-resources.js";
import {
    SATURATED_ZONE_OPTIONS,
    SATURATED_ZONE_STAGES,
    saturatedZoneFixture,
    zoneFixture,
} from "./__fixtures__/zones.js";
import { advance, emptyState } from "./transition.js";

const settings = {
    mode: "atr",
    lookback: 4096,
    leftBars: 1,
    rightBars: 1,
    atrLength: 1,
    minTouches: 2,
    touchSpacing: 1,
    minSpan: 1,
    toleranceAtr: 0.01,
    minWidthAtr: 0.01,
    breakBufferAtr: 10,
} as const;

it("128-candidate budget evicts oldest anchor, then oldest serial, without a price event", () => {
    const options = normalizeSupportResistanceOptions(settings);
    const candidates = Array.from({ length: 128 }, (_, position) => ({
        serial: position + 1,
        side: "support" as const,
        seedAtr: 0.01,
        evidence: [{ index: position + 1, time: (position + 1) * 60_000, price: position + 1 }],
    }));
    const state: SupportResistanceState = {
        ...emptyState(),
        index: 200,
        startTime: 0,
        candidateSerial: 128,
        atr: 10,
        bars: [
            zoneFixture(1)[0],
            { time: 200 * 60_000, open: 500, high: 505, low: 490, close: 500, closed: true },
        ],
        candidates,
    };
    const next = advance(
        state,
        { time: 201 * 60_000, open: 500, high: 501, low: 495, close: 500, closed: true },
        options,
    );
    expect(next.candidates).toHaveLength(128);
    expect(next.candidates.some((candidate) => candidate.serial === 1)).toBe(false);
    expect(next.candidates.some((candidate) => candidate.serial === 129)).toBe(true);
    expect(next.events).toEqual([]);
});

it("active capacity evicts deterministically without an exit and bounds terminal events", () => {
    const options = normalizeSupportResistanceOptions(settings);
    const active = Array.from({ length: 32 }, (_, position) => {
        const price = position + 10;
        const anchor = { index: 5, time: 300_000, price };
        return {
            id: `sr:0:${position + 1}`,
            generation: position + 1,
            lower: price - 0.1,
            upper: price + 0.1,
            side: "support" as const,
            confirmedAt: 600_000,
            confirmedIndex: 10,
            formationAtr: 10,
            firstTouch: anchor,
            lastTouch: anchor,
            touchCount: 2,
            evidence: [anchor],
            strength: 2,
        };
    });
    const candidates = [
        {
            serial: 1,
            side: "resistance" as const,
            seedAtr: 10,
            evidence: [{ index: 18, time: 1_080_000, price: 110 }],
        },
    ];
    const bars = [
        { time: 1_140_000, open: 100, high: 105, low: 95, close: 100, closed: true },
        { time: 1_200_000, open: 100, high: 110, low: 95, close: 100, closed: true },
    ];
    const state: SupportResistanceState = {
        ...emptyState(),
        index: 20,
        startTime: 0,
        generation: 32,
        candidateSerial: 1,
        atr: 10,
        active,
        candidates,
        bars,
    };
    const next = advance(
        state,
        { time: 1_260_000, open: 100, high: 105, low: 95, close: 100, closed: true },
        options,
    );
    expect(next.active).toHaveLength(32);
    expect(next.active.some((zone) => zone.id === "sr:0:1")).toBe(false);
    expect(next.active.some((zone) => zone.id === "sr:0:33")).toBe(true);
    expect(next.events).toEqual([]);
    const broken = advance(
        next,
        { time: 1_320_000, open: 1000, high: 1000, low: 1000, close: 1000, closed: true },
        options,
    );
    expect(broken.events).toHaveLength(1);
    const supportBreak = advance(
        next,
        { time: 1_320_000, open: 1, high: 1, low: 1, close: 1, closed: true },
        { ...options, breakBufferAtr: 0 },
    );
    expect(supportBreak.events).toHaveLength(31);
});

it("evidence FIFO preserves first anchor and total independent count", () => {
    const engine = createSupportResistanceEngine({
        mode: "atr",
        lookback: 4096,
        leftBars: 1,
        rightBars: 1,
        atrLength: 3,
        touchSpacing: 4,
        minSpan: 8,
    });
    for (const bar of zoneFixture(400)) engine.push(bar);
    const zone = engine.frame().zones[0];
    expect(zone.evidence).toHaveLength(64);
    expect(zone.touchCount).toBeGreaterThan(64);
    expect(zone.firstTouch.index).toBeLessThan(zone.evidence[0].index);
    expect(
        restoreSupportResistanceEngine(JSON.parse(JSON.stringify(engine.snapshot()))).frame(),
    ).toEqual(engine.frame());
});

it("saturation feed causally forms eight zones, clears them, then replaces every identity", () => {
    const engine = createSupportResistanceEngine(SATURATED_ZONE_OPTIONS);
    let initialGenerations: number[] = [];
    for (const [index, entry] of saturatedZoneFixture().entries()) {
        engine.push(entry);
        const frame = engine.frame();
        expect(frame.zones.length).toBeLessThanOrEqual(8);
        if (index === SATURATED_ZONE_STAGES.formed) {
            expect(frame.support).toHaveLength(4);
            expect(frame.resistance).toHaveLength(4);
            initialGenerations = frame.zones.map((zone) => zone.generation);
        }
        if (index === SATURATED_ZONE_STAGES.cleared) expect(frame.zones).toEqual([]);
        if (index === SATURATED_ZONE_STAGES.reformed) {
            expect(frame.zones).toHaveLength(8);
            expect(frame.zones.every((zone) => !initialGenerations.includes(zone.generation))).toBe(
                true,
            );
        }
    }
    expect(initialGenerations).toHaveLength(8);
});

/** Measurement only. Laptop unit-test timings are not production budgets. */
describe("representative resource measurements", () => {
    for (const fixture of ZONE_RESOURCE_CASES)
        it(`${fixture.name}: state remains bounded after rolling retention`, () => {
            const engine = createSupportResistanceEngine(fixture.options);
            const started = performance.now();
            for (const bar of zoneFixture(fixture.count)) {
                const index = bar.time / 60_000;
                const period = fixture.name === "maximum" ? 512 : 40;
                const close = 100 + 10 * Math.sin((index * 2 * Math.PI) / period);
                engine.push({ ...bar, open: close, high: close + 1, low: close - 1, close });
            }
            const elapsedMs = performance.now() - started;
            const snapshot = engine.snapshot();
            const json = JSON.stringify(snapshot);
            const restoreStarted = performance.now();
            const restored = restoreSupportResistanceEngine(JSON.parse(json));
            const restoreMs = performance.now() - restoreStarted;
            expect(restored.frame()).toEqual(engine.frame());
            expect(snapshot.checkpoint.bars.length).toBeLessThanOrEqual(engine.options.lookback);
            expect(snapshot.suffix.length).toBeLessThanOrEqual(engine.options.correctionBars);
            expect(snapshot.checkpoint.candidates.length).toBeLessThanOrEqual(128);
            expect(snapshot.checkpoint.active.length).toBeLessThanOrEqual(32);
            expect(engine.frame().zones.length).toBeLessThanOrEqual(engine.options.maxZones);
            console.info(
                JSON.stringify({
                    measurement: "unit-test-only",
                    fixture: fixture.name,
                    bars: fixture.count,
                    elapsedMs: Math.round(elapsedMs * 100) / 100,
                    restoreMs: Math.round(restoreMs * 100) / 100,
                    snapshotBytes: Buffer.byteLength(json),
                    retainedBars: snapshot.checkpoint.bars.length + snapshot.suffix.length,
                    candidates: snapshot.checkpoint.candidates.length,
                    active: snapshot.checkpoint.active.length,
                }),
            );
        });
});

// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import { describe, expect, it } from "vitest";
import {
    SUPPORT_RESISTANCE_SELECTOR_FIELDS,
    SUPPORT_RESISTANCE_SELECTOR_KEYS,
} from "@invinite-org/chartlang-core";
import { zoneFixture } from "../structures/__fixtures__/zones.js";
import {
    createSupportResistanceEngine,
    restoreSupportResistanceEngine,
} from "../structures/structures.js";
import { harnessWithCtx, tick } from "./__fixtures__/runPrimitive.js";
import {
    supportResistanceZones,
    createSupportResistanceSlot,
    assignSupportResistanceSelectors,
} from "./supportResistanceZones.js";
import {
    serialiseSupportResistanceSlot,
    restoreSupportResistanceSlot,
} from "./support-resistance/persistence.js";

const opts = {
    lookback: 64,
    leftBars: 1,
    rightBars: 1,
    atrLength: 3,
    minTouches: 2,
    touchSpacing: 4,
    minSpan: 4,
    maxZones: 8,
} as const;
const bars = zoneFixture(100).map(({ closed: _closed, ...bar }) => ({
    ...bar,
    volume: 1,
    symbol: "TEST",
    interval: "1m",
}));
const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe("supportResistanceZones", () => {
    it("requires an active runtime", () =>
        expect(() => supportResistanceZones("a")).toThrow(/active script/));
    it("matches the pure engine, exposes real prior bounds and retains stable output handles", () => {
        const engine = createSupportResistanceEngine(opts);
        const identities = new Set();
        let previous = Number.NaN;
        harnessWithCtx(bars, 128, () => {
            const result = supportResistanceZones("a", opts);
            identities.add(result);
            const current = bars[result.support1.lower.length - 1];
            if (current !== undefined) engine.push({ ...current, closed: true });
            expect(result.frame).toEqual(engine.frame());
            expect(result.support1.lower[1]).toBe(previous);
            previous = result.support1.lower.current;
            expect(result.support8.lower[999]).toBeNaN();
            return result;
        });
        expect(identities.size).toBe(1);
    });
    it("ticks never change histories, terminal state, or engine snapshots; duplicate calls do not append", () => {
        const { ctxRef } = harnessWithCtx(bars, 128, () => supportResistanceZones("a", opts));
        const baseline = serialiseSupportResistanceSlot(
            restoreSupportResistanceSlot(
                json(serialiseCurrent(ctxRef.ctx.stream.taSlots.get("a"))),
            ),
        );
        for (const price of [1, 1000, 100, 5])
            tick(ctxRef, { ...bars[99], close: price, high: price + 1, low: price - 1 }, () =>
                supportResistanceZones("a", opts),
            );
        expect(serialiseCurrent(ctxRef.ctx.stream.taSlots.get("a"))).toEqual(baseline);
    });
    it("separates instances and resets every channel on option changes", () => {
        const { ctxRef } = harnessWithCtx(bars, 128, () => {
            const first = supportResistanceZones("a", opts);
            const second = supportResistanceZones("b", { ...opts, minTouches: 3 });
            expect(first).not.toBe(second);
            return first;
        });
        tick(ctxRef, bars[99], () => {
            const changed = supportResistanceZones("a", { ...opts, minTouches: 4 });
            expect(changed.support1.lower.length).toBe(0);
            expect(changed.frame.index).toBe(-1);
            return changed;
        });
    });
    it("does not mix a changed primary symbol or timeframe, and repeated calls remain idempotent", () => {
        const fixture = bars.map((entry, index) =>
            index >= 50 ? { ...entry, symbol: "OTHER", interval: "5m" } : entry,
        );
        let calls = 0;
        harnessWithCtx(fixture, 128, (incomingBar, context) => {
            // This small TA harness fixes its stream metadata; bind the changed
            // clock explicitly rather than silently testing the original symbol.
            context.stream.bar.symbol = incomingBar.symbol;
            context.stream.bar.interval = incomingBar.interval;
            const first = supportResistanceZones("a", opts);
            const second = supportResistanceZones("a", opts);
            expect(second).toBe(first);
            expect(first.frame.index).toBe(calls < 50 ? calls : calls - 50);
            expect(first.support1.lower.length).toBe(calls < 50 ? calls + 1 : calls - 49);
            calls += 1;
            return first;
        });
    });
    it("reserves the prior terminal slot, then compacts on the next close", () => {
        const engine = createSupportResistanceEngine(opts);
        const slot = createSupportResistanceSlot(engine, 128);
        for (const bar of zoneFixture(100)) {
            engine.push(bar);
            assignSupportResistanceSelectors(slot);
            slot.lastTime = bar.time;
        }
        const before = [...slot.assignments].find(([, entry]) => entry.zone.side === "support");
        expect(before).toBeDefined();
        engine.push({ time: 100 * 60000, open: 80, high: 81, low: 79, close: 80, closed: true });
        assignSupportResistanceSelectors(slot);
        expect(slot.assignments.get(before?.[0] ?? "support1")?.terminal).toBe(true);
        expect(slot.outputs.support1.generation.current).toBe(slot.outputs.support1.generation[1]);
        expect(slot.outputs.support1.active.current).toBe(0);
        expect(slot.outputs.support1.terminal.current).toBe(1);
        expect(slot.assignments.size).toBeLessThanOrEqual(8);
        expect(new Set([...slot.assignments.values()].map((entry) => entry.zone.id)).size).toBe(
            slot.assignments.size,
        );
        slot.lastTime = engine.frame().time;
        const restored = restoreSupportResistanceSlot(json(serialiseSupportResistanceSlot(slot)));
        expect(serialiseSupportResistanceSlot(restored)).toEqual(
            serialiseSupportResistanceSlot(slot),
        );
        engine.push({ time: 101 * 60000, open: 80, high: 81, low: 79, close: 80, closed: true });
        assignSupportResistanceSelectors(slot);
        expect(slot.outputs.support1.terminal.current).toBe(0);
    });
    it("reserves eight simultaneous breaks before eight competing active zones without duplicate identities", () => {
        const real = createSupportResistanceEngine(opts);
        for (const bar of zoneFixture(80)) real.push(bar);
        const seed = real.frame().zones[0];
        if (seed === undefined) throw new Error("zone seed missing");
        const zones = Array.from({ length: 8 }, (_, index) => ({
            ...seed,
            id: `test:${index + 1}`,
            generation: index + 1,
            side: index < 4 ? ("support" as const) : ("resistance" as const),
            lower: 10 + index * 10,
            upper: 11 + index * 10,
        }));
        let frame = {
            ...real.frame(),
            zones,
            support: zones.filter((entry) => entry.side === "support"),
            resistance: zones.filter((entry) => entry.side === "resistance"),
        };
        const engine = { ...real, frame: () => frame };
        const slot = createSupportResistanceSlot(engine, 8);
        assignSupportResistanceSelectors(slot);
        expect(slot.assignments.size).toBe(8);
        frame = { ...frame, zones: [...zones].reverse() };
        assignSupportResistanceSelectors(slot);
        expect(slot.outputs.support1.generation.current).toBe(4);
        for (const assignment of slot.assignments.values())
            expect(assignment.zone.generation).toBe(
                zones.find((original) => original.id === assignment.zone.id)?.generation,
            );
        const replacements = zones.map((entry) => ({
            ...entry,
            id: `${entry.id}:next`,
            generation: entry.generation + 8,
        }));
        frame = {
            ...frame,
            zones: replacements,
            support: replacements.filter((entry) => entry.side === "support"),
            resistance: replacements.filter((entry) => entry.side === "resistance"),
            events: zones.map((zone) => ({
                kind: "break" as const,
                time: 4800000,
                index: 80,
                close: 1,
                zone,
            })),
        };
        assignSupportResistanceSelectors(slot);
        expect([...slot.assignments.values()].every((entry) => entry.terminal)).toBe(true);
        expect(
            new Set([...slot.assignments.values()].map((entry) => entry.zone.generation)).size,
        ).toBe(8);
        for (const [key] of slot.assignments)
            expect(slot.outputs[key].generation.current).toBe(slot.outputs[key].generation[1]);
        frame = { ...frame, events: [] };
        assignSupportResistanceSelectors(slot);
        expect(slot.assignments.size).toBe(8);
        expect(
            [...slot.assignments.values()].every(
                (entry) => !entry.terminal && entry.zone.generation > 8,
            ),
        ).toBe(true);
    });
    it("round-trips eight simultaneous terminal reservations through the real engine snapshot validator", () => {
        const original = createSupportResistanceEngine({ ...opts, correctionBars: 1 });
        for (const bar of zoneFixture(80)) original.push(bar);
        const snapshot = original.snapshot();
        const seed = snapshot.checkpoint.active.find((entry) => entry.side === "support");
        if (seed === undefined) throw new Error("seed support missing");
        const active = Array.from({ length: 8 }, (_, index) => {
            const shift = index * 10 - 80;
            return {
                ...seed,
                id: `sr:0:${index + 1}`,
                generation: index + 1,
                lower: seed.lower + shift,
                upper: seed.upper + shift,
                firstTouch: { ...seed.firstTouch, price: seed.firstTouch.price + shift },
                lastTouch: { ...seed.lastTouch, price: seed.lastTouch.price + shift },
                evidence: seed.evidence.map((entry) => ({ ...entry, price: entry.price + shift })),
            };
        });
        const engine = restoreSupportResistanceEngine({
            ...snapshot,
            checkpoint: {
                ...snapshot.checkpoint,
                active,
                candidates: [],
                events: [],
                generation: 8,
            },
        });
        const slot = createSupportResistanceSlot(engine, 16);
        for (let index = 80; index < 96; index += 1) {
            engine.push({
                time: index * 60000,
                open: 100,
                high: 101,
                low: 99,
                close: 100,
                closed: true,
            });
            assignSupportResistanceSelectors(slot);
            slot.lastTime = engine.frame().time;
        }
        expect(slot.assignments.size).toBe(8);
        engine.push({ time: 96 * 60000, open: 1, high: 2, low: 1, close: 1, closed: true });
        assignSupportResistanceSelectors(slot);
        slot.lastTime = engine.frame().time;
        expect(slot.assignments.size).toBe(8);
        expect([...slot.assignments.values()].every((entry) => entry.terminal)).toBe(true);
        const restored = restoreSupportResistanceSlot(json(serialiseSupportResistanceSlot(slot)));
        expect(serialiseSupportResistanceSlot(restored)).toEqual(
            serialiseSupportResistanceSlot(slot),
        );
    });
    it("resumes every snapshot split with identical engine and selector history", () => {
        const fixture = zoneFixture(55);
        for (let split = 0; split < fixture.length; split += 1) {
            let resumed = createSupportResistanceSlot(createSupportResistanceEngine(opts), 16);
            const reference = createSupportResistanceSlot(createSupportResistanceEngine(opts), 16);
            for (let index = 0; index < fixture.length; index += 1) {
                if (index === split)
                    resumed = restoreSupportResistanceSlot(
                        json(serialiseSupportResistanceSlot(resumed)),
                    );
                for (const slot of [resumed, reference]) {
                    slot.engine.push(fixture[index]);
                    assignSupportResistanceSelectors(slot);
                    slot.lastTime = fixture[index].time;
                }
                expect(serialiseSupportResistanceSlot(resumed)).toEqual(
                    serialiseSupportResistanceSlot(reference),
                );
            }
        }
    });
    it.each([false, true])(
        "rejects erased selector assignments while the engine retains active or terminal zones (terminal=%s)",
        (terminal) => {
            const slot = createSupportResistanceSlot(createSupportResistanceEngine(opts), 128);
            for (const bar of zoneFixture(100)) {
                slot.engine.push(bar);
                assignSupportResistanceSelectors(slot);
                slot.lastTime = bar.time;
            }
            if (terminal) {
                slot.engine.push({
                    time: 100 * 60000,
                    open: 80,
                    high: 81,
                    low: 79,
                    close: 80,
                    closed: true,
                });
                assignSupportResistanceSelectors(slot);
                slot.lastTime = slot.engine.frame().time;
            }
            expect(slot.assignments.size).toBeGreaterThan(0);
            expect([...slot.assignments.values()].some((entry) => entry.terminal)).toBe(terminal);
            slot.assignments = new Map();
            for (const channel of slot.buffers.values()) {
                channel.lower.replaceHead(Number.NaN);
                channel.upper.replaceHead(Number.NaN);
                channel.generation.replaceHead(Number.NaN);
                channel.active.replaceHead(0);
                channel.terminal.replaceHead(0);
            }
            expect(() =>
                restoreSupportResistanceSlot(json(serialiseSupportResistanceSlot(slot))),
            ).toThrow(/support-resistance-snapshot-invalid/);
        },
    );
    it("rejects a self-consistent selector moved away from its canonical active rank", () => {
        const slot = createSupportResistanceSlot(createSupportResistanceEngine(opts), 128);
        for (const bar of zoneFixture(100)) {
            slot.engine.push(bar);
            assignSupportResistanceSelectors(slot);
            slot.lastTime = bar.time;
        }
        const selected = slot.assignments.get("support1");
        const source = slot.buffers.get("support1");
        const target = slot.buffers.get("support8");
        if (selected === undefined || source === undefined || target === undefined)
            throw new Error("support selector fixture missing");
        expect(slot.assignments.has("support8")).toBe(false);
        const shifted = new Map(slot.assignments);
        shifted.delete("support1");
        shifted.set("support8", selected);
        slot.assignments = shifted;
        for (const field of SUPPORT_RESISTANCE_SELECTOR_FIELDS) {
            target[field].replaceHead(source[field].at(0));
            source[field].replaceHead(field === "active" || field === "terminal" ? 0 : Number.NaN);
        }
        expect(() =>
            restoreSupportResistanceSlot(json(serialiseSupportResistanceSlot(slot))),
        ).toThrow(/support-resistance-snapshot-invalid/);
    });
    it("rejects malformed versions, capacities, histories and identity reservations by name", () => {
        const slot = createSupportResistanceSlot(createSupportResistanceEngine(opts), 16);
        for (const bar of zoneFixture(30)) {
            slot.engine.push(bar);
            assignSupportResistanceSelectors(slot);
            slot.lastTime = bar.time;
        }
        const value = serialiseSupportResistanceSlot(slot);
        expect(typeof value).toBe("object");
        if (value === null || Array.isArray(value) || typeof value !== "object")
            throw new Error("test snapshot");
        for (const patch of [
            { version: 2 },
            { lastTime: -1 },
            { assignments: Array(9).fill({}) },
            { channels: {} },
            { engine: {} },
        ]) {
            expect(() => restoreSupportResistanceSlot(json({ ...value, ...patch }))).toThrow(
                /support-resistance-snapshot-invalid/,
            );
        }
        expect(() => restoreSupportResistanceSlot(json(value), 32)).toThrow(/snapshot-invalid/);
        expect(SUPPORT_RESISTANCE_SELECTOR_KEYS).toHaveLength(16);
    });
});

function serialiseCurrent(value: unknown) {
    if (
        typeof value !== "object" ||
        value === null ||
        !("kind" in value) ||
        value.kind !== "ta.supportResistanceZones"
    )
        throw new Error("test slot missing");
    // Public serializer is exercised through the guard rather than coercing the runtime map.
    if (!isSupportResistanceSlot(value)) throw new Error("test slot malformed");
    return serialiseSupportResistanceSlot(value);
}
import { isSupportResistanceSlot } from "./support-resistance/persistence.js";

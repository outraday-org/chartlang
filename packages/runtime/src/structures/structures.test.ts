// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import { describe, expect, it } from "vitest";
import type {
    NormalizedSupportResistanceOptions,
    SupportResistanceBar,
    SupportResistanceCandidate,
    SupportResistanceState,
    SupportResistanceZone,
} from "@invinite-org/chartlang-core";
import { confirmedPivot } from "../ta/lib/causal-kernels.js";
import { CANDIDATE_TIE, EQUAL_RIGHT_EXTREME, zoneFixture } from "./__fixtures__/zones.js";
import { readOptions } from "./options.js";
import { advance, candidateFor, emptyState, frameOf, strengthOf } from "./transition.js";
import {
    createSupportResistanceEngine,
    normalizeSupportResistanceOptions,
    replaySupportResistance,
    restoreSupportResistanceEngine,
    SUPPORT_RESISTANCE_DECISIONS,
} from "./structures.js";

const fastOptions = {
    mode: "atr",
    lookback: 32,
    leftBars: 1,
    rightBars: 1,
    atrLength: 3,
    minTouches: 3,
    touchSpacing: 4,
    minSpan: 8,
    correctionBars: 16,
} as const;
const roundTrip = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const flatBar = (index: number, close = 100): SupportResistanceBar => ({
    time: index * 60_000,
    open: close,
    high: close,
    low: close,
    close,
    closed: true,
});
const normalized = normalizeSupportResistanceOptions(fastOptions);

function testZone(
    generation: number,
    lower: number,
    side: SupportResistanceZone["side"] = "support",
    touchIndex = 1,
): SupportResistanceZone {
    const firstTouch = { index: 1, time: 60_000, price: lower + 0.25 };
    const lastTouch = { index: touchIndex, time: touchIndex * 60_000, price: lower + 0.25 };
    return {
        id: `sr:0:${generation}`,
        generation,
        lower,
        upper: lower + 0.5,
        side,
        confirmedAt: 600_000,
        confirmedIndex: 10,
        formationAtr: 1,
        firstTouch,
        lastTouch,
        touchCount: 3,
        evidence: [firstTouch],
        strength: strengthOf(3, firstTouch, lastTouch, normalized.lookback),
    };
}
function withState(patch: Partial<SupportResistanceState>): SupportResistanceState {
    return {
        ...emptyState(),
        index: 20,
        startTime: 0,
        bars: zoneFixture(21),
        atr: 10,
        seedSum: 30,
        ...patch,
    };
}

describe("causal zone engine: frozen formation contract", () => {
    it("pins reviewed defaults, units, budgets and decision rules", () => {
        expect(normalizeSupportResistanceOptions()).toEqual({
            lookback: 252,
            leftBars: 5,
            rightBars: 5,
            atrLength: 14,
            minTouches: 3,
            touchSpacing: 8,
            minSpan: 40,
            maxZones: 6,
            minWidthAtr: 0.5,
            breakBufferAtr: 0.05,
            correctionBars: 128,
            mode: "atr",
            toleranceAtr: 1,
        });
        expect(SUPPORT_RESISTANCE_DECISIONS.pivot).toBe(
            "strict left, non-strict right; high processed before low",
        );
        expect(Object.isFrozen(SUPPORT_RESISTANCE_DECISIONS)).toBe(true);
    });
    it("equal right extreme qualifies the earlier center; equal left rejects later center", () => {
        const firstWindow = EQUAL_RIGHT_EXTREME.slice(0, 3).toReversed();
        expect(confirmedPivot((age) => firstWindow[age], 1, 1, "high")).toBe(4);
        const secondWindow = EQUAL_RIGHT_EXTREME.slice(1).toReversed();
        expect(confirmedPivot((age) => secondWindow[age], 1, 1, "high")).toBeNaN();
        expect(confirmedPivot((age) => -firstWindow[age], 1, 1, "low")).toBe(-4);
        expect(confirmedPivot(() => Number.NaN, 1, 1, "high")).toBeNaN();
    });
    it("chooses nearest candidate and oldest serial on a tie, mean referenced percent", () => {
        const candidates: SupportResistanceCandidate[] = CANDIDATE_TIE.centers.map(
            (price, index) => ({
                serial: index + 1,
                side: "support",
                seedAtr: 2,
                evidence: [{ price, time: index * 60_000, index }],
            }),
        );
        expect(
            candidateFor(candidates.toReversed(), CANDIDATE_TIE.incoming, "support", normalized)
                ?.serial,
        ).toBe(CANDIDATE_TIE.chosenSerial);
        expect(candidateFor(candidates, 101.8, "support", normalized)?.serial).toBe(2);
        expect(
            candidateFor(
                candidates,
                100.9,
                "support",
                normalizeSupportResistanceOptions({
                    ...fastOptions,
                    mode: "percent",
                    tolerancePercent: 1,
                }),
            )?.serial,
        ).toBe(1);
        expect(
            candidateFor(
                candidates,
                101.01,
                "support",
                normalizeSupportResistanceOptions({
                    ...fastOptions,
                    mode: "percent",
                    tolerancePercent: 1,
                }),
            )?.serial,
        ).toBe(2);
        expect(candidateFor(candidates, 101, "resistance", normalized)).toBeUndefined();
    });
    it("pins initial formation bounds, availability, ATR vintage, side, strength and IDs", () => {
        const { frames } = replaySupportResistance(zoneFixture(24), fastOptions);
        const born = frames.find((frame) => frame.zones.length > 0);
        expect(born?.index).toBe(10);
        expect(born?.zones[0]).toMatchObject({
            id: "sr:0:1",
            lower: 107.5,
            upper: 112.5,
            side: "resistance",
            confirmedIndex: 10,
            confirmedAt: 600_000,
            formationAtr: 10,
            firstTouch: { index: 1 },
            lastTouch: { index: 9 },
            touchCount: 3,
            strength: 3.25,
        });
        expect(frames[9].zones).toEqual([]);
        expect(frames[12].zones.map((zone) => zone.side).sort()).toEqual(["resistance", "support"]);
        expect(frames[12].zones.find((zone) => zone.side === "support")).toMatchObject({
            lower: 87.5,
            upper: 92.5,
            confirmedIndex: 12,
            firstTouch: { index: 3 },
            lastTouch: { index: 11 },
        });
    });
    it("does not resize active history when a later accepted pivot strengthens it", () => {
        const { frames } = replaySupportResistance(zoneFixture(80), fastOptions);
        const original = frames[12].zones;
        expect(original).toHaveLength(2);
        for (const zone of original) {
            const later = frames[79].zones.find((entry) => entry.id === zone.id);
            expect(later?.lower).toBe(zone.lower);
            expect(later?.upper).toBe(zone.upper);
            expect(later?.formationAtr).toBe(zone.formationAtr);
            expect(later?.touchCount).toBeGreaterThan(zone.touchCount);
        }
        expect(original[0].touchCount).toBe(3);
    });
    it("uses the confirming bar ATR and preserves minimum width near zero", () => {
        const options = normalizeSupportResistanceOptions({ ...fastOptions, minWidthAtr: 10 });
        const candidate: SupportResistanceCandidate = {
            serial: 1,
            side: "support",
            seedAtr: 10,
            evidence: [
                { index: 3, time: 180_000, price: 1 },
                { index: 7, time: 420_000, price: 1 },
            ],
        };
        const state = withState({
            index: 11,
            bars: [
                { time: 600_000, open: 2, high: 3, low: 2, close: 2, closed: true },
                { time: 660_000, open: 2, high: 3, low: 1, close: 2, closed: true },
            ],
            candidates: [candidate],
            candidateSerial: 1,
            atr: 10,
        });
        const next = advance(
            state,
            { time: 720_000, open: 2, high: 3, low: 2, close: 2, closed: true },
            options,
        );
        const zone = next.active[0];
        expect(zone.formationAtr).toBe(7);
        expect(zone.lower).toBe(0.5);
        expect(zone.upper - zone.lower).toBe(70);
        expect(zone.confirmedIndex).toBe(12);
        expect(zone.firstTouch.index).toBe(3);
        expect(next.events).toEqual([]);
    });
    it("price scaling is equivariant in ATR and percentage modes", () => {
        for (const mode of ["atr", "percent"] as const) {
            const settings =
                mode === "atr" ? fastOptions : { ...fastOptions, mode, tolerancePercent: 0.5 };
            const bars = zoneFixture(60);
            const base = replaySupportResistance(bars, settings).frames;
            const scaled = replaySupportResistance(
                bars.map((bar) => ({
                    ...bar,
                    open: bar.open * 10,
                    high: bar.high * 10,
                    low: bar.low * 10,
                    close: bar.close * 10,
                })),
                settings,
            ).frames;
            base.forEach((frame, index) =>
                frame.zones.forEach((zone, rank) => {
                    const target = scaled[index].zones[rank];
                    expect(target.id).toBe(zone.id);
                    expect(target.lower).toBeCloseTo(zone.lower * 10);
                    expect(target.upper).toBeCloseTo(zone.upper * 10);
                }),
            );
        }
    });
});

describe("closed-bar admission and readiness", () => {
    it("separates empty, short, ready-empty and valid zero ATR in either mode", () => {
        const engine = createSupportResistanceEngine(fastOptions);
        expect(engine.frame()).toMatchObject({
            status: "insufficient-history",
            index: -1,
            time: null,
            atr: null,
            zones: [],
        });
        for (let index = 0; index < 32; index += 1)
            expect(engine.push(flatBar(index)).kind).toBe("committed");
        expect(engine.frame()).toMatchObject({ status: "zero-atr", atr: 0, zones: [] });
        const percent = createSupportResistanceEngine({ ...fastOptions, mode: "percent" });
        for (const bar of zoneFixture(32)) {
            percent.push({
                ...bar,
                high: bar.close,
                low: bar.close,
                open: bar.close,
                close: bar.close,
            });
        }
        expect(percent.frame().atr).toBeGreaterThan(0); // gaps in flat bars still have TR
        const monotonic = createSupportResistanceEngine(fastOptions);
        for (let index = 0; index < 32; index += 1) monotonic.push(flatBar(index, index + 1));
        expect(monotonic.frame()).toMatchObject({ status: "ready", zones: [] });
        const zeroPercent = createSupportResistanceEngine({ ...fastOptions, mode: "percent" });
        for (let index = 0; index < 32; index += 1) zeroPercent.push(flatBar(index));
        expect(zeroPercent.frame()).toMatchObject({ status: "zero-atr", zones: [] });
    });
    it("forming, malformed and out-of-order inputs do not mutate state", () => {
        const engine = replaySupportResistance(zoneFixture(50), fastOptions).engine;
        const snapshot = JSON.stringify(engine.snapshot());
        expect(engine.push({ ...flatBar(50), closed: false }).kind).toBe("forming");
        for (const bad of [
            { close: -1 },
            { low: 0 },
            { high: Number.NaN },
            { high: 99 },
            { low: 101 },
            { time: -1 },
            { time: 1.5 },
            { time: Number.MAX_SAFE_INTEGER + 1 },
            { close: Number.POSITIVE_INFINITY },
            { open: 1e101 },
        ]) {
            expect(engine.push({ ...flatBar(50), ...bad }).kind).toBe("invalid-input");
        }
        expect(engine.push({ ...flatBar(20), time: 20 * 60_000 + 1 }).kind).toBe("out-of-order");
        expect(JSON.stringify(engine.snapshot())).toBe(snapshot);
    });
    it("latest and retained historical duplicates ignore volume; changed OHLC needs replay", () => {
        const bars = zoneFixture(50);
        const engine = replaySupportResistance(bars, fastOptions).engine;
        const snapshot = JSON.stringify(engine.snapshot());
        const withVolume = { ...bars[49], volume: Number.NaN };
        expect(engine.push(withVolume).kind).toBe("duplicate");
        expect(engine.push(bars[20]).kind).toBe("duplicate");
        expect(engine.push(bars[5]).kind).toBe("duplicate");
        expect(engine.push({ ...bars[49], close: 101 }).kind).toBe("correction-required");
        expect(engine.push({ ...bars[20], close: 101 }).kind).toBe("reset-required");
        expect(JSON.stringify(engine.snapshot())).toBe(snapshot);
    });
    it("gaps do not create synthetic history", () => {
        const engine = createSupportResistanceEngine(fastOptions);
        expect(engine.push(flatBar(1)).kind).toBe("committed");
        expect(engine.push(flatBar(1000)).kind).toBe("committed");
        expect(engine.frame().index).toBe(1);
        expect(engine.frame().time).toBe(60_000_000);
    });
    it("validates every option and incompatible mode fields", () => {
        const badOptions: unknown[] = [
            null,
            [],
            { mode: "other" },
            { mode: "atr", tolerancePercent: 1 },
            { mode: "percent", toleranceAtr: 1 },
            { mode: "atr", lookback: 4097 },
            { mode: "atr", minTouches: 1 },
            { mode: "atr", maxZones: 9 },
            { mode: "atr", maxZones: 0 },
            { mode: "atr", rightBars: 1.1 },
            { mode: "atr", atrLength: Number.POSITIVE_INFINITY },
            { mode: "atr", minWidthAtr: 0 },
            { mode: "percent", tolerancePercent: -1 },
            { mode: "atr", correctionBars: 513 },
            { mode: "atr", lookback: 16 },
            { mode: "atr", unknown: true },
        ];
        for (const input of badOptions) expect(() => readOptions(input)).toThrow("invalid-options");
    });
});

describe("lifecycle and selection", () => {
    it("retains break exactly once including when unselected, no role flip in-band", () => {
        const engine = replaySupportResistance(zoneFixture(80), {
            ...fastOptions,
            maxZones: 1,
        }).engine;
        expect(engine.frame().zones).toHaveLength(1);
        expect(engine.snapshot().checkpoint.active).toHaveLength(2);
        expect(engine.push(flatBar(80, 90)).kind).toBe("committed");
        expect(engine.frame().support).toHaveLength(1);
        expect(engine.frame().events).toEqual([]);
        engine.push(flatBar(81, 120));
        expect(engine.frame().events.map((event) => event.zone.side)).toEqual(["resistance"]);
        engine.push(flatBar(82, 120));
        expect(engine.frame().events).toEqual([]);
        expect(engine.frame().zones.every((zone) => zone.side === "support")).toBe(true);
        engine.push(flatBar(83, 80));
        expect(engine.frame().events.map((event) => event.zone.side)).toEqual(["support"]);
    });
    it("break precedes expiry; expiry itself emits nothing", () => {
        const oldZone = testZone(1, 90);
        const state = withState({ index: 40, active: [oldZone], generation: 1 });
        const expired = advance(state, flatBar(41), normalized);
        expect(expired.active).toEqual([]);
        expect(expired.events).toEqual([]);
        const broken = advance(state, flatBar(41, 80), normalized);
        expect(broken.events).toHaveLength(1);
        expect(broken.active).toEqual([]);
    });
    it("selection uses distance, strength, lower bound and generation, not changing side", () => {
        const first = testZone(1, 90, "support", 17);
        const second = testZone(2, 109.5, "resistance", 17);
        const state = withState({ active: [second, first] });
        expect(frameOf(state, normalized).zones.map((zone) => zone.id)).toEqual([
            first.id,
            second.id,
        ]);
        expect(frameOf(state, { ...normalized, maxZones: 1 }).zones.map((zone) => zone.id)).toEqual(
            [first.id],
        );
        expect(state.active).toHaveLength(2);
        const inBand = withState({ active: [first], bars: [flatBar(20, 90.1)] });
        expect(frameOf(inBand, normalized).support[0].id).toBe(first.id);
    });
    it("birth is silent; overlap is rejected without replacing existing identity", () => {
        const bars = zoneFixture(24);
        let state = emptyState();
        for (const bar of bars) state = advance(state, bar, normalized);
        expect(state.active).toHaveLength(2);
        expect(state.generation).toBe(2);
        expect(state.events).toEqual([]);
        const first = state.active[0];
        const widened = { ...first, lower: 1, upper: 1000 };
        let overlapState: SupportResistanceState = {
            ...emptyState(),
            active: [widened],
            generation: first.generation,
            startTime: 0,
        };
        for (const bar of bars) overlapState = advance(overlapState, bar, normalized);
        expect(overlapState.active).toHaveLength(1);
        expect(overlapState.active[0].id).toBe(first.id);
        expect(overlapState.events).toEqual([]);
    });
    it("consumes an overlapping activation without merging or minting a replacement ID", () => {
        let state = emptyState();
        for (const bar of zoneFixture(12)) {
            state = advance(state, bar, normalized);
        }
        const occupying = testZone(2, 91.5);
        const result = advance(
            { ...state, active: [...state.active, occupying], generation: 2 },
            zoneFixture(13)[12],
            normalized,
        );
        expect(result.active.map((zone) => zone.id)).toEqual(["sr:0:1", "sr:0:2"]);
        expect(result.generation).toBe(2);
        expect(result.candidates).toEqual([]);
        expect(result.events).toEqual([]);
    });
    it("a close exactly on the buffered break edge is not a break", () => {
        const support = testZone(1, 90);
        const resistance = testZone(2, 110, "resistance");
        const state = withState({ active: [support, resistance], generation: 2 });
        expect(advance(state, flatBar(21, 89.95), normalized).events).toEqual([]);
        expect(advance(state, flatBar(21, 110.55), normalized).events).toEqual([]);
        expect(advance(state, flatBar(21, 89.94), normalized).events[0].zone.id).toBe(support.id);
        expect(advance(state, flatBar(21, 110.56), normalized).events[0].zone.id).toBe(
            resistance.id,
        );
    });
    it("spacing deduplicates nearby turns and span must qualify", () => {
        expect(
            replaySupportResistance(zoneFixture(31), {
                ...fastOptions,
                touchSpacing: 16,
                minTouches: 2,
                minSpan: 30,
            }).frames.every((frame) => frame.zones.length === 0),
        ).toBe(true);
        const births = replaySupportResistance(zoneFixture(80), {
            ...fastOptions,
            touchSpacing: 8,
            minSpan: 16,
        }).frames;
        expect(births.find((frame) => frame.zones.length > 0)?.index).toBe(18);
    });
});

describe("causal replay and persistence", () => {
    it("batch is the exact step fold, and every prefix is future-independent", () => {
        const bars = zoneFixture(100);
        const batch = replaySupportResistance(bars, fastOptions);
        const engine = createSupportResistanceEngine(fastOptions);
        const streamed = bars.map((bar) => {
            const result = engine.push(bar);
            if (result.kind !== "committed") throw new Error(result.kind);
            return result.frame;
        });
        expect(streamed).toEqual(batch.frames);
        for (let prefix = 0; prefix <= bars.length; prefix += 1)
            expect(replaySupportResistance(bars.slice(0, prefix), fastOptions).frames).toEqual(
                batch.frames.slice(0, prefix),
            );
    });
    it("every JSON snapshot split resumes bit-exactly, even past bounded checkpoint rollovers", () => {
        const bars = [
            ...zoneFixture(85),
            flatBar(85, 120),
            flatBar(86, 80),
            ...zoneFixture(35).map((bar) => ({ ...bar, time: bar.time + 87 * 60_000 })),
        ];
        const reference = replaySupportResistance(bars, fastOptions);
        for (let split = 0; split <= bars.length; split += 1) {
            const engine = replaySupportResistance(bars.slice(0, split), fastOptions).engine;
            const restored = restoreSupportResistanceEngine(
                roundTrip(engine.snapshot()),
                fastOptions,
            );
            expect(restored.frame()).toEqual(engine.frame());
            for (let index = split; index < bars.length; index += 1) {
                const result = restored.push(bars[index]);
                expect(result.kind).toBe("committed");
                expect(restored.frame()).toEqual(reference.frames[index]);
            }
            expect(restored.snapshot()).toEqual(reference.engine.snapshot());
        }
    });
    it("retained correction uses a preceding checkpoint, older correction requests reset", () => {
        const bars = zoneFixture(150);
        const engine = replaySupportResistance(bars, fastOptions).engine;
        const changed = { ...bars[140], high: 109 };
        const correctedBars = bars.map((bar, index) => (index === 140 ? changed : bar));
        const reference = replaySupportResistance(correctedBars, fastOptions);
        const correction = engine.correct(changed);
        expect(correction.kind).toBe("corrected");
        if (correction.kind !== "corrected") throw new Error("missing correction");
        expect(correction.frames).toEqual(reference.frames.slice(140));
        expect(engine.snapshot()).toEqual(reference.engine.snapshot());
        const restored = restoreSupportResistanceEngine(roundTrip(engine.snapshot()));
        expect(restored.frame()).toEqual(reference.engine.frame());
        expect(restored.correct({ ...bars[1], high: 111 }).kind).toBe("reset-required");
        expect(restored.correct(changed).kind).toBe("duplicate");
        expect(restored.correct({ ...changed, closed: false }).kind).toBe("forming");
        expect(restored.correct({ ...changed, low: -1 }).kind).toBe("invalid-input");
        expect(restored.correct(flatBar(500)).kind).toBe("not-found");
        expect(
            replaySupportResistance(correctedBars.slice(-16), fastOptions).engine.snapshot(),
        ).not.toEqual(restored.snapshot());
    });
    it("exports immutable fresh values, caller bar mutation cannot change state", () => {
        const bar = { ...zoneFixture(1)[0] };
        const engine = createSupportResistanceEngine(fastOptions);
        engine.push(bar);
        bar.close = 500;
        expect(engine.frame().time).toBe(0);
        expect(engine.snapshot().suffix[0].close).toBe(100);
        expect(Object.isFrozen(engine.snapshot().suffix)).toBe(true);
        for (const next of zoneFixture(40).slice(1)) engine.push(next);
        const frame = engine.frame();
        expect(Object.isFrozen(frame.zones[0].evidence[0])).toBe(true);
        expect(engine.frame()).not.toBe(frame);
    });
    it("rejects hostile versions, size, numbers, counters, IDs and option mismatches by name", () => {
        const engine = replaySupportResistance(zoneFixture(80), fastOptions).engine;
        const good = engine.snapshot();
        expect(() => restoreSupportResistanceEngine({ ...good, version: 999 })).toThrow(
            "snapshot-version",
        );
        expect(() => restoreSupportResistanceEngine(good, { ...fastOptions, maxZones: 8 })).toThrow(
            "snapshot-options",
        );
        expect(() =>
            restoreSupportResistanceEngine({
                ...good,
                suffix: Array.from({ length: 513 }, () => flatBar(0)),
            }),
        ).toThrow("snapshot-oversized");
        const badCheckpoints = [
            { ...good.checkpoint, index: 0.1 },
            { ...good.checkpoint, index: Number.POSITIVE_INFINITY },
            { ...good.checkpoint, atr: Number.NaN },
            { ...good.checkpoint, generation: Number.MAX_SAFE_INTEGER },
            { ...good.checkpoint, bars: [] },
            { ...good.checkpoint, startTime: null },
            { ...good.checkpoint, candidates: Array.from({ length: 129 }, () => ({})) },
            { ...good.checkpoint, active: [{ ...good.checkpoint.active[0], id: "fake" }] },
            { ...good.checkpoint, active: [{ ...good.checkpoint.active[0], strength: 123 }] },
            { ...good.checkpoint, active: [{ ...good.checkpoint.active[0], lower: -1 }] },
            { ...good.checkpoint, active: [{ ...good.checkpoint.active[0], evidence: [] }] },
        ];
        for (const checkpoint of badCheckpoints) {
            expect(() => restoreSupportResistanceEngine({ ...good, checkpoint })).toThrow(
                /snapshot-(malformed|oversized)/,
            );
        }
        expect(() =>
            restoreSupportResistanceEngine({
                ...good,
                suffix: [{ ...good.suffix[0], closed: false }],
            }),
        ).toThrow("snapshot-malformed");
        expect(() =>
            restoreSupportResistanceEngine({ ...good, suffix: good.suffix.toReversed() }),
        ).toThrow("snapshot-malformed");
        const cyclic: Record<string, unknown> = {};
        cyclic.self = cyclic;
        expect(() => restoreSupportResistanceEngine(cyclic)).toThrow("snapshot-malformed");
        expect(() => restoreSupportResistanceEngine({ ...good, ignored: "x".repeat(129) })).toThrow(
            "snapshot-oversized",
        );
        let accessorCalled = false;
        expect(() =>
            restoreSupportResistanceEngine({
                get version() {
                    accessorCalled = true;
                    return 1;
                },
            }),
        ).toThrow("snapshot-malformed");
        expect(accessorCalled).toBe(false);
    });
});

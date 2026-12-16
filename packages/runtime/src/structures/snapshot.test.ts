// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import { expect, it } from "vitest";
import { zoneFixture } from "./__fixtures__/zones.js";
import { advance, emptyState, frameOf } from "./transition.js";
import {
    replaySupportResistance,
    restoreSupportResistanceEngine,
    SupportResistanceError,
} from "./structures.js";

const codeOf = (snapshot: unknown): string | null => {
    try {
        restoreSupportResistanceEngine(snapshot);
        return null;
    } catch (error) {
        if (error instanceof SupportResistanceError) return error.code;
        throw error;
    }
};

it("private engine rings match the pure chronological transition across wraparound", () => {
    const history = zoneFixture(200);
    const engine = replaySupportResistance([], {
        lookback: 32,
        leftBars: 1,
        rightBars: 1,
        atrLength: 3,
        touchSpacing: 4,
        minSpan: 8,
        correctionBars: 16,
    }).engine;
    let pureState = emptyState();
    const pureStates = [pureState];
    for (const incoming of history) {
        const before = JSON.stringify(pureState);
        const nextState = advance(pureState, incoming, engine.options);
        expect(JSON.stringify(pureState)).toBe(before);
        pureState = nextState;
        pureStates.push(pureState);
        expect(engine.push(incoming)).toEqual({
            kind: "committed",
            frame: frameOf(pureState, engine.options),
        });
        const snapshot = engine.snapshot();
        const checkpointIndex = Math.max(0, pureState.index + 1 - engine.options.correctionBars);
        expect(snapshot.checkpoint).toEqual(pureStates[checkpointIndex]);
        expect(snapshot.suffix).toEqual(history.slice(checkpointIndex, pureState.index + 1));
    }
});

it("exported checkpoints remain frozen and unchanged across pushes and corrections", () => {
    const history = zoneFixture(140);
    const options = {
        lookback: 32,
        leftBars: 1,
        rightBars: 1,
        atrLength: 3,
        touchSpacing: 4,
        minSpan: 8,
        correctionBars: 16,
    };
    const engine = replaySupportResistance(history.slice(0, 80), options).engine;
    const snapshot = engine.snapshot();
    const serialized = JSON.stringify(snapshot);
    expect(Object.isFrozen(snapshot.checkpoint.bars)).toBe(true);
    const restored = restoreSupportResistanceEngine(snapshot);
    for (const incoming of history.slice(80, 110)) {
        expect(engine.push(incoming)).toEqual(restored.push(incoming));
    }
    const original = history[105];
    const corrected = { ...original, high: original.high + 1 };
    expect(engine.correct(corrected)).toEqual(restored.correct(corrected));
    for (const incoming of history.slice(110)) {
        expect(engine.push(incoming)).toEqual(restored.push(incoming));
    }
    expect(JSON.stringify(snapshot)).toBe(serialized);
    expect(engine.snapshot()).toEqual(restored.snapshot());
    const coldHistory = history.map((entry, index) => (index === 105 ? corrected : entry));
    expect(engine.frame()).toEqual(replaySupportResistance(coldHistory, options).engine.frame());
});

it("hostile arrays cannot invoke accessors or sneak foreign enumerable payloads past budgets", () => {
    const snapshot = replaySupportResistance(zoneFixture(300)).engine.snapshot();
    let invoked = false;
    const accessor = [...snapshot.suffix];
    Object.defineProperty(accessor, "0", {
        enumerable: true,
        get() {
            invoked = true;
            return snapshot.suffix[0];
        },
    });
    expect(codeOf({ ...snapshot, suffix: accessor })).toBe("snapshot-malformed");
    expect(invoked).toBe(false);
    const foreign = Object.assign([...snapshot.suffix], { extra: "foreign" });
    expect(codeOf({ ...snapshot, suffix: foreign })).toBe("snapshot-malformed");
    expect(codeOf({ ...snapshot, suffix: new Array(snapshot.suffix.length) })).toBe(
        "snapshot-malformed",
    );
    expect(codeOf({ ...snapshot, options: {} })).toBe("snapshot-options");
    expect(codeOf({ ...snapshot, suffix: [] })).toBe("snapshot-malformed");
});

it("hostile nesting and per-zone budgets are rejected by name before replay", () => {
    const engine = replaySupportResistance(zoneFixture(100), {
        lookback: 32,
        leftBars: 1,
        rightBars: 1,
        atrLength: 3,
        touchSpacing: 4,
        minSpan: 8,
        correctionBars: 16,
    }).engine;
    const snapshot = engine.snapshot();
    const zone = snapshot.checkpoint.active[0];
    expect(zone).toBeDefined();
    const oversizedZone = { ...zone, evidence: Array.from({ length: 65 }, () => zone.firstTouch) };
    expect(
        codeOf({ ...snapshot, checkpoint: { ...snapshot.checkpoint, active: [oversizedZone] } }),
    ).toBe("snapshot-oversized");
    expect(
        codeOf({
            ...snapshot,
            checkpoint: { ...snapshot.checkpoint, active: Array.from({ length: 33 }, () => zone) },
        }),
    ).toBe("snapshot-oversized");
    let deep: unknown = null;
    for (let index = 0; index < 14; index += 1) deep = { child: deep };
    expect(codeOf({ ...snapshot, foreign: deep })).toBe("snapshot-oversized");
    expect(codeOf({ ...snapshot, checkpoint: { ...snapshot.checkpoint, atr: null } })).toBe(
        "snapshot-malformed",
    );
    expect(
        codeOf({
            ...snapshot,
            checkpoint: {
                ...snapshot.checkpoint,
                candidates: [{ serial: 1, side: "support", seedAtr: 1, evidence: [] }],
            },
        }),
    ).toBe("snapshot-malformed");
});

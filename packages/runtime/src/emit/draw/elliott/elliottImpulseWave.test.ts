// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { Capabilities } from "@invinite-org/chartlang-adapter-kit";
import type { AnchorQuint, ElliottImpulseWaveState } from "@invinite-org/chartlang-core";
import { afterEach, describe, expect, it } from "vitest";

import {
    ACTIVE_RUNTIME_CONTEXT,
    type MutableRunnerEmissions,
    type RuntimeContext,
} from "../../../runtimeContext.js";
import { createStreamState } from "../../../streamState.js";
import { inMemoryStateStore } from "../../../stateStore.js";
import { elliottImpulseWave } from "./elliottImpulseWave.js";

function makeCaps(overrides: Partial<Capabilities> = {}): Capabilities {
    return {
        plots: new Set(),
        drawings: new Set(["elliott-impulse-wave"]),
        alerts: new Set(),
        alertConditions: false,
        logs: false,
        inputs: new Set(),
        intervals: [],
        multiTimeframe: false,
        subPanes: 0,
        symInfoFields: new Set(),
        maxDrawingsPerScript: { lines: 0, labels: 0, boxes: 0, polylines: 100, other: 0 },
        maxLookback: 5000,
        maxTickHz: 10,
        ...overrides,
    };
}

function makeCtx(caps?: Capabilities): { ctx: RuntimeContext; emissions: MutableRunnerEmissions } {
    const emissions: MutableRunnerEmissions = {
        plots: [],
        drawings: [],
        alerts: [],
        diagnostics: [],
        fromBar: 0,
        toBar: 0,
    };
    const stream = createStreamState({ interval: "", capacity: 4, symbol: "" });
    stream.bar.time = 1_700_000_000_000;
    const ctx: RuntimeContext = {
        stream,
        stateStore: inMemoryStateStore(),
        capabilities: caps ?? makeCaps(),
        emissions,
        barIndex: () => 0,
        isTick: false,
        commits: true,
        drawingSlots: new Map(),
        drawingSubIdCounters: new Map(),
        drawingBucketCounters: { lines: 0, labels: 0, boxes: 0, polylines: 0, other: 0 },
        scriptMaxDrawings: null,
        stateSlots: new Map(),
    };
    return { ctx, emissions };
}

const ANCHORS: AnchorQuint = [
    { time: 1_700_000_000_000, price: 100 },
    { time: 1_700_000_015_000, price: 120 },
    { time: 1_700_000_030_000, price: 105 },
    { time: 1_700_000_045_000, price: 135 },
    { time: 1_700_000_060_000, price: 115 },
];

afterEach(() => {
    ACTIVE_RUNTIME_CONTEXT.current = null;
});

describe("draw.elliottImpulseWave — script-facing throw", () => {
    it("throws the sentinel when called without a compiler-injected slot id", () => {
        expect(() => elliottImpulseWave(ANCHORS)).toThrow(
            "draw.elliottImpulseWave called outside an active script step",
        );
    });

    it("throws when slotId is provided but anchors are missing", () => {
        const { ctx } = makeCtx();
        ACTIVE_RUNTIME_CONTEXT.current = ctx;
        expect(() => elliottImpulseWave("slot", undefined as unknown as AnchorQuint)).toThrow(
            "draw.elliottImpulseWave called outside an active script step",
        );
    });

    it("throws when invoked through the compiled overload outside an active context", () => {
        expect(() => elliottImpulseWave("slot", ANCHORS)).toThrow(
            "draw.elliottImpulseWave called outside an active script step",
        );
    });
});

describe("draw.elliottImpulseWave — happy path", () => {
    it("returns a DrawingHandle and emits op:create with the elliott-impulse-wave state", () => {
        const { ctx, emissions } = makeCtx();
        ACTIVE_RUNTIME_CONTEXT.current = ctx;
        const handle = elliottImpulseWave("eiw.chart.ts:1:1#0", ANCHORS, { color: "#14b8a6" });
        expect(handle.id).toBe("eiw.chart.ts:1:1#0#0");
        const state = emissions.drawings[0].state as ElliottImpulseWaveState;
        expect(state.kind).toBe("elliott-impulse-wave");
        expect(state.anchors).toEqual(ANCHORS);
        expect(state.style.color).toBe("#14b8a6");
        expect(state.labels).toBeUndefined();
    });

    it("defaults opts to {} when omitted", () => {
        const { ctx, emissions } = makeCtx();
        ACTIVE_RUNTIME_CONTEXT.current = ctx;
        elliottImpulseWave("slot", ANCHORS);
        const state = emissions.drawings[0].state as ElliottImpulseWaveState;
        expect(state.style).toEqual({});
        expect(state.labels).toBeUndefined();
    });

    it("forwards opts.labels onto state.labels and strips it from style", () => {
        const { ctx, emissions } = makeCtx();
        ACTIVE_RUNTIME_CONTEXT.current = ctx;
        elliottImpulseWave("slot", ANCHORS, {
            color: "#14b8a6",
            labels: ["I", "II", "III", "IV", "V"],
        } as unknown as Parameters<typeof elliottImpulseWave>[2]);
        const state = emissions.drawings[0].state as ElliottImpulseWaveState;
        expect(state.labels).toEqual(["I", "II", "III", "IV", "V"]);
        expect(state.style).toEqual({ color: "#14b8a6" });
    });
});

describe("draw.elliottImpulseWave — capability gating", () => {
    it("drops + diagnoses unsupported-drawing-kind when caps omit elliott-impulse-wave", () => {
        const caps = makeCaps({ drawings: new Set() });
        const { ctx, emissions } = makeCtx(caps);
        ACTIVE_RUNTIME_CONTEXT.current = ctx;
        elliottImpulseWave("slot", ANCHORS);
        expect(emissions.drawings).toEqual([]);
        expect(emissions.diagnostics[0].code).toBe("unsupported-drawing-kind");
    });
});

describe("draw.elliottImpulseWave — budget gating", () => {
    it("drops + diagnoses drawing-budget-exceeded when polylines bucket is full", () => {
        const caps = makeCaps({
            maxDrawingsPerScript: { lines: 0, labels: 0, boxes: 0, polylines: 0, other: 0 },
        });
        const { ctx, emissions } = makeCtx(caps);
        ACTIVE_RUNTIME_CONTEXT.current = ctx;
        elliottImpulseWave("slot", ANCHORS);
        expect(emissions.drawings).toEqual([]);
        expect(emissions.diagnostics[0].code).toBe("drawing-budget-exceeded");
    });
});

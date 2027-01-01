// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { capabilities } from "@invinite-org/chartlang-adapter-kit";
import type { Bar } from "@invinite-org/chartlang-core";
import { describe, expect, it } from "vitest";

import type { RuntimeContext } from "../runtimeContext.js";
import { inMemoryStateStore } from "../stateStore.js";
import { appendBarToStream, createStreamState } from "../streamState.js";
import { vwap } from "../ta/vwap.js";
import { createRuntimeViews } from "../views/index.js";
import {
    ascendingValues,
    captureAndCatchUp,
    createSecurityExprRunner,
} from "./securityExprRunner.js";
import { ascendingBarsFor, barFromStream } from "./streamBars.js";

const DAY_START = Math.floor(1_700_000_000_000 / 86_400_000) * 86_400_000;
const HOUR = 3_600_000;

function htfBar(hourIndex: number, barVwap?: number | null): Bar {
    const time = DAY_START + hourIndex * HOUR;
    const high = 120 + hourIndex;
    const low = 90 + hourIndex;
    const close = 105 + hourIndex;
    return {
        time,
        open: 100 + hourIndex,
        high,
        low,
        close,
        volume: 10,
        symbol: "AAPL",
        interval: "1h",
        hl2: (high + low) / 2,
        hlc3: (high + low + close) / 3,
        ohlc4: (100 + hourIndex + high + low + close) / 4,
        hlcc4: (high + low + close + close) / 4,
        point: (offset, price) => ({ time: offset === 0 ? time : Number.NaN, price }),
        ...(barVwap !== undefined ? { vwap: barVwap } : {}),
    };
}

function makeParentCtx(secondary: ReturnType<typeof createStreamState>): RuntimeContext {
    const stream = createStreamState({ interval: "1m", capacity: 16, symbol: "AAPL" });
    return {
        stream,
        stateStore: inMemoryStateStore(),
        lastPersistTime: 0,
        capabilities: {
            plots: capabilities.allLines(),
            drawings: new Set(),
            alerts: new Set(),
            alertConditions: false,
            logs: false,
            inputs: new Set(),
            intervals: [{ value: "1h", label: "1 hour", group: "intraday" }],
            multiTimeframe: true,
            multiSymbol: false,
            subPanes: 0,
            symInfoFields: new Set(),
            maxDrawingsPerScript: { lines: 0, labels: 0, boxes: 0, polylines: 0, other: 0 },
            maxLookback: 64,
            maxTickHz: 10,
        },
        emissions: {
            plots: [],
            drawings: [],
            alerts: [],
            alertConditions: [],
            logs: [],
            diagnostics: [],
            fromBar: 0,
            toBar: 0,
        },
        barIndex: () => stream.ohlcv.close.length - 1,
        isTick: false,
        commits: true,
        drawingSlots: new Map(),
        drawingSubIdCounters: new Map(),
        drawingBucketCounters: { lines: 0, labels: 0, boxes: 0, polylines: 0, other: 0 },
        scriptMaxDrawings: null,
        stateSlots: new Map(),
        secondaryStreams: new Map([["1h", secondary]]),
        requestSecurityBars: new Map(),
        requestSecurityAlignments: new Map(),
        requestSecurityAscendingBars: new Map(),
        requestLowerTfViews: new Map(),
        diagnosedRequestKeys: new Set(),
        diagnosedTzKeys: new Set(),
        alertConditions: new Map(),
        diagnosedAlertConditionKeys: new Set(),
        logBudget: 0,
        logBudgetExceededDiagnosed: false,
        resolvedInputs: Object.freeze({}),
        diagnosedInputKeys: new Set(),
        diagnosedUnsupportedInputKeys: new Set(),
        views: createRuntimeViews(),
    };
}

describe("streamBars — vwap propagation", () => {
    it("barFromStream and ascendingBarsFor preserve valid vwap and omit missing/invalid values", () => {
        const stream = createStreamState({ interval: "1h", capacity: 8, symbol: "AAPL" });
        appendBarToStream(stream, htfBar(0, 112.5));
        appendBarToStream(stream, htfBar(1, null));
        appendBarToStream(stream, htfBar(2, 0));
        appendBarToStream(stream, htfBar(3, 117.25));

        expect(barFromStream(stream, 3).vwap).toBe(112.5);
        expect("vwap" in barFromStream(stream, 2)).toBe(false);
        expect("vwap" in barFromStream(stream, 1)).toBe(false);
        expect(barFromStream(stream, 0).vwap).toBe(117.25);

        const ctx = makeParentCtx(stream);
        const ascending = ascendingBarsFor(ctx, stream);
        expect(ascending.map((b) => b.vwap)).toEqual([112.5, undefined, undefined, 117.25]);
    });

    it("request.security expression catch-up propagates bar.vwap into ta.vwap()", () => {
        const secondary = createStreamState({ interval: "1h", capacity: 8, symbol: "AAPL" });
        // Bar 0: hlc3 = 105, vwap = 112; Bar 1: hlc3 = 106, vwap = null (falls back to 106).
        appendBarToStream(secondary, htfBar(0, 112));
        appendBarToStream(secondary, htfBar(1, null));

        const parent = makeParentCtx(secondary);
        const runner = createSecurityExprRunner({
            slotId: "s#0",
            interval: "1h",
            symbol: "AAPL",
            capacity: 8,
            parent,
        });

        captureAndCatchUp(runner, () => vwap("htf-vwap"), secondary);
        const values = ascendingValues(runner.output);
        expect(values).toHaveLength(2);
        expect(values[0]).toBeCloseTo(112, 12);
        expect(values[1]).toBeCloseTo((112 * 10 + 106 * 10) / 20, 12);
    });
});

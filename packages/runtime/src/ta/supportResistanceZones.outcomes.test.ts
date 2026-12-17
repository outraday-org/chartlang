// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import type { Bar } from "@invinite-org/chartlang-core";
import type { SupportResistancePushOutcome } from "@invinite-org/chartlang-core";
import { describe, expect, it } from "vitest";
import { zoneFixture } from "../structures/__fixtures__/zones.js";
import { createSupportResistanceEngine } from "../structures/structures.js";
import type { RuntimeContext } from "../runtimeContext.js";
import { harnessWithCtx } from "./__fixtures__/runPrimitive.js";
import {
    restoreSupportResistanceSlot,
    serialiseSupportResistanceSlot,
} from "./support-resistance/persistence.js";
import {
    createSupportResistanceSlot,
    isSupportResistanceSlot,
    supportResistanceZones,
    type SupportResistanceSlot,
} from "./supportResistanceZones.js";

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
const bars: Bar[] = zoneFixture(30).map(({ closed: _closed, ...bar }) => ({
    ...bar,
    volume: 1,
    symbol: "TEST",
    interval: "1m",
}));

function slotOf(ctx: RuntimeContext, slotId: string): SupportResistanceSlot {
    const slot = ctx.stream.taSlots.get(slotId);
    if (!isSupportResistanceSlot(slot)) throw new Error("zone slot missing");
    return slot;
}
function zoneDiagnostics(ctx: RuntimeContext) {
    return ctx.emissions.diagnostics.filter((entry) =>
        entry.code.startsWith("support-resistance-"),
    );
}
/** Feed `bars`, then `tail`; returns per-tail-bar frame index + selector length. */
function run(tail: readonly Bar[], options: typeof opts | (typeof opts & object) = opts) {
    const observed: { index: number; history: number; slot: unknown }[] = [];
    const { ctxRef } = harnessWithCtx([...bars, ...tail], 128, (_bar, ctx) => {
        const result = supportResistanceZones("a", options);
        observed.push({
            index: result.frame.index,
            history: result.support1.lower.length,
            slot: ctx.stream.taSlots.get("a"),
        });
        return result;
    });
    return { ctx: ctxRef.ctx, observed: observed.slice(bars.length - 1) };
}

describe("supportResistanceZones refused closes", () => {
    it("skips an invalid close without appending, warns once, and continues on the next close", () => {
        const invalid = { ...bars[29], time: 30 * 60000, open: 55, high: 50, low: 60, close: 55 };
        const next = { ...bars[29], time: 32 * 60000 };
        const { ctx, observed } = run([invalid, { ...invalid, time: 31 * 60000 }, next]);
        // [last regular close, invalid, invalid again, next valid]
        expect(observed.map((entry) => entry.index)).toEqual([29, 29, 29, 30]);
        expect(observed.map((entry) => entry.history)).toEqual([30, 30, 30, 31]);
        expect(new Set(observed.map((entry) => entry.slot)).size).toBe(1);
        expect(zoneDiagnostics(ctx)).toEqual([
            {
                kind: "diagnostic",
                severity: "warning",
                code: "support-resistance-bar-skipped",
                message: expect.stringContaining("invalid-input"),
                slotId: "a",
                bar: 30,
            },
        ]);
    });
    it("skips an out-of-order close that matches no retained bar", () => {
        const stale = { ...bars[5], time: 5 * 60000 + 30000 };
        const { ctx, observed } = run([stale]);
        expect(observed.map((entry) => entry.index)).toEqual([29, 29]);
        expect(observed.map((entry) => entry.history)).toEqual([30, 30]);
        expect(zoneDiagnostics(ctx).map((entry) => [entry.code, entry.message])).toEqual([
            ["support-resistance-bar-skipped", expect.stringContaining("out-of-order")],
        ]);
    });
    it("resets the slot when a retained suffix close changes (correction-required)", () => {
        const changed = { ...bars[29], close: bars[29].close + 0.5, high: bars[29].high + 1 };
        const { ctx, observed } = run([changed]);
        expect(observed.map((entry) => entry.index)).toEqual([29, 0]);
        expect(observed.map((entry) => entry.history)).toEqual([30, 1]);
        expect(observed[1].slot).not.toBe(observed[0].slot);
        const slot = slotOf(ctx, "a");
        expect(slot.symbol).toBe("TEST");
        expect(slot.interval).toBe("1m");
        expect(slot.lastTime).toBe(changed.time);
        expect(zoneDiagnostics(ctx).map((entry) => [entry.code, entry.message])).toEqual([
            ["support-resistance-reset", expect.stringContaining("correction-required")],
        ]);
    });
    it("resets the slot when a checkpointed close changes (reset-required)", () => {
        const options = { ...opts, correctionBars: 1 };
        const changed = { ...bars[27], close: bars[27].close + 0.5, high: bars[27].high + 1 };
        const { ctx, observed } = run([changed], options);
        expect(observed.map((entry) => entry.index)).toEqual([29, 0]);
        expect(observed[1].slot).not.toBe(observed[0].slot);
        expect(zoneDiagnostics(ctx).map((entry) => [entry.code, entry.message])).toEqual([
            ["support-resistance-reset", expect.stringContaining("reset-required")],
        ]);
    });
    it.each(["forming", "history-limit"] as const)(
        "skips an engine %s outcome and keeps the previous outputs",
        (kind) => {
            const engine = createSupportResistanceEngine(opts);
            const refusing = Object.freeze({
                ...engine,
                push: (): SupportResistancePushOutcome => ({ kind }),
            });
            const slot = createSupportResistanceSlot(refusing, 128);
            const { ctxRef } = harnessWithCtx(bars.slice(0, 2), 128, (_bar, ctx) => {
                ctx.stream.taSlots.set("stub", slot);
                const result = supportResistanceZones("stub", opts);
                expect(result).toBe(slot.outputs);
                expect(result.support1.lower.length).toBe(0);
                return result;
            });
            expect(zoneDiagnostics(ctxRef.ctx).map((entry) => [entry.code, entry.message])).toEqual(
                [["support-resistance-bar-skipped", expect.stringContaining(kind)]],
            );
        },
    );
    it("slot restore names engine refusals as invalid snapshots but rethrows foreign failures", () => {
        const slot = createSupportResistanceSlot(createSupportResistanceEngine(opts), 16);
        const value = JSON.parse(JSON.stringify(serialiseSupportResistanceSlot(slot)));
        expect(() => restoreSupportResistanceSlot({ ...value, engine: {} })).toThrow(
            /support-resistance-snapshot-invalid/,
        );
        const channels = new Proxy(value.channels, {
            get(record, property, receiver) {
                if (property === "support1") throw new RangeError("foreign failure");
                return Reflect.get(record, property, receiver);
            },
        });
        expect(() => restoreSupportResistanceSlot({ ...value, channels })).toThrow(RangeError);
    });
});

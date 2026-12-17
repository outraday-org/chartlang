// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import { SUPPORT_RESISTANCE_DEFAULT_TOLERANCE_PERCENT } from "@invinite-org/chartlang-core";
import { describe, expect, it } from "vitest";
import { zoneFixture } from "./__fixtures__/zones.js";
import { normalizeSupportResistanceOptions, sameSupportResistanceOptions } from "./options.js";
import {
    createSupportResistanceEngine,
    restoreSupportResistanceEngine,
    SupportResistanceError,
} from "./structures.js";

const atr = normalizeSupportResistanceOptions();
const percent = normalizeSupportResistanceOptions({ mode: "percent" });

/** A plain-looking record whose property reads fail with a non-engine error. */
function throwingRecord(target: Record<string, unknown>, key: string): Record<string, unknown> {
    return new Proxy(target, {
        get(record, property, receiver) {
            if (property === key) throw new RangeError("foreign failure");
            return Reflect.get(record, property, receiver);
        },
    });
}

describe("sameSupportResistanceOptions", () => {
    it("compares every setting and the active mode tolerance explicitly", () => {
        expect(sameSupportResistanceOptions(atr, normalizeSupportResistanceOptions({}))).toBe(true);
        expect(
            sameSupportResistanceOptions(atr, normalizeSupportResistanceOptions({ lookback: 300 })),
        ).toBe(false);
        expect(
            sameSupportResistanceOptions(
                atr,
                normalizeSupportResistanceOptions({ toleranceAtr: 2 }),
            ),
        ).toBe(false);
        expect(sameSupportResistanceOptions(atr, percent)).toBe(false);
        expect(sameSupportResistanceOptions(percent, atr)).toBe(false);
        expect(
            sameSupportResistanceOptions(
                percent,
                normalizeSupportResistanceOptions({ mode: "percent", tolerancePercent: 0.5 }),
            ),
        ).toBe(true);
        expect(
            sameSupportResistanceOptions(
                percent,
                normalizeSupportResistanceOptions({ mode: "percent", tolerancePercent: 1 }),
            ),
        ).toBe(false);
    });
    it("defaults percent tolerance from the shared core contract", () => {
        expect(percent.mode === "percent" && percent.tolerancePercent).toBe(
            SUPPORT_RESISTANCE_DEFAULT_TOLERANCE_PERCENT,
        );
    });
});

describe("refusal boundaries rethrow foreign failures", () => {
    it("push and correct map engine refusals to invalid-input but rethrow anything else", () => {
        const engine = createSupportResistanceEngine();
        const hostile = new Proxy(
            {},
            {
                getPrototypeOf() {
                    throw new RangeError("foreign failure");
                },
            },
        );
        expect(engine.push({} as never)).toEqual({ kind: "invalid-input" });
        expect(() => engine.push(hostile as never)).toThrow(RangeError);
        expect(() => engine.correct(hostile as never)).toThrow(RangeError);
    });
    it("restore relabels option refusals as snapshot-options but rethrows anything else", () => {
        const engine = createSupportResistanceEngine();
        for (const bar of zoneFixture(5)) engine.push(bar);
        const snapshot = JSON.parse(JSON.stringify(engine.snapshot()));
        expect(() =>
            restoreSupportResistanceEngine({ ...snapshot, options: { lookback: 1 } }),
        ).toThrow(new SupportResistanceError("snapshot-options"));
        expect(() =>
            restoreSupportResistanceEngine({
                ...snapshot,
                options: throwingRecord({ ...snapshot.options }, "lookback"),
            }),
        ).toThrow(RangeError);
    });
});

describe("side at confirmation", () => {
    it("keeps pivot provenance when the confirming close sits exactly on the center", () => {
        const engine = createSupportResistanceEngine({
            mode: "percent",
            tolerancePercent: 20,
            lookback: 16,
            leftBars: 1,
            rightBars: 1,
            atrLength: 1,
            minTouches: 2,
            touchSpacing: 1,
            minSpan: 1,
            minWidthAtr: 0.01,
        });
        const rows: readonly (readonly [number, number, number, number])[] = [
            [100, 101, 99, 100],
            [95, 96, 90, 95],
            [91, 92, 91, 91],
            [100, 101, 99, 100],
            [95, 96, 90, 95],
            [90, 91, 90, 90],
        ];
        rows.forEach(([open, high, low, close], index) =>
            engine.push({ time: index * 60000, open, high, low, close, closed: true }),
        );
        const support = engine.frame().zones.find((zone) => zone.lastTouch.price === 90);
        expect(support?.confirmedIndex).toBe(5);
        expect(support?.side).toBe("support");
    });
});

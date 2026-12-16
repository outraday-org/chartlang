// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { confirmedPivot, scalarTrueRange, wilderSeed } from "./causal-kernels.js";
import { wilderStep } from "./wilderSmoothing.js";

it("TR shares the first-bar fallback and gap-aware scalar formula", () => {
    expect(scalarTrueRange(12, 9, Number.NaN)).toBe(3);
    expect(scalarTrueRange(12, 9, 20)).toBe(11);
    expect(scalarTrueRange(12, 9, 5)).toBe(7);
    expect(wilderSeed(6, 3, 3)).toBe(3);
    expect(wilderStep(3, 6, 3)).toBe(4);
});
describe("extracted kernel properties", () => {
    it("matches explicit strict-left/non-strict-right inequalities for either extreme", () => {
        fc.assert(
            fc.property(
                fc.array(fc.integer({ min: 1, max: 100 }), { minLength: 9, maxLength: 9 }),
                (window) => {
                    for (const side of ["high", "low"] as const) {
                        const center = window[3];
                        const expected = window.every(
                            (value, age) =>
                                age === 3 ||
                                (side === "high"
                                    ? age > 3
                                        ? value < center
                                        : value <= center
                                    : age > 3
                                      ? value > center
                                      : value >= center),
                        );
                        const result = confirmedPivot((age) => window[age], 5, 3, side);
                        expect(Number.isFinite(result)).toBe(expected);
                        if (expected) expect(result).toBe(center);
                    }
                },
            ),
        );
    });
    it("preserves a positive scale in true range and Wilder seed/recurrence", () => {
        fc.assert(
            fc.property(
                fc.integer({ min: 1, max: 1000 }),
                fc.integer({ min: 1, max: 100 }),
                (base, scale) => {
                    expect(
                        scalarTrueRange((base + 2) * scale, base * scale, (base + 5) * scale),
                    ).toBe(5 * scale);
                    expect(wilderSeed(2 * base * scale, base * scale, 3)).toBe(base * scale);
                    expect(wilderStep(base * scale, base * scale, 14)).toBe(base * scale);
                },
            ),
        );
    });
});

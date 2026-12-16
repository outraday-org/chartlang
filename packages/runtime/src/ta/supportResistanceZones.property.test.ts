// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { SUPPORT_RESISTANCE_SELECTOR_KEYS } from "@invinite-org/chartlang-core";
import { createSupportResistanceEngine } from "../structures/structures.js";
import {
    createSupportResistanceSlot,
    assignSupportResistanceSelectors,
} from "./supportResistanceZones.js";
import {
    restoreSupportResistanceSlot,
    serialiseSupportResistanceSlot,
} from "./support-resistance/persistence.js";

const options = {
    lookback: 32,
    leftBars: 1,
    rightBars: 1,
    atrLength: 3,
    minTouches: 2,
    minSpan: 4,
    touchSpacing: 2,
    correctionBars: 8,
    maxZones: 8,
} as const;

describe("supportResistanceZones history properties", () => {
    it("arbitrary deterministic close sequences remain bounded and JSON-resumable", () => {
        fc.assert(
            fc.property(
                fc.array(fc.integer({ min: 20, max: 200 }), { minLength: 40, maxLength: 120 }),
                (prices) => {
                    let slot = createSupportResistanceSlot(
                        createSupportResistanceEngine(options),
                        16,
                    );
                    for (let index = 0; index < prices.length; index += 1) {
                        const close = prices[index];
                        slot.engine.push({
                            time: index * 60000,
                            open: close,
                            high: close + 1,
                            low: close - 1,
                            close,
                            closed: true,
                        });
                        assignSupportResistanceSelectors(slot);
                        slot.lastTime = index * 60000;
                        expect(slot.assignments.size).toBeLessThanOrEqual(8);
                        expect(
                            new Set([...slot.assignments.values()].map((entry) => entry.zone.id))
                                .size,
                        ).toBe(slot.assignments.size);
                        if (index % 11 === 0)
                            slot = restoreSupportResistanceSlot(
                                JSON.parse(JSON.stringify(serialiseSupportResistanceSlot(slot))),
                            );
                        for (const key of SUPPORT_RESISTANCE_SELECTOR_KEYS)
                            expect(slot.outputs[key].lower.length).toBe(Math.min(index + 1, 16));
                    }
                },
            ),
            { seed: 42, numRuns: 25 },
        );
    });
});

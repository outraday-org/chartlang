// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import { expect, it } from "vitest";
import { SUPPORT_RESISTANCE_LIMITS } from "./support-resistance.js";
import { ta } from "./ta.js";
import { SUPPORT_RESISTANCE_LIMITS as rootLimits } from "../index.js";
import { SUPPORT_RESISTANCE_LIMITS as taLimits } from "./index.js";

it("zone primitive is a script-facing sentinel outside a runner", () => {
    expect(() => ta.supportResistanceZones()).toThrow(
        "ta.supportResistanceZones called outside compiled runtime",
    );
});

it("public core bounds are one deeply immutable contract", () => {
    expect(rootLimits).toBe(SUPPORT_RESISTANCE_LIMITS);
    expect(taLimits).toBe(rootLimits);
    expect(rootLimits.lookback).toEqual([16, 4096]);
    expect(rootLimits.maxZones).toEqual([1, 8]);
    expect(Object.isFrozen(rootLimits)).toBe(true);
    for (const value of Object.values(rootLimits)) {
        if (Array.isArray(value)) expect(Object.isFrozen(value)).toBe(true);
    }
});

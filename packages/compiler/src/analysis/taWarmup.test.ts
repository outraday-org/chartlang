// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { STATEFUL_PRIMITIVES } from "@invinite-org/chartlang-core";
import { describe, expect, it } from "vitest";

import { TA_WARMUP, type TaArgs } from "./taWarmup.js";

// The numbers themselves are proven against the runtime by
// `packages/conformance/src/warmupAudit.test.ts`.
describe("TA_WARMUP", () => {
    it("has exactly one rule per ta.* primitive", () => {
        const primitives = [...STATEFUL_PRIMITIVES]
            .map(({ name }) => name)
            .filter((name) => name.startsWith("ta."));
        expect(Object.keys(TA_WARMUP).sort()).toEqual(primitives.sort());
    });

    it("answers a finite, non-negative offset for the runtime defaults", () => {
        const defaults: TaArgs = {
            length: () => 14,
            option: (_index, _name, fallback) => fallback,
            largestOption: (_index, _name, fallback) => fallback,
            zoneWarmup: () => 281,
        };
        for (const [name, { own }] of Object.entries(TA_WARMUP)) {
            const offset = own(defaults);
            expect(typeof offset === "number" && offset >= 0, name).toBe(true);
        }
    });

    it("marks exactly the data-dependent primitives as unbounded", () => {
        const unbounded = Object.keys(TA_WARMUP).filter((name) => !TA_WARMUP[name]?.bounded);
        expect(unbounded.sort()).toEqual([
            "ta.adr",
            "ta.anchoredVolumeProfile",
            "ta.anchoredVwap",
            "ta.barssince",
            "ta.fixedRangeVolumeProfile",
            "ta.pivotsHighLow",
            "ta.pivotsStandard",
            "ta.sessionVolumeProfile",
            "ta.valuewhen",
            "ta.visibleRangeVolumeProfile",
            "ta.williamsFractal",
            "ta.zigZag",
        ]);
    });
});

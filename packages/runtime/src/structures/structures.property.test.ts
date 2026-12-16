// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import { expect, it } from "vitest";
import fc from "fast-check";
import type { SupportResistanceBar } from "@invinite-org/chartlang-core";
import {
    createSupportResistanceEngine,
    replaySupportResistance,
    restoreSupportResistanceEngine,
} from "./structures.js";

const options = {
    mode: "percent",
    tolerancePercent: 0.5,
    lookback: 16,
    leftBars: 1,
    rightBars: 1,
    atrLength: 3,
    minTouches: 2,
    touchSpacing: 2,
    minSpan: 4,
    correctionBars: 5,
} as const;
const barsFrom = (values: readonly number[]): SupportResistanceBar[] =>
    values.map((close, index) => ({
        time: index * 300_000,
        open: close,
        high: close + 2,
        low: close - 2,
        close,
        closed: true,
    }));
const valuesArb = fc.array(fc.integer({ min: 10, max: 200 }), { minLength: 18, maxLength: 45 });

it("random streams retain prefix, every JSON split and every retained correction invariants", () => {
    fc.assert(
        fc.property(valuesArb, (values) => {
            const bars = barsFrom(values);
            const reference = replaySupportResistance(bars, options);
            for (let split = 0; split <= bars.length; split += 1) {
                const prefix = replaySupportResistance(bars.slice(0, split), options);
                expect(prefix.frames).toEqual(reference.frames.slice(0, split));
                const restored = restoreSupportResistanceEngine(
                    JSON.parse(JSON.stringify(prefix.engine.snapshot())),
                );
                for (const bar of bars.slice(split)) restored.push(bar);
                expect(restored.snapshot()).toEqual(reference.engine.snapshot());
            }
            for (
                let index = bars.length - options.correctionBars;
                index < bars.length;
                index += 1
            ) {
                const engine = restoreSupportResistanceEngine(
                    JSON.parse(JSON.stringify(reference.engine.snapshot())),
                );
                const changed = { ...bars[index], high: bars[index].high + 1 };
                expect(engine.correct(changed).kind).toBe("corrected");
                const full = replaySupportResistance(
                    bars.map((bar, position) => (position === index ? changed : bar)),
                    options,
                );
                expect(engine.snapshot()).toEqual(full.engine.snapshot());
                expect(engine.frame()).toEqual(full.engine.frame());
            }
        }),
        { numRuns: 15 },
    );
});

it("forming variations and volume never perturb accepted history", () => {
    fc.assert(
        fc.property(valuesArb, (values) => {
            const bars = barsFrom(values);
            const control = replaySupportResistance(bars, options).engine;
            const engine = createSupportResistanceEngine(options);
            for (const bar of bars) {
                const before = engine.snapshot();
                expect(engine.push({ ...bar, closed: false }).kind).toBe("forming");
                expect(engine.push({ ...bar, high: bar.high + 50, closed: false }).kind).toBe(
                    "forming",
                );
                expect(engine.snapshot()).toEqual(before);
                const withVolume = { ...bar, volume: Number.NEGATIVE_INFINITY };
                expect(engine.push(withVolume).kind).toBe("committed");
            }
            expect(engine.snapshot()).toEqual(control.snapshot());
        }),
    );
});

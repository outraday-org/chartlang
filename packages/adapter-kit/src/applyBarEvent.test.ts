// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { Bar } from "@invinite-org/chartlang-core";
import { describe, expect, it } from "vitest";

import { applyBarEvent } from "./applyBarEvent.js";
import type { CandleEvent } from "./types.js";

const bar = (time: number, close = time): Bar => ({ time, close }) as Bar;
const closes = (bars: ReadonlyArray<Bar>): unknown[] => bars.map((b) => [b.time, b.close]);

describe("applyBarEvent", () => {
    it("opens, revises and confirms a bar by its time", () => {
        const bars: Bar[] = [];
        const events: CandleEvent[] = [
            { kind: "history", bars: [bar(1), bar(2)] },
            { kind: "tick", bar: bar(3, 30) },
            { kind: "tick", bar: bar(3, 31) },
            { kind: "close", bar: bar(3, 32) },
            { kind: "close", bar: bar(4) },
        ];
        for (const event of events) expect(applyBarEvent(bars, event)).toBe(true);
        expect(closes(bars)).toEqual([
            [1, 1],
            [2, 2],
            [3, 32],
            [4, 4],
        ]);
    });

    it("starts from a tick", () => {
        const bars: Bar[] = [];
        expect(applyBarEvent(bars, { kind: "tick", bar: bar(1) })).toBe(true);
        expect(closes(bars)).toEqual([[1, 1]]);
    });

    it("ignores an older bar, an empty batch and other streams", () => {
        const bars = [bar(5)];
        const ignored: CandleEvent[] = [
            { kind: "tick", bar: bar(4) },
            { kind: "close", bar: bar(4) },
            { kind: "history", bars: [] },
            { kind: "close", bar: bar(6), streamKey: "1D" },
        ];
        for (const event of ignored) expect(applyBarEvent(bars, event)).toBe(false);
        expect(closes(bars)).toEqual([[5, 5]]);
    });

    it("replaces the bars a history batch overlaps and keeps the older ones", () => {
        const bars = [bar(1), bar(2), bar(3, 99)];
        applyBarEvent(bars, { kind: "history", bars: [bar(2, 20), bar(3, 30), bar(4, 40)] });
        expect(closes(bars)).toEqual([
            [1, 1],
            [2, 20],
            [3, 30],
            [4, 40],
        ]);
    });
});

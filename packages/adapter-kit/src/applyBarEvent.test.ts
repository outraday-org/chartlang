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

    it("starts again from a history batch that overlaps closed bars", () => {
        const bars = [bar(1), bar(2), bar(3, 99)];
        applyBarEvent(bars, { kind: "history", bars: [bar(2, 20), bar(3, 30), bar(4, 40)] });
        expect(closes(bars)).toEqual([
            [2, 20],
            [3, 30],
            [4, 40],
        ]);
        // Ticks came before any history.
        const early: Bar[] = [];
        applyBarEvent(early, { kind: "tick", bar: bar(3, 9) });
        applyBarEvent(early, { kind: "history", bars: [bar(1), bar(2)] });
        expect(closes(early)).toEqual([
            [1, 1],
            [2, 2],
        ]);
    });

    it("leaves a closed bar alone", () => {
        const bars: Bar[] = [];
        applyBarEvent(bars, { kind: "history", bars: [bar(1), bar(2)] });
        expect(applyBarEvent(bars, { kind: "tick", bar: bar(2, 99) })).toBe(false);
        expect(applyBarEvent(bars, { kind: "close", bar: bar(2, 99) })).toBe(false);
        expect(closes(bars)).toEqual([
            [1, 1],
            [2, 2],
        ]);
    });

    it("goes on with a last bar that is open, and keeps that bar's first open", () => {
        const bars: Bar[] = [];
        const at = (close: number, open: number): Bar => ({ ...bar(2, close), open });
        applyBarEvent(bars, { kind: "history", bars: [bar(1), at(5, 4)], lastBarForming: true });
        applyBarEvent(bars, { kind: "tick", bar: at(6, 7) });
        expect(bars[1]).toMatchObject({ close: 6, open: 4 });
        // A batch cannot insert bars before the open one.
        expect(applyBarEvent(bars, { kind: "history", bars: [{ ...bar(2), time: 1.5 }] })).toBe(
            false,
        );
        applyBarEvent(bars, { kind: "history", bars: [at(8, 7), bar(3)] });
        expect(bars[1]).toMatchObject({ close: 8, open: 7 });
        expect(bars).toHaveLength(3);
    });
});

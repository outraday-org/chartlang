// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { Bar } from "@invinite-org/chartlang-core";
import { describe, expect, it } from "vitest";

import { harness, harnessWithCtx, tick } from "./__fixtures__/runPrimitive.js";
import { syntheticBars } from "./__fixtures__/syntheticBars.js";
import { pivotsHighLow } from "./pivotsHighLow.js";

function makeBar(high: number, low: number, i: number): Bar {
    const close = (high + low) / 2;
    return {
        time: 1_700_000_000_000 + i * 60_000,
        open: close,
        high,
        low,
        close,
        volume: 0,
        symbol: "T",
        interval: "1m",
    };
}

describe("ta.pivotsHighLow", () => {
    it("emits NaN until the window fills (leftLength + rightLength bars)", () => {
        const bars = syntheticBars(20, 3);
        const out = harness(bars, bars.length + 1, () => {
            const p = pivotsHighLow("slot", { leftLength: 2, rightLength: 2 });
            return { high: p.high.current, low: p.low.current };
        });
        // windowSize = 5; the first 4 outputs are NaN, bar 4 onwards
        // can confirm a centre.
        for (let i = 0; i < 4; i += 1) {
            expect(Number.isNaN(out[i].high)).toBe(true);
            expect(Number.isNaN(out[i].low)).toBe(true);
        }
    });

    it("strict up-pivot at centre is confirmed", () => {
        // Construct 5-bar pattern with centre having the unique max
        // high: highs = [10, 11, 13, 11, 10]. With leftLength=2 +
        // rightLength=2, the centre at bar 2 is the pivot. Output
        // emitted at bar 4 (= centre + rightLength).
        const highs = [10, 11, 13, 11, 10];
        const bars = highs.map((h, i) => makeBar(h, h - 1, i));
        const out = harness(bars, bars.length + 1, () => {
            const p = pivotsHighLow("slot", { leftLength: 2, rightLength: 2 });
            return p.high.current;
        });
        expect(out[4]).toBeCloseTo(13, 10);
    });

    it("strict down-pivot at centre is confirmed", () => {
        // Lows = [10, 9, 7, 9, 10]; highs above. Centre at bar 2.
        const bars: Bar[] = [];
        bars.push(makeBar(11, 10, 0));
        bars.push(makeBar(10, 9, 1));
        bars.push(makeBar(8, 7, 2));
        bars.push(makeBar(10, 9, 3));
        bars.push(makeBar(11, 10, 4));
        const out = harness(bars, bars.length + 1, () => {
            const p = pivotsHighLow("slot", { leftLength: 2, rightLength: 2 });
            return p.low.current;
        });
        expect(out[4]).toBeCloseTo(7, 10);
    });

    it("equal-high plateau on the LEFT side disqualifies the pivot (strict left)", () => {
        // highs = [13, 11, 13, 11, 10]; centre at bar 2 ties with
        // bar 0 on the left. Strict left → no pivot.
        const highs = [13, 11, 13, 11, 10];
        const bars = highs.map((h, i) => makeBar(h, h - 1, i));
        const out = harness(bars, bars.length + 1, () => {
            const p = pivotsHighLow("slot", { leftLength: 2, rightLength: 2 });
            return p.high.current;
        });
        expect(Number.isNaN(out[4])).toBe(true);
    });

    it("equal-high plateau on the RIGHT side still allows pivot (geq right; rightmost wins)", () => {
        // highs = [10, 11, 13, 11, 13]; centre at bar 2 ties with
        // bar 4 on the right. invinite's geq-right tie-break: the
        // RIGHTMOST equal bar (bar 4) is the pivot. But our scan at
        // bar 4 checks centre = bar 2: every right entry (bar 3, bar
        // 4) must be <= 13. Bar 4's high = 13 (equal). Pivot
        // confirms at centre bar 2 → emit centreHigh = 13.
        const highs = [10, 11, 13, 11, 13];
        const bars = highs.map((h, i) => makeBar(h, h - 1, i));
        const out = harness(bars, bars.length + 1, () => {
            const p = pivotsHighLow("slot", { leftLength: 2, rightLength: 2 });
            return p.high.current;
        });
        // With the geq-right tie-break the centre at bar 2 IS a
        // pivot (right side allows ties). Output lands at bar 4.
        expect(out[4]).toBeCloseTo(13, 10);
    });

    it("strictly-greater bar on the right side disqualifies the pivot", () => {
        const highs = [10, 11, 13, 11, 14];
        const bars = highs.map((h, i) => makeBar(h, h - 1, i));
        const out = harness(bars, bars.length + 1, () => {
            const p = pivotsHighLow("slot", { leftLength: 2, rightLength: 2 });
            return p.high.current;
        });
        expect(Number.isNaN(out[4])).toBe(true);
    });

    it("NaN in window slot → no pivot at centre", () => {
        const bars: Bar[] = [
            makeBar(10, 9, 0),
            makeBar(11, 10, 1),
            makeBar(13, 12, 2),
            { ...makeBar(0, 0, 3), high: Number.NaN, low: Number.NaN },
            makeBar(10, 9, 4),
        ];
        const out = harness(bars, bars.length + 1, () => {
            const p = pivotsHighLow("slot", { leftLength: 2, rightLength: 2 });
            return p.high.current;
        });
        expect(Number.isNaN(out[4])).toBe(true);
    });

    it("NaN at the centre bar → no pivot (centre check)", () => {
        // 5-bar window; the centre at bar 2 has NaN high/low.
        const bars: Bar[] = [
            makeBar(10, 9, 0),
            makeBar(11, 10, 1),
            { ...makeBar(0, 0, 2), high: Number.NaN, low: Number.NaN },
            makeBar(11, 10, 3),
            makeBar(10, 9, 4),
        ];
        const out = harness(bars, bars.length + 1, () => {
            const p = pivotsHighLow("slot", { leftLength: 2, rightLength: 2 });
            return { high: p.high.current, low: p.low.current };
        });
        expect(Number.isNaN(out[4].high)).toBe(true);
        expect(Number.isNaN(out[4].low)).toBe(true);
    });

    it("NaN in LEFT-side window slot → no pivot", () => {
        // 5-bar window; bar 0 (oldest, leftmost) has NaN. The
        // remaining bars form a clean up-pivot at centre (so the
        // right-side check passes and we reach the left-side NaN
        // guard).
        const bars: Bar[] = [
            { ...makeBar(0, 0, 0), high: Number.NaN, low: Number.NaN },
            makeBar(11, 10, 1),
            makeBar(15, 14, 2),
            makeBar(13, 12, 3),
            makeBar(11, 10, 4),
        ];
        const out = harness(bars, bars.length + 1, () => {
            const p = pivotsHighLow("slot", { leftLength: 2, rightLength: 2 });
            return p.high.current;
        });
        // Right window (bar 3, 4): highs 13, 11 — both < centre 15 ✓
        // Left window (bar 1, 0): bar 1's high = 11 (< centre 15 OK),
        // bar 0 = NaN → line 114 fires → NaN.
        expect(Number.isNaN(out[4])).toBe(true);
    });

    it("NaN in LEFT-side low-window slot → no down-pivot (line 141 branch)", () => {
        // Similar construction for the down-pivot left-side check.
        // Lows form a clean down-pivot (centre low strictly less than
        // both right-side lows); bar 0 NaN forces the left-side scan
        // to fail.
        const bars: Bar[] = [
            { ...makeBar(0, 0, 0), high: Number.NaN, low: Number.NaN },
            makeBar(20, 15, 1),
            makeBar(15, 10, 2),
            makeBar(18, 13, 3),
            makeBar(20, 16, 4),
        ];
        const out = harness(bars, bars.length + 1, () => {
            const p = pivotsHighLow("slot", { leftLength: 2, rightLength: 2 });
            return p.low.current;
        });
        // Right window (bar 3, 4): lows 13, 16 — both > centre 10 ✓.
        // Left window (bar 1, 0): bar 1's low = 15 (> centre 10 OK),
        // bar 0 = NaN → line 141 fires → NaN.
        expect(Number.isNaN(out[4])).toBe(true);
    });

    it("asymmetric (leftLength, rightLength)", () => {
        // leftLength=1, rightLength=3 → 5-bar window, centre at age 3.
        // Output emitted at bar 4 (= centre + 3); centre = bar 1.
        // highs = [10, 14, 13, 12, 11]: centre bar 1 (high=14) is
        // strictly > left bar 0 (10) and geq every right (13, 12, 11).
        const highs = [10, 14, 13, 12, 11];
        const bars = highs.map((h, i) => makeBar(h, h - 1, i));
        const out = harness(bars, bars.length + 1, () => {
            const p = pivotsHighLow("slot", { leftLength: 1, rightLength: 3 });
            return p.high.current;
        });
        expect(out[4]).toBeCloseTo(14, 10);
    });

    it("returns the same PivotsHighLowResult identity on every call", () => {
        const bars = syntheticBars(20, 7);
        const ids = new Set<unknown>();
        harness(bars, bars.length + 1, () => {
            ids.add(pivotsHighLow("slot"));
            return null;
        });
        expect(ids.size).toBe(1);
    });

    it("throws when called outside an active script step", () => {
        expect(() => pivotsHighLow("oops")).toThrowError(
            /ta.pivotsHighLow called outside an active script step/,
        );
    });

    it("uses defaults: leftLength=4, rightLength=4", () => {
        const bars = syntheticBars(20, 1);
        const out = harness(bars, bars.length + 1, () => pivotsHighLow("slot").high.current);
        // windowSize = 9; first 8 outputs are NaN.
        for (let i = 0; i < 8; i += 1) expect(Number.isNaN(out[i])).toBe(true);
    });
});

describe("ta.pivotsHighLow tick-mode", () => {
    it("replaces the head without advancing the output length", () => {
        const bars = syntheticBars(15, 11);
        const { ctxRef } = harnessWithCtx(bars, bars.length + 1, () =>
            pivotsHighLow("slot", { leftLength: 2, rightLength: 2 }),
        );
        const lengthBefore = ctxRef.ctx.stream.ohlcv.close.length;
        const last = bars[bars.length - 1];
        tick(ctxRef, { ...last, high: last.high + 50, low: last.low - 50 }, () =>
            pivotsHighLow("slot", { leftLength: 2, rightLength: 2 }),
        );
        const lengthAfter = ctxRef.ctx.stream.ohlcv.close.length;
        expect(lengthAfter).toBe(lengthBefore);
    });

    it("tick during warmup returns NaN", () => {
        const bars = syntheticBars(2, 5);
        const { ctxRef } = harnessWithCtx(bars, bars.length + 5, () =>
            pivotsHighLow("slot", { leftLength: 2, rightLength: 2 }),
        );
        const head = tick(ctxRef, bars[1], () => {
            const p = pivotsHighLow("slot", { leftLength: 2, rightLength: 2 });
            return { high: p.high.current, low: p.low.current };
        });
        expect(Number.isNaN(head.high)).toBe(true);
        expect(Number.isNaN(head.low)).toBe(true);
    });

    it("ticking the last closed bar's own values reproduces the close output", () => {
        const bars = syntheticBars(20, 17);
        const closedOut = harness(bars, bars.length + 1, () => {
            const p = pivotsHighLow("slot", { leftLength: 2, rightLength: 2 });
            return { high: p.high.current, low: p.low.current };
        });
        const lastClosed = closedOut[closedOut.length - 1];
        const { ctxRef } = harnessWithCtx(bars, bars.length + 1, () =>
            pivotsHighLow("slot", { leftLength: 2, rightLength: 2 }),
        );
        const last = bars[bars.length - 1];
        const tickHead = tick(ctxRef, last, () => {
            const p = pivotsHighLow("slot", { leftLength: 2, rightLength: 2 });
            return { high: p.high.current, low: p.low.current };
        });
        if (Number.isNaN(lastClosed.high)) {
            expect(Number.isNaN(tickHead.high)).toBe(true);
        } else {
            expect(tickHead.high).toBeCloseTo(lastClosed.high, 10);
        }
        if (Number.isNaN(lastClosed.low)) {
            expect(Number.isNaN(tickHead.low)).toBe(true);
        } else {
            expect(tickHead.low).toBeCloseTo(lastClosed.low, 10);
        }
    });

    it("tick with NaN high/low returns NaN", () => {
        const bars = syntheticBars(15, 19);
        const { ctxRef } = harnessWithCtx(bars, bars.length + 5, () =>
            pivotsHighLow("slot", { leftLength: 2, rightLength: 2 }),
        );
        const last = bars[bars.length - 1];
        const head = tick(ctxRef, { ...last, high: Number.NaN, low: Number.NaN }, () => {
            const p = pivotsHighLow("slot", { leftLength: 2, rightLength: 2 });
            return { high: p.high.current, low: p.low.current };
        });
        expect(Number.isNaN(head.high)).toBe(true);
        expect(Number.isNaN(head.low)).toBe(true);
    });

    it("tick with highRightLength === 0 preserves closed high while lowRightLength > 0 reacts to tick", () => {
        // 4 bars: highs = [10, 11, 12, 15] -> at bar 3 with highLeft=2, highRight=0,
        // closed centre bar 3 (high=15) is a confirmed up-pivot.
        // lows = [10, 8, 9, 10] -> at bar 3 with lowLeft=1, lowRight=2,
        // centre bar 1 (low=8) is confirmed when bar 3's low >= 8, and disqualified
        // if a tick on bar 3 pushes low below 8.
        const bars: Bar[] = [
            makeBar(10, 10, 0),
            makeBar(11, 8, 1),
            makeBar(12, 9, 2),
            makeBar(15, 10, 3),
        ];
        const opts = {
            highLeftLength: 2,
            highRightLength: 0,
            lowLeftLength: 1,
            lowRightLength: 2,
        };
        const { ctxRef, results } = harnessWithCtx(bars, bars.length + 5, () => {
            const p = pivotsHighLow("slot", opts);
            return { high: p.high.current, low: p.low.current };
        });
        expect(results[3].high).toBeCloseTo(15, 10);
        expect(results[3].low).toBeCloseTo(8, 10);

        // Tick pushes high lower (would disqualify if substituted) and low below 8
        // (disqualifies low pivot because lowRightLength === 2 > 0).
        const head = tick(ctxRef, { ...bars[3], high: 9, low: 7 }, () => {
            const p = pivotsHighLow("slot", opts);
            return { high: p.high.current, low: p.low.current };
        });
        expect(head.high).toBeCloseTo(15, 10);
        expect(Number.isNaN(head.low)).toBe(true);
    });

    it("tick with lowRightLength === 0 preserves closed low while highRightLength > 0 reacts to tick", () => {
        // Mirror of the test above:
        // highs = [10, 15, 12, 11] -> highLeft=1, highRight=2 confirms centre bar 1 (15) at bar 3.
        // lows = [10, 9, 8, 6] -> lowLeft=2, lowRight=0 confirms centre bar 3 (6) at bar 3.
        const bars: Bar[] = [
            makeBar(10, 10, 0),
            makeBar(15, 9, 1),
            makeBar(12, 8, 2),
            makeBar(11, 6, 3),
        ];
        const opts = {
            highLeftLength: 1,
            highRightLength: 2,
            lowLeftLength: 2,
            lowRightLength: 0,
        };
        const { ctxRef, results } = harnessWithCtx(bars, bars.length + 5, () => {
            const p = pivotsHighLow("slot", opts);
            return { high: p.high.current, low: p.low.current };
        });
        expect(results[3].high).toBeCloseTo(15, 10);
        expect(results[3].low).toBeCloseTo(6, 10);

        // Tick pushes high above 15 (disqualifies high pivot) and low higher
        // (must NOT replace closed centre bar 3 on the low side).
        const head = tick(ctxRef, { ...bars[3], high: 16, low: 12 }, () => {
            const p = pivotsHighLow("slot", opts);
            return { high: p.high.current, low: p.low.current };
        });
        expect(Number.isNaN(head.high)).toBe(true);
        expect(head.low).toBeCloseTo(6, 10);
    });
});

describe("ta.pivotsHighLow per-side windows", () => {
    it("confirms highs and lows on independent schedules and warmups", () => {
        // highLeft=2, highRight=1 (windowSize=4, warms at bar index 3)
        // lowLeft=3, lowRight=2 (windowSize=6, warms at bar index 5)
        const bars: Bar[] = [
            makeBar(10, 10, 0),
            makeBar(11, 9, 1),
            makeBar(15, 8, 2), // high pivot (centre=2, confirms at bar 3)
            makeBar(12, 5, 3), // low pivot (centre=3, confirms at bar 5)
            makeBar(11, 7, 4),
            makeBar(10, 8, 5),
        ];
        const out = harness(bars, bars.length + 1, () => {
            const p = pivotsHighLow("slot", {
                highLeftLength: 2,
                highRightLength: 1,
                lowLeftLength: 3,
                lowRightLength: 2,
            });
            return { high: p.high.current, low: p.low.current };
        });

        // High warms up at index 3; low is still warming up at indices 0..4.
        for (let i = 0; i < 3; i += 1) {
            expect(Number.isNaN(out[i].high)).toBe(true);
        }
        expect(out[3].high).toBeCloseTo(15, 10);
        for (let i = 0; i < 5; i += 1) {
            expect(Number.isNaN(out[i].low)).toBe(true);
        }
        expect(out[5].low).toBeCloseTo(5, 10);
    });

    it("partial per-side overrides fall back to shared leftLength / rightLength", () => {
        // { leftLength: 3, rightLength: 3, lowLeftLength: 5 }
        // -> high uses (3, 3) (windowSize=7, confirms at index 6 for centre bar 3)
        // -> low uses (5, 3) (windowSize=9, confirms at index 8 for centre bar 5)
        const bars: Bar[] = [
            makeBar(10, 10, 0),
            makeBar(11, 9, 1),
            makeBar(12, 8, 2),
            makeBar(20, 7, 3), // high pivot (centre=3, confirms at bar 6)
            makeBar(14, 6, 4),
            makeBar(13, 4, 5), // low pivot (centre=5, confirms at bar 8)
            makeBar(12, 6, 6),
            makeBar(11, 7, 7),
            makeBar(10, 8, 8),
        ];
        const out = harness(bars, bars.length + 1, () => {
            const p = pivotsHighLow("slot", {
                leftLength: 3,
                rightLength: 3,
                lowLeftLength: 5,
            });
            return { high: p.high.current, low: p.low.current };
        });

        // High confirms at bar 6 (3+3), while low is still warming up until bar 8 (5+3).
        expect(out[6].high).toBeCloseTo(20, 10);
        for (let i = 0; i < 8; i += 1) {
            expect(Number.isNaN(out[i].low)).toBe(true);
        }
        expect(out[8].low).toBeCloseTo(4, 10);
    });
});

function makeOhlcBar(high: number, low: number, close: number, i: number): Bar {
    return {
        time: 1_700_000_000_000 + i * 60_000,
        open: close,
        high,
        low,
        close,
        volume: 0,
        symbol: "T",
        interval: "1m",
    };
}

describe("ta.pivotsHighLow forward-fill, nearest unbroken & break tracking", () => {
    it("forward-fills lastHigh and lastLow (NaN before first confirmation)", () => {
        // left=1, right=1 -> windowSize=3.
        // bar 1 is pivot high (15) -> confirms at bar 2.
        // bar 3 is pivot low (6) -> confirms at bar 4.
        const bars: Bar[] = [
            makeOhlcBar(10, 9, 9.5, 0),
            makeOhlcBar(15, 11, 13, 1),
            makeOhlcBar(12, 10, 11, 2), // confirms high=15
            makeOhlcBar(11, 6, 8, 3),
            makeOhlcBar(12, 9, 10, 4), // confirms low=6
            makeOhlcBar(11, 8, 9.5, 5),
        ];
        const out = harness(bars, bars.length + 1, () => {
            const p = pivotsHighLow("slot", { leftLength: 1, rightLength: 1 });
            return {
                high: p.high.current,
                low: p.low.current,
                lastHigh: p.lastHigh.current,
                lastLow: p.lastLow.current,
            };
        });

        expect(Number.isNaN(out[0].lastHigh)).toBe(true);
        expect(Number.isNaN(out[1].lastHigh)).toBe(true);
        expect(out[2].lastHigh).toBe(15);
        expect(out[3].lastHigh).toBe(15);
        expect(out[4].lastHigh).toBe(15);
        // Bar 4 (high=12) is a new pivot high (11, 12, 11) confirmed at bar 5.
        expect(out[5].lastHigh).toBe(12);

        expect(Number.isNaN(out[3].lastLow)).toBe(true);
        expect(out[4].lastLow).toBe(6);
        expect(out[5].lastLow).toBe(6);
    });

    it("unbrokenHighBreak / unbrokenLowBreak fire once per broken pivot under wick vs close", () => {
        // left=1, right=1.
        // bar 1: high=15 -> confirmed at bar 2.
        // bar 3: wick high=16, close=14 -> breaks under "wick" (16>15), NOT under "close" (14<=15).
        // bar 4: wick high=17, close=16 -> already broken under "wick" (false), breaks under "close" (true).
        // bar 5: wick high=18, close=17 -> already broken under both (false).
        const bars: Bar[] = [
            makeOhlcBar(10, 8, 9, 0),
            makeOhlcBar(15, 10, 12, 1),
            makeOhlcBar(12, 10, 11, 2), // confirms high=15
            makeOhlcBar(16, 11, 14, 3), // wick breaks 15; close=14 does not
            makeOhlcBar(17, 13, 16, 4), // close breaks 15
            makeOhlcBar(18, 15, 17, 5), // no remaining unbroken highs
        ];

        const wickOut = harness(bars, bars.length + 1, () => {
            const p = pivotsHighLow("slot-w", { leftLength: 1, rightLength: 1, breakRule: "wick" });
            return {
                brk: p.unbrokenHighBreak.current,
                nearest: p.nearestUnbrokenHigh.current,
            };
        });
        const closeOut = harness(bars, bars.length + 1, () => {
            const p = pivotsHighLow("slot-c", {
                leftLength: 1,
                rightLength: 1,
                breakRule: "close",
            });
            return {
                brk: p.unbrokenHighBreak.current,
                nearest: p.nearestUnbrokenHigh.current,
            };
        });

        expect(wickOut.map((o) => o.brk)).toEqual([false, false, false, true, false, false]);
        expect(closeOut.map((o) => o.brk)).toEqual([false, false, false, false, true, false]);
        // After break removes the only unbroken high, nearestUnbrokenHigh becomes NaN.
        expect(wickOut[2].nearest).toBe(15);
        expect(Number.isNaN(wickOut[3].nearest)).toBe(true);
        expect(closeOut[3].nearest).toBe(15);
        expect(Number.isNaN(closeOut[4].nearest)).toBe(true);
    });

    it("unbrokenLowBreak respects wick vs close and fires once", () => {
        const bars: Bar[] = [
            makeOhlcBar(14, 12, 13, 0),
            makeOhlcBar(11, 7, 9, 1), // pivot low=7
            makeOhlcBar(12, 9, 11, 2), // confirms low=7
            makeOhlcBar(10, 6, 8, 3), // wick breaks 7 (6<7); close=8 does not
            makeOhlcBar(9, 5, 6, 4), // close breaks 7 (6<7)
            makeOhlcBar(8, 4, 5, 5), // already broken
        ];
        const wickOut = harness(bars, bars.length + 1, () => {
            const p = pivotsHighLow("slot-lw", { leftLength: 1, rightLength: 1 });
            return p.unbrokenLowBreak.current;
        });
        const closeOut = harness(bars, bars.length + 1, () => {
            const p = pivotsHighLow("slot-lc", {
                leftLength: 1,
                rightLength: 1,
                breakRule: "close",
            });
            return p.unbrokenLowBreak.current;
        });
        expect(wickOut).toEqual([false, false, false, true, false, false]);
        expect(closeOut).toEqual([false, false, false, false, true, false]);
    });

    it("multiple unbroken pivots broken on a single impulse bar fire once and remove all broken pivots", () => {
        // left=1, right=1. Two descending pivot highs: 20 (bar 1, confirms bar 2) and 15 (bar 4, confirms bar 5).
        // Bar 6 impulses to high=25, breaking BOTH 15 and 20 in one bar.
        const bars: Bar[] = [
            makeOhlcBar(12, 10, 11, 0),
            makeOhlcBar(20, 12, 16, 1), // pivot high 20
            makeOhlcBar(14, 10, 12, 2), // confirms 20
            makeOhlcBar(13, 10, 11, 3),
            makeOhlcBar(15, 11, 13, 4), // pivot high 15
            makeOhlcBar(12, 10, 11, 5), // confirms 15 -> unbrokenHighs = [20, 15]
            makeOhlcBar(25, 12, 24, 6), // breaks both 20 and 15
            makeOhlcBar(26, 20, 25, 7), // no unbroken highs left -> false
        ];
        const out = harness(bars, bars.length + 1, () => {
            const p = pivotsHighLow("slot", { leftLength: 1, rightLength: 1 });
            return {
                brk: p.unbrokenHighBreak.current,
                nearest: p.nearestUnbrokenHigh.current,
            };
        });
        expect(out[5].nearest).toBe(15); // min >= close (11) among [20, 15] is 15
        expect(out[6].brk).toBe(true);
        expect(Number.isNaN(out[6].nearest)).toBe(true);
        expect(out[7].brk).toBe(false);
    });

    it("nearestUnbrokenHigh / nearestUnbrokenLow select closest level and fall back when close is past all levels", () => {
        // Use close-rule so wick doesn't break levels, and test fallback when close is NaN or past level.
        // Pivot highs: 20 (bar 1 -> confirms bar 2), 15 (bar 4 -> confirms bar 5).
        // Pivot lows: 5 (bar 3 -> confirms bar 4), 8 (bar 6 -> confirms bar 7).
        const bars: Bar[] = [
            makeOhlcBar(12, 10, 11, 0),
            makeOhlcBar(20, 11, 14, 1), // pivot high 20
            makeOhlcBar(14, 9, 12, 2), // confirms high 20
            makeOhlcBar(13, 5, 9, 3), // pivot low 5
            makeOhlcBar(15, 9, 13, 4), // pivot high 15, confirms low 5
            makeOhlcBar(12, 8, 10, 5), // confirms high 15 -> highs=[20,15], lows=[5]
            makeOhlcBar(12, 7, 10, 6), // pivot low 7
            makeOhlcBar(13, 9, 11, 7), // confirms low 7 -> lows=[5,7], close=11 -> nearestLow=7, nearestHigh=15
            makeOhlcBar(14, 10, Number.NaN, 8), // NaN close -> probe NaN (no break), fallback lowest high=15, highest low=7
        ];
        const out = harness(bars, bars.length + 1, () => {
            const p = pivotsHighLow("slot", { leftLength: 1, rightLength: 1, breakRule: "close" });
            return {
                nh: p.nearestUnbrokenHigh.current,
                nl: p.nearestUnbrokenLow.current,
                hb: p.unbrokenHighBreak.current,
                lb: p.unbrokenLowBreak.current,
            };
        });
        expect(out[7].nh).toBe(15);
        expect(out[7].nl).toBe(7);
        expect(out[8].hb).toBe(false);
        expect(out[8].lb).toBe(false);
        expect(out[8].nh).toBe(15);
        expect(out[8].nl).toBe(7);
    });

    it("caps tracked unbroken pivots at 64 per side by evicting oldest", () => {
        // Construct 66 strictly descending pivot highs (200, 199, ..., 135) with left=1, right=1
        // so none are broken while forming, then probe 199.5 (breaks 199 and below, NOT 200).
        // Since 200 and 199 were evicted (66 pivots -> oldest 2 evicted -> remaining 198..135),
        // probing 198.5 breaks everything remaining and nearestUnbrokenHigh becomes NaN (proving 200 & 199 were evicted).
        const bars: Bar[] = [];
        let idx = 0;
        for (let p = 0; p < 66; p += 1) {
            const peak = 200 - p;
            bars.push(makeOhlcBar(peak - 5, 10, 15, idx++));
            bars.push(makeOhlcBar(peak, 10, 15, idx++));
        }
        bars.push(makeOhlcBar(120, 10, 15, idx++)); // confirms 66th pivot (135)
        // Probe 198.5: breaks 198..135; if 199 or 200 were still tracked, nearestUnbrokenHigh would be finite.
        bars.push(makeOhlcBar(198.5, 10, 15, idx++));

        const out = harness(bars, bars.length + 1, () => {
            const p = pivotsHighLow("slot", { leftLength: 1, rightLength: 1 });
            return {
                brk: p.unbrokenHighBreak.current,
                nearest: p.nearestUnbrokenHigh.current,
            };
        });
        const last = out[out.length - 1];
        expect(last.brk).toBe(true);
        expect(Number.isNaN(last.nearest)).toBe(true);
    });

    it("equal high on confirmation right-edge does not self-break on confirmation bar", () => {
        // highs = [10, 15, 15]: left=1, right=1 -> bar 1 confirms at bar 2 (right allows tie).
        // Confirmation happens after break check; bar 2's high=15 does not break 15 (strict >).
        const bars: Bar[] = [
            makeOhlcBar(10, 8, 9, 0),
            makeOhlcBar(15, 10, 12, 1),
            makeOhlcBar(15, 10, 12, 2), // confirms 15
            makeOhlcBar(15, 10, 12, 3), // equal high=15 -> strict > means NOT broken
            makeOhlcBar(15.01, 10, 12, 4), // strictly > 15 -> broken!
        ];
        const out = harness(bars, bars.length + 1, () => {
            const p = pivotsHighLow("slot", { leftLength: 1, rightLength: 1 });
            return {
                high: p.high.current,
                brk: p.unbrokenHighBreak.current,
                nearest: p.nearestUnbrokenHigh.current,
            };
        });
        expect(out[2].high).toBe(15);
        expect(out[2].brk).toBe(false);
        expect(out[3].brk).toBe(false);
        expect(out[3].nearest).toBe(15);
        expect(out[4].brk).toBe(true);
        expect(Number.isNaN(out[4].nearest)).toBe(true);
    });

    it("tick replay does not permanently consume an unbroken pivot before bar close", () => {
        // bar 1 pivot high=15 confirms at bar 2; bar 3 closes at high=13 (no break).
        const bars: Bar[] = [
            makeOhlcBar(10, 8, 9, 0),
            makeOhlcBar(15, 10, 12, 1),
            makeOhlcBar(12, 10, 11, 2), // confirms 15
            makeOhlcBar(13, 10, 12, 3), // no break
        ];
        const { ctxRef } = harnessWithCtx(bars, bars.length + 5, () =>
            pivotsHighLow("slot", { leftLength: 1, rightLength: 1 }),
        );

        // Tick 1: spikes high=20 -> tentatively breaks 15.
        const t1 = tick(ctxRef, { ...bars[3], high: 20, close: 18 }, () => {
            const p = pivotsHighLow("slot", { leftLength: 1, rightLength: 1 });
            return {
                brk: p.unbrokenHighBreak.current,
                nearest: p.nearestUnbrokenHigh.current,
            };
        });
        expect(t1.brk).toBe(true);
        expect(Number.isNaN(t1.nearest)).toBe(true);

        // Tick 2: retraces to high=13 -> pivot 15 is STILL unbroken!
        const t2 = tick(ctxRef, { ...bars[3], high: 13, close: 12 }, () => {
            const p = pivotsHighLow("slot", { leftLength: 1, rightLength: 1 });
            return {
                brk: p.unbrokenHighBreak.current,
                nearest: p.nearestUnbrokenHigh.current,
            };
        });
        expect(t2.brk).toBe(false);
        expect(t2.nearest).toBe(15);
    });

    it("matches examples/scripts/pivots-high-low.chart.ts break semantics on a shared fixture", () => {
        const bars = syntheticBars(120, 77);
        for (const breakRule of ["wick", "close"] as const) {
            // Reference matching examples/scripts/pivots-high-low.chart.ts (unbounded set of confirmed pivots):
            const refHighBreaks: boolean[] = [];
            const refLowBreaks: boolean[] = [];
            const refHighs: number[] = [];
            const refLows: number[] = [];
            const left = 3;
            const right = 2;

            const out = harness(bars, bars.length + 1, () => {
                const p = pivotsHighLow(`slot-${breakRule}`, {
                    leftLength: left,
                    rightLength: right,
                    breakRule,
                });
                return {
                    high: p.high.current,
                    low: p.low.current,
                    hb: p.unbrokenHighBreak.current,
                    lb: p.unbrokenLowBreak.current,
                };
            });

            for (let t = 0; t < bars.length; t += 1) {
                const highProbe = breakRule === "close" ? bars[t].close : bars[t].high;
                const lowProbe = breakRule === "close" ? bars[t].close : bars[t].low;
                let hBroken = false;
                for (let i = refHighs.length - 1; i >= 0; i -= 1) {
                    if (highProbe > refHighs[i]) {
                        hBroken = true;
                        refHighs.splice(i, 1);
                    }
                }
                let lBroken = false;
                for (let i = refLows.length - 1; i >= 0; i -= 1) {
                    if (lowProbe < refLows[i]) {
                        lBroken = true;
                        refLows.splice(i, 1);
                    }
                }
                refHighBreaks.push(hBroken);
                refLowBreaks.push(lBroken);
                if (!Number.isNaN(out[t].high)) refHighs.push(out[t].high);
                if (!Number.isNaN(out[t].low)) refLows.push(out[t].low);
            }

            expect(out.map((o) => o.hb)).toEqual(refHighBreaks);
            expect(out.map((o) => o.lb)).toEqual(refLowBreaks);
        }
    });
});

// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
//
// Ported from invinite/src/components/trading-chart/indicators/pivots-high-low.ts
//   (commit 078f41fe2569d659d5aba726da8bcb5d3e2ced02, © Invinite).
// Re-licensed MIT for chartlang. The math is the reference, the code
// style is not.
// Structural choices (callsite-id slot, Series<T> proxy, replaceHead
// mode) follow chartlang's primitive shape — NOT invinite's
// IndicatorPlugin shape. Pivots H/L is self-contained — no
// composition with `ta.highest` / `ta.lowest` because the centre bar
// must be EXCLUDED from the windowed strict-extreme comparison AND
// the tie-break differs between sides (strict-greater on the LEFT,
// geq on the RIGHT for highs; matches TradingView `ta.pivothigh`).
// The slot owns a `leftLength + rightLength + 1` ring buffer per
// side (high / low) and scans it per close. Output deviates from
// the typical line-style timing in that the value at bar `t`
// describes bar `c = t − rightLength` (mirrors Williams Fractal's
// centred-window convention from Task 26).

import type { PivotsHighLowOpts, PivotsHighLowResult, Series } from "@invinite-org/chartlang-core";

import { Float64RingBuffer, RingBuffer } from "../ringBuffer.js";
import { ACTIVE_RUNTIME_CONTEXT, type RuntimeContext } from "../runtimeContext.js";
import { makeSeriesView } from "../seriesView.js";
import { confirmedPivot } from "./lib/causal-kernels.js";

const DEFAULT_LEFT = 4;
const DEFAULT_RIGHT = 4;
const MAX_TRACKED_PIVOTS = 64;

type BreakRule = "wick" | "close";

type PivotsHighLowSlot = {
    readonly outputs: PivotsHighLowResult;
    readonly highBuffer: Float64RingBuffer;
    readonly lowBuffer: Float64RingBuffer;
    readonly lastHighBuffer: Float64RingBuffer;
    readonly lastLowBuffer: Float64RingBuffer;
    readonly nearestUnbrokenHighBuffer: Float64RingBuffer;
    readonly nearestUnbrokenLowBuffer: Float64RingBuffer;
    readonly unbrokenHighBreakBuffer: RingBuffer<boolean>;
    readonly unbrokenLowBreakBuffer: RingBuffer<boolean>;
    readonly highLeftLength: number;
    readonly highRightLength: number;
    readonly lowLeftLength: number;
    readonly lowRightLength: number;
    readonly breakRule: BreakRule;
    /**
     * Trailing `highLeftLength + highRightLength + 1` highs. `at(0)` is the
     * most recent close (right-window head); `at(highRightLength)` is the
     * centre bar; `at(highLeftLength + highRightLength)` is the oldest
     * left-window bar.
     */
    readonly highWindow: Float64RingBuffer;
    /** Trailing `lowLeftLength + lowRightLength + 1` lows. */
    readonly lowWindow: Float64RingBuffer;
    /** Number of CLOSED bars folded into the slot so far. */
    barCount: number;
    /** Live closed-bar forward-filled confirmed pivot levels. */
    lastConfirmedHigh: number;
    lastConfirmedLow: number;
    /** Live closed-bar bounded unbroken confirmed pivot sets (oldest first, cap 64). */
    unbrokenHighs: number[];
    unbrokenLows: number[];
    /** Pre-close snapshots for non-mutating tick replay of the head bar. */
    prevClosedLastHigh: number;
    prevClosedLastLow: number;
    prevClosedUnbrokenHighs: number[];
    prevClosedUnbrokenLows: number[];
};

function resolveLength(
    side: number | undefined,
    shared: number | undefined,
    fallback: number,
): number {
    return side ?? shared ?? fallback;
}

function getCtx(): RuntimeContext {
    const ctx = ACTIVE_RUNTIME_CONTEXT.current;
    if (ctx === null) {
        throw new Error("ta.pivotsHighLow called outside an active script step");
    }
    return ctx;
}

function initSlot(
    capacity: number,
    highLeftLength: number,
    highRightLength: number,
    lowLeftLength: number,
    lowRightLength: number,
    breakRule: BreakRule,
): PivotsHighLowSlot {
    const highBuffer = new Float64RingBuffer(capacity);
    const lowBuffer = new Float64RingBuffer(capacity);
    const lastHighBuffer = new Float64RingBuffer(capacity);
    const lastLowBuffer = new Float64RingBuffer(capacity);
    const nearestUnbrokenHighBuffer = new Float64RingBuffer(capacity);
    const nearestUnbrokenLowBuffer = new Float64RingBuffer(capacity);
    const unbrokenHighBreakBuffer = new RingBuffer<boolean>(capacity);
    const unbrokenLowBreakBuffer = new RingBuffer<boolean>(capacity);
    const highWindowSize = highLeftLength + highRightLength + 1;
    const lowWindowSize = lowLeftLength + lowRightLength + 1;
    return {
        outputs: Object.freeze({
            high: makeSeriesView<number>(highBuffer),
            low: makeSeriesView<number>(lowBuffer),
            lastHigh: makeSeriesView<number>(lastHighBuffer),
            lastLow: makeSeriesView<number>(lastLowBuffer),
            nearestUnbrokenHigh: makeSeriesView<number>(nearestUnbrokenHighBuffer),
            nearestUnbrokenLow: makeSeriesView<number>(nearestUnbrokenLowBuffer),
            unbrokenHighBreak: makeSeriesView<boolean>(unbrokenHighBreakBuffer) as Series<boolean>,
            unbrokenLowBreak: makeSeriesView<boolean>(unbrokenLowBreakBuffer) as Series<boolean>,
        }),
        highBuffer,
        lowBuffer,
        lastHighBuffer,
        lastLowBuffer,
        nearestUnbrokenHighBuffer,
        nearestUnbrokenLowBuffer,
        unbrokenHighBreakBuffer,
        unbrokenLowBreakBuffer,
        highLeftLength,
        highRightLength,
        lowLeftLength,
        lowRightLength,
        breakRule,
        highWindow: new Float64RingBuffer(highWindowSize),
        lowWindow: new Float64RingBuffer(lowWindowSize),
        barCount: 0,
        lastConfirmedHigh: Number.NaN,
        lastConfirmedLow: Number.NaN,
        unbrokenHighs: [],
        unbrokenLows: [],
        prevClosedLastHigh: Number.NaN,
        prevClosedLastLow: Number.NaN,
        prevClosedUnbrokenHighs: [],
        prevClosedUnbrokenLows: [],
    };
}

function evaluateUnbrokenBreaks(
    levels: readonly number[],
    probe: number,
    side: "high" | "low",
): { remaining: number[]; broken: boolean } {
    if (levels.length === 0 || !Number.isFinite(probe)) {
        return { remaining: levels.slice(), broken: false };
    }
    const remaining: number[] = [];
    let broken = false;
    for (let i = 0; i < levels.length; i += 1) {
        const level = levels[i];
        const isBroken = side === "high" ? probe > level : probe < level;
        if (isBroken) {
            broken = true;
        } else {
            remaining.push(level);
        }
    }
    return { remaining, broken };
}

function pushBounded(levels: number[], value: number): void {
    levels.push(value);
    if (levels.length > MAX_TRACKED_PIVOTS) {
        levels.shift();
    }
}

function findNearestUnbrokenHigh(levels: readonly number[], close: number): number {
    if (levels.length === 0 || !Number.isFinite(close)) return Number.NaN;
    let bestAbove = Number.POSITIVE_INFINITY;
    let lowest = Number.POSITIVE_INFINITY;
    for (let i = 0; i < levels.length; i += 1) {
        const level = levels[i];
        if (level < lowest) lowest = level;
        if (level >= close && level < bestAbove) bestAbove = level;
    }
    return bestAbove !== Number.POSITIVE_INFINITY ? bestAbove : lowest;
}

function findNearestUnbrokenLow(levels: readonly number[], close: number): number {
    if (levels.length === 0 || !Number.isFinite(close)) return Number.NaN;
    let bestBelow = Number.NEGATIVE_INFINITY;
    let highest = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < levels.length; i += 1) {
        const level = levels[i];
        if (level > highest) highest = level;
        if (level <= close && level > bestBelow) bestBelow = level;
    }
    return bestBelow !== Number.NEGATIVE_INFINITY ? bestBelow : highest;
}

/**
 * Scan the centred window for an up-pivot at the centre bar (age
 * `rightLength`). Returns `centreHigh` if the centre's high is
 * strictly greater than every left-side bar AND greater-or-equal to
 * every right-side bar (matches Pine `ta.pivothigh` tie-break —
 * equal highs to the right do not disqualify the centre). Returns NaN if any
 * window entry is NaN or the strict/geq check fails. `headHigh` is
 * the substitute for age 0 (the most recent bar); tick replay
 * passes the tick's high there.
 */
function scanUpPivot(
    highWindow: Float64RingBuffer,
    headHigh: number,
    leftLength: number,
    rightLength: number,
): number {
    // With no right window, preserve the slot's closed center on a tick.
    return confirmedPivot(
        (age) => (age === 0 && rightLength !== 0 ? headHigh : highWindow.at(age)),
        leftLength,
        rightLength,
        "high",
    );
}

/**
 * Scan the centred window for a down-pivot at the centre bar.
 * Mirrors {@link scanUpPivot} with `<` / `centreLow` (strict-less
 * on left, leq on right).
 */
function scanDownPivot(
    lowWindow: Float64RingBuffer,
    headLow: number,
    leftLength: number,
    rightLength: number,
): number {
    return confirmedPivot(
        (age) => (age === 0 && rightLength !== 0 ? headLow : lowWindow.at(age)),
        leftLength,
        rightLength,
        "low",
    );
}

/**
 * Pivots High Low — centred-window swing-pivot detector with optional
 * independent per-side confirmation windows (`highLeftLength`,
 * `highRightLength`, `lowLeftLength`, `lowRightLength`), each falling
 * back to the shared `(leftLength, rightLength)` options and then to
 * `4`:
 *
 * - `highLeft  = opts?.highLeftLength  ?? opts?.leftLength  ?? 4`
 * - `highRight = opts?.highRightLength ?? opts?.rightLength ?? 4`
 * - `lowLeft   = opts?.lowLeftLength   ?? opts?.leftLength  ?? 4`
 * - `lowRight  = opts?.lowRightLength  ?? opts?.rightLength ?? 4`
 *
 * For each centre bar `c`, marks an **up-pivot** if `bar.high(c)` is
 * strictly greater than every `bar.high` in the `highLeft`-bar left
 * window AND greater-or-equal to every `bar.high` in the `highRight`-bar
 * right window (matches Pine `ta.pivothigh` tie-break — equal highs to
 * the right do not disqualify the centre). Mirrors for **down-pivot**
 * with `bar.low` over `(lowLeft, lowRight)` (strict-less on left, leq
 * on right).
 *
 * Output is centred independently per side — at live bar `t`,
 * `high.current` reports the up-pivot status of bar `t − highRight`
 * (warming up after `highLeft + highRight` bars) and `low.current`
 * reports the down-pivot status of bar `t − lowRight` (warming up after
 * `lowLeft + lowRight` bars). Full warmup for both sides is
 * `max(highLeft + highRight, lowLeft + lowRight)` bars.
 *
 * Outputs encode **price levels** and unbroken-level tracking:
 * - `high.current` = `bar.high(centre)` when up-pivot, NaN otherwise;
 *   `low.current` = `bar.low(centre)` when down-pivot, NaN otherwise.
 * - `lastHigh` / `lastLow` forward-fill the most recently confirmed
 *   pivot high / low (`NaN` before the first confirmation).
 * - `nearestUnbrokenHigh` / `nearestUnbrokenLow` report the nearest
 *   unbroken confirmed pivot high (`>= bar.close`, fallback lowest) and
 *   low (`<= bar.close`, fallback highest), capped at 64 tracked pivots
 *   per side.
 * - `unbrokenHighBreak` / `unbrokenLowBreak` emit `true` on bars that
 *   strictly break at least one currently unbroken confirmed pivot per
 *   `opts.breakRule` (`"wick"` default | `"close"`), removing broken
 *   pivots so each level fires at most once.
 *
 * NaN in any window slot → no pivot at the centre. Returns a cached
 * `{ high, low, lastHigh, lastLow, nearestUnbrokenHigh,
 * nearestUnbrokenLow, unbrokenHighBreak, unbrokenLowBreak }` record
 * (same identity every bar).
 *
 * @formula  high = bar.high(centre) when bar.high(centre) > every left high AND ≥ every right high, NaN otherwise ;
 *           low  = bar.low(centre)  when bar.low(centre)  < every left low  AND ≤ every right low,  NaN otherwise ;
 *           lastHigh / lastLow = forward-filled latest confirmed pivot high / low ;
 *           unbrokenHighBreak = exists unbroken high < breakHigh ;
 *           unbrokenLowBreak  = exists unbroken low  > breakLow
 * @warmup   at least max(highLeftLength + highRightLength, lowLeftLength + lowRightLength); NaN until a pivot occurs
 * @anchors  highLeftLength, highRightLength, lowLeftLength, lowRightLength, leftLength, rightLength
 * @since 0.2
 * @stable
 *
 * @example
 *     // import { ta } from "@invinite-org/chartlang-core";
 *     // const p = ta.pivotsHighLow({
 *     //     highLeftLength: 10,
 *     //     highRightLength: 10,
 *     //     lowLeftLength: 6,
 *     //     lowRightLength: 6,
 *     // });
 *     // plot(p.high);
 *     // plot(p.low);
 */
export function pivotsHighLow(slotId: string, opts?: PivotsHighLowOpts): PivotsHighLowResult {
    const ctx = getCtx();
    let slot = ctx.stream.taSlots.get(slotId) as PivotsHighLowSlot | undefined;
    if (slot === undefined) {
        const highLeftLength = resolveLength(opts?.highLeftLength, opts?.leftLength, DEFAULT_LEFT);
        const highRightLength = resolveLength(
            opts?.highRightLength,
            opts?.rightLength,
            DEFAULT_RIGHT,
        );
        const lowLeftLength = resolveLength(opts?.lowLeftLength, opts?.leftLength, DEFAULT_LEFT);
        const lowRightLength = resolveLength(
            opts?.lowRightLength,
            opts?.rightLength,
            DEFAULT_RIGHT,
        );
        const breakRule: BreakRule = opts?.breakRule === "close" ? "close" : "wick";
        slot = initSlot(
            ctx.stream.ohlcv.close.capacity,
            highLeftLength,
            highRightLength,
            lowLeftLength,
            lowRightLength,
            breakRule,
        );
        ctx.stream.taSlots.set(slotId, slot);
    }
    const bar = ctx.stream.bar;
    // `bar.{high,low,close}` are number-coercible series-view proxies — coerce
    // at the read so `scanUpPivot`/`scanDownPivot` and break checks see real
    // numbers (and the ring `append` stores numbers, not proxies).
    const high = +bar.high;
    const low = +bar.low;
    const close = +bar.close;
    const breakHigh = slot.breakRule === "close" ? close : high;
    const breakLow = slot.breakRule === "close" ? close : low;
    const highWindowSize = slot.highLeftLength + slot.highRightLength + 1;
    const lowWindowSize = slot.lowLeftLength + slot.lowRightLength + 1;

    if (ctx.isTick) {
        // Tick: evaluate non-destructively against pre-close snapshots so
        // tentative ticks never permanently consume unbroken pivots or mutate
        // confirmed history.
        const highBreak = evaluateUnbrokenBreaks(slot.prevClosedUnbrokenHighs, breakHigh, "high");
        const lowBreak = evaluateUnbrokenBreaks(slot.prevClosedUnbrokenLows, breakLow, "low");
        const confirmedHigh =
            slot.barCount < highWindowSize
                ? Number.NaN
                : scanUpPivot(slot.highWindow, high, slot.highLeftLength, slot.highRightLength);
        const confirmedLow =
            slot.barCount < lowWindowSize
                ? Number.NaN
                : scanDownPivot(slot.lowWindow, low, slot.lowLeftLength, slot.lowRightLength);
        const lastHigh = Number.isFinite(confirmedHigh) ? confirmedHigh : slot.prevClosedLastHigh;
        const lastLow = Number.isFinite(confirmedLow) ? confirmedLow : slot.prevClosedLastLow;
        if (Number.isFinite(confirmedHigh)) {
            pushBounded(highBreak.remaining, confirmedHigh);
        }
        if (Number.isFinite(confirmedLow)) {
            pushBounded(lowBreak.remaining, confirmedLow);
        }
        slot.highBuffer.replaceHead(confirmedHigh);
        slot.lowBuffer.replaceHead(confirmedLow);
        slot.lastHighBuffer.replaceHead(lastHigh);
        slot.lastLowBuffer.replaceHead(lastLow);
        slot.nearestUnbrokenHighBuffer.replaceHead(
            findNearestUnbrokenHigh(highBreak.remaining, close),
        );
        slot.nearestUnbrokenLowBuffer.replaceHead(
            findNearestUnbrokenLow(lowBreak.remaining, close),
        );
        slot.unbrokenHighBreakBuffer.replaceHead(highBreak.broken);
        slot.unbrokenLowBreakBuffer.replaceHead(lowBreak.broken);
    } else {
        slot.prevClosedLastHigh = slot.lastConfirmedHigh;
        slot.prevClosedLastLow = slot.lastConfirmedLow;
        // Aliased, never copied: every update below REPLACES `slot.unbrokenHighs` / `Lows` with the fresh array
        // `evaluateUnbrokenBreaks` returns (its early return copies too), so the snapshot is never mutated.
        slot.prevClosedUnbrokenHighs = slot.unbrokenHighs;
        slot.prevClosedUnbrokenLows = slot.unbrokenLows;

        slot.highWindow.append(high);
        slot.lowWindow.append(low);
        slot.barCount += 1;

        // 1. Check breaks on already-confirmed unbroken pivots before inserting
        //    any pivot confirmed on this bar.
        const highBreak = evaluateUnbrokenBreaks(slot.unbrokenHighs, breakHigh, "high");
        const lowBreak = evaluateUnbrokenBreaks(slot.unbrokenLows, breakLow, "low");
        slot.unbrokenHighs = highBreak.remaining;
        slot.unbrokenLows = lowBreak.remaining;

        // 2. Scan for newly confirmed pivots on this bar (per-side windows).
        const confirmedHigh =
            slot.barCount < highWindowSize
                ? Number.NaN
                : scanUpPivot(
                      slot.highWindow,
                      slot.highWindow.at(0),
                      slot.highLeftLength,
                      slot.highRightLength,
                  );
        const confirmedLow =
            slot.barCount < lowWindowSize
                ? Number.NaN
                : scanDownPivot(
                      slot.lowWindow,
                      slot.lowWindow.at(0),
                      slot.lowLeftLength,
                      slot.lowRightLength,
                  );
        if (Number.isFinite(confirmedHigh)) {
            slot.lastConfirmedHigh = confirmedHigh;
            pushBounded(slot.unbrokenHighs, confirmedHigh);
        }
        if (Number.isFinite(confirmedLow)) {
            slot.lastConfirmedLow = confirmedLow;
            pushBounded(slot.unbrokenLows, confirmedLow);
        }

        // 3. Emit all eight series.
        slot.highBuffer.append(confirmedHigh);
        slot.lowBuffer.append(confirmedLow);
        slot.lastHighBuffer.append(slot.lastConfirmedHigh);
        slot.lastLowBuffer.append(slot.lastConfirmedLow);
        slot.nearestUnbrokenHighBuffer.append(findNearestUnbrokenHigh(slot.unbrokenHighs, close));
        slot.nearestUnbrokenLowBuffer.append(findNearestUnbrokenLow(slot.unbrokenLows, close));
        slot.unbrokenHighBreakBuffer.append(highBreak.broken);
        slot.unbrokenLowBreakBuffer.append(lowBreak.broken);
    }
    return slot.outputs;
}

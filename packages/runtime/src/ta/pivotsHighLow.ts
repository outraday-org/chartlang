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

import type { PivotsHighLowOpts, PivotsHighLowResult } from "@invinite-org/chartlang-core";

import { Float64RingBuffer } from "../ringBuffer.js";
import { ACTIVE_RUNTIME_CONTEXT, type RuntimeContext } from "../runtimeContext.js";
import { makeSeriesView } from "../seriesView.js";
import { confirmedPivot } from "./lib/causal-kernels.js";

const DEFAULT_LEFT = 4;
const DEFAULT_RIGHT = 4;

type PivotsHighLowSlot = {
    readonly outputs: PivotsHighLowResult;
    readonly highBuffer: Float64RingBuffer;
    readonly lowBuffer: Float64RingBuffer;
    readonly highLeftLength: number;
    readonly highRightLength: number;
    readonly lowLeftLength: number;
    readonly lowRightLength: number;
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
): PivotsHighLowSlot {
    const highBuffer = new Float64RingBuffer(capacity);
    const lowBuffer = new Float64RingBuffer(capacity);
    const highWindowSize = highLeftLength + highRightLength + 1;
    const lowWindowSize = lowLeftLength + lowRightLength + 1;
    return {
        outputs: Object.freeze({
            high: makeSeriesView<number>(highBuffer),
            low: makeSeriesView<number>(lowBuffer),
        }),
        highBuffer,
        lowBuffer,
        highLeftLength,
        highRightLength,
        lowLeftLength,
        lowRightLength,
        highWindow: new Float64RingBuffer(highWindowSize),
        lowWindow: new Float64RingBuffer(lowWindowSize),
        barCount: 0,
    };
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
 * Outputs encode **price levels**: `high.current` =
 * `bar.high(centre)` when up-pivot, NaN otherwise; `low.current` =
 * `bar.low(centre)` when down-pivot, NaN otherwise. NaN in any
 * window slot → no pivot at the centre. Returns a cached `{ high,
 * low }` record (same identity every bar).
 *
 * @formula  high = bar.high(centre) when bar.high(centre) > every left high AND ≥ every right high, NaN otherwise ;
 *           low  = bar.low(centre)  when bar.low(centre)  < every left low  AND ≤ every right low,  NaN otherwise
 * @warmup   max(highLeftLength + highRightLength, lowLeftLength + lowRightLength)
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
        slot = initSlot(
            ctx.stream.ohlcv.close.capacity,
            highLeftLength,
            highRightLength,
            lowLeftLength,
            lowRightLength,
        );
        ctx.stream.taSlots.set(slotId, slot);
    }
    const bar = ctx.stream.bar;
    // `bar.{high,low}` are number-coercible series-view proxies — coerce at the
    // read so `scanUpPivot`/`scanDownPivot`'s `Number.isFinite` guard sees a
    // real number (and the ring `append` stores a number, not a proxy).
    const high = +bar.high;
    const low = +bar.low;
    const highWindowSize = slot.highLeftLength + slot.highRightLength + 1;
    const lowWindowSize = slot.lowLeftLength + slot.lowRightLength + 1;

    if (ctx.isTick) {
        // Tick: substitute head (age 0) with the tick's high/low when that
        // side has a non-zero right window; centre is at age `rightLength`
        // in the closed window. Warmup is checked independently per side.
        slot.highBuffer.replaceHead(
            slot.barCount < highWindowSize
                ? Number.NaN
                : scanUpPivot(slot.highWindow, high, slot.highLeftLength, slot.highRightLength),
        );
        slot.lowBuffer.replaceHead(
            slot.barCount < lowWindowSize
                ? Number.NaN
                : scanDownPivot(slot.lowWindow, low, slot.lowLeftLength, slot.lowRightLength),
        );
    } else {
        slot.highWindow.append(high);
        slot.lowWindow.append(low);
        slot.barCount += 1;
        // Close-side: head (age 0) IS this bar's high/low — pass
        // `headHigh = highWindow.at(0)` / `headLow = lowWindow.at(0)`.
        slot.highBuffer.append(
            slot.barCount < highWindowSize
                ? Number.NaN
                : scanUpPivot(
                      slot.highWindow,
                      slot.highWindow.at(0),
                      slot.highLeftLength,
                      slot.highRightLength,
                  ),
        );
        slot.lowBuffer.append(
            slot.barCount < lowWindowSize
                ? Number.NaN
                : scanDownPivot(
                      slot.lowWindow,
                      slot.lowWindow.at(0),
                      slot.lowLeftLength,
                      slot.lowRightLength,
                  ),
        );
    }
    return slot.outputs;
}

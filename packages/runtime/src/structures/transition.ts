// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import { SUPPORT_RESISTANCE_LIMITS as LIMITS } from "@invinite-org/chartlang-core";
import type {
    NormalizedSupportResistanceOptions,
    SupportResistanceBar,
    SupportResistanceCandidate,
    SupportResistanceFrame,
    SupportResistanceState,
    SupportResistanceTerminalEvent,
    SupportResistanceTouch,
    SupportResistanceZone,
} from "@invinite-org/chartlang-core";
import type { RingBuffer } from "../ringBuffer.js";
import { confirmedPivot, scalarTrueRange, wilderSeed } from "../ta/lib/causal-kernels.js";
import { wilderStep } from "../ta/lib/wilderSmoothing.js";

/** Create the empty pre-bar checkpoint with no identity or ATR history.
 * @since 1.16
 * @internal
 * @example
 * ```ts
 * const checkpoint = emptyState();
 * ```
 */
export function emptyState(): SupportResistanceState {
    return {
        index: -1,
        startTime: null,
        generation: 0,
        candidateSerial: 0,
        atr: null,
        seedSum: 0,
        bars: [],
        candidates: [],
        active: [],
        events: [],
    };
}
/** Compare candle identity and OHLC values; volume is not engine evidence.
 * @since 1.16
 * @internal
 * @example
 * ```ts
 * declare const bar: Parameters<typeof sameBar>[0];
 * const unchanged = sameBar(bar, bar);
 * ```
 */
export function sameBar(first: SupportResistanceBar, second: SupportResistanceBar): boolean {
    return (
        first.time === second.time &&
        first.open === second.open &&
        first.high === second.high &&
        first.low === second.low &&
        first.close === second.close
    );
}
/** Score independent touches plus capped anchor span; the score is not a probability.
 * @since 1.16
 * @internal
 * @example
 * ```ts
 * const strength = strengthOf(3, { index: 1, time: 60000, price: 90 }, { index: 9, time: 540000, price: 90 }, 32);
 * ```
 */
export function strengthOf(
    count: number,
    first: SupportResistanceTouch,
    last: SupportResistanceTouch,
    lookback: number,
): number {
    return count + Math.min((last.index - first.index) / lookback, 1);
}
function centerOf(evidence: readonly SupportResistanceTouch[]): number {
    // Divide before summing to keep every intermediate bounded by maxPrice.
    return evidence.reduce((sum, touch) => sum + touch.price / evidence.length, 0);
}
/** Choose a same-side tolerance cluster by distance and oldest serial on ties.
 * @since 1.16
 * @internal
 * @example
 * ```ts
 * declare const options: Parameters<typeof candidateFor>[3];
 * const candidate = candidateFor([], 100, "support", options);
 * ```
 */
export function candidateFor(
    candidates: readonly SupportResistanceCandidate[],
    price: number,
    side: SupportResistanceZone["side"],
    options: NormalizedSupportResistanceOptions,
): SupportResistanceCandidate | undefined {
    return candidates
        .filter((candidate) => {
            if (candidate.side !== side) return false;
            const center = centerOf(candidate.evidence);
            const tolerance =
                options.mode === "atr"
                    ? candidate.seedAtr * options.toleranceAtr
                    : (Math.abs(center) * options.tolerancePercent) / 100;
            return Math.abs(price - center) <= tolerance;
        })
        .sort(
            (first, second) =>
                Math.abs(price - centerOf(first.evidence)) -
                    Math.abs(price - centerOf(second.evidence)) || first.serial - second.serial,
        )[0];
}
function addTouch(
    zone: SupportResistanceZone,
    touch: SupportResistanceTouch,
    options: NormalizedSupportResistanceOptions,
): SupportResistanceZone {
    if (touch.index - zone.lastTouch.index < options.touchSpacing) return zone;
    const touchCount = zone.touchCount + 1;
    return {
        ...zone,
        lastTouch: touch,
        touchCount,
        evidence: [...zone.evidence, touch].slice(-LIMITS.evidence),
        strength: strengthOf(touchCount, zone.firstTouch, touch, options.lookback),
    };
}
type ZoneSide = SupportResistanceZone["side"];
type PendingTouch = { readonly side: ZoneSide; readonly touch: SupportResistanceTouch };
/** Mutable per-bar working set; only `advance` creates one and it never escapes. */
type Working = {
    active: SupportResistanceZone[];
    candidates: SupportResistanceCandidate[];
    generation: number;
    candidateSerial: number;
};

function stepAtr(
    state: SupportResistanceState,
    range: number,
    count: number,
    options: NormalizedSupportResistanceOptions,
): { readonly atr: number | null; readonly seedSum: number } {
    let atr: number | null;
    if (count < options.atrLength) atr = null;
    else if (count === options.atrLength) atr = wilderSeed(state.seedSum, range, options.atrLength);
    else atr = wilderStep(state.atr ?? 0, range, options.atrLength);
    const seedSum = count <= options.atrLength ? state.seedSum + range : state.seedSum;
    return { atr, seedSum };
}
/** Breaks take precedence over expiry; candidate evidence at or older than lookback is dropped. */
function retireBreaksAndExpiry(
    state: SupportResistanceState,
    bar: SupportResistanceBar,
    index: number,
    options: NormalizedSupportResistanceOptions,
): {
    readonly active: SupportResistanceZone[];
    readonly candidates: SupportResistanceCandidate[];
    readonly events: SupportResistanceTerminalEvent[];
} {
    const events: SupportResistanceTerminalEvent[] = [];
    const active: SupportResistanceZone[] = [];
    for (const zone of state.active) {
        const buffer = zone.formationAtr * options.breakBufferAtr;
        let broken: boolean;
        if (zone.side === "support") broken = bar.close < zone.lower - buffer;
        else broken = bar.close > zone.upper + buffer;
        if (broken)
            events.push({ kind: "break" as const, time: bar.time, index, close: bar.close, zone });
        else if (index - zone.lastTouch.index <= options.lookback) active.push(zone);
    }
    const candidates = state.candidates
        .map((candidate) => ({
            ...candidate,
            evidence: candidate.evidence.filter((touch) => index - touch.index < options.lookback),
        }))
        .filter((candidate) => candidate.evidence.length > 0);
    return { active, candidates, events };
}
/** Confirm high then low pivots; a pivot inside an active zone touches it, others stay pending. */
function applyPivotTouches(
    working: Working,
    barAt: (age: number) => SupportResistanceBar | undefined,
    index: number,
    options: NormalizedSupportResistanceOptions,
): PendingTouch[] {
    const anchor = barAt(options.rightBars);
    if (anchor === undefined) throw new Error("support-resistance-pivot-history-missing");
    const pending: PendingTouch[] = [];
    for (const pivotSide of ["high", "low"] as const) {
        const price = confirmedPivot(
            (age) => barAt(age)?.[pivotSide] ?? Number.NaN,
            options.leftBars,
            options.rightBars,
            pivotSide,
        );
        if (!Number.isFinite(price)) continue;
        const side = pivotSide === "low" ? "support" : "resistance";
        const touch = { index: index - options.rightBars, time: anchor.time, price };
        const touched = working.active.find((zone) => price >= zone.lower && price <= zone.upper);
        if (touched !== undefined) {
            working.active = working.active.map((zone) =>
                zone === touched ? addTouch(zone, touch, options) : zone,
            );
            continue;
        }
        pending.push({ side, touch });
    }
    return pending;
}
/** At the center, retain the provenance side (low/support, high/resistance). */
function sideAtConfirmation(close: number, center: number, provenance: ZoneSide): ZoneSide {
    if (close > center) return "support";
    if (close < center) return "resistance";
    return provenance;
}
/** Remove the weakest, then least recently touched, then oldest active zone. */
function evictActiveOverflow(active: SupportResistanceZone[]): SupportResistanceZone[] {
    if (active.length <= LIMITS.activeZones) return active;
    const victim = [...active].sort(
        (firstZone, secondZone) =>
            firstZone.strength - secondZone.strength ||
            firstZone.lastTouch.index - secondZone.lastTouch.index ||
            firstZone.generation - secondZone.generation,
    )[0];
    return active.filter((entry) => entry !== victim);
}
/** Keep the most recently anchored candidates, newer serial first on ties. */
function evictCandidateOverflow(
    candidates: SupportResistanceCandidate[],
): SupportResistanceCandidate[] {
    if (candidates.length <= LIMITS.candidates) return candidates;
    candidates.sort(
        (firstCandidate, secondCandidate) =>
            secondCandidate.evidence[secondCandidate.evidence.length - 1].index -
                firstCandidate.evidence[firstCandidate.evidence.length - 1].index ||
            secondCandidate.serial - firstCandidate.serial,
    );
    return candidates.slice(0, LIMITS.candidates);
}
/** Cluster one pending pivot; activate it once evidence, span and overlap rules allow. */
function acceptCandidate(
    working: Working,
    { side, touch }: PendingTouch,
    bar: SupportResistanceBar,
    index: number,
    atr: number,
    startTime: number,
    options: NormalizedSupportResistanceOptions,
): void {
    const price = touch.price;
    let candidate = candidateFor(working.candidates, price, side, options);
    if (candidate === undefined) {
        working.candidateSerial += 1;
        candidate = { serial: working.candidateSerial, side, seedAtr: atr, evidence: [] };
        working.candidates.push(candidate);
    }
    const last = candidate.evidence.at(-1);
    if (last !== undefined && touch.index - last.index < options.touchSpacing) return;
    const updated = {
        ...candidate,
        evidence: [...candidate.evidence, touch].slice(-LIMITS.evidence),
    };
    working.candidates = working.candidates.map((entry) =>
        entry.serial === updated.serial ? updated : entry,
    );
    const first = updated.evidence[0];
    if (updated.evidence.length < options.minTouches || touch.index - first.index < options.minSpan)
        return;
    const center = centerOf(updated.evidence);
    const minimum = Math.min(...updated.evidence.map((entry) => entry.price));
    const maximum = Math.max(...updated.evidence.map((entry) => entry.price));
    const minimumWidth = options.minWidthAtr * atr;
    const padding = Math.max(0, minimumWidth - (maximum - minimum)) / 2;
    const lower = Math.max(Number.MIN_VALUE, minimum / 2, minimum - padding);
    const upper = Math.max(maximum + padding, lower + minimumWidth);
    working.candidates = working.candidates.filter((entry) => entry.serial !== updated.serial);
    if (working.active.some((zone) => lower <= zone.upper && upper >= zone.lower)) return;
    working.generation += 1;
    const generation = working.generation;
    working.active.push({
        id: `sr:${startTime}:${generation}`,
        generation,
        lower,
        upper,
        side: sideAtConfirmation(bar.close, center, side),
        confirmedAt: bar.time,
        confirmedIndex: index,
        formationAtr: atr,
        firstTouch: first,
        lastTouch: touch,
        touchCount: updated.evidence.length,
        evidence: updated.evidence,
        strength: strengthOf(updated.evidence.length, first, touch, options.lookback),
    });
    working.active = evictActiveOverflow(working.active);
}
/** Single causal transition; all replay and wrappers fold this operation.
 * @since 1.16
 * @internal
 * @example
 * ```ts
 * declare const bar: Parameters<typeof advance>[1];
 * declare const options: Parameters<typeof advance>[2];
 * const next = advance(emptyState(), bar, options);
 * ```
 */
export function advance(
    state: SupportResistanceState,
    bar: SupportResistanceBar,
    options: NormalizedSupportResistanceOptions,
    ownedBars?: RingBuffer<SupportResistanceBar>,
): SupportResistanceState {
    const index = state.index + 1;
    const previous = ownedBars === undefined ? state.bars.at(-1) : ownedBars.at(0);
    const range = scalarTrueRange(bar.high, bar.low, previous?.close ?? Number.NaN);
    const { atr, seedSum } = stepAtr(state, range, index + 1, options);
    // The public/pure transition keeps chronological arrays. The engine owns
    // separate O(1) rings for its live and checkpoint clocks; materialize those
    // only at the snapshot boundary, never on each bar.
    let bars = state.bars;
    if (ownedBars === undefined) {
        const nextBars = state.bars.slice(state.bars.length >= options.lookback ? 1 : 0);
        nextBars.push(bar);
        bars = nextBars;
    } else {
        ownedBars.append(bar);
    }
    const retainedLength = ownedBars?.length ?? bars.length;
    const barAt = (age: number): SupportResistanceBar | undefined =>
        ownedBars === undefined ? bars[bars.length - 1 - age] : ownedBars.at(age);
    const startTime = state.startTime ?? bar.time;
    const retired = retireBreaksAndExpiry(state, bar, index, options);
    const working: Working = {
        active: retired.active,
        candidates: retired.candidates,
        generation: state.generation,
        candidateSerial: state.candidateSerial,
    };
    if (retainedLength >= options.leftBars + options.rightBars + 1) {
        const pending = applyPivotTouches(working, barAt, index, options);
        if (atr !== null && atr > 0)
            for (const entry of pending)
                acceptCandidate(working, entry, bar, index, atr, startTime, options);
    }
    return {
        index,
        startTime,
        generation: working.generation,
        candidateSerial: working.candidateSerial,
        atr,
        seedSum,
        bars,
        candidates: evictCandidateOverflow(working.candidates),
        active: working.active,
        events: retired.events,
    };
}
function distance(zone: SupportResistanceZone, close: number): number {
    if (close < zone.lower) return zone.lower - close;
    if (close > zone.upper) return close - zone.upper;
    return 0;
}
function statusOf(
    state: SupportResistanceState,
    options: NormalizedSupportResistanceOptions,
): SupportResistanceFrame["status"] {
    if (state.index + 1 < options.lookback) return "insufficient-history";
    if (state.atr === null || state.atr <= 0) return "zero-atr";
    return "ready";
}
/** Project active geometry by distance, strength, lower bound and generation without mutating state.
 * @since 1.16
 * @internal
 * @example
 * ```ts
 * declare const options: Parameters<typeof frameOf>[1];
 * const frame = frameOf(emptyState(), options);
 * ```
 */
export function frameOf(
    state: SupportResistanceState,
    options: NormalizedSupportResistanceOptions,
    last: SupportResistanceBar | undefined = state.bars.at(-1),
): SupportResistanceFrame {
    const zones = [...state.active]
        .sort(
            (first, second) =>
                distance(first, last?.close ?? 0) - distance(second, last?.close ?? 0) ||
                second.strength - first.strength ||
                first.lower - second.lower ||
                first.generation - second.generation,
        )
        .slice(0, options.maxZones);
    return {
        status: statusOf(state, options),
        time: last?.time ?? null,
        index: state.index,
        atr: state.atr,
        zones,
        support: zones.filter((zone) => zone.side === "support"),
        resistance: zones.filter((zone) => zone.side === "resistance"),
        events: state.events,
    };
}

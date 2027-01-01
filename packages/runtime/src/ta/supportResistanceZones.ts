// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import {
    SUPPORT_RESISTANCE_SELECTOR_KEYS,
    SUPPORT_RESISTANCE_SELECTOR_FIELDS,
    SUPPORT_RESISTANCE_LIMITS,
    type SupportResistanceBar,
    type SupportResistanceEngine,
    type SupportResistanceFrame,
    type SupportResistanceOptions,
    type SupportResistancePushOutcome,
    type SupportResistanceResult,
    type SupportResistanceSelector,
    type SupportResistanceSelectorKey,
    type SupportResistanceZone,
} from "@invinite-org/chartlang-core";
import type { DiagnosticCode } from "@invinite-org/chartlang-adapter-kit";
import { isRecord } from "../bufferSnapshot.js";
import { pushDiagnostic } from "../emit/index.js";
import { Float64RingBuffer } from "../ringBuffer.js";
import { ACTIVE_RUNTIME_CONTEXT, type RuntimeContext } from "../runtimeContext.js";
import { makeSeriesView } from "../seriesView.js";
import { sameSupportResistanceOptions } from "../structures/options.js";
import {
    createSupportResistanceEngine,
    normalizeSupportResistanceOptions,
} from "../structures/structures.js";

/** One field name in a historical selector ring set.
 * @since 1.16
 * @formula One field name in a historical selector ring set.
 * @stable
 * @internal
 * @example
 * ```ts
 * const field: SelectorField = "generation";
 * ```
 */
export type SelectorField = (typeof SUPPORT_RESISTANCE_SELECTOR_FIELDS)[number];
/** The five bounded scalar histories for one selector slot.
 * @since 1.16
 * @formula The five bounded scalar histories for one selector slot.
 * @stable
 * @internal
 * @example
 * ```ts
 * declare const buffers: SelectorBuffers;
 * const previousLower = buffers.lower.at(1);
 * ```
 */
export type SelectorBuffers = Readonly<Record<SelectorField, Float64RingBuffer>>;
/** A zone identity reserved at one selector rank, optionally for its terminal close.
 * @since 1.16
 * @formula A zone identity reserved at one selector rank, optionally for its terminal close.
 * @stable
 * @internal
 * @example
 * ```ts
 * declare const assignment: SelectorAssignment;
 * const terminal = assignment.terminal;
 * ```
 */
export type SelectorAssignment = {
    readonly zone: SupportResistanceZone;
    readonly terminal: boolean;
};
/** Complete per-callsite engine, historical selector buffers and lazy cached views.
 * @since 1.16
 * @formula Complete per-callsite engine, historical selector buffers and lazy cached views.
 * @stable
 * @internal
 * @example
 * ```ts
 * declare const slot: SupportResistanceSlot;
 * const current = slot.engine.frame();
 * ```
 */
export type SupportResistanceSlot = {
    readonly kind: "ta.supportResistanceZones";
    readonly engine: SupportResistanceEngine;
    readonly buffers: ReadonlyMap<SupportResistanceSelectorKey, SelectorBuffers>;
    readonly outputs: SupportResistanceResult;
    frame: SupportResistanceFrame;
    assignments: ReadonlyMap<SupportResistanceSelectorKey, SelectorAssignment>;
    lastTime: number | null;
    symbol: string | null;
    interval: string | null;
};

function selectorBuffers(capacity: number): SelectorBuffers {
    return {
        lower: new Float64RingBuffer(capacity),
        upper: new Float64RingBuffer(capacity),
        generation: new Float64RingBuffer(capacity),
        active: new Float64RingBuffer(capacity),
        terminal: new Float64RingBuffer(capacity),
    };
}
function selectorView(buffers: SelectorBuffers): SupportResistanceSelector {
    return Object.freeze({
        lower: makeSeriesView<number>(buffers.lower),
        upper: makeSeriesView<number>(buffers.upper),
        generation: makeSeriesView<number>(buffers.generation),
        active: makeSeriesView<number>(buffers.active),
        terminal: makeSeriesView<number>(buffers.terminal),
    });
}

/** Build selector buffers and cached proxies separately from JSON serialization.
 * @since 1.16
 * @formula Allocate independent selector rings and lazy views for one engine callsite.
 * @stable
 * @internal
 * @example
 * ```ts
 * declare const engine: Parameters<typeof createSupportResistanceSlot>[0];
 * const slot = createSupportResistanceSlot(engine, 128);
 * ```
 */
export function createSupportResistanceSlot(
    engine: SupportResistanceEngine,
    capacity: number,
    restoredBuffers?: ReadonlyMap<SupportResistanceSelectorKey, SelectorBuffers>,
): SupportResistanceSlot {
    const buffers = new Map<SupportResistanceSelectorKey, SelectorBuffers>();
    for (const key of SUPPORT_RESISTANCE_SELECTOR_KEYS)
        buffers.set(key, restoredBuffers?.get(key) ?? selectorBuffers(capacity));
    // Geometry-only consumers need no series proxies. Materialize each selector
    // on first read, retaining its identity and its already-recorded history.
    const views = new Map<SupportResistanceSelectorKey, SupportResistanceSelector>();
    const view = (key: SupportResistanceSelectorKey): SupportResistanceSelector => {
        const cached = views.get(key);
        if (cached !== undefined) return cached;
        const channel = buffers.get(key);
        if (channel === undefined) throw new Error("zone-selector-missing");
        const created = selectorView(channel);
        views.set(key, created);
        return created;
    };
    const slot: SupportResistanceSlot = {
        kind: "ta.supportResistanceZones",
        engine,
        buffers,
        assignments: new Map(),
        lastTime: null,
        symbol: null,
        interval: null,
        frame: engine.frame(),
        outputs: Object.freeze({
            get support1() {
                return view("support1");
            },
            get support2() {
                return view("support2");
            },
            get support3() {
                return view("support3");
            },
            get support4() {
                return view("support4");
            },
            get support5() {
                return view("support5");
            },
            get support6() {
                return view("support6");
            },
            get support7() {
                return view("support7");
            },
            get support8() {
                return view("support8");
            },
            get resistance1() {
                return view("resistance1");
            },
            get resistance2() {
                return view("resistance2");
            },
            get resistance3() {
                return view("resistance3");
            },
            get resistance4() {
                return view("resistance4");
            },
            get resistance5() {
                return view("resistance5");
            },
            get resistance6() {
                return view("resistance6");
            },
            get resistance7() {
                return view("resistance7");
            },
            get resistance8() {
                return view("resistance8");
            },
            get frame() {
                return slot.frame;
            },
        }),
    };
    return slot;
}

/** One ranking/reservation projection for live steps and snapshot validation.
 * @since 1.16
 * @formula Use one ranking/reservation projection for both live closes and snapshot validation.
 * @stable
 * @internal
 * @example
 * ```ts
 * const select: typeof selectSupportResistanceAssignments = selectSupportResistanceAssignments;
 * void select;
 * ```
 */
export function selectSupportResistanceAssignments(
    frame: SupportResistanceFrame,
    previousActive: ReadonlyMap<SupportResistanceSelectorKey, number>,
): ReadonlyMap<SupportResistanceSelectorKey, SelectorAssignment> {
    const assignments = new Map<SupportResistanceSelectorKey, SelectorAssignment>();
    const reserved = new Set<string>();
    for (const [key, generation] of previousActive) {
        const broken = frame.events.find((event) => event.zone.generation === generation);
        if (broken === undefined) continue;
        assignments.set(key, { zone: broken.zone, terminal: true });
        reserved.add(broken.zone.id);
    }
    for (const zone of frame.zones) {
        if (assignments.size >= SUPPORT_RESISTANCE_LIMITS.maxZones[1]) break;
        if (reserved.has(zone.id)) continue;
        const key = SUPPORT_RESISTANCE_SELECTOR_KEYS.find(
            (entry) => entry.startsWith(zone.side) && !assignments.has(entry),
        );
        if (key !== undefined) assignments.set(key, { zone, terminal: false });
    }
    return assignments;
}

/** Reserve only previously visible identities that broke NOW, before active ranking.
 * @since 1.16
 * @formula Reserve prior visible terminal identities before active ranks and record every channel close.
 * @stable
 * @internal
 * @example
 * ```ts
 * declare const slot: Parameters<typeof assignSupportResistanceSelectors>[0];
 * assignSupportResistanceSelectors(slot, slot.engine.frame());
 * ```
 */
export function assignSupportResistanceSelectors(
    slot: SupportResistanceSlot,
    frame: SupportResistanceFrame = slot.engine.frame(),
): void {
    slot.frame = frame;
    const previousActive = new Map<SupportResistanceSelectorKey, number>();
    for (const [key, previous] of slot.assignments) {
        if (!previous.terminal) previousActive.set(key, previous.zone.generation);
    }
    const assignments = selectSupportResistanceAssignments(frame, previousActive);
    slot.assignments = assignments;
    for (const [key, channel] of slot.buffers) {
        const selected = assignments.get(key);
        const values = {
            lower: selected?.zone.lower ?? Number.NaN,
            upper: selected?.zone.upper ?? Number.NaN,
            generation: selected?.zone.generation ?? Number.NaN,
            active: selected === undefined ? 0 : Number(!selected.terminal),
            terminal: Number(selected?.terminal ?? false),
        };
        for (const field of SUPPORT_RESISTANCE_SELECTOR_FIELDS)
            channel[field].append(values[field]);
    }
}

/** Narrow a runtime slot to the zone state family without changing it.
 * @since 1.16
 * @formula Narrow a runtime slot to the zone state family without changing it.
 * @stable
 * @internal
 * @example
 * ```ts
 * const recognized = isSupportResistanceSlot(undefined); // false
 * ```
 */
export function isSupportResistanceSlot(value: unknown): value is SupportResistanceSlot {
    return isRecord(value) && value.kind === "ta.supportResistanceZones" && "engine" in value;
}

type ZoneDiagnosticCode = Extract<
    DiagnosticCode,
    "support-resistance-bar-skipped" | "support-resistance-reset"
>;
/** Once per slot, code and outcome kind per mount: a refused feed must not flood the channel. */
function diagnoseZoneOutcome(
    ctx: RuntimeContext,
    slotId: string,
    code: ZoneDiagnosticCode,
    kind: SupportResistancePushOutcome["kind"],
): void {
    const key = `${code}|${slotId}|${kind}`;
    if (ctx.diagnosedRequestKeys.has(key)) return;
    ctx.diagnosedRequestKeys.add(key);
    const message =
        code === "support-resistance-reset"
            ? `ta.supportResistanceZones received a ${kind} close (changed values at an already committed time); the slot was reset and restarts from this close.`
            : `ta.supportResistanceZones skipped a ${kind} close; zones and selector histories keep the previous close.`;
    pushDiagnostic(ctx.emissions, {
        kind: "diagnostic",
        severity: "warning",
        code,
        message,
        slotId,
        bar: ctx.barIndex(),
    });
}
function freshSlot(
    ctx: RuntimeContext,
    slotId: string,
    opts: SupportResistanceOptions | undefined,
): SupportResistanceSlot {
    const slot = createSupportResistanceSlot(
        createSupportResistanceEngine(opts),
        ctx.stream.ohlcv.close.capacity,
    );
    ctx.stream.taSlots.set(slotId, slot);
    return slot;
}

/** Causal Support & Resistance Zones, confirmed at the close, with frozen bounds.
 * Selector ranks 1-8 on both sides share an eight-channel budget; a terminal
 * break reserves its previous slot for one close before active rank compaction.
 * Each selector exposes historical lower/upper/generation and active/terminal
 * (0/1) series. Absent prices and generations are NaN, never zero.
 *
 * **Options.** All numeric values must be finite; bar/count fields are integers.
 * Bounds are inclusive. Unknown keys and the inactive mode's tolerance are refused.
 *
 * | Option | Type | Default | Bounds / unit |
 * |---|---|---|---|
 * | lookback | integer | 252 | 16..4096 closed bars |
 * | leftBars | integer | 5 | 1..64 bars |
 * | rightBars | integer | 5 | 1..64 bars of confirmation delay |
 * | atrLength | integer | 14 | 1..256 bars (Wilder ATR) |
 * | minTouches | integer | 3 | 2..16 distinct anchors |
 * | touchSpacing | integer | 8 | 1..512 bars between anchors |
 * | minSpan | integer | 40 | 1..4095 bars from first to last anchor |
 * | maxZones | integer | 6 | 1..8 total selected zones, both sides together |
 * | correctionBars | integer | 128 | 1..512 retained replay bars |
 * | minWidthAtr | number | 0.5 | 0.01..10 formation ATR |
 * | breakBufferAtr | number | 0.05 | 0..10 formation ATR |
 * | mode | string | atr | atr or percent |
 * | toleranceAtr | number | 1 | 0.01..10 seed ATR; atr mode only |
 * | tolerancePercent | number | 0.5 | 0.001..20 percent; percent mode only |
 *
 * Pivot windows plus their center bar must fit lookback; ATR length must fit it.
 * Both minSpan + rightBars and (minTouches - 1) * touchSpacing + rightBars must
 * be strictly below lookback. Percent 0.5 means 0.5%, not a 0.5 fraction.
 *
 * **Availability and selection.** The full lookback and positive ATR are needed
 * for a ready frame; ready does not imply a zone. A pivot's historical anchor is
 * known only rightBars later. A zone starts at its confirming close, never the
 * first touch. The current frame is a snapshot, NOT a historical series; select
 * support1..support8 or resistance1..resistance8 and bind its scalar field before
 * indexing (for example lower[1]). Rank means distance to the close's band, then
 * strength, lower bound and older generation, not permanent identity.
 *
 * **Lifecycle.** Bounds freeze at confirmation ATR. Later independent anchors
 * update evidence, not boundaries. One close beyond a buffered bound retires it;
 * expiry is current index - last touch anchor index > lookback. Capacity eviction
 * can also retire a zone. There is no automatic role reversal or overlap merge.
 * A terminal selector retains its old geometry/generation for that one close
 * (active=0, terminal=1), then clears or is replaced. Compare prior known bounds
 * only when generation is unchanged and the prior selector was active; creation,
 * replacement and disappearance are initialization, never a price transition.
 * Unbuffered boundary crossings are not the buffered retirement test; wick
 * touches are not close entry/exit. Strength is evidence, not a probability.
 *
 * **Identity and persistence.** Cold replay identity is sr:<first epoch-ms>:<generation>;
 * generation is monotonic within that engine, not globally unique. Host snapshots
 * carry the engine checkpoint/suffix, counters, selector histories and terminal
 * reservations. Missing, malformed or incompatible zone state refuses restoration
 * before mutation; use bounded replay/not-ready instead. Draw-free primary-clock
 * scripts can restore exactly; drawings and external/secondary folds remain lossy.
 * Cold replay is a reset, not proof of continuity. Changing options/symbol/interval
 * resets this slot. Ticks do not commit zones or advance selector history.
 * A close the engine refuses (invalid, forming, out-of-order, history limit) is
 * skipped with a support-resistance-bar-skipped warning and the previous outputs
 * stay; changed values at an already committed time reset the slot with a
 * support-resistance-reset warning. Each warns once per slot and kind per mount.
 *
 * See the canonical support-resistance-zones and support-resistance-zone-alert
 * examples: fixed eight draw callsites, close-entry, guarded edge and empty-side
 * handling. The pure engine is @invinite-org/chartlang-runtime/structures.
 * @formula Confirmed pivots cluster at formation ATR; boundaries freeze until break/expiry.
 * @warmup max(lookback, minSpan) + leftBars + rightBars + atrLength (conservative sizing)
 * @since 1.16
 * @stable
 * @param opts Validated formation/lifecycle options; changing them resets the slot.
 * @returns Confirmed frame and sixteen statically named selector records.
 * @example
 * ```ts
 * // Inside a compiled indicator compute callback:
 * const sr = ta.supportResistanceZones({ maxZones: 6 });
 * const lower = sr.support1.lower;
 * const previous = lower[1];
 * ```
 */
export function supportResistanceZones(
    slotId: string,
    opts?: SupportResistanceOptions,
): SupportResistanceResult {
    const ctx = ACTIVE_RUNTIME_CONTEXT.current;
    if (ctx === null)
        throw new Error("ta.supportResistanceZones called outside an active script step");
    const normalized = normalizeSupportResistanceOptions(opts);
    const existing = ctx.stream.taSlots.get(slotId);
    let slot = isSupportResistanceSlot(existing) ? existing : undefined;
    const bar = ctx.stream.bar;
    if (
        slot === undefined ||
        !sameSupportResistanceOptions(slot.engine.options, normalized) ||
        (slot.symbol !== null && slot.symbol !== bar.symbol) ||
        (slot.interval !== null && slot.interval !== bar.interval)
    )
        slot = freshSlot(ctx, slotId, opts);
    slot.symbol = bar.symbol;
    slot.interval = bar.interval;
    // Confirmed at the close: the first tick of a bar is no close either.
    if (!ctx.commits) return slot.outputs;
    const close: SupportResistanceBar = {
        time: bar.time,
        open: Number(bar.open),
        high: Number(bar.high),
        low: Number(bar.low),
        close: Number(bar.close),
        closed: true,
    };
    let outcome = slot.engine.push(close);
    if (outcome.kind === "correction-required" || outcome.kind === "reset-required") {
        // Selector histories already recorded the old close; an engine-side
        // correction would rewrite history they cannot follow. Restart instead.
        diagnoseZoneOutcome(ctx, slotId, "support-resistance-reset", outcome.kind);
        slot = freshSlot(ctx, slotId, opts);
        slot.symbol = bar.symbol;
        slot.interval = bar.interval;
        outcome = slot.engine.push(close);
    }
    if (outcome.kind === "duplicate") return slot.outputs;
    if (outcome.kind !== "committed") {
        diagnoseZoneOutcome(ctx, slotId, "support-resistance-bar-skipped", outcome.kind);
        return slot.outputs;
    }
    assignSupportResistanceSelectors(slot, outcome.frame);
    slot.lastTime = bar.time;
    return slot.outputs;
}

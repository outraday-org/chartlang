// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { Series } from "../types.js";

/** Timestamp is epoch milliseconds, an integer in [0, Number.MAX_SAFE_INTEGER].
 * @since 1.16
 * @formula Data contract for causal formation, frozen bounds and historical selector identity.
 * @stable
 * @example
 * ```ts
 * const bar: SupportResistanceBar = { time: 0, open: 100, high: 101, low: 99, close: 100, closed: true };
 * ```
 */
export interface SupportResistanceBar {
    readonly time: number;
    readonly open: number;
    readonly high: number;
    readonly low: number;
    readonly close: number;
    /** Explicit adapter fact; false never commits, irrespective of the clock. */
    readonly closed: boolean;
}

const frozenBounds = <Minimum extends number, Maximum extends number>(
    minimum: Minimum,
    maximum: Maximum,
) => Object.freeze([minimum, maximum] as const);

/** Inclusive option ranges and bounded state budgets shared by the engine and hosts.
 * @since 1.16
 * @formula Data contract for causal formation, frozen bounds and historical selector identity.
 * @stable
 * @example
 * ```ts
 * const maximumZones = SUPPORT_RESISTANCE_LIMITS.maxZones[1]; // 8
 * ```
 */
export const SUPPORT_RESISTANCE_LIMITS = Object.freeze({
    lookback: frozenBounds(16, 4096),
    pivot: frozenBounds(1, 64),
    atrLength: frozenBounds(1, 256),
    minTouches: frozenBounds(2, 16),
    touchSpacing: frozenBounds(1, 512),
    minSpan: frozenBounds(1, 4095),
    maxZones: frozenBounds(1, 8),
    correctionBars: frozenBounds(1, 512),
    toleranceAtr: frozenBounds(0.01, 10),
    tolerancePercent: frozenBounds(0.001, 20),
    minWidthAtr: frozenBounds(0.01, 10),
    breakBufferAtr: frozenBounds(0, 10),
    candidates: 128,
    activeZones: 32,
    evidence: 64,
    snapshotNodes: 150_000,
    selectorHistory: 5001,
    snapshotDepth: 12,
    snapshotString: 128,
    snapshotObjectKeys: 24,
    maxBars: 1_000_000_000,
    maxPrice: 1e100,
} as const);

/** Frozen default formation, clustering and lifecycle settings.
 * @since 1.16
 * @formula Data contract for causal formation, frozen bounds and historical selector identity.
 * @stable
 * @example
 * ```ts
 * const defaultLookback = SUPPORT_RESISTANCE_DEFAULTS.lookback; // 252 closed bars
 * ```
 */
export const SUPPORT_RESISTANCE_DEFAULTS = Object.freeze({
    lookback: 252,
    leftBars: 5,
    rightBars: 5,
    atrLength: 14,
    minTouches: 3,
    touchSpacing: 8,
    minSpan: 40,
    maxZones: 6,
    minWidthAtr: 0.5,
    breakBufferAtr: 0.05,
    correctionBars: 128,
    mode: "atr",
    toleranceAtr: 1,
} as const);

/** Default percent-mode clustering tolerance, in percent (0.5 means 0.5%, not a fraction).
 * Kept beside, not inside, `SUPPORT_RESISTANCE_DEFAULTS`: that object is the atr-mode
 * normalized default, and percent mode refuses an atr tolerance field.
 * @since 1.17
 * @formula Data contract for causal formation, frozen bounds and historical selector identity.
 * @stable
 * @example
 * ```ts
 * const percent = SUPPORT_RESISTANCE_DEFAULT_TOLERANCE_PERCENT; // 0.5 percent
 * ```
 */
export const SUPPORT_RESISTANCE_DEFAULT_TOLERANCE_PERCENT = 0.5;

/** Resolved numeric settings; counts are bars and widths use formation ATR.
 * @since 1.16
 * @formula Data contract for causal formation, frozen bounds and historical selector identity.
 * @stable
 * @example
 * ```ts
 * const settings: SupportResistanceSettings = SUPPORT_RESISTANCE_DEFAULTS;
 * ```
 */
export interface SupportResistanceSettings {
    readonly lookback: number;
    readonly leftBars: number;
    readonly rightBars: number;
    readonly atrLength: number;
    readonly minTouches: number;
    readonly touchSpacing: number;
    readonly minSpan: number;
    readonly maxZones: number;
    readonly minWidthAtr: number;
    readonly breakBufferAtr: number;
    readonly correctionBars: number;
}
/** Mode-discriminated clustering tolerance; percent values are percentages, not fractions.
 * @since 1.16
 * @formula Data contract for causal formation, frozen bounds and historical selector identity.
 * @stable
 * @example
 * ```ts
 * const clustering: SupportResistanceClustering = { mode: "percent", tolerancePercent: 0.5 };
 * ```
 */
export type SupportResistanceClustering =
    | { readonly mode: "atr"; readonly toleranceAtr: number }
    | { readonly mode: "percent"; readonly tolerancePercent: number };
/** Optional caller settings with mutually exclusive ATR or percentage clustering.
 * @since 1.16
 * @formula Data contract for causal formation, frozen bounds and historical selector identity.
 * @stable
 * @example
 * ```ts
 * const options: SupportResistanceOptions = { mode: "atr", maxZones: 8, toleranceAtr: 1 };
 * ```
 */
export type SupportResistanceOptions = Partial<SupportResistanceSettings> &
    (
        | { readonly mode?: "atr"; readonly toleranceAtr?: number }
        | { readonly mode: "percent"; readonly tolerancePercent?: number }
    );
/** Complete validated settings and the selected mode tolerance.
 * @since 1.16
 * @formula Data contract for causal formation, frozen bounds and historical selector identity.
 * @stable
 * @example
 * ```ts
 * const options: NormalizedSupportResistanceOptions = SUPPORT_RESISTANCE_DEFAULTS;
 * ```
 */
export type NormalizedSupportResistanceOptions = SupportResistanceSettings &
    SupportResistanceClustering;

/** An independent confirmed pivot anchor; its index and timestamp address the original bar.
 * @since 1.16
 * @formula Data contract for causal formation, frozen bounds and historical selector identity.
 * @stable
 * @example
 * ```ts
 * const touch: SupportResistanceTouch = { index: 3, time: 180000, price: 90 };
 * ```
 */
export interface SupportResistanceTouch {
    readonly index: number;
    readonly time: number;
    readonly price: number;
}
/** Frozen confirmed bounds with stable identity, formation ATR and independent touch evidence.
 * @since 1.16
 * @formula Data contract for causal formation, frozen bounds and historical selector identity.
 * @stable
 * @example
 * ```ts
 * declare const zone: SupportResistanceZone;
 * const band = [zone.lower, zone.upper];
 * ```
 */
export interface SupportResistanceZone {
    readonly id: string;
    readonly generation: number;
    readonly lower: number;
    readonly upper: number;
    readonly side: "support" | "resistance";
    readonly confirmedAt: number;
    readonly confirmedIndex: number;
    readonly formationAtr: number;
    readonly firstTouch: SupportResistanceTouch;
    readonly lastTouch: SupportResistanceTouch;
    readonly touchCount: number;
    /** Latest 64 independent anchors; count includes earlier evidence. */
    readonly evidence: readonly SupportResistanceTouch[];
    /** Count + min(anchor span / lookback, 1); not a probability. */
    readonly strength: number;
}
/** One buffered break at a committed close; retirement is not emitted again on later bars.
 * @since 1.16
 * @formula Data contract for causal formation, frozen bounds and historical selector identity.
 * @stable
 * @example
 * ```ts
 * declare const event: SupportResistanceTerminalEvent;
 * const retiredIdentity = event.zone.id;
 * ```
 */
export interface SupportResistanceTerminalEvent {
    readonly kind: "break";
    readonly time: number;
    readonly index: number;
    readonly close: number;
    readonly zone: SupportResistanceZone;
}
/** Distinguishes missing warmup, valid zero ATR and a ready frame that may contain no zones.
 * @since 1.16
 * @formula Data contract for causal formation, frozen bounds and historical selector identity.
 * @stable
 * @example
 * ```ts
 * const readiness: SupportResistanceReadiness = "ready";
 * ```
 */
export type SupportResistanceReadiness = "insufficient-history" | "zero-atr" | "ready";
/** Confirmed geometry and break events for one close; this object is not a historical series.
 * @since 1.16
 * @formula Data contract for causal formation, frozen bounds and historical selector identity.
 * @stable
 * @example
 * ```ts
 * declare const frame: SupportResistanceFrame;
 * const currentSupport = frame.support;
 * ```
 */
export interface SupportResistanceFrame {
    readonly status: SupportResistanceReadiness;
    readonly time: number | null;
    readonly index: number;
    readonly atr: number | null;
    readonly zones: readonly SupportResistanceZone[];
    readonly support: readonly SupportResistanceZone[];
    readonly resistance: readonly SupportResistanceZone[];
    /** Breaks from this committed bar only; never repeated on a later bar. */
    readonly events: readonly SupportResistanceTerminalEvent[];
}
/** Named admission result; only committed or duplicate outcomes carry a frame.
 * @since 1.16
 * @formula Data contract for causal formation, frozen bounds and historical selector identity.
 * @stable
 * @example
 * ```ts
 * declare const outcome: SupportResistancePushOutcome;
 * if (outcome.kind === "committed") console.log(outcome.frame.index);
 * ```
 */
export type SupportResistancePushOutcome =
    | { readonly kind: "committed" | "duplicate"; readonly frame: SupportResistanceFrame }
    | {
          readonly kind:
              | "forming"
              | "invalid-input"
              | "out-of-order"
              | "correction-required"
              | "reset-required"
              | "history-limit";
      };
/** Bounded unconfirmed cluster with immutable seed ATR and retained independent anchors.
 * @since 1.16
 * @formula Data contract for causal formation, frozen bounds and historical selector identity.
 * @stable
 * @example
 * ```ts
 * declare const candidate: SupportResistanceCandidate;
 * const seedAtr = candidate.seedAtr;
 * ```
 */
export interface SupportResistanceCandidate {
    readonly serial: number;
    readonly side: "support" | "resistance";
    readonly seedAtr: number;
    readonly evidence: readonly SupportResistanceTouch[];
}
/** JSON-clean checkpoint; null encodes ATR warmup, never NaN.
 * @since 1.16
 * @formula Data contract for causal formation, frozen bounds and historical selector identity.
 * @stable
 * @example
 * ```ts
 * declare const state: SupportResistanceState;
 * const nextGeneration = state.generation + 1;
 * ```
 */
export interface SupportResistanceState {
    readonly index: number;
    readonly startTime: number | null;
    readonly generation: number;
    readonly candidateSerial: number;
    readonly atr: number | null;
    readonly seedSum: number;
    readonly bars: readonly SupportResistanceBar[];
    readonly candidates: readonly SupportResistanceCandidate[];
    readonly active: readonly SupportResistanceZone[];
    readonly events: readonly SupportResistanceTerminalEvent[];
}
/** Version-one engine envelope holding validated options, a preceding checkpoint and replay suffix.
 * @since 1.16
 * @formula Data contract for causal formation, frozen bounds and historical selector identity.
 * @stable
 * @example
 * ```ts
 * declare const snapshot: SupportResistanceSnapshot;
 * const wire = JSON.stringify(snapshot);
 * ```
 */
export interface SupportResistanceSnapshot {
    readonly version: 1;
    readonly options: NormalizedSupportResistanceOptions;
    /** State immediately BEFORE the retained replay suffix. */
    readonly checkpoint: SupportResistanceState;
    readonly suffix: readonly SupportResistanceBar[];
}
/** Correction either replays from the retained checkpoint or returns a named no-change/reset outcome.
 * @since 1.16
 * @formula Data contract for causal formation, frozen bounds and historical selector identity.
 * @stable
 * @example
 * ```ts
 * declare const outcome: SupportResistanceCorrectionOutcome;
 * if (outcome.kind === "corrected") console.log(outcome.frames.length);
 * ```
 */
export type SupportResistanceCorrectionOutcome =
    | {
          readonly kind: "corrected";
          readonly frames: readonly SupportResistanceFrame[];
          readonly frame: SupportResistanceFrame;
      }
    | { readonly kind: "duplicate" | "reset-required" | "invalid-input" | "forming" | "not-found" };
/** Context-free close-only engine; push, snapshot and correction share one causal transition.
 * @since 1.16
 * @formula Data contract for causal formation, frozen bounds and historical selector identity.
 * @stable
 * @example
 * ```ts
 * declare const engine: SupportResistanceEngine;
 * const current = engine.frame();
 * ```
 */
export interface SupportResistanceEngine {
    readonly options: NormalizedSupportResistanceOptions;
    push(bar: SupportResistanceBar): SupportResistancePushOutcome;
    frame(): SupportResistanceFrame;
    snapshot(): SupportResistanceSnapshot;
    correct(bar: SupportResistanceBar): SupportResistanceCorrectionOutcome;
}

/** A selector is historical data, not a snapshot of today's geometry.
 * `active` and `terminal` are 0/1 series; absent prices/generation are NaN.
 * @since 1.16
 * @formula Data contract for causal formation, frozen bounds and historical selector identity.
 * @stable
 * @example
 * ```ts
 * declare const selector: SupportResistanceSelector;
 * const lower = selector.lower;
 * const priorKnownLower = lower[1];
 * ```
 */
export interface SupportResistanceSelector {
    readonly lower: Series<number>;
    readonly upper: Series<number>;
    readonly generation: Series<number>;
    readonly active: Series<number>;
    readonly terminal: Series<number>;
}
/** Canonical historical channel fields for a selector slot.
 * @since 1.16
 * @formula Data contract for causal formation, frozen bounds and historical selector identity.
 * @stable
 * @example
 * ```ts
 * const fields = [...SUPPORT_RESISTANCE_SELECTOR_FIELDS];
 * ```
 */
export const SUPPORT_RESISTANCE_SELECTOR_FIELDS = Object.freeze([
    "lower",
    "upper",
    "generation",
    "active",
    "terminal",
] as const);
/** Sixteen statically addressable ranks; at most eight selector identities are nonempty at a close.
 * @since 1.16
 * @formula Data contract for causal formation, frozen bounds and historical selector identity.
 * @stable
 * @example
 * ```ts
 * const firstSupport = SUPPORT_RESISTANCE_SELECTOR_KEYS[0]; // support1
 * ```
 */
export const SUPPORT_RESISTANCE_SELECTOR_KEYS = Object.freeze([
    "support1",
    "support2",
    "support3",
    "support4",
    "support5",
    "support6",
    "support7",
    "support8",
    "resistance1",
    "resistance2",
    "resistance3",
    "resistance4",
    "resistance5",
    "resistance6",
    "resistance7",
    "resistance8",
] as const);
/** A statically named support or resistance selector rank.
 * @since 1.16
 * @formula Data contract for causal formation, frozen bounds and historical selector identity.
 * @stable
 * @example
 * ```ts
 * const key: SupportResistanceSelectorKey = "support1";
 * ```
 */
export type SupportResistanceSelectorKey = (typeof SUPPORT_RESISTANCE_SELECTOR_KEYS)[number];
/** Current confirmed geometry plus history-readable selector channels.
 * @since 1.16
 * @formula Data contract for causal formation, frozen bounds and historical selector identity.
 * @stable
 * @example
 * ```ts
 * declare const result: SupportResistanceResult;
 * const lower = result.support1.lower;
 * const prior = lower[1];
 * ```
 */
export type SupportResistanceResult = Readonly<
    Record<SupportResistanceSelectorKey, SupportResistanceSelector>
> & {
    /** Current confirmed geometry; at most eight, independent of terminal reservations. */
    readonly frame: SupportResistanceFrame;
};

// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { Series } from "../types.js";

/** Timestamp is epoch milliseconds, an integer in [0, Number.MAX_SAFE_INTEGER]. */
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
export type SupportResistanceClustering =
    | { readonly mode: "atr"; readonly toleranceAtr: number }
    | { readonly mode: "percent"; readonly tolerancePercent: number };
export type SupportResistanceOptions = Partial<SupportResistanceSettings> &
    (
        | { readonly mode?: "atr"; readonly toleranceAtr?: number }
        | { readonly mode: "percent"; readonly tolerancePercent?: number }
    );
export type NormalizedSupportResistanceOptions = SupportResistanceSettings &
    SupportResistanceClustering;

export interface SupportResistanceTouch {
    readonly index: number;
    readonly time: number;
    readonly price: number;
}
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
export interface SupportResistanceTerminalEvent {
    readonly kind: "break";
    readonly time: number;
    readonly index: number;
    readonly close: number;
    readonly zone: SupportResistanceZone;
}
export type SupportResistanceReadiness = "insufficient-history" | "zero-atr" | "ready";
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
export interface SupportResistanceCandidate {
    readonly serial: number;
    readonly side: "support" | "resistance";
    readonly seedAtr: number;
    readonly evidence: readonly SupportResistanceTouch[];
}
/** JSON-clean checkpoint; null encodes ATR warmup, never NaN. */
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
export interface SupportResistanceSnapshot {
    readonly version: 1;
    readonly options: NormalizedSupportResistanceOptions;
    /** State immediately BEFORE the retained replay suffix. */
    readonly checkpoint: SupportResistanceState;
    readonly suffix: readonly SupportResistanceBar[];
}
export type SupportResistanceCorrectionOutcome =
    | {
          readonly kind: "corrected";
          readonly frames: readonly SupportResistanceFrame[];
          readonly frame: SupportResistanceFrame;
      }
    | { readonly kind: "duplicate" | "reset-required" | "invalid-input" | "forming" | "not-found" };
export interface SupportResistanceEngine {
    readonly options: NormalizedSupportResistanceOptions;
    push(bar: SupportResistanceBar): SupportResistancePushOutcome;
    frame(): SupportResistanceFrame;
    snapshot(): SupportResistanceSnapshot;
    correct(bar: SupportResistanceBar): SupportResistanceCorrectionOutcome;
}

/** A selector is historical data, not a snapshot of today's geometry.
 * `active` and `terminal` are 0/1 series; absent prices/generation are NaN.
 */
export interface SupportResistanceSelector {
    readonly lower: Series<number>;
    readonly upper: Series<number>;
    readonly generation: Series<number>;
    readonly active: Series<number>;
    readonly terminal: Series<number>;
}
export const SUPPORT_RESISTANCE_SELECTOR_FIELDS = Object.freeze([
    "lower",
    "upper",
    "generation",
    "active",
    "terminal",
] as const);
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
export type SupportResistanceSelectorKey = (typeof SUPPORT_RESISTANCE_SELECTOR_KEYS)[number];
export type SupportResistanceResult = Readonly<
    Record<SupportResistanceSelectorKey, SupportResistanceSelector>
> & {
    /** Current confirmed geometry; at most eight, independent of terminal reservations. */
    readonly frame: SupportResistanceFrame;
};

// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

/** Frozen V1 rules, shared by adapters rather than chosen per consumer.
 * Replaces product aggregate-line ranks and Lab latest-ATR batch reclustering.
 * @since 1.16
 * @example
 * ```ts
 * const pivotRule = SUPPORT_RESISTANCE_DECISIONS.pivot;
 * ```
 */
export const SUPPORT_RESISTANCE_DECISIONS = Object.freeze({
    pivot: "strict left, non-strict right; high processed before low",
    assignment:
        "same side; nearest arithmetic evidence mean within tolerance; oldest serial wins ties",
    tolerance:
        "candidate seed ATR times toleranceAtr, or abs(candidate mean) times tolerancePercent / 100",
    center: "arithmetic mean of retained independent anchors (latest 64, expired anchors removed)",
    formationAtr: "ATR after the confirming closed bar, not the historical pivot anchor",
    bounds: "evidence min/max, symmetrically padded to minWidthAtr * confirmation ATR; lower clamped to positive evidence minimum / 2 and upper extended to preserve minimum width",
    activeTouches:
        "confirmed high or low anchors inside frozen bounds, spaced by anchor index; all pre-existing zones evaluated before any activation",
    side: "confirmation close above/below center; at center retain low/support or high/resistance provenance",
    strength:
        "independent touch count + min((last anchor index - first anchor index) / lookback, 1)",
    candidateExpiry:
        "drop evidence at or older than lookback bars by anchor index (current index - anchor index >= lookback); drop empty candidates",
    activeExpiry: "current index - last touch anchor index > lookback; break takes precedence",
    evidence: "latest 64 anchors; active first/last/count survive evidence eviction",
    capacity: "128 candidates; 32 active; 1..8 selected; selection never erases active state",
    candidateEviction: "oldest last anchor then oldest serial",
    activeEviction: "lowest strength then oldest last anchor then oldest generation",
    terminal: "all breaks on latest committed bar only (at most 32), including unselected zones",
    order: "pre-existing breaks, expiry, confirmed pivot touches, candidate acceptance, selection",
    overlap:
        "inclusive intersection with any active zone rejects activation and consumes candidate; no merge",
    selection:
        "distance from close to band, higher strength, lower bound, older generation; side ranks preserve this order",
    identity:
        "sr:<cold replay first epoch-ms>:<monotonic generation>; <=1e9 closed bars; restore preserves counters",
    correction:
        "checkpoint immediately before suffix; replay entire retained suffix; older time reset-required; cold replay is discontinuous",
} as const);

// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { BarStateView } from "@invinite-org/chartlang-core";

/**
 * Candle-event kind used to derive the per-step `barstate.*` snapshot.
 * `"forming"` is a `close` event with `forming: true`: the still-open bar,
 * committed like a close on a throwaway copy.
 *
 * @since 0.4
 * @stable
 * @example
 *     const kind: EventKind = "close";
 *     void kind;
 */
export type EventKind = "history" | "close" | "forming" | "tick";

/**
 * Inputs needed to build a `barstate.*` runtime view. `revises` says that an
 * earlier step of the same bar ran before this one; absent means it did not.
 *
 * @since 0.4
 * @stable
 * @example
 *     const inputs: BarStateInputs = {
 *         eventKind: "history",
 *         barIndex: 0,
 *         isLastBar: false,
 *     };
 *     void inputs;
 */
export type BarStateInputs = Readonly<{
    eventKind: EventKind;
    barIndex: number;
    isLastBar: boolean;
    revises?: boolean;
}>;

/**
 * Build a frozen `barstate.*` view for the current script step.
 *
 * @since 0.4
 * @stable
 * @example
 *     const view = makeBarStateView({
 *         eventKind: "tick",
 *         barIndex: 5,
 *         isLastBar: true,
 *     });
 *     void view.isrealtime;
 */
export function makeBarStateView(inputs: BarStateInputs): BarStateView {
    const { eventKind, barIndex, isLastBar, revises = false } = inputs;
    return Object.freeze({
        isfirst: barIndex === 0,
        islast: isLastBar,
        // Also on the step that closes a bar ticks had opened: `state.*` is back to
        // before the bar there, so what a script does once per new bar has to
        // happen again, or this bar would differ from a replayed one.
        isnew: eventKind !== "tick" || !revises,
        ishistory: eventKind === "history",
        isrealtime: eventKind === "tick" || eventKind === "forming",
        // Every step that commits. A forming close does, on its throwaway copy.
        isconfirmed: eventKind !== "tick",
    });
}

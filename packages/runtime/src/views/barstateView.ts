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
 * Inputs needed to build a `barstate.*` runtime view.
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
    const { eventKind, barIndex, isLastBar } = inputs;
    return Object.freeze({
        isfirst: barIndex === 0,
        islast: isLastBar,
        // Every step but a tick is the first step of its bar. That holds for
        // `"forming"` too: no tick came before it on the throwaway copy.
        isnew: eventKind !== "tick",
        ishistory: eventKind === "history",
        isrealtime: eventKind === "tick" || eventKind === "forming",
        // A forming close commits, so it counts as confirmed.
        isconfirmed: eventKind === "close" || eventKind === "forming",
    });
}

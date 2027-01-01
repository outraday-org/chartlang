// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

/**
 * Bar-state view, after Pine's `barstate.*`. A script runs once per closed bar
 * and, on a live chart, once per tick of the open bar; these fields say which
 * kind of step this is. The full table, and where Pine differs, is in
 * `docs/language/bar-state.md`.
 *
 * The exported module-scope value is only the default fallback. Runtime
 * implementations supply per-step snapshots through `ComputeContext`.
 *
 * @since 0.4
 * @stable
 * @example
 *     const view: BarStateView = barstate;
 *     void view;
 */
export type BarStateView = {
    /** True on every step of bar 0. */
    readonly isfirst: boolean;
    /** True on live bars, open or closed; false on loaded history. */
    readonly islast: boolean;
    /**
     * True on the first step of a bar, and again on the step that closes it after
     * ticks; false on the ticks in between. `state.*` is back to before the bar on
     * every step, so leave `isnew` out of what has to hold on each of them.
     */
    readonly isnew: boolean;
    /** True on loaded history. False on its last bar if the host says it is open. */
    readonly ishistory: boolean;
    /**
     * True if the bar is still forming: on ticks, on an open last history bar, and
     * in an alert's pre-close run. False on closed bars, loaded or live.
     */
    readonly isrealtime: boolean;
    /**
     * True if this step is the bar's final one: on loaded history and on closes;
     * false on ticks. An alert's pre-close run evaluates the forming bar as a
     * close, so it is true there together with `isrealtime`.
     */
    readonly isconfirmed: boolean;
};

/**
 * Module-scope `barstate` fallback. Outside a script step, every field is
 * `false`; the runtime supplies the active per-step snapshot on
 * `ComputeContext.barstate`.
 *
 * @since 0.4
 * @stable
 * @example
 *     import { barstate } from "@invinite-org/chartlang-core";
 *     void barstate;
 */
export const barstate: BarStateView = Object.freeze({
    isfirst: false,
    islast: false,
    isnew: false,
    ishistory: false,
    isrealtime: false,
    isconfirmed: false,
});

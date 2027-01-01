// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { Bar } from "@invinite-org/chartlang-core";

import type { CandleEvent } from "./types.js";

/** The still-open bar at the end of a list. Every other bar is closed. */
const openBars = new WeakMap<Bar[], Bar>();

function openBarOf(bars: Bar[]): Bar | null {
    const open = openBars.get(bars);
    // A caller may have emptied the list.
    return open !== undefined && bars[bars.length - 1] === open ? open : null;
}

function put(bars: Bar[], bar: Bar, kind: CandleEvent["kind"]): boolean {
    const open = openBarOf(bars);
    const last = bars[bars.length - 1];
    if (open !== null && bar.time < open.time) return false;
    // A history batch is taken as given.
    const isClosed = open === null && last !== undefined && bar.time <= last.time;
    if (isClosed && kind !== "history") return false;
    const again = open?.time === bar.time;
    if (again) bars.pop();
    // The first tick of a bar sets its open; the close brings its own.
    const next = again && kind === "tick" ? { ...bar, open: open.open } : bar;
    bars.push(next);
    if (kind === "tick") openBars.set(bars, next);
    else openBars.delete(bars);
    return true;
}

/**
 * Keep an adapter's own list of candles in step with the runtime. It follows the
 * runtime's rules for the main stream: the first `tick` of a bar adds it, later
 * ones revise it, its `close` confirms it, and an event for a closed bar is
 * ignored. A `history` batch that starts at or before the last closed bar is a
 * reload, which empties the list first; `lastBarForming` leaves its last bar open.
 * Events of secondary streams are not the chart's candles and change nothing.
 *
 * Pass the same array every time: whether its last bar is open is remembered with
 * it. Returns whether the list changed.
 *
 * @since 1.16
 * @stable
 * @example
 *     import { applyBarEvent } from "@invinite-org/chartlang-adapter-kit";
 *     import type { Bar } from "@invinite-org/chartlang-core";
 *     const bars: Bar[] = [];
 *     applyBarEvent(bars, { kind: "history", bars: [] }); // false
 */
export function applyBarEvent(bars: Bar[], event: CandleEvent): boolean {
    if (event.streamKey !== undefined) return false;
    if (event.kind !== "history") return put(bars, event.bar, event.kind);
    const first = event.bars[0];
    if (first === undefined) return false;
    const open = openBarOf(bars);
    const lastClosed = bars[bars.length - (open === null ? 1 : 2)];
    const isReload =
        lastClosed === undefined
            ? open !== null && first.time < open.time
            : first.time <= lastClosed.time;
    if (isReload) bars.length = 0;
    let changed = isReload;
    for (const [i, bar] of event.bars.entries()) {
        const isOpen = event.lastBarForming === true && i === event.bars.length - 1;
        changed = put(bars, bar, isOpen ? "tick" : "history") || changed;
    }
    return changed;
}

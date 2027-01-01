// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { Bar } from "@invinite-org/chartlang-core";

import type { CandleEvent } from "./types.js";

/**
 * Keep an adapter's own list of candles in step with the runtime: a bar with a
 * newer time is added, one with the time of the last bar replaces it, and a
 * `tick` or `close` for an older bar is ignored, as the runtime ignores it. A
 * `history` batch replaces the bars it overlaps. Secondary-stream events are not
 * the chart's candles and change nothing.
 *
 * Returns whether the list changed.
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
    if (event.kind === "history") {
        const first = event.bars[0];
        if (first === undefined) return false;
        while (isAtOrAfter(bars[bars.length - 1], first.time)) bars.pop();
        for (const bar of event.bars) bars.push(bar);
        return true;
    }
    const last = bars[bars.length - 1];
    if (last !== undefined && event.bar.time < last.time) return false;
    if (last?.time === event.bar.time) bars[bars.length - 1] = event.bar;
    else bars.push(event.bar);
    return true;
}

function isAtOrAfter(bar: Bar | undefined, time: number): boolean {
    return bar !== undefined && bar.time >= time;
}

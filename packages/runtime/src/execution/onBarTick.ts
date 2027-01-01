// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { Bar } from "@invinite-org/chartlang-core";

import type { RunnerState } from "../createScriptRunner.js";
import { type BarStep, applyBarToStream, placeBarEvent } from "../streamState.js";
import { finalizeFormingBar, reportStaleBarEvent, runMainStep } from "./mainStep.js";

const OPENS: BarStep = Object.freeze({ advance: true, commit: false });
const REVISES: BarStep = Object.freeze({ advance: false, commit: false });

/**
 * §6.7 tick path: an update of the bar that is still open. The first tick of a
 * bar appends it to the rings; later ticks replace the head, `time` and `open`
 * excepted. Nothing commits, and `state.barIndex` stays at the open bar's index.
 *
 * A tick of a newer bar first closes the open one with its last values. A tick
 * of a closed bar is ignored and reported as `stale-bar-event`.
 *
 * Returns whether the tick closed a bar, so the caller can persist.
 *
 * @since 0.1 — opens a bar of its own since 1.22.
 * @example
 *     // import { onBarTick } from "@invinite-org/chartlang-runtime";
 *     // await onBarTick(state, tickBar);
 */
export async function onBarTick(state: RunnerState, rawBar: Bar): Promise<boolean> {
    const stream = state.mainStream;
    const placement = placeBarEvent(stream, rawBar.time);
    if (placement === "stale") {
        reportStaleBarEvent(state, stream, null, rawBar.time);
        return false;
    }
    const step = placement === "revises" ? REVISES : OPENS;
    if (placement === "supersedes") {
        await finalizeFormingBar(state, rawBar, "tick", step);
        return true;
    }
    applyBarToStream(stream, rawBar, step);
    await runMainStep(state, "tick", step);
    return false;
}

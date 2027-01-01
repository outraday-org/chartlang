// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { Bar } from "@invinite-org/chartlang-core";

import type { RunnerState } from "../createScriptRunner.js";
import { placeBarEvent } from "../streamState.js";
import { reportStaleBarEvent, runMainStep, supersedeFormingBar } from "./mainStep.js";

/**
 * What a tick did: nothing (`ignored`), a step of the open bar (`open`), or that
 * after closing the bar before it (`closed`).
 *
 * @since 1.22
 * @example
 *     const outcome: TickOutcome = "open";
 *     void outcome;
 */
export type TickOutcome = "ignored" | "open" | "closed";

/**
 * §6.7 tick path: an update of the bar that is still open. The first tick of a
 * bar opens it. Every later one starts again from the state before the bar, so
 * the last tick alone decides what the bar looks like; only its `time` and `open`
 * are the first tick's. Nothing commits, and `state.barIndex` stays at the open
 * bar's index.
 *
 * A tick of a newer bar first closes the open one with its last values. A tick
 * of a closed bar is ignored and reported as `stale-bar-event`.
 *
 * Returns what happened, so that the caller can persist after a closed bar.
 *
 * @since 0.1 — opens a bar of its own since 1.22.
 * @example
 *     // import { onBarTick } from "@invinite-org/chartlang-runtime";
 *     // await onBarTick(state, tickBar);
 */
export async function onBarTick(state: RunnerState, rawBar: Bar): Promise<TickOutcome> {
    const stream = state.mainStream;
    const placement = placeBarEvent(stream, rawBar.time);
    if (placement === "stale") {
        reportStaleBarEvent(state, stream, null, rawBar.time);
        return "ignored";
    }
    if (placement === "supersedes" && stream.forming !== null) {
        await supersedeFormingBar(state, stream.forming.bar, rawBar, "tick", false);
        return "closed";
    }
    await runMainStep(state, rawBar, "tick", false);
    return "open";
}

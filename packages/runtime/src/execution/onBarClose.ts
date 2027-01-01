// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { Bar } from "@invinite-org/chartlang-core";

import type { RunnerState } from "../createScriptRunner.js";
import { placeBarEvent } from "../streamState.js";
import type { EventKind } from "../views/index.js";
import { reportStaleBarEvent, runMainStep, supersedeFormingBar } from "./mainStep.js";

/**
 * §6.7 main step: closes a bar. The close of an open bar starts from the state
 * before that bar, like a close without ticks, and takes the whole bar from the
 * event, `open` included. `barIndex` advances exactly once per closed bar. Errors thrown by `compute` propagate;
 * the host (Task 9) owns containment.
 *
 * A close of a newer bar first closes the open one with its last values. A
 * close of an already closed bar is ignored and reported as `stale-bar-event`;
 * a `history` bar is taken as given unless a newer bar is open.
 *
 * Returns whether the bar was committed.
 *
 * @since 0.1 — confirms an open bar since 1.22.
 * @example
 *     // import { onBarClose } from "@invinite-org/chartlang-runtime";
 *     // await onBarClose(state, rawBar);
 */
export async function onBarClose(
    state: RunnerState,
    rawBar: Bar,
    eventKind: EventKind = "close",
): Promise<boolean> {
    const stream = state.mainStream;
    const placement = placeBarEvent(stream, rawBar.time);
    if (placement === "stale" && (eventKind !== "history" || stream.forming !== null)) {
        reportStaleBarEvent(state, stream, null, rawBar.time);
        return false;
    }
    if (placement === "supersedes" && stream.forming !== null) {
        await supersedeFormingBar(state, stream.forming.bar, rawBar, eventKind, true);
    } else {
        await runMainStep(state, rawBar, eventKind, true);
    }
    return true;
}

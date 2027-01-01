// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { Bar } from "@invinite-org/chartlang-core";

import type { RunnerState } from "../createScriptRunner.js";
import { type BarStep, applyBarToStream, placeBarEvent } from "../streamState.js";
import type { EventKind } from "../views/index.js";
import { finalizeFormingBar, reportStaleBarEvent, runMainStep } from "./mainStep.js";

const CLOSES_NEW: BarStep = Object.freeze({ advance: true, commit: true });
const CONFIRMS: BarStep = Object.freeze({ advance: false, commit: true });

/**
 * §6.7 main step: closes a bar. Without a tick before it the bar is appended;
 * the close of the open bar replaces the head, `open` included. `barIndex`
 * advances exactly once per closed bar. Errors thrown by `compute` propagate;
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
    const step = placement === "revises" ? CONFIRMS : CLOSES_NEW;
    if (placement === "supersedes") {
        await finalizeFormingBar(state, rawBar, eventKind, step);
        return true;
    }
    applyBarToStream(stream, rawBar, step);
    await runMainStep(state, eventKind, step);
    return true;
}

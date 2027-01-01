// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { Bar } from "@invinite-org/chartlang-core";

import type { RunnerState } from "../createScriptRunner.js";
import { runDepStep, runSiblingStep } from "../dep/index.js";
import { pushDiagnostic } from "../emit/index.js";
import { advanceExternalSeriesFeeds } from "../inputs/externalSeriesFeeds.js";
import type { MutableRunnerEmissions } from "../runtimeContext.js";
import {
    type BarStep,
    type StreamState,
    applyBarToStream,
    lastClosedTime,
    updateFallbackViewport,
} from "../streamState.js";
import type { EventKind } from "../views/index.js";
import { clearRenderableEmissions, resetBarEmissions, runComputeBody } from "./runComputeStep.js";

/**
 * Run one step of the main stream over the bar its rings already hold:
 * external feeds, deps and siblings (none for single-script callers), then the
 * primary's `compute`. If a dep halted, the primary's renderable queues are
 * dropped (diagnostics stay). `barIndex` advances when the step commits, and
 * only then. Errors thrown by `compute` propagate; the host owns containment.
 *
 * @since 1.22
 * @example
 *     // await runMainStep(state, "tick", { advance: true, commit: false });
 */
export async function runMainStep(
    state: RunnerState,
    eventKind: EventKind,
    step: BarStep,
): Promise<void> {
    advanceExternalSeriesFeeds(
        state.runtimeContext.externalSeriesSlots,
        state.runtimeContext.externalSeriesFeeds,
        state.barIndex,
        !step.advance,
    );
    updateFallbackViewport(state.mainStream);

    state.depErroredThisBar = false;
    resetBarEmissions(state);
    state.depOutputStore?.beginBar();

    for (const dep of state.depRunners) {
        await runDepStep(dep, state, eventKind, step);
    }
    for (const sibling of state.siblingRunners) {
        await runSiblingStep(sibling, state, eventKind, step);
    }

    await runComputeBody({ state, eventKind, ...step });

    if (state.depErroredThisBar) {
        clearRenderableEmissions(state);
    }
    if (step.commit) state.barIndex += 1;
}

/**
 * Close the open bar with the values of its last tick, because a newer bar has
 * arrived and its own close never did, then step onto the newer bar. Every step
 * clears the queues when it starts, so the first step's emissions are put back
 * in front: both steps end up in the same drain.
 *
 * @since 1.22
 * @example
 *     // await finalizeFormingBar(state, newerBar, "tick", step);
 */
export async function finalizeFormingBar(
    state: RunnerState,
    newerBar: Bar,
    eventKind: EventKind,
    step: BarStep,
): Promise<void> {
    state.mainStream.forming = null;
    await runMainStep(state, "close", { advance: false, commit: true });
    const closed: MutableRunnerEmissions = { ...state.emissions };

    applyBarToStream(state.mainStream, newerBar, step);
    await runMainStep(state, eventKind, step);
    const now = state.emissions;
    now.plots = [...closed.plots, ...now.plots];
    now.drawings = [...closed.drawings, ...now.drawings];
    now.alerts = [...closed.alerts, ...now.alerts];
    now.alertConditions = [...(closed.alertConditions ?? []), ...(now.alertConditions ?? [])];
    now.orders = [...closed.orders, ...now.orders];
    now.logs = [...closed.logs, ...now.logs];
    now.diagnostics = [...closed.diagnostics, ...now.diagnostics];
    now.fromBar = closed.fromBar;
}

/**
 * Report an event whose bar is already closed, or older than the open one.
 * Once per stream and bar time.
 *
 * @since 1.22
 * @example
 *     // reportStaleBarEvent(state, stream, null, bar.time);
 */
export function reportStaleBarEvent(
    state: RunnerState,
    stream: StreamState,
    streamKey: string | null,
    time: number,
): void {
    const key = `stale-bar-event|${streamKey ?? ""}|${time}`;
    if (state.runtimeContext.diagnosedRequestKeys.has(key)) return;
    state.runtimeContext.diagnosedRequestKeys.add(key);
    const where = streamKey === null ? "the main stream" : `secondary stream "${streamKey}"`;
    const reason =
        stream.forming !== null && !(time <= stream.forming.closedTime)
            ? `the forming bar is ${stream.forming.time}`
            : `the last closed bar is ${lastClosedTime(stream)}`;
    pushDiagnostic(state.emissions, {
        kind: "diagnostic",
        severity: "warning",
        code: "stale-bar-event",
        message: `Bar event at ${time} on ${where} was ignored: ${reason}`,
        slotId: null,
        bar: state.barIndex,
    });
}

// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { DrawingEmission, PlotEmission, PlotStyle } from "@invinite-org/chartlang-adapter-kit";

import type { DrawingSlot, RuntimeContext } from "../runtimeContext.js";

/**
 * What the earlier steps of the open bar put on the wire, and what its drawing
 * slots were before it. The adapter keeps what it is not told to change, so a
 * later step that no longer draws something has to take it back.
 *
 * @since 1.22
 * @example
 *     const output: OpenBarOutput = {
 *         plots: [],
 *         drawings: [],
 *         slotsBefore: new Map(),
 *     };
 *     void output;
 */
export type OpenBarOutput = {
    plots: ReadonlyArray<PlotEmission>;
    drawings: ReadonlyArray<DrawingEmission>;
    /** Pre-bar slot per drawing touched on this bar; `undefined` for a new one. */
    readonly slotsBefore: Map<string, DrawingSlot | undefined>;
};

/**
 * Write a drawing slot. The only place that may: on an open bar it first notes
 * what was there.
 *
 * @since 1.22
 * @example
 *     // setDrawingSlot(ctx, { ...slot, removed: true });
 */
export function setDrawingSlot(ctx: RuntimeContext, slot: DrawingSlot): void {
    const before = ctx.openBar?.slotsBefore;
    if (before !== undefined && !before.has(slot.handleId)) {
        before.set(slot.handleId, ctx.drawingSlots.get(slot.handleId));
    }
    ctx.drawingSlots.set(slot.handleId, slot);
}

/**
 * Prepare a step: a later step of the open bar gets the drawing slots back as
 * they were before the bar, the first step of an open bar starts a new record.
 *
 * @since 1.22
 * @example
 *     // beginOpenBarStep(ctx, { revises: true, commit: false });
 */
export function beginOpenBarStep(
    ctx: RuntimeContext,
    step: Readonly<{ revises: boolean; commit: boolean }>,
): void {
    if (!step.revises) {
        ctx.openBar = step.commit ? null : { plots: [], drawings: [], slotsBefore: new Map() };
        return;
    }
    if (ctx.openBar === null) return;
    for (const [handleId, before] of ctx.openBar.slotsBefore) {
        if (before === undefined) ctx.drawingSlots.delete(handleId);
        else ctx.drawingSlots.set(handleId, before);
    }
}

function emptyStyle(style: PlotStyle): PlotStyle {
    switch (style.kind) {
        case "candle":
        case "ohlc-bar":
            return { ...style, open: null, high: null, low: null, close: null };
        case "horizontal-histogram":
            return { ...style, buckets: [] };
        default:
            return style;
    }
}

/** Entries of `before` without a counterpart in `now`. Mostly both list the same. */
function missing<T>(
    before: ReadonlyArray<T>,
    now: ReadonlyArray<T>,
    idOf: (entry: T) => string,
): ReadonlyArray<T> {
    const same = before.every((entry, i) => i < now.length && idOf(entry) === idOf(now[i]));
    if (same) return [];
    const ids = new Set(now.map(idOf));
    return before.filter((entry) => !ids.has(idOf(entry)));
}

function takeBackDrawing(ctx: RuntimeContext, last: DrawingEmission): void {
    const before = ctx.openBar?.slotsBefore.get(last.handleId);
    const { z: _z, ...rest } = last;
    if (before !== undefined && !before.removed) {
        ctx.emissions.drawings.push({
            ...rest,
            op: "update",
            state: before.state,
            ...(before.z === 0 ? {} : { z: before.z }),
        });
    } else if (last.op !== "remove") {
        ctx.emissions.drawings.push({ ...last, op: "remove" });
    }
}

/**
 * Finish a step, once its queues are final: take back what an earlier step of
 * this bar showed and this one does not (a plot becomes an empty point, a drawing
 * goes back to its state before the bar), then remember this step's output.
 *
 * @since 1.22
 * @example
 *     // settleOpenBarStep(ctx, false);
 */
export function settleOpenBarStep(ctx: RuntimeContext, commit: boolean): void {
    const { openBar, emissions } = ctx;
    if (openBar === null) return;
    const { plots, drawings } = emissions;
    const lostPlots = missing(openBar.plots, plots, (plot) => plot.slotId);
    const lostDrawings = missing(openBar.drawings, drawings, (drawing) => drawing.handleId);
    openBar.plots = lostPlots.length === 0 ? plots : plots.slice();
    openBar.drawings = lostDrawings.length === 0 ? drawings : drawings.slice();
    for (const last of lostPlots) {
        const style = emptyStyle(last.style);
        plots.push({ ...last, style, value: null, colorValue: null });
    }
    for (const last of lostDrawings) takeBackDrawing(ctx, last);
    if (commit) ctx.openBar = null;
}

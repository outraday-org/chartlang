// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { PlotEmission } from "./types.js";

/**
 * Whether `plot` only says that its slot shows nothing on this bar any more: an
 * earlier tick of the open bar had plotted it, the latest one did not.
 *
 * @since 1.16
 * @stable
 * @example
 *     import { isTakenBack } from "@invinite-org/chartlang-adapter-kit";
 *     declare const plot: Parameters<typeof isTakenBack>[0];
 *     if (isTakenBack(plot)) {
 *         // forget what was stored for (plot.slotId, plot.bar)
 *     }
 */
export function isTakenBack(plot: PlotEmission): boolean {
    return plot.value === null && plot.colorValue === null;
}

/**
 * Store a slot's point for its bar: a second point of the newest bar replaces the
 * first. `takenBack` (see {@link isTakenBack}) removes that point instead, as if
 * the bar had never plotted. Without one to remove the point is a plain gap.
 *
 * Returns whether `points` holds any.
 *
 * @since 1.16
 * @stable
 * @example
 *     import { putBarPoint } from "@invinite-org/chartlang-adapter-kit";
 *     const points = [{ bar: 0, value: 1 }];
 *     putBarPoint(points, { bar: 1, value: 2 }, false);
 *     putBarPoint(points, { bar: 1, value: 3 }, false); // values 1, 3
 *     putBarPoint(points, { bar: 1, value: 3 }, true); // value 1
 */
export function putBarPoint<T extends Readonly<{ bar: number }>>(
    points: T[],
    point: T,
    takenBack: boolean,
): boolean {
    const again = points[points.length - 1]?.bar === point.bar;
    if (again) points.pop();
    if (!again || !takenBack) points.push(point);
    return points.length > 0;
}

/**
 * One value per slot, for what spans the chart (a horizontal line), with the
 * value an older bar had left.
 *
 * @since 1.16
 * @stable
 * @example
 *     import type { LatestOfBar } from "@invinite-org/chartlang-adapter-kit";
 *     const line: LatestOfBar<{ price: number }> = { bar: 3, now: { price: 7 } };
 *     void line;
 */
export type LatestOfBar<T> = Readonly<{
    bar: number;
    now: T;
    before?: Readonly<{ bar: number; now: T }>;
}>;

/**
 * Store a slot's latest value. `null` takes the bar's value back: the one of the
 * older bar shows again, or none.
 *
 * @since 1.16
 * @stable
 * @example
 *     import { type LatestOfBar, putLatest } from "@invinite-org/chartlang-adapter-kit";
 *     const lines = new Map<string, LatestOfBar<number>>();
 *     putLatest(lines, "slot", 0, 50);
 *     putLatest(lines, "slot", 1, 60);
 *     putLatest(lines, "slot", 1, null);
 *     lines.get("slot")?.now; // 50
 */
export function putLatest<T>(
    store: Map<string, LatestOfBar<T>>,
    key: string,
    bar: number,
    value: T | null,
): void {
    const last = store.get(key);
    const before =
        last === undefined || last.bar === bar ? last?.before : { bar: last.bar, now: last.now };
    if (value !== null) {
        store.set(key, { bar, now: value, ...(before === undefined ? {} : { before }) });
    } else if (last?.bar === bar) {
        if (before === undefined) store.delete(key);
        else store.set(key, before);
    }
}

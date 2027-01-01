// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { FixedRangeVolumeProfileResult } from "@invinite-org/chartlang-core";

import { makeSeriesView } from "../../seriesView.js";
import type { VolumeProfileCore, VolumeProfileSnapshot } from "../lib/volume-profile/index.js";

/**
 * `kind` of the slot and of its snapshot entry.
 *
 * @formula n/a: bookkeeping of the primitive
 * @since 1.22
 * @internal
 * @stable
 * @example
 *     void FIXED_RANGE_SLOT_KIND;
 */
export const FIXED_RANGE_SLOT_KIND = "ta.fixedRangeVolumeProfile";

/**
 * The profile of a range that has ended, and what it was made for.
 *
 * @formula n/a: bookkeeping of the primitive
 * @since 1.22
 * @internal
 * @stable
 * @example
 *     declare const finished: FinishedProfile;
 *     void finished.profile.poc;
 */
export type FinishedProfile = Readonly<{
    from: number;
    to: number;
    rowSize: number;
    valueAreaPct: number;
    profile: VolumeProfileSnapshot;
}>;

/**
 * State of one `ta.fixedRangeVolumeProfile` call. `restored` is set until the
 * first call after a snapshot has compared its options with `finished`.
 *
 * @formula n/a: bookkeeping of the primitive
 * @since 1.22
 * @internal
 * @stable
 * @example
 *     declare const slot: FixedRangeVolumeProfileSlot;
 *     void slot.finished;
 */
export type FixedRangeVolumeProfileSlot = VolumeProfileCore & {
    readonly kind: typeof FIXED_RANGE_SLOT_KIND;
    finished: FinishedProfile | null;
    restored: boolean;
    readonly result: FixedRangeVolumeProfileResult;
    readonly shiftedResults: Map<number, FixedRangeVolumeProfileResult>;
};

type MutableFixedRangeVolumeProfileSlot = Omit<FixedRangeVolumeProfileSlot, "result"> & {
    result: FixedRangeVolumeProfileResult;
};

/**
 * A slot over `core`, with no finished profile yet.
 *
 * @formula n/a: bookkeeping of the primitive
 * @since 1.22
 * @internal
 * @stable
 * @example
 *     const fn: typeof createFixedRangeSlot = createFixedRangeSlot;
 *     void fn;
 */
export function createFixedRangeSlot(core: VolumeProfileCore): FixedRangeVolumeProfileSlot {
    const slot: MutableFixedRangeVolumeProfileSlot = {
        ...core,
        kind: FIXED_RANGE_SLOT_KIND,
        finished: null,
        restored: false,
        result: Object.freeze({
            get buckets() {
                return slot.buckets;
            },
            poc: makeSeriesView<number>(core.pocBuffer),
            valHigh: makeSeriesView<number>(core.valHighBuffer),
            valLow: makeSeriesView<number>(core.valLowBuffer),
        }),
        shiftedResults: new Map(),
    };
    return slot;
}

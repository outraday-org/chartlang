// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { JsonValue } from "@invinite-org/chartlang-core";

import {
    finiteOrNull,
    isBufferSnapshot,
    isRecord,
    restoreBuffer,
    restoreNumber,
    serialiseBuffer,
} from "../../bufferSnapshot.js";
import type { Float64RingBuffer } from "../../ringBuffer.js";
import {
    FIXED_RANGE_SLOT_KIND,
    type FinishedProfile,
    type FixedRangeVolumeProfileSlot,
    createFixedRangeSlot,
} from "./slot.js";
import {
    type HistogramBucket,
    VOLUME_PROFILE_MAX_BUCKETS,
    type VolumeProfileSnapshot,
} from "../lib/volume-profile/index.js";

/**
 * Narrow an untyped TA slot to the one of `ta.fixedRangeVolumeProfile`.
 *
 * @formula n/a: bookkeeping of the primitive
 * @since 1.22
 * @internal
 * @stable
 * @example
 *     isFixedRangeSlot({ kind: "ta.sma" }); // false
 */
export function isFixedRangeSlot(slot: unknown): slot is FixedRangeVolumeProfileSlot {
    return isRecord(slot) && slot.kind === FIXED_RANGE_SLOT_KIND;
}

/**
 * What of the slot a snapshot carries: the finished profile, whose bars may
 * have left the ring long ago, and the value rings. The tally is rebuilt from
 * the bars.
 *
 * @formula n/a: bookkeeping of the primitive
 * @since 1.22
 * @internal
 * @stable
 * @example
 *     const fn: typeof serialiseFixedRangeSlot = serialiseFixedRangeSlot;
 *     void fn;
 */
export function serialiseFixedRangeSlot(slot: FixedRangeVolumeProfileSlot): JsonValue {
    return {
        kind: FIXED_RANGE_SLOT_KIND,
        pocBuffer: serialiseBuffer(slot.pocBuffer),
        valHighBuffer: serialiseBuffer(slot.valHighBuffer),
        valLowBuffer: serialiseBuffer(slot.valLowBuffer),
        finished: slot.finished === null ? null : serialiseFinished(slot.finished),
    };
}

function serialiseFinished({
    profile,
    from,
    to,
    rowSize,
    valueAreaPct,
}: FinishedProfile): JsonValue {
    const entry = {
        from,
        to,
        rowSize,
        valueAreaPct,
        profile: {
            buckets: profile.buckets.map((bucket) => ({ ...bucket })),
            poc: finiteOrNull(profile.poc),
            valHigh: finiteOrNull(profile.valHigh),
            valLow: finiteOrNull(profile.valLow),
        },
    };
    // One number that is not finite (a range from -Infinity, a row size of a
    // cold indicator) would make the WHOLE snapshot invalid.
    return readFinished(entry) === undefined ? null : entry;
}

/**
 * The slot a snapshot describes, or `null` when its entry is damaged: the
 * primitive then starts anew.
 *
 * @formula n/a: bookkeeping of the primitive
 * @since 1.22
 * @internal
 * @stable
 * @example
 *     restoreFixedRangeSlot({ kind: "ta.fixedRangeVolumeProfile" }); // null
 */
export function restoreFixedRangeSlot(
    snapshot: Readonly<Record<string, unknown>>,
): FixedRangeVolumeProfileSlot | null {
    const pocBuffer = restoreRing(snapshot.pocBuffer);
    const valHighBuffer = restoreRing(snapshot.valHighBuffer);
    const valLowBuffer = restoreRing(snapshot.valLowBuffer);
    const finished = snapshot.finished === null ? null : readFinished(snapshot.finished);
    if (
        pocBuffer === null ||
        valHighBuffer === null ||
        valLowBuffer === null ||
        finished === undefined
    ) {
        return null;
    }
    const slot = createFixedRangeSlot({
        buckets: [],
        tally: null,
        pocBuffer,
        valHighBuffer,
        valLowBuffer,
    });
    slot.finished = finished;
    slot.restored = true;
    return slot;
}

function restoreRing(value: unknown): Float64RingBuffer | null {
    return isBufferSnapshot(value) ? restoreBuffer(value, value.values.length) : null;
}

const isNumber = (value: unknown): value is number => Number.isFinite(value);

/** `undefined`: not a finished profile. */
function readFinished(value: unknown): FinishedProfile | undefined {
    if (!isRecord(value)) return undefined;
    const { from, to, rowSize, valueAreaPct } = value;
    const profile = readProfile(value.profile);
    if (
        !isNumber(from) ||
        !isNumber(to) ||
        !isNumber(rowSize) ||
        !isNumber(valueAreaPct) ||
        profile === undefined
    ) {
        return undefined;
    }
    return { from, to, rowSize, valueAreaPct, profile };
}

function readProfile(value: unknown): VolumeProfileSnapshot | undefined {
    if (!isRecord(value)) return undefined;
    const poc = restoreNumber(value.poc);
    const valHigh = restoreNumber(value.valHigh);
    const valLow = restoreNumber(value.valLow);
    const { buckets } = value;
    if (poc === null || valHigh === null || valLow === null || !isBuckets(buckets)) {
        return undefined;
    }
    return { buckets, poc, valHigh, valLow };
}

function isBuckets(value: unknown): value is ReadonlyArray<HistogramBucket> {
    return (
        Array.isArray(value) &&
        value.length <= VOLUME_PROFILE_MAX_BUCKETS &&
        value.every(
            (bucket: unknown) =>
                isRecord(bucket) &&
                isNumber(bucket.price) &&
                isNumber(bucket.volume) &&
                (bucket.color === undefined || typeof bucket.color === "string"),
        )
    );
}

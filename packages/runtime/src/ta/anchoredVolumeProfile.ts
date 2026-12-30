// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// Ported from ../invinite/src/components/trading-chart/indicators/anchored-volume-profile.ts
//   @ 3234c8c0c3f9880d9d1e3a3ee63ebd55ddd535f4.
// Translated, not transcribed — Series<T> shape, input.time anchor, opts.offset, JSDoc.
// See packages/runtime/src/ta/CLAUDE.md for the port convention.

import type {
    AnchoredVolumeProfileOpts,
    AnchoredVolumeProfileResult,
} from "@invinite-org/chartlang-core";

import { ACTIVE_RUNTIME_CONTEXT, type RuntimeContext } from "../runtimeContext.js";
import { makeSeriesView, makeShiftedSeriesView } from "../seriesView.js";
import {
    type VolumeProfileCore,
    commitVolumeProfileSnapshot,
    createVolumeProfileCore,
    emitVolumeProfileHistogram,
    emptyVolumeProfileSnapshot,
    resolveProfileWindow,
    volumeProfileConfigFromOpts,
} from "./lib/volume-profile/index.js";

type AnchoredVolumeProfileSlot = VolumeProfileCore & {
    readonly result: AnchoredVolumeProfileResult;
    readonly shiftedResults: Map<number, AnchoredVolumeProfileResult>;
};

type MutableAnchoredVolumeProfileSlot = Omit<AnchoredVolumeProfileSlot, "result"> & {
    result: AnchoredVolumeProfileResult;
};

function getCtx(): RuntimeContext {
    const ctx = ACTIVE_RUNTIME_CONTEXT.current;
    if (ctx === null) {
        throw new Error("ta.anchoredVolumeProfile called outside an active script step");
    }
    return ctx;
}

function initSlot(capacity: number): AnchoredVolumeProfileSlot {
    const core = createVolumeProfileCore(capacity);
    const slot: MutableAnchoredVolumeProfileSlot = {
        ...core,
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

function resultForOffset(
    slot: AnchoredVolumeProfileSlot,
    offset: number,
): AnchoredVolumeProfileResult {
    if (offset === 0) return slot.result;
    let cached = slot.shiftedResults.get(offset);
    if (cached === undefined) {
        cached = Object.freeze({
            get buckets() {
                return slot.buckets;
            },
            poc: makeShiftedSeriesView<number>(slot.pocBuffer, offset),
            valHigh: makeShiftedSeriesView<number>(slot.valHighBuffer, offset),
            valLow: makeShiftedSeriesView<number>(slot.valLowBuffer, offset),
        });
        slot.shiftedResults.set(offset, cached);
    }
    return cached;
}

/**
 * Anchored Volume Profile — reads a user-picked time anchor and
 * bucketizes volume from that anchor forward.
 *
 * @formula  Port of invinite anchored-volume-profile: find the first
 *           candle with `time >= anchor`, bucket anchor→right-edge
 *           volume by price, then derive POC / value-area high /
 *           value-area low through the shared volume-profile pipeline.
 * @anchors  `opts.anchor: Time` — supplied by `input.time(..., { pickFromChart: true })`.
 * @warmup   NaN through the bar at `anchor`; first bar after `anchor`
 *           can emit once the anchor→current window has positive volume.
 *           Covers the whole window, up to the latest 1,500 bars (more
 *           when the script reads further back).
 * @since 0.5
 * @stable
 * @example
 *     // import { input, plot, ta } from "@invinite-org/chartlang-core";
 *     // const anchor = input.time(0, { pickFromChart: true });
 *     // const vp = ta.anchoredVolumeProfile({ anchor: anchor.value, rowSize: 24 });
 *     // plot(vp.poc, { style: { kind: "horizontal-histogram", buckets: vp.buckets } });
 */
export function anchoredVolumeProfile(
    slotId: string,
    opts: AnchoredVolumeProfileOpts,
): AnchoredVolumeProfileResult {
    const ctx = getCtx();
    let slot = ctx.stream.taSlots.get(slotId) as AnchoredVolumeProfileSlot | undefined;
    if (slot === undefined) {
        slot = initSlot(ctx.stream.ohlcv.close.capacity);
        ctx.stream.taSlots.set(slotId, slot);
    }

    const { anchor } = opts;
    const { ohlcv, bar } = ctx.stream;
    const snapshot =
        bar.time <= anchor
            ? emptyVolumeProfileSnapshot()
            : resolveProfileWindow({
                  core: slot,
                  ohlcv,
                  isTick: ctx.isTick,
                  from: anchor,
                  before: (time) => time < anchor,
                  bucketColor: opts.bucketColor,
                  config: volumeProfileConfigFromOpts(opts),
              });
    commitVolumeProfileSnapshot(slot, ctx.isTick, snapshot);
    emitVolumeProfileHistogram(
        ctx,
        slotId,
        "Anchored Volume Profile",
        snapshot.poc,
        snapshot.buckets,
    );
    return resultForOffset(slot, opts.offset ?? 0);
}

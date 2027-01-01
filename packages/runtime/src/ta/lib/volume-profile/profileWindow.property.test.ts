// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { Bar } from "@invinite-org/chartlang-core";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { appendBarToStream, createStreamState, replaceTickHead } from "../../../streamState.js";
import {
    collectProfileBars,
    createVolumeProfileCore,
    resolveProfileWindow,
    resolveVolumeProfileSnapshot,
    volumeProfileConfigFromOpts,
} from "./index.js";

const price = fc.oneof(
    { weight: 12, arbitrary: fc.integer({ min: 95, max: 105 }) },
    { weight: 1, arbitrary: fc.integer({ min: 60, max: 140 }) },
    { weight: 1, arbitrary: fc.constant(Number.NaN) },
);

const step = fc.record({
    open: price,
    close: price,
    high: price,
    low: price,
    volume: fc.oneof(fc.integer({ min: 0, max: 9 }), fc.constant(Number.NaN)),
    /** Revise the head instead of closing a bar. */
    tick: fc.boolean(),
    /** Leave the primitive out on this step. */
    skip: fc.integer({ min: 0, max: 9 }).map((n) => n === 0),
    /** Move the window start to this bar. */
    restart: fc.integer({ min: 0, max: 19 }).map((n) => n === 0),
    rowSize: fc.constantFrom(12, 12, 12, 12, 12, 12, 7, 5_000, Number.NaN),
});

describe("resolveProfileWindow", () => {
    it("equals a profile computed from scratch on every step", () => {
        fc.assert(
            fc.property(
                fc.array(step, { minLength: 1, maxLength: 80 }),
                fc.integer({ min: 1, max: 60 }),
                fc.constantFrom(undefined, "#90caf9"),
                (steps, capacity, bucketColor) => {
                    const stream = createStreamState({ interval: "1m", capacity, symbol: "T" });
                    const core = createVolumeProfileCore(capacity);
                    let index = 0;
                    let from = 0;
                    for (const { tick, skip, restart, rowSize, ...values } of steps) {
                        const isTick = tick && index > 0;
                        if (!isTick) index += 1;
                        const bar: Bar = {
                            ...values,
                            time: index * 60_000,
                            symbol: "T",
                            interval: "1m",
                        };
                        if (isTick) replaceTickHead(stream, bar);
                        else appendBarToStream(stream, bar);
                        if (restart) from = bar.time;
                        if (skip) continue;

                        const config = volumeProfileConfigFromOpts({ rowSize });
                        const before = (time: number): boolean => time < from;
                        const { ohlcv } = stream;
                        const actual = resolveProfileWindow({
                            core,
                            ohlcv,
                            isTick,
                            from,
                            before,
                            config,
                            bucketColor,
                        });
                        const bars = collectProfileBars(ohlcv, before, bar.time);
                        expect(actual).toEqual(
                            resolveVolumeProfileSnapshot({ bars, config, bucketColor }),
                        );
                    }
                },
            ),
            { numRuns: 400 },
        );
    });

    it("adds one bar per close while the price range holds", () => {
        const stream = createStreamState({ interval: "1m", capacity: 500, symbol: "T" });
        const core = createVolumeProfileCore(500);
        let rebuilds = 0;
        let last: unknown = null;
        for (let i = 0; i < 400; i += 1) {
            const close = 100 + Math.sin(i);
            appendBarToStream(stream, {
                open: close,
                close,
                high: i === 0 ? 110 : close + 0.5,
                low: i === 0 ? 90 : close - 0.5,
                volume: 1,
                time: i * 60_000,
                symbol: "T",
                interval: "1m",
            });
            const snapshot = resolveProfileWindow({
                core,
                ohlcv: stream.ohlcv,
                isTick: false,
                commits: true,
                from: 0,
                before: (time) => time < 0,
                config: volumeProfileConfigFromOpts({}),
                bucketColor: undefined,
            });
            if (core.tally !== last) rebuilds += 1;
            last = core.tally;
            const total = snapshot.buckets.reduce((sum, bucket) => sum + bucket.volume, 0);
            expect(total).toBeCloseTo(i + 1, 6);
        }
        expect(rebuilds).toBe(1);
    });

    it("does not walk the window again for a symbol without volume", () => {
        const stream = createStreamState({ interval: "1m", capacity: 50, symbol: "T" });
        const core = createVolumeProfileCore(50);
        const tallies = new Set<unknown>();
        for (let i = 0; i < 40; i += 1) {
            appendBarToStream(stream, {
                open: 100,
                close: 100,
                high: 101,
                low: 99,
                volume: 0,
                time: i * 60_000,
                symbol: "T",
                interval: "1m",
            });
            const snapshot = resolveProfileWindow({
                core,
                ohlcv: stream.ohlcv,
                isTick: false,
                commits: true,
                from: 0,
                before: (time) => time < 0,
                config: volumeProfileConfigFromOpts({}),
                bucketColor: undefined,
            });
            tallies.add(core.tally);
            expect(snapshot.buckets).toEqual([]);
            expect(snapshot.poc).toBeNaN();
        }
        expect(tallies.size).toBe(1);
    });
});

// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { describe, expect, it } from "vitest";

import { HOUR, compiled, walk } from "./__fixtures__/scripts.js";
import { createAlertRunner } from "./runner.js";
import type { AlertBar, AlertRunner, AlertRunnerEvent } from "./types.js";

/**
 * `barstate.isconfirmed` is true on loaded bars, so a script that alerts on
 * every confirmed bar also calls `alert()` all through a warm-up. None of those
 * may leave the runner: each was due long ago.
 */
const script = (
    extra: string,
): string => `import { defineIndicator } from "@invinite-org/chartlang-core";

export default defineIndicator({
    name: "Confirmed",
    apiVersion: 1,
    overlay: true,
    compute({ bar, ta, alert, barstate }) {
        ${extra}
        if (barstate.isconfirmed) alert("confirmed");
    },
});
`;

const LOADED = 40;
const BARS = walk(LOADED + 4);
const closing = (index: number): AlertBar & { closeTime: number } => ({
    ...(BARS[index] as AlertBar),
    closeTime: (BARS[index] as AlertBar).time + HOUR,
});

const timesOf = (events: ReadonlyArray<AlertRunnerEvent>): ReadonlyArray<number> =>
    events.map((event) => event.time);

const OPTS = { interval: "1h", symInfo: { ticker: "X" } } as const;

describe("a script that alerts on every confirmed bar", () => {
    for (const [fidelity, extra] of [
        ["exact", "void ta.sma(bar.close, 3);"],
        ["lossy", "void ta.atr(3);"],
    ] as const) {
        for (const warmUpChunkBars of [1, 16]) {
            it(`fires for the evaluated bar alone (${fidelity}, chunks of ${warmUpChunkBars})`, async () => {
                const runner = await createAlertRunner({
                    ...OPTS,
                    compiled: await compiled(script(extra), `${fidelity}.chart.ts`),
                    frequency: "every_time",
                    warmUpChunkBars,
                });
                try {
                    expect(runner.snapshotFidelity).toBe(fidelity);
                    // `warmUp` has no way to hand an event out.
                    expect(await runner.warmUp(BARS.slice(0, LOADED))).toBeUndefined();

                    // The pre-close copy of a lossy script replays every loaded bar.
                    const early = await runner.onPreClose(closing(LOADED), 60_000);
                    expect(timesOf(early.events)).toEqual([closing(LOADED).time]);
                    expect(early.emissionCount).toBe(1);

                    for (const index of [LOADED, LOADED + 1]) {
                        expect(timesOf(await runner.onBarClose(closing(index)))).toEqual([
                            closing(index).time,
                        ]);
                    }
                } finally {
                    runner.dispose();
                }
            }, 60_000);
        }
    }

    it("fires nothing for the bars of a restored snapshot", async () => {
        const opts = {
            ...OPTS,
            compiled: await compiled(script("void ta.sma(bar.close, 3);"), "exact.chart.ts"),
            frequency: "every_time",
        } as const;
        const first = await createAlertRunner(opts);
        await first.warmUp(BARS.slice(0, LOADED));
        const resumed = await createAlertRunner({
            ...opts,
            snapshot: JSON.parse(JSON.stringify(await first.exportSnapshot())),
        });
        first.dispose();
        try {
            expect(resumed.snapshotStatus).toBe("restored");
            expect(await resumed.onBarClose(closing(LOADED - 1))).toEqual([]);
            expect(timesOf(await resumed.onBarClose(closing(LOADED)))).toEqual([
                closing(LOADED).time,
            ]);
        } finally {
            resumed.dispose();
        }
    }, 60_000);

    it("has not used up a once-only alert during the warm-up", async () => {
        const runner: AlertRunner = await createAlertRunner({
            ...OPTS,
            compiled: await compiled(script("void ta.sma(bar.close, 3);"), "exact.chart.ts"),
            frequency: "once",
        });
        try {
            await runner.warmUp(BARS.slice(0, LOADED));
            expect(runner.exhausted).toBe(false);
            expect(timesOf(await runner.onBarClose(closing(LOADED)))).toEqual([
                closing(LOADED).time,
            ]);
            expect(runner.exhausted).toBe(true);
        } finally {
            runner.dispose();
        }
    }, 60_000);
});

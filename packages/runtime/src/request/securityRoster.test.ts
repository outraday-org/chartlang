// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { capabilities } from "@invinite-org/chartlang-adapter-kit";
import type { CandleEvent } from "@invinite-org/chartlang-adapter-kit";
import { defineIndicator } from "@invinite-org/chartlang-core";
import type {
    Bar,
    CompiledScriptBundle,
    CompiledScriptObject,
    Series,
} from "@invinite-org/chartlang-core";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { createScriptRunner } from "../createScriptRunner.js";
import { Float64RingBuffer } from "../ringBuffer.js";
import { alignHtfSeriesToLtf } from "./alignHtfSeriesToLtf.js";
import {
    type SecurityFeed,
    type SecurityRoster,
    alignedAge,
    mountSecurityRoster,
    resolveFeedSymbol,
} from "./securityRoster.js";

const times = fc
    .uniqueArray(fc.integer({ min: 0, max: 400 }), { maxLength: 30 })
    .map((all) => [...all].sort((a, b) => a - b));

function ring(values: ReadonlyArray<number>): Float64RingBuffer {
    const out = new Float64RingBuffer(64);
    for (const value of values) out.append(value);
    return out;
}

describe("alignedAge", () => {
    it("finds the bar the array kernel finds, in both directions", () => {
        fc.assert(
            fc.property(times, times, fc.boolean(), (main, secondary, finer) => {
                const bars = (all: ReadonlyArray<number>): Bar[] =>
                    all.map((time) => ({ time }) as Bar);
                const expected = alignHtfSeriesToLtf(bars(secondary), secondary, bars(main), finer);
                const secondaryTimes = ring(secondary);
                main.forEach((_, i) => {
                    const age = alignedAge(ring(main), secondaryTimes, main.length - 1 - i, finer);
                    expect(age < 0 ? Number.NaN : secondaryTimes.at(age)).toBe(expected[i]);
                });
                expect(alignedAge(ring(main), secondaryTimes, main.length, finer)).toBe(-1);
            }),
        );
    });
});

describe("mountSecurityRoster", () => {
    it("keys own spellings by the bare interval and keeps more of another symbol", () => {
        const { streams, mounted } = mountSecurityRoster(
            {
                feeds: [
                    { interval: "1W", barInterval: "1W" },
                    { symbol: "Chart", interval: "1W", barInterval: "1W" },
                    { symbol: "Chart", interval: "", barInterval: "1D" },
                    { symbol: "QQQ", interval: "", barInterval: "1D" },
                ],
                ownSymbols: ["Chart"],
                foreignBars: 50,
            },
            "TQQQ",
            3,
        );
        expect([...streams.keys()]).toEqual(["1W", "QQQ@"]);
        expect(streams.get("1W")?.ohlcv.close.capacity).toBe(3);
        expect(streams.get("QQQ@")?.ohlcv.close.capacity).toBe(50);
        expect(streams.get("QQQ@")?.interval).toBe("1D");
        expect([...mounted.ownSymbols]).toEqual(["Chart", ""]);
        const short = mountSecurityRoster(
            { feeds: [{ symbol: "QQQ", interval: "", barInterval: "1D" }], ownSymbols: [] },
            "TQQQ",
            3,
        );
        expect(short.streams.get("QQQ@")?.ohlcv.close.capacity).toBe(3);
    });
});

describe("resolveFeedSymbol", () => {
    it("compares as written", () => {
        const own = new Set(["NASDAQ:TQQQ"]);
        expect(resolveFeedSymbol(undefined, "TQQQ", own)).toBeUndefined();
        expect(resolveFeedSymbol("TQQQ", "TQQQ")).toBeUndefined();
        expect(resolveFeedSymbol("NASDAQ:TQQQ", "TQQQ", own)).toBeUndefined();
        expect(resolveFeedSymbol("NASDAQ:TQQQ", "TQQQ")).toBe("NASDAQ:TQQQ");
        expect(resolveFeedSymbol("nasdaq:tqqq", "TQQQ", own)).toBe("nasdaq:tqqq");
    });
});

type ExprBar = Readonly<{ close: Readonly<{ current: number }> }>;
type Security = (
    slotId: string,
    opts: Readonly<{ symbol?: string; interval: string }>,
    expr?: (bar: ExprBar) => number,
) => Series<number>;
type Read = (security: Security, plot: (id: string, value: number) => void) => void;

const FEED: SecurityFeed = { symbol: "QQQ", interval: "", barInterval: "1D" };

function indicator(name: string, read: Read): CompiledScriptObject {
    return defineIndicator({
        name,
        apiVersion: 1,
        compute: ({ request, plot }) =>
            read(
                request.security as unknown as Security,
                plot as unknown as (id: string, value: number) => void,
            ),
    });
}

function roster(
    read: Read | CompiledScriptBundle,
    extra: Partial<SecurityRoster> = {},
): ReturnType<typeof createScriptRunner> {
    return createScriptRunner({
        compiled: typeof read === "function" ? indicator("x", read) : read,
        capabilities: {
            plots: capabilities.allLines(),
            drawings: new Set(),
            alerts: new Set(),
            alertConditions: false,
            logs: false,
            inputs: new Set(),
            intervals: [{ value: "1D", label: "1D", group: "d" }],
            multiTimeframe: true,
            multiSymbol: true,
            subPanes: 0,
            symInfoFields: new Set(),
            maxDrawingsPerScript: { lines: 0, labels: 0, boxes: 0, polylines: 0, other: 0 },
            maxLookback: 100,
            maxTickHz: 10,
        },
        symInfo: { ticker: "TQQQ" },
        securityRoster: { feeds: [FEED], ownSymbols: ["Chart"], foreignBars: 10, ...extra },
    });
}

function day(i: number, close: number): Bar {
    return {
        time: i * 86_400_000,
        open: close,
        high: close,
        low: close,
        close,
        volume: 1,
        symbol: "S",
        interval: "1D",
    } as Bar;
}

const other = (i: number, close: number): CandleEvent => ({
    kind: "close",
    bar: day(i, close),
    streamKey: "QQQ@",
});
const main = (i: number, close = 1): CandleEvent => ({ kind: "close", bar: day(i, close) });

describe("a runner with a roster", () => {
    it("reads both forms, of another symbol and of its own, in every script of a bundle", async () => {
        const read: Read = (security, plot) => {
            const q = security("s#0", { symbol: "QQQ", interval: "" }, (b) => b.close.current * 2);
            const own = security("s#1", { symbol: "Chart", interval: "" }, (b) => b.close.current);
            const data = security("s#2", { symbol: "QQQ", interval: "" }) as unknown as ExprBar;
            plot("p#0", q.current);
            plot("p#1", own.current);
            plot("p#2", data.close.current);
        };
        const runner = roster({
            primary: indicator("x", read),
            siblings: [{ exportName: "second", compiled: indicator("second", read) }],
            dependencies: [
                {
                    localId: "dep",
                    compiled: indicator("dep", (security) => read(security, () => undefined)),
                },
            ],
        });
        for (const i of [1, 2]) {
            await runner.push(other(i, 10 * i));
            await runner.push(main(i, i));
        }
        const { plots, diagnostics } = runner.drain();
        expect(diagnostics).toEqual([]);
        expect(plots.map((p) => [p.slotId, p.value])).toEqual([
            ["export:second/p#0", 40],
            ["export:second/p#1", 2],
            ["export:second/p#2", 20],
            ["p#0", 40],
            ["p#1", 2],
            ["p#2", 20],
        ]);
        await runner.dispose();
    });

    it("gives NaN and one error for a feed that is not listed", async () => {
        const values: number[] = [];
        const runner = roster((security) => {
            values.push(security("s#0", { symbol: "SPY", interval: "" }, () => 1).current);
            // Listed, but without a bar yet: nothing to report.
            values.push(security("s#1", { symbol: "QQQ", interval: "" }, () => 1).current);
            // An interval no feed has: the same failure, not one of the adapter's.
            values.push(security("s#2", { symbol: "QQQ", interval: "4h" }, () => 1).current);
            const own = security("s#3", { interval: "4h" }) as unknown as ExprBar;
            values.push(own.close.current);
        });
        await runner.push(main(1));
        expect(runner.drain().diagnostics).toMatchObject(
            ["SPY@", "QQQ@4h", "4h"].map((feed) => ({
                severity: "error",
                code: "unknown-secondary-stream",
                message: `Requested feed "${feed}" is not one the host supplies: QQQ@`,
            })),
        );
        expect(values).toEqual([Number.NaN, Number.NaN, Number.NaN, Number.NaN]);
    });

    it("has nothing to report for a listed feed of the own symbol without bars", async () => {
        const values: number[] = [];
        const runner = roster(
            (security) => {
                values.push(security("s#0", { interval: "1W" }, () => 1).current);
            },
            { feeds: [{ interval: "1W", barInterval: "1W" }] },
        );
        await runner.push(main(1));
        expect(runner.drain().diagnostics).toEqual([]);
        expect(values).toEqual([Number.NaN]);
        await runner.dispose();
    });

    it("says so when a script looks back past the bars that were kept", async () => {
        const read =
            (age: number): Read =>
            (security, plot) => {
                plot("p#0", security("s#0", { symbol: "QQQ", interval: "" }, () => 7)[age]);
                const data = security("s#1", {
                    symbol: "QQQ",
                    interval: "",
                }) as unknown as Readonly<{
                    close: Series<number>;
                }>;
                plot("p#1", data.close[age]);
            };
        const codes = async (age: number, from: number): Promise<unknown[]> => {
            const script = indicator("x", read(age));
            const manifest = { ...script.manifest, maxLookback: 8 };
            const primary = { ...script, manifest };
            const runner = roster({ primary, siblings: [], dependencies: [] }, { foreignBars: 9 });
            const seen: unknown[] = [];
            // Three bars of the other symbol per main bar.
            for (let i = 1; i <= 6; i += 1) {
                for (const part of [0, 1, 2]) {
                    if (i >= from) await runner.push(other(i - 1 + (part + 1) / 3, i));
                }
                await runner.push(main(i));
                seen.push(...runner.drain().diagnostics.map((d) => [d.code, d.severity, d.slotId]));
            }
            await runner.dispose();
            return seen;
        };
        // Nine bars reach three main bars back. The fourth was there and is gone.
        expect(await codes(2, 1)).toEqual([]);
        expect(await codes(3, 1)).toEqual([
            ["lookback-exceeded", "error", "s#0"],
            ["lookback-exceeded", "error", "s#1"],
        ]);
        // A feed that starts later never had a bar there.
        expect(await codes(3, 4)).toEqual([]);
    });

    describe("when an expression throws", () => {
        const failing: Read = (security) => {
            security("s#0", { symbol: "QQQ", interval: "" }, (b) => {
                if (b.close.current < 0) throw new Error(`bad ${b.close.current}`);
                return b.close.current;
            });
        };

        it("fails every main bar that reads the bar, and no other", async () => {
            const runner = roster(failing);
            await runner.push(other(1, 1));
            await runner.push(main(1));
            await runner.push(other(2, -2));
            await expect(runner.push(main(2))).rejects.toThrow("bad -2");
            await expect(runner.push(main(3))).rejects.toThrow("bad -2");
            await runner.push(other(4, 4));
            await runner.push(main(4));
        });

        it("fails the next main bar when none reads the bar itself", async () => {
            const runner = roster(failing);
            await runner.push(other(1, 1));
            await runner.push(main(1));
            for (const event of [other(2, -2), other(3, -3), other(4, 4)]) await runner.push(event);
            // A tick says it, and so does the close of the same bar.
            await expect(runner.push({ kind: "tick", bar: day(4, 1) })).rejects.toThrow("bad -2");
            await expect(runner.push(main(4))).rejects.toThrow("bad -2");
            await runner.push(other(5, 5));
            await runner.push(main(5));
        });

        it("waits for the main bar that can see the bar", async () => {
            const runner = roster(failing);
            await runner.push(other(3, -3));
            await runner.push(main(1));
            await expect(runner.push(main(3))).rejects.toThrow("bad -3");
        });

        it("keeps a bounded number of errors", async () => {
            const runner = roster(failing, { foreignBars: 2 });
            await runner.push(other(1, 1));
            await runner.push(main(1));
            for (const i of [2, 3, 4]) await runner.push(other(i, -i));
            await expect(runner.push(main(4))).rejects.toThrow("bad -3");
        });
    });
});

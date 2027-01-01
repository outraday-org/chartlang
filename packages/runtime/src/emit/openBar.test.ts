// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { capabilities, validateEmission } from "@invinite-org/chartlang-adapter-kit";
import type {
    Capabilities,
    DrawingEmission,
    PlotEmission,
} from "@invinite-org/chartlang-adapter-kit";
import { type Bar, defineIndicator } from "@invinite-org/chartlang-core";
import { describe, expect, it } from "vitest";

import { type ScriptRunner, createScriptRunner } from "../createScriptRunner.js";

const CAPABILITIES: Capabilities = {
    plots: new Set([...capabilities.allPhase5Plots(), "candle", "horizontal-histogram"]),
    drawings: capabilities.allPhase3Drawings(),
    alerts: new Set(),
    alertConditions: false,
    logs: false,
    orders: false,
    inputs: new Set(),
    intervals: [],
    multiTimeframe: false,
    multiSymbol: false,
    subPanes: 0,
    symInfoFields: new Set(),
    maxDrawingsPerScript: { lines: 1, labels: 1, boxes: 1, polylines: 1, other: 1 },
    maxLookback: 10,
    maxTickHz: 10,
};

type Handle = { update(patch: object): void; remove(): void };
type Script = Readonly<{
    price: number;
    plot: (slotId: string, value: number, opts?: object) => void;
    plotcandle: (slotId: string, o: number, h: number, l: number, c: number) => void;
    line: (slotId: string, price: number, opts?: object) => Handle;
}>;

function mount(compute: (script: Script) => void): ScriptRunner {
    const compiled = defineIndicator({
        name: "open-bar",
        apiVersion: 1,
        compute: ({ bar, draw, plot, plotcandle }) =>
            compute({
                price: Number(bar.close),
                plot: plot as unknown as Script["plot"],
                plotcandle: plotcandle as unknown as Script["plotcandle"],
                line: draw.horizontalLine as unknown as Script["line"],
            }),
    });
    return createScriptRunner({ compiled, capabilities: CAPABILITIES });
}

const bar = (time: number, close: number): Bar =>
    ({
        time,
        open: 1,
        high: 100,
        low: 0,
        close,
        volume: 1,
        symbol: "A",
        interval: "1m",
    }) as Bar;

async function tick(runner: ScriptRunner, time: number, close: number) {
    await runner.onBarTick(bar(time, close));
    return runner.drain();
}
async function close(runner: ScriptRunner, time: number, price: number) {
    await runner.onBarClose(bar(time, price));
    return runner.drain();
}
const ops = (drawings: ReadonlyArray<DrawingEmission>): unknown[] =>
    drawings.map(({ op, state, z }) => [op, (state as { price: number }).price, z ?? 0]);

describe("what a later step of the bar takes back", () => {
    it("empties plots of every shape, once", async () => {
        const runner = mount(({ price, plot, plotcandle }) => {
            if (price < 5) return;
            plot("line", price);
            plotcandle("candle", 1, 2, 3, price);
            plot("profile", price, {
                style: { kind: "horizontal-histogram", buckets: [{ price: 1, volume: 2 }] },
            });
        });
        expect((await tick(runner, 1, 9)).plots).toHaveLength(3);
        const { plots } = await tick(runner, 1, 2);
        const bySlot = new Map(plots.map((plot): [string, PlotEmission] => [plot.slotId, plot]));
        expect([...bySlot.keys()]).toEqual(["line", "candle", "profile"]);
        for (const plot of plots) {
            expect(plot).toMatchObject({ value: null, colorValue: null, bar: 0 });
            expect(validateEmission(plot)).toMatchObject({ ok: true });
        }
        expect(bySlot.get("candle")?.style).toMatchObject({ open: null, high: null, close: null });
        expect(bySlot.get("profile")?.style).toMatchObject({ buckets: [] });
        expect((await close(runner, 1, 2)).plots).toEqual([]);
    });

    it("puts a drawing back to its state before the bar, or removes a new one", async () => {
        const runner = mount(({ price, line }) => {
            if (price < 5) return;
            line("a", price, { z: price > 50 ? 3 : 2 });
        });
        expect(ops((await tick(runner, 1, 9)).drawings)).toEqual([["create", 9, 2]]);
        expect(ops((await tick(runner, 1, 2)).drawings)).toEqual([["remove", 9, 2]]);
        // The budget of one line is free again.
        expect(ops((await close(runner, 1, 10)).drawings)).toEqual([["create", 10, 2]]);
        expect(ops((await tick(runner, 2, 60)).drawings)).toEqual([["update", 60, 3]]);
        expect(ops((await close(runner, 2, 2)).drawings)).toEqual([["update", 10, 2]]);
    });

    it("brings back a drawing that only a tick removed", async () => {
        const runner = mount(({ price, line }) => {
            const handle = line("a", 7);
            if (price < 5) handle.remove();
        });
        await close(runner, 1, 9);
        expect(ops((await tick(runner, 2, 2)).drawings)).toEqual([["remove", 7, 0]]);
        expect(ops((await tick(runner, 2, 9)).drawings)).toEqual([["update", 7, 0]]);
    });
});

describe("a script that throws in the middle of a step", () => {
    const script = ({ price, plot, line }: Script): void => {
        if (price > 5) line("a", price);
        if (price > 5) plot("p", price);
        if (price > 50) throw new Error("too high");
    };

    it("takes back what the failed tick had shown", async () => {
        const runner = mount(script);
        await tick(runner, 1, 2);
        await expect(runner.onBarTick(bar(1, 60))).rejects.toThrow("too high");
        // A host may still drain what came before the error.
        const failed = runner.drain();
        expect(ops(failed.drawings)).toEqual([["create", 60, 0]]);
        expect(failed.plots).toHaveLength(1);
        const { plots, drawings } = await tick(runner, 1, 2);
        expect(ops(drawings)).toEqual([["remove", 60, 0]]);
        expect(plots).toMatchObject([{ slotId: "p", value: null }]);
    });

    it("runs the newer bar although the bar it finishes throws", async () => {
        const runner = mount(script);
        await close(runner, 1, 9);
        await expect(runner.onBarTick(bar(2, 60))).rejects.toThrow("too high");
        await expect(runner.onBarClose(bar(3, 8))).rejects.toThrow("too high");
        expect(ops(runner.drain().drawings)).toEqual([
            ["update", 60, 0],
            ["update", 8, 0],
        ]);
        // Bar 3 is closed: a second close of it is stale.
        expect((await close(runner, 3, 7)).diagnostics).toMatchObject([
            { code: "stale-bar-event" },
        ]);
    });
});

describe("a handle kept outside the runtime's reach", () => {
    it("makes the drawing again when a later step of its first bar updates it", async () => {
        let handle: Handle | null = null;
        const runner = mount(({ price, line }) => {
            if (handle === null) handle = line("a", price);
            else handle.update({ price });
        });
        expect(ops((await tick(runner, 1, 9)).drawings)).toEqual([["create", 9, 0]]);
        expect(ops((await tick(runner, 1, 8)).drawings)).toEqual([["create", 8, 0]]);
        expect(ops((await close(runner, 1, 7)).drawings)).toEqual([["create", 7, 0]]);
        expect(ops((await close(runner, 2, 6)).drawings)).toEqual([["update", 6, 0]]);
    });

    it("takes the drawing back when a later step of its first bar removes it", async () => {
        let handle: Handle | null = null;
        const runner = mount(({ price, line }) => {
            if (handle === null) handle = line("a", price);
            else handle.remove();
        });
        await tick(runner, 1, 9);
        expect(ops((await close(runner, 1, 8)).drawings)).toEqual([["remove", 9, 0]]);
        expect(ops((await close(runner, 2, 7)).drawings)).toEqual([]);
    });
});

it("forgets its open bar when a snapshot is imported", async () => {
    const script = ({ price, plot }: Script): void => plot("p", price);
    const source = mount(script);
    await close(source, 1, 5);
    const snapshot = source.exportSnapshot();
    if (snapshot === null) throw new Error("expected a snapshot");
    const target = mount(script);
    await tick(target, 9, 9);
    expect(target.importSnapshot(snapshot)).toEqual({ barIndex: 0 });
    expect((await close(target, 2, 6)).plots).toMatchObject([{ bar: 1, value: 6 }]);
});

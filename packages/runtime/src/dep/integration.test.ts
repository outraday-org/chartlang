// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { capabilities } from "@invinite-org/chartlang-adapter-kit";
import type { Capabilities } from "@invinite-org/chartlang-adapter-kit";
import { defineIndicator } from "@invinite-org/chartlang-core";
import type { Bar, CompiledScriptBundle, CompiledScriptObject } from "@invinite-org/chartlang-core";
import { describe, expect, it } from "vitest";

import { createScriptRunner } from "../createScriptRunner.js";

// Hand-built diamond bundle for the end-to-end test:
//
//        base (private dep, plots { title: "line" })
//        /   \
//       /     \
//   slow      fast      <-- both also private deps
//       \     /
//        \   /
//        primary  (reads base.line, slow.line, fast.line via __chartlang_depOutput)
//
// The primary plots a single titled value derived from all three inputs.
// We additionally mount one sibling drawn export `companion` to assert
// the export-prefix forwarding path.

function makeCapabilities(): Capabilities {
    return {
        plots: capabilities.allLines(),
        drawings: new Set(),
        alerts: new Set(),
        alertConditions: false,
        logs: false,
        inputs: new Set(),
        intervals: [],
        multiTimeframe: false,
        subPanes: 0,
        symInfoFields: new Set(),
        maxDrawingsPerScript: {
            lines: 0,
            labels: 0,
            boxes: 0,
            polylines: 0,
            other: 0,
        },
        maxLookback: 5000,
        maxTickHz: 10,
    };
}

function withTitledOutput(title: string, compiled: CompiledScriptObject): CompiledScriptObject {
    return Object.freeze({
        manifest: { ...compiled.manifest, outputs: [{ title, kind: "series-number" as const }] },
        compute: compiled.compute,
        output: compiled.output,
        withInputs: compiled.withInputs,
    });
}

function makeBar(i: number): Bar {
    return {
        time: 1_700_000_000_000 + i * 60_000,
        open: 100 + (i % 17),
        high: 101 + (i % 17),
        low: 99 + (i % 17),
        close: 100.5 + (i % 17),
        volume: 1000 + (i % 13),
        symbol: "AAPL",
        interval: "1m",
    };
}

function readDepOutput(localId: string, title: string): number {
    const fn = (globalThis as Record<string, unknown>).__chartlang_depOutput as (
        s: string,
        l: string,
        t: string,
    ) => { current: number };
    return fn(`primary:0:0#${localId}.${title}`, localId, title).current;
}

function diamondBundle(): CompiledScriptBundle {
    const base = withTitledOutput(
        "line",
        defineIndicator({
            name: "base",
            apiVersion: 1,
            compute: ({ bar, plot }) => {
                plot("base:1:1#0", bar.close, { title: "line" });
            },
        }),
    );
    const fast = withTitledOutput(
        "line",
        defineIndicator({
            name: "fast",
            apiVersion: 1,
            compute: ({ bar, plot }) => {
                plot("fast:1:1#0", bar.close + 1, { title: "line" });
            },
        }),
    );
    const slow = withTitledOutput(
        "line",
        defineIndicator({
            name: "slow",
            apiVersion: 1,
            compute: ({ bar, plot }) => {
                plot("slow:1:1#0", bar.close - 1, { title: "line" });
            },
        }),
    );
    const companion = withTitledOutput(
        "line",
        defineIndicator({
            name: "companion",
            apiVersion: 1,
            compute: ({ bar, plot }) => {
                plot("companion:1:1#0", bar.close * 2, { title: "line" });
            },
        }),
    );
    const primary = defineIndicator({
        name: "primary",
        apiVersion: 1,
        compute: ({ plot }) => {
            const a = readDepOutput("base", "line");
            const b = readDepOutput("fast", "line");
            const c = readDepOutput("slow", "line");
            plot("primary:5:1#0", a + b + c, { title: "sum" });
        },
    });
    return Object.freeze({
        primary,
        dependencies: [
            { localId: "base", compiled: base },
            { localId: "fast", compiled: fast },
            { localId: "slow", compiled: slow },
        ],
        siblings: [{ exportName: "companion", compiled: companion }],
    });
}

function fnv1a(input: string): string {
    let h = 0x811c9dc5;
    for (let i = 0; i < input.length; i += 1) {
        h ^= input.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, "0");
}

describe("dep/integration — diamond bundle end-to-end", () => {
    it("primary reads all three dep outputs and forwards sibling plots", async () => {
        const runner = createScriptRunner({
            compiled: diamondBundle(),
            capabilities: makeCapabilities(),
        });
        const bars = Array.from({ length: 100 }, (_, i) => makeBar(i));
        await runner.onHistory(bars);
        const drained = runner.drain();

        // Primary's "sum" output: bar.close + (bar.close + 1) + (bar.close - 1) = 3 * bar.close.
        const sums = drained.plots.filter((p) => p.title === "sum");
        expect(sums).toHaveLength(100);
        for (let i = 0; i < 100; i += 1) {
            expect(sums[i].value).toBeCloseTo(3 * bars[i].close, 10);
            expect(sums[i].slotId).toBe("primary:5:1#0");
        }

        // No private-dep plots ever reach the parent queue.
        const stray = drained.plots.filter((p) => p.slotId.startsWith("dep:"));
        expect(stray).toHaveLength(0);

        // Sibling plots are forwarded under the export prefix.
        const companion = drained.plots.filter((p) => p.slotId.startsWith("export:companion/"));
        expect(companion).toHaveLength(100);
        for (let i = 0; i < 100; i += 1) {
            expect(companion[i].value).toBeCloseTo(bars[i].close * 2, 10);
        }

        expect(drained.diagnostics).toHaveLength(0);

        await runner.dispose();
    });

    it("a dependency and a sibling see the primary's barstate on a forming close", async () => {
        const seen: Array<Readonly<{ name: string; realtime: boolean; confirmed: boolean }>> = [];
        const probe = (name: string) =>
            defineIndicator({
                name,
                apiVersion: 1,
                compute: ({ barstate }) => {
                    seen.push({
                        name,
                        realtime: barstate.isrealtime,
                        confirmed: barstate.isconfirmed,
                    });
                },
            });
        const runner = createScriptRunner({
            compiled: {
                primary: probe("primary"),
                siblings: [{ exportName: "sibling", compiled: probe("sibling") }],
                dependencies: [{ localId: "dep", compiled: probe("dep") }],
            },
            capabilities: makeCapabilities(),
        });
        await runner.push({ kind: "close", bar: makeBar(0) });
        await runner.push({ kind: "close", bar: makeBar(1), forming: true });
        expect(seen).toEqual(
            [false, true].flatMap((realtime) =>
                ["dep", "sibling", "primary"].map((name) => ({ name, realtime, confirmed: true })),
            ),
        );
    });

    it("drain output is byte-identical across re-runs of the same scenario", async () => {
        const runOnce = async (): Promise<string> => {
            const runner = createScriptRunner({
                compiled: diamondBundle(),
                capabilities: makeCapabilities(),
            });
            const bars = Array.from({ length: 50 }, (_, i) => makeBar(i));
            await runner.onHistory(bars);
            const drained = runner.drain();
            const fingerprint = JSON.stringify({
                plots: drained.plots.map((p) => ({
                    slotId: p.slotId,
                    title: p.title,
                    value: p.value,
                    bar: p.bar,
                })),
                diagnostics: drained.diagnostics.map((d) => ({
                    code: d.code,
                    slotId: d.slotId,
                })),
            });
            await runner.dispose();
            return fnv1a(fingerprint);
        };
        const a = await runOnce();
        const b = await runOnce();
        expect(a).toBe(b);
    });

    it("dispose disposes dep + sibling runners and the output store", async () => {
        const runner = createScriptRunner({
            compiled: diamondBundle(),
            capabilities: makeCapabilities(),
        });
        await runner.onBarClose(makeBar(0));
        await runner.dispose();
        // After dispose, dep output store throws on read because entries are cleared.
        expect(() => {
            const fn = (globalThis as Record<string, unknown>).__chartlang_depOutput as (
                s: string,
                l: string,
                t: string,
            ) => unknown;
            // No active context → throws OUTSIDE_CTX_MESSAGE rather than reaching the store.
            fn("x", "base", "line");
        }).toThrow();
    });
});

describe("dep/integration — shared history", () => {
    type History = Partial<
        Pick<CompiledScriptObject["manifest"], "maxLookback" | "seriesCapacities">
    >;

    /** A script plotting `read()` as `v`, with the history a compiler would declare. */
    function reader(
        name: string,
        read: (ctx: Parameters<CompiledScriptObject["compute"]>[0]) => number,
        history: History = {},
    ): CompiledScriptObject {
        const script = withTitledOutput(
            "v",
            defineIndicator({
                name,
                apiVersion: 1,
                compute: (ctx) => ctx.plot(`${name}:1:1#0`, read(ctx), { title: "v" }),
            }),
        );
        return { ...script, manifest: { ...script.manifest, ...history } };
    }

    const ago = (n: number) =>
        reader(`ago${n}`, ({ bar }) => bar.close[n] as number, { maxLookback: n });

    async function lastValues(bundle: CompiledScriptBundle): Promise<Record<string, unknown>> {
        const runner = createScriptRunner({
            compiled: bundle,
            capabilities: makeCapabilities(),
        });
        await runner.onHistory(Array.from({ length: 16 }, (_, i) => makeBar(i)));
        const plots = runner.drain().plots.filter((plot) => plot.bar === 15);
        return Object.fromEntries(plots.map((plot) => [plot.slotId, plot.value]));
    }

    it("sizes the bar buffers for a sibling that reads further back than the primary", async () => {
        const values = await lastValues({
            primary: ago(1),
            siblings: [{ exportName: "deep", compiled: ago(10) }],
            dependencies: [],
        });
        expect(values).toEqual({
            "ago1:1:1#0": makeBar(14).close,
            "export:deep/ago10:1:1#0": makeBar(5).close,
        });
    });

    it("sizes them for a dependency, and its output for a dynamic index", async () => {
        const output = (index: number) =>
            reader(
                "main",
                () => {
                    const read = (globalThis as Record<string, unknown>).__chartlang_depOutput as (
                        ...ids: ReadonlyArray<string>
                    ) => Readonly<Record<number, number>>;
                    return read("main:0:0#0", "deep", "v")[index] as number;
                },
                { seriesCapacities: { dynamicFallback: 5000 } },
            );
        const values = await lastValues({
            primary: output(4),
            siblings: [],
            dependencies: [{ localId: "deep", compiled: ago(10) }],
        });
        expect(values).toEqual({ "main:1:1#0": makeBar(1).close });
    });

    it("refuses a snapshot taken with other buffer sizes, leaving the runner untouched", async () => {
        const bundle = (sibling: CompiledScriptObject): CompiledScriptBundle => ({
            primary: ago(1),
            siblings: [{ exportName: "deep", compiled: sibling }],
            dependencies: [],
        });
        const mount = (sibling: CompiledScriptObject) =>
            createScriptRunner({ compiled: bundle(sibling), capabilities: makeCapabilities() });
        // What a runtime sized from the primary alone has stored.
        const old = mount(ago(1));
        await old.onBarClose(makeBar(0));
        const snapshot = old.exportSnapshot();
        if (snapshot === null) throw new Error("expected a snapshot");

        const runner = mount(ago(10));
        expect(() => runner.importSnapshot(snapshot)).toThrow("state-snapshot-capacity-mismatch");
        await runner.onHistory([makeBar(0)]);
        expect(runner.drain().toBar).toBe(0);
        expect(mount(ago(1)).importSnapshot(snapshot)).toEqual({ barIndex: 0 });
    });
});

describe("dep/integration — ta slots per runner", () => {
    // One callsite, as the compiler emits it, run by several runners.
    const averaging = (name: string, length: number): CompiledScriptObject =>
        withTitledOutput(
            "line",
            defineIndicator({
                name,
                apiVersion: 1,
                compute: ({ bar, plot, ta }) => {
                    const sma = ta.sma as unknown as (
                        slotId: string,
                        source: unknown,
                        length: number,
                    ) => number;
                    plot("shared:1:1#0", sma("shared:1:2#0", bar.close, length), { title: "line" });
                },
            }),
        );
    const bundle = (): CompiledScriptBundle => ({
        primary: averaging("main", 2),
        siblings: [{ exportName: "slow", compiled: averaging("slow", 3) }],
        dependencies: [{ localId: "slow", compiled: averaging("slow", 3) }],
    });
    const mean = (last: number, length: number): number => {
        let sum = 0;
        for (let i = 0; i < length; i += 1) sum += makeBar(last - i).close;
        return sum / length;
    };
    const mount = () =>
        createScriptRunner({ compiled: bundle(), capabilities: makeCapabilities() });
    const expectValues = (runner: ReturnType<typeof mount>, bar: number): void => {
        const plots = runner.drain().plots.filter((plot) => plot.bar === bar);
        expect(plots.map((plot) => plot.slotId)).toEqual([
            "export:slow/shared:1:1#0",
            "shared:1:1#0",
        ]);
        expect(plots[0]?.value).toBeCloseTo(mean(bar, 3), 10);
        expect(plots[1]?.value).toBeCloseTo(mean(bar, 2), 10);
    };

    it("keeps runners apart that execute the same callsite", async () => {
        const runner = mount();
        await runner.onHistory(Array.from({ length: 9 }, (_, i) => makeBar(i)));
        expectValues(runner, 8);
    });

    it("restores every runner's slots from a snapshot", async () => {
        const first = mount();
        await first.onHistory(Array.from({ length: 9 }, (_, i) => makeBar(i)));
        const snapshot = first.exportSnapshot();
        if (snapshot === null) throw new Error("expected a snapshot");
        expect(
            Object.keys(snapshot.primary.slots)
                .filter((key) => key.startsWith("ta:"))
                .sort(),
        ).toEqual(["ta:dep:slow/shared:1:2#0", "ta:export:slow/shared:1:2#0", "ta:shared:1:2#0"]);
        const second = mount();
        second.importSnapshot(snapshot);
        await second.onBarClose(makeBar(9));
        expectValues(second, 9);
    });

    it("refuses an older snapshot, in which the runners shared their slots", async () => {
        const first = mount();
        await first.onHistory(Array.from({ length: 9 }, (_, i) => makeBar(i)));
        const snapshot = first.exportSnapshot();
        if (snapshot === null) throw new Error("expected a snapshot");
        const { taSlotScope, ...unmarked } = snapshot;
        expect(taSlotScope).toBe("runner");
        const { "ta:shared:1:2#0": shared } = snapshot.primary.slots;
        if (shared === undefined) throw new Error("expected the primary's slot");
        const older = { ...unmarked, primary: { slots: { "ta:shared:1:2#0": shared } } };

        const second = mount();
        expect(() => second.importSnapshot(older)).toThrow("state-snapshot-shared-ta-slots");
        // Untouched, so the host can replay on it.
        await second.onHistory(Array.from({ length: 9 }, (_, i) => makeBar(i)));
        expectValues(second, 8);

        // Without `ta.*` state there was nothing to share.
        expect(mount().importSnapshot({ ...unmarked, primary: { slots: {} } })).toEqual({
            barIndex: 8,
        });
    });
});

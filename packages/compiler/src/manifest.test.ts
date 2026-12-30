// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { StateStoreKey } from "@invinite-org/chartlang-core";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { compile } from "./api.js";
import { buildManifest } from "./manifest.js";
import { COMPILER_VERSION } from "./version.generated.js";

describe("buildManifest", () => {
    it("stamps the compiler version on every manifest it builds", () => {
        const manifest = buildManifest({
            name: "demo",
            kind: "indicator",
            capabilities: ["indicators"],
            requestedIntervals: [],
            userPickableInterval: false,
            seriesCapacities: {},
            maxLookback: 0,
            inputs: {},
        });
        expect(manifest.compilerVersion).toBe(COMPILER_VERSION);
        // The stamp is the package's real version, never a pinned placeholder
        // (contrast `pine-converter`'s `PACKAGE_VERSION = "0.0.0"`).
        expect(COMPILER_VERSION).not.toBe("0.0.0");
        expect(COMPILER_VERSION).toMatch(/^\d+\.\d+\.\d+/);
    });

    it("stamps sibling manifests too, so every emitted manifest is attributable", () => {
        const sibling = buildManifest({
            name: "sib",
            kind: "indicator",
            capabilities: ["indicators"],
            requestedIntervals: [],
            userPickableInterval: false,
            seriesCapacities: {},
            maxLookback: 0,
            inputs: {},
        });
        const manifest = buildManifest({
            name: "demo",
            kind: "indicator",
            capabilities: ["indicators"],
            requestedIntervals: [],
            userPickableInterval: false,
            seriesCapacities: {},
            maxLookback: 0,
            inputs: {},
            siblings: [sibling],
        });
        expect(manifest.siblings?.[0]?.compilerVersion).toBe(COMPILER_VERSION);
    });

    it("freezes the warmup expression at every level and omits an absent one", () => {
        const base = {
            name: "demo",
            kind: "indicator",
            capabilities: ["indicators"],
            requestedIntervals: [],
            userPickableInterval: false,
            seriesCapacities: {},
            maxLookback: 0,
            inputs: {},
        } as const;
        const warmup = {
            offset: {
                op: "max",
                args: [
                    { op: "add", args: [{ op: "mul", by: 2, arg: { op: "input", key: "a" } }, -2] },
                    19,
                ],
            },
            complete: false,
        } as const;
        const manifest = buildManifest({ ...base, warmup });
        expect(manifest.warmup).toEqual(warmup);
        expect(manifest.warmup).not.toBe(warmup);
        const expectFrozen = (value: unknown): void => {
            expect(Object.isFrozen(value)).toBe(true);
            if (typeof value === "object" && value !== null) {
                Object.values(value).forEach(expectFrozen);
            }
        };
        expectFrozen(manifest.warmup);
        expect("warmup" in buildManifest(base)).toBe(false);
    });

    it("returns a recursively-frozen manifest", () => {
        const manifest = buildManifest({
            name: "demo",
            kind: "indicator",
            capabilities: ["alerts", "indicators"],
            requestedIntervals: ["1D", "1H"],
            userPickableInterval: false,
            seriesCapacities: { dynamicFallback: 5000 },
            maxLookback: 30,
            inputs: { length: { kind: "int", defaultValue: 14 } },
        });
        expect(Object.isFrozen(manifest)).toBe(true);
        expect(Object.isFrozen(manifest.capabilities)).toBe(true);
        expect(Object.isFrozen(manifest.requestedIntervals)).toBe(true);
        expect(Object.isFrozen(manifest.seriesCapacities)).toBe(true);
        expect(Object.isFrozen(manifest.inputs)).toBe(true);
        expect(Object.isFrozen(manifest.inputs.length)).toBe(true);
    });

    it("carries through every field", () => {
        const manifest = buildManifest({
            name: "demo",
            kind: "alert",
            capabilities: ["alerts"],
            requestedIntervals: [],
            userPickableInterval: true,
            seriesCapacities: {},
            maxLookback: 0,
            inputs: {},
            maxBarsBack: 100,
            format: "percent",
            precision: 2,
            scale: "right",
            requiresIntervals: ["1D", "1W"],
            shortName: "DEMO",
        });
        expect(manifest.name).toBe("demo");
        expect(manifest.kind).toBe("alert");
        expect(manifest.capabilities).toEqual(["alerts"]);
        expect(manifest.userPickableInterval).toBe(true);
        expect(manifest.maxLookback).toBe(0);
        expect(manifest.apiVersion).toBe(1);
        expect(manifest.maxBarsBack).toBe(100);
        expect(manifest.format).toBe("percent");
        expect(manifest.precision).toBe(2);
        expect(manifest.scale).toBe("right");
        expect(manifest.requiresIntervals).toEqual(["1D", "1W"]);
        expect(Object.isFrozen(manifest.requiresIntervals)).toBe(true);
        expect(manifest.shortName).toBe("DEMO");
    });

    it("propagates overlay: false through buildManifest", () => {
        const manifest = buildManifest({
            name: "rsi",
            kind: "indicator",
            capabilities: ["indicators"],
            requestedIntervals: [],
            userPickableInterval: false,
            seriesCapacities: {},
            maxLookback: 0,
            inputs: {},
            overlay: false,
        });
        expect(manifest.overlay).toBe(false);
    });

    it("propagates overlay: true through buildManifest", () => {
        const manifest = buildManifest({
            name: "rsi",
            kind: "indicator",
            capabilities: ["indicators"],
            requestedIntervals: [],
            userPickableInterval: false,
            seriesCapacities: {},
            maxLookback: 0,
            inputs: {},
            overlay: true,
        });
        expect(manifest.overlay).toBe(true);
    });

    it("omits overlay when buildManifest receives no value", () => {
        const manifest = buildManifest({
            name: "rsi",
            kind: "indicator",
            capabilities: ["indicators"],
            requestedIntervals: [],
            userPickableInterval: false,
            seriesCapacities: {},
            maxLookback: 0,
            inputs: {},
        });
        expect(manifest.overlay).toBeUndefined();
        expect("overlay" in manifest).toBe(false);
    });

    it("supports kind 'drawing' for defineDrawing scripts", () => {
        const manifest = buildManifest({
            name: "fib-tool",
            kind: "drawing",
            capabilities: ["drawings"],
            requestedIntervals: [],
            userPickableInterval: false,
            seriesCapacities: {},
            maxLookback: 0,
            inputs: {},
        });
        expect(manifest.kind).toBe("drawing");
        expect(manifest.capabilities).toEqual(["drawings"]);
    });

    it("freezes alert-condition descriptors", () => {
        const manifest = buildManifest({
            name: "conditions",
            kind: "alertCondition",
            capabilities: ["alertConditions"],
            requestedIntervals: [],
            userPickableInterval: false,
            seriesCapacities: {},
            maxLookback: 0,
            inputs: {},
            alertConditions: [
                {
                    id: "up",
                    title: "Up",
                    description: "Close > EMA",
                    defaultMessage: "{{ticker}} up",
                },
            ],
        });

        expect(manifest.kind).toBe("alertCondition");
        expect(manifest.alertConditions).toEqual([
            {
                id: "up",
                title: "Up",
                description: "Close > EMA",
                defaultMessage: "{{ticker}} up",
            },
        ]);
        expect(Object.isFrozen(manifest.alertConditions)).toBe(true);
        expect(Object.isFrozen(manifest.alertConditions?.[0])).toBe(true);
    });

    it("freezes the plots array and each entry; omits absent title", () => {
        const manifest = buildManifest({
            name: "p",
            kind: "indicator",
            capabilities: ["indicators"],
            requestedIntervals: [],
            userPickableInterval: false,
            seriesCapacities: {},
            maxLookback: 0,
            inputs: {},
            plots: [
                { slotId: "p.chart.ts:1:1#0", kind: "line" },
                { slotId: "p.chart.ts:2:1#0", kind: "histogram", title: "Vol" },
            ],
        });
        expect(manifest.plots).toEqual([
            { slotId: "p.chart.ts:1:1#0", kind: "line" },
            { slotId: "p.chart.ts:2:1#0", kind: "histogram", title: "Vol" },
        ]);
        expect(Object.isFrozen(manifest.plots)).toBe(true);
        expect(Object.isFrozen(manifest.plots?.[0])).toBe(true);
        expect(Object.isFrozen(manifest.plots?.[1])).toBe(true);
    });

    it("carries a literal defaultVisible through the spread + freeze", () => {
        const manifest = buildManifest({
            name: "p",
            kind: "indicator",
            capabilities: ["indicators"],
            requestedIntervals: [],
            userPickableInterval: false,
            seriesCapacities: {},
            maxLookback: 0,
            inputs: {},
            plots: [
                { slotId: "p.chart.ts:1:1#0", kind: "line", defaultVisible: false },
                { slotId: "p.chart.ts:2:1#0", kind: "line", defaultVisible: true },
                { slotId: "p.chart.ts:3:1#0", kind: "line" },
            ],
        });
        expect(manifest.plots).toEqual([
            { slotId: "p.chart.ts:1:1#0", kind: "line", defaultVisible: false },
            { slotId: "p.chart.ts:2:1#0", kind: "line", defaultVisible: true },
            { slotId: "p.chart.ts:3:1#0", kind: "line" },
        ]);
        // The hint-less descriptor never grows the key.
        expect("defaultVisible" in (manifest.plots?.[2] ?? {})).toBe(false);
    });

    it("omits plots when the slot list is empty or absent", () => {
        const empty = buildManifest({
            name: "p",
            kind: "indicator",
            capabilities: ["indicators"],
            requestedIntervals: [],
            userPickableInterval: false,
            seriesCapacities: {},
            maxLookback: 0,
            inputs: {},
            plots: [],
        });
        const absent = buildManifest({
            name: "p",
            kind: "indicator",
            capabilities: ["indicators"],
            requestedIntervals: [],
            userPickableInterval: false,
            seriesCapacities: {},
            maxLookback: 0,
            inputs: {},
        });
        expect(empty.plots).toBeUndefined();
        expect(absent.plots).toBeUndefined();
        expect("plots" in empty).toBe(false);
        expect("plots" in absent).toBe(false);
    });
});

const PLOTS_SOURCE = `
import { defineIndicator, plot, hline } from "@invinite-org/chartlang-core";
export default defineIndicator({
    name: "Plots",
    apiVersion: 1,
    compute: ({ bar }) => {
        plot(bar.close);
        plot(bar.volume, { title: "Vol", style: { kind: "histogram" } });
        hline(70);
    },
});
`;

const NO_PLOTS_SOURCE = `
import { defineIndicator, ta } from "@invinite-org/chartlang-core";
export default defineIndicator({
    name: "NoPlots",
    apiVersion: 1,
    compute: ({ bar }) => { void ta.ema(bar.close, 14); },
});
`;

const DYNAMIC_STYLE_SOURCE = `
import { defineIndicator, plot } from "@invinite-org/chartlang-core";
import type { PlotOptsStyle } from "@invinite-org/chartlang-core";
declare const dynamicStyle: PlotOptsStyle;
export default defineIndicator({
    name: "Dyn",
    apiVersion: 1,
    compute: ({ bar }) => { plot(bar.close, { style: dynamicStyle }); },
});
`;

const COLOR_ALIASES_SOURCE = `
import { defineIndicator, bgcolor, barcolor } from "@invinite-org/chartlang-core";
export default defineIndicator({
    name: "ColorAliases",
    apiVersion: 1,
    compute: ({ bar }) => {
        bgcolor(bar.close > bar.open ? "#16a34a" : "#dc2626", { transp: 80, title: "Heat" });
        barcolor("#a855f7");
    },
});
`;

const VISIBLE_SOURCE = `
import { defineIndicator, hline, input, plot } from "@invinite-org/chartlang-core";
export default defineIndicator({
    name: "Visible",
    apiVersion: 1,
    inputs: { showSlope: input.bool(true) },
    compute: ({ bar, inputs }) => {
        plot(bar.close, { visible: false });
        plot(bar.open, { visible: true });
        plot(bar.high, { visible: inputs.showSlope as boolean });
        plot(bar.low);
        hline(70, { visible: false });
        hline(30, { visible: true });
        hline(50, { visible: inputs.showSlope as boolean });
    },
});
`;

describe("manifest.compilerVersion (compiled)", () => {
    it("reaches both the returned manifest and the serialized __manifest tail", async () => {
        const { manifest, moduleSource } = await compile(PLOTS_SOURCE, {
            apiVersion: 1,
            sourcePath: "plots.chart.ts",
        });
        expect(manifest.compilerVersion).toBe(COMPILER_VERSION);
        expect(moduleSource).toContain(`"compilerVersion":${JSON.stringify(COMPILER_VERSION)}`);
    });

    it("lets a consumer build a full StateStoreKey from the manifest alone", async () => {
        const { manifest } = await compile(PLOTS_SOURCE, {
            apiVersion: 1,
            sourcePath: "plots.chart.ts",
        });
        // No require.resolve, no package.json read — the two identity fields a
        // cache key needs both come off `compiled.manifest`.
        const identity: Pick<
            StateStoreKey,
            "apiVersion" | "compilerVersion" | "requestedIntervals"
        > = {
            apiVersion: manifest.apiVersion,
            compilerVersion: manifest.compilerVersion ?? "unknown",
            requestedIntervals: manifest.requestedIntervals,
        };
        expect(identity.compilerVersion).toBe(COMPILER_VERSION);
        expect(identity.compilerVersion).not.toBe("unknown");
    });
});

describe("manifest.plots (compiled)", () => {
    it("lists one entry per plot/hline callsite in source order with kind + literal title", async () => {
        const { manifest, moduleSource } = await compile(PLOTS_SOURCE, {
            apiVersion: 1,
            sourcePath: "plots.chart.ts",
        });
        expect(manifest.plots).toHaveLength(3);
        expect(manifest.plots?.[0].kind).toBe("line");
        expect(manifest.plots?.[0].title).toBeUndefined();
        expect(manifest.plots?.[1].kind).toBe("histogram");
        expect(manifest.plots?.[1].title).toBe("Vol");
        expect(manifest.plots?.[2].kind).toBe("horizontal-line");
        expect(manifest.plots?.[2].title).toBeUndefined();

        // The slotIds equal the literals the runtime echoes as
        // PlotEmission.slotId — they are injected verbatim into the bundle.
        for (const slot of manifest.plots ?? []) {
            expect(slot.slotId).toMatch(/^plots\.chart\.ts:\d+:\d+#0$/);
            expect(moduleSource).toContain(JSON.stringify(slot.slotId));
        }
        // Source order: ascending by line number.
        const lines = (manifest.plots ?? []).map((s) => Number(s.slotId.split(":")[1]));
        expect(lines).toEqual([...lines].sort((a, b) => a - b));
    });

    it("lists bgcolor/barcolor callsites with bg-color/bar-color kind + literal title", async () => {
        const { manifest, moduleSource } = await compile(COLOR_ALIASES_SOURCE, {
            apiVersion: 1,
            sourcePath: "aliases.chart.ts",
        });
        expect(manifest.plots).toHaveLength(2);
        // bgcolor → bg-color, with its literal `title` opt surfaced exactly
        // like a styled plot(); the dynamic color expr does not block it.
        expect(manifest.plots?.[0].kind).toBe("bg-color");
        expect(manifest.plots?.[0].title).toBe("Heat");
        // barcolor → bar-color; no title opt ⇒ field omitted.
        expect(manifest.plots?.[1].kind).toBe("bar-color");
        expect(manifest.plots?.[1].title).toBeUndefined();

        // The injected leading slot-id literal equals manifest.plots[*].slotId
        // (the runtime echoes it as PlotEmission.slotId for host overrides).
        for (const slot of manifest.plots ?? []) {
            expect(slot.slotId).toMatch(/^aliases\.chart\.ts:\d+:\d+#0$/);
            expect(moduleSource).toContain(JSON.stringify(slot.slotId));
        }
    });

    it("freezes the compiled plots array and each entry", async () => {
        const { manifest } = await compile(PLOTS_SOURCE, {
            apiVersion: 1,
            sourcePath: "plots.chart.ts",
        });
        expect(Object.isFrozen(manifest.plots)).toBe(true);
        for (const slot of manifest.plots ?? []) expect(Object.isFrozen(slot)).toBe(true);
    });

    it("omits plots entirely for a script with no plot/hline calls", async () => {
        const { manifest } = await compile(NO_PLOTS_SOURCE, {
            apiVersion: 1,
            sourcePath: "noplots.chart.ts",
        });
        expect(manifest.plots).toBeUndefined();
        expect("plots" in manifest).toBe(false);
    });

    it("records a best-effort line kind for a dynamic-style callsite", async () => {
        const { manifest } = await compile(DYNAMIC_STYLE_SOURCE, {
            apiVersion: 1,
            sourcePath: "dyn.chart.ts",
        });
        expect(manifest.plots).toHaveLength(1);
        expect(manifest.plots?.[0].kind).toBe("line");
        expect(manifest.plots?.[0].title).toBeUndefined();
    });

    it("records defaultVisible for literal plot and hline visibility opts", async () => {
        const { manifest } = await compile(VISIBLE_SOURCE, {
            apiVersion: 1,
            sourcePath: "visible.chart.ts",
        });
        expect(manifest.plots).toHaveLength(7);
        // literal false / true ⇒ explicit static hint.
        expect(manifest.plots?.[0].defaultVisible).toBe(false);
        expect(manifest.plots?.[1].defaultVisible).toBe(true);
        // input-driven `{ visible: inputs.showSlope }` ⇒ resolved per run at
        // runtime; no static hint, but the slot is still listed with a slotId.
        expect(manifest.plots?.[2].defaultVisible).toBeUndefined();
        expect("defaultVisible" in (manifest.plots?.[2] ?? {})).toBe(false);
        expect(manifest.plots?.[2].slotId).toMatch(/^visible\.chart\.ts:\d+:\d+#0$/);
        // plain plot ⇒ byte-identical (no defaultVisible key at all).
        expect("defaultVisible" in (manifest.plots?.[3] ?? {})).toBe(false);
        expect(manifest.plots?.[4]).toMatchObject({
            kind: "horizontal-line",
            defaultVisible: false,
        });
        expect(manifest.plots?.[5]).toMatchObject({
            kind: "horizontal-line",
            defaultVisible: true,
        });
        expect("defaultVisible" in (manifest.plots?.[6] ?? {})).toBe(false);
    });

    it("survives a JSON round-trip unchanged", async () => {
        const { manifest } = await compile(PLOTS_SOURCE, {
            apiVersion: 1,
            sourcePath: "plots.chart.ts",
        });
        const roundTripped = JSON.parse(JSON.stringify(manifest.plots));
        expect(roundTripped).toEqual(manifest.plots);
    });

    it("round-trips overlay: false through the compiled bundle's __manifest", async () => {
        const source = `
import { defineIndicator, plot } from "@invinite-org/chartlang-core";
export default defineIndicator({
    name: "rsi-subpane",
    apiVersion: 1,
    overlay: false,
    compute: ({ bar }) => { plot(bar.close); },
});
`;
        const result = await compile(source, {
            apiVersion: 1,
            sourcePath: "rsi-subpane.chart.ts",
        });
        expect(result.manifest.overlay).toBe(false);
        const dataUrl = `data:text/javascript;charset=utf-8,${encodeURIComponent(result.moduleSource)}`;
        const mod = (await import(/* @vite-ignore */ dataUrl)) as {
            readonly __manifest: { readonly overlay?: boolean };
        };
        expect(mod.__manifest.overlay).toBe(false);
    });

    it("round-trips overlay: true through the compiled bundle's __manifest", async () => {
        const source = `
import { defineIndicator, plot } from "@invinite-org/chartlang-core";
export default defineIndicator({
    name: "overlay-true",
    apiVersion: 1,
    overlay: true,
    compute: ({ bar }) => { plot(bar.close); },
});
`;
        const result = await compile(source, {
            apiVersion: 1,
            sourcePath: "overlay-true.chart.ts",
        });
        expect(result.manifest.overlay).toBe(true);
        const dataUrl = `data:text/javascript;charset=utf-8,${encodeURIComponent(result.moduleSource)}`;
        const mod = (await import(/* @vite-ignore */ dataUrl)) as {
            readonly __manifest: { readonly overlay?: boolean };
        };
        expect(mod.__manifest.overlay).toBe(true);
    });

    it("omits overlay from the compiled __manifest when not declared", async () => {
        const source = `
import { defineIndicator, plot } from "@invinite-org/chartlang-core";
export default defineIndicator({
    name: "no-overlay",
    apiVersion: 1,
    compute: ({ bar }) => { plot(bar.close); },
});
`;
        const result = await compile(source, {
            apiVersion: 1,
            sourcePath: "no-overlay.chart.ts",
        });
        expect(result.manifest.overlay).toBeUndefined();
        expect("overlay" in result.manifest).toBe(false);
        const dataUrl = `data:text/javascript;charset=utf-8,${encodeURIComponent(result.moduleSource)}`;
        const mod = (await import(/* @vite-ignore */ dataUrl)) as {
            readonly __manifest: Record<string, unknown>;
        };
        expect("overlay" in mod.__manifest).toBe(false);
    });

    it("orders plots by source position for any shuffle of the callsites", async () => {
        await fc.assert(
            fc.asyncProperty(
                fc.shuffledSubarray(["a", "b", "c", "d"], { minLength: 4, maxLength: 4 }),
                async (order) => {
                    /* per-run compile is esbuild-bound (~1s); keep numRuns low */
                    const callByLabel: Record<string, string> = {
                        a: "plot(bar.close);",
                        b: 'plot(bar.open, { title: "O" });',
                        c: "hline(50);",
                        d: 'plot(bar.high, { style: { kind: "step-line" } });',
                    };
                    const body = order.map((label) => callByLabel[label]).join("\n        ");
                    const source = `
import { defineIndicator, plot, hline } from "@invinite-org/chartlang-core";
export default defineIndicator({
    name: "Shuffle",
    apiVersion: 1,
    compute: ({ bar }) => {
        ${body}
    },
});
`;
                    const { manifest } = await compile(source, {
                        apiVersion: 1,
                        sourcePath: "shuffle.chart.ts",
                    });
                    expect(manifest.plots).toHaveLength(4);
                    const lines = (manifest.plots ?? []).map((s) => Number(s.slotId.split(":")[1]));
                    expect(lines).toEqual([...lines].sort((x, y) => x - y));
                },
            ),
            { numRuns: 6 },
        );
    }, 30000);
});

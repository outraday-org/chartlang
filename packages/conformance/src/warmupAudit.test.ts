// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

// Proves the compiler's warmup rules (`packages/compiler/src/analysis/taWarmup.ts`)
// against the runtime: every case is compiled, run over the golden bars, and its
// first values are compared with the offset its own manifest declares.

import type { Capabilities } from "@invinite-org/chartlang-adapter-kit";
import {
    type Bar,
    type CompiledScriptObject,
    STATEFUL_PRIMITIVES,
    type ScriptManifest,
    resolveWarmup,
} from "@invinite-org/chartlang-core";
import { beforeAll, describe, expect, it } from "vitest";

import { compile } from "../../compiler/src/api.js";
import { createScriptRunner } from "../../runtime/src/createScriptRunner.js";
import { type CompiledModuleExport, buildBundleFromModule } from "../../runtime/src/loadBundle.js";
import {
    BOOLEANS,
    CHAINS,
    EARLY,
    SEEDED,
    TOTALS,
    UNBOUNDED,
    WINDOWED,
    ZONES,
    one,
} from "./__fixtures__/taReads.js";
import { generateGoldenBars } from "./fixtures/generateGoldenBars.js";

const CAPABILITIES: Capabilities = {
    plots: new Set(["line"]),
    drawings: new Set(),
    alerts: new Set(),
    alertConditions: false,
    orders: false,
    logs: false,
    inputs: new Set(["int"]),
    intervals: [{ value: "1D", label: "1 day", group: "daily" }],
    multiTimeframe: false,
    multiSymbol: false,
    subPanes: 0,
    symInfoFields: new Set(),
    maxDrawingsPerScript: { lines: 0, labels: 0, boxes: 0, polylines: 0, other: 0 },
    maxLookback: 5_000,
    maxTickHz: 10,
};

const BARS: ReadonlyArray<Bar> = generateGoldenBars().slice(0, 400);
/** Start of the shortened history that windowed primitives must not notice. */
const RESTART = 120;

type Measured = Readonly<{
    manifest: ScriptManifest;
    outputs: ReadonlyArray<ReadonlyMap<number, number>>;
}>;

function script(body: string, inputs = ""): string {
    return `defineIndicator({
    name: "audit", apiVersion: 1, ${inputs}
    compute({ bar, inputs, ta, plot, time }) {
${body}
        void inputs; void ta; void time;
    },
})`;
}

async function load(source: string): Promise<CompiledModuleExport> {
    const { moduleSource } = await compile(
        `import { defineIndicator, input } from "@invinite-org/chartlang-core";\n${source}`,
        { apiVersion: 1, sourcePath: "audit.chart.ts" },
    );
    return import(
        /* @vite-ignore */ `data:text/javascript;charset=utf-8,${encodeURIComponent(moduleSource)}`
    );
}

/** Finite plot values by source line, then by bar. */
async function run(
    module: CompiledModuleExport,
    bars: ReadonlyArray<Bar>,
    inputOverrides: Readonly<Record<string, unknown>> = {},
): Promise<ReadonlyMap<number, ReadonlyMap<number, number>>> {
    const runner = createScriptRunner({
        compiled: buildBundleFromModule(module),
        capabilities: CAPABILITIES,
        inputOverrides,
    });
    await runner.onHistory([...bars]);
    const { plots } = runner.drain();
    await runner.dispose();
    const values = new Map<number, Map<number, number>>();
    for (const { slotId, bar, value } of plots) {
        if (typeof value !== "number" || !Number.isFinite(value) || bar === null) continue;
        const line = Number(/audit\.chart\.ts:(\d+):/.exec(slotId)?.[1]);
        const series = values.get(line) ?? new Map<number, number>();
        series.set(bar, value);
        values.set(line, series);
    }
    return values;
}

/**
 * Compile every read as an export of its own, tens to a file, so that each one
 * has its own manifest; run the file once.
 */
async function measure(
    reads: ReadonlyArray<Readonly<{ call: string; outputs: ReadonlyArray<string> }>>,
    bars: ReadonlyArray<Bar> = BARS,
): Promise<ReadonlyArray<Measured>> {
    const measured: Measured[] = [];
    for (let start = 0; start < reads.length; start += 40) {
        const batch = reads.slice(start, start + 40);
        let source = "";
        const lines = batch.map(({ call, outputs }, index) => {
            const members = outputs.length === 0 ? [""] : outputs.map((name) => `["${name}"]`);
            const plots = members.map(
                (member) =>
                    `        plot(read${member}, { title: "t${member.replace(/\W/g, "")}" });`,
            );
            source += `export const read${index} = ${script(
                [`        const read = ${call};`, ...plots].join("\n"),
            )};\n`;
            // The import line, then the lines written so far, up to the first plot.
            const last = source.split("\n").length;
            return members.map((_, output) => last - 3 - (members.length - 1 - output));
        });
        // The runtime sizes every export's history from the default export, so the
        // default has to read as deep as the deepest case.
        const module = await load(
            `${source}export default ${script("        plot(bar.close[10]);")};`,
        );
        const values = await run(module, bars);
        const [, ...manifests] = [module.__manifest].flat();
        batch.forEach((_, index) => {
            const manifest = manifests.find((entry) => entry?.exportName === `read${index}`);
            if (manifest === undefined) throw new Error(`no manifest for read${index}`);
            measured.push({
                manifest,
                outputs: (lines[index] ?? []).map((line) => values.get(line) ?? new Map()),
            });
        });
    }
    return measured;
}

const firstBar = (series: ReadonlyMap<number, number>): number => Math.min(...series.keys());

function declared({ manifest }: Measured): number {
    const offset = manifest.warmup?.offset;
    if (typeof offset !== "number") throw new Error("expected a constant offset");
    return offset;
}

describe("warmup rules against the runtime", () => {
    it("covers every ta.* primitive", () => {
        const calls = [
            ...[WINDOWED, SEEDED, TOTALS, EARLY].flat().map(({ call }) => call),
            ...UNBOUNDED.map(([call]) => call),
            ...BOOLEANS,
            ZONES,
        ];
        const audited = new Set(calls.map((call) => call.slice(0, call.indexOf("("))));
        const primitives = [...STATEFUL_PRIMITIVES]
            .map(({ name }) => name)
            .filter((name) => name.startsWith("ta."));
        expect([...audited].sort()).toEqual(primitives.sort());
    });

    it("declares exactly the bar of the first value", async () => {
        const cases = [...WINDOWED, ...SEEDED, ...TOTALS];
        const results = await measure(cases);
        results.forEach((result, index) => {
            const call = cases[index]?.call;
            expect(result.manifest.warmup?.complete, call).toBe(true);
            expect(Math.max(...result.outputs.map(firstBar)), call).toBe(declared(result));
        });
    }, 120_000);

    it("needs no bar before the declared window", async () => {
        const full = await measure(WINDOWED);
        const restarted = await measure(WINDOWED, BARS.slice(RESTART));
        full.forEach((result, index) => {
            const offset = declared(result);
            result.outputs.forEach((series, output) => {
                const expected = series.get(RESTART + offset);
                const actual = restarted[index]?.outputs[output]?.get(offset);
                expect(actual, WINDOWED[index]?.call).toBeCloseTo(expected ?? Number.NaN, 5);
            });
        });
    }, 120_000);

    it("lists every primitive that emits before it is warm", async () => {
        const results = await measure(EARLY);
        results.forEach((result, index) => {
            const entry = EARLY[index];
            expect(result.manifest.warmup?.complete, entry?.call).toBe(true);
            expect(result.outputs.map(firstBar), entry?.call).toEqual(entry?.early?.firstAt);
            expect(Math.min(...result.outputs.map(firstBar)), entry?.call).toBeLessThan(
                declared(result),
            );
        });
    }, 120_000);

    it("adds up chained reads", async () => {
        const results = await measure(CHAINS.map(([call]) => ({ call, outputs: one })));
        results.forEach((result, index) => {
            const [call, offset, first = offset] = CHAINS[index] ?? ["", Number.NaN];
            expect(result.manifest.warmup, call).toEqual({ offset, complete: true });
            expect(result.outputs.map(firstBar), call).toEqual([first]);
        });
    }, 120_000);

    it("states a true lower bound where none is enough", async () => {
        const results = await measure(UNBOUNDED.map(([call, outputs]) => ({ call, outputs })));
        results.forEach((result, index) => {
            const call = UNBOUNDED[index]?.[0];
            expect(result.manifest.warmup?.complete, call).toBe(false);
            expect(Math.max(...result.outputs.map(firstBar)), call).toBeGreaterThanOrEqual(
                declared(result),
            );
        });
    }, 120_000);

    it("bounds the first ready frame of the zones from above", async () => {
        const [zones] = await measure([
            { call: `(${ZONES}.frame.status === "ready" ? 1 : Number.NaN)`, outputs: one },
        ]);
        if (zones === undefined) throw new Error("not measured");
        expect(zones.manifest.warmup).toEqual({ offset: 30 + 2 + 3 + 6, complete: true });
        expect(Math.max(...zones.outputs.map(firstBar))).toBeLessThanOrEqual(declared(zones));
    }, 60_000);
});

describe("warmup of boolean results", () => {
    const close = BARS.map((bar) => Number(bar.close));
    const sma = (index: number): number =>
        index < 8 ? Number.NaN : close.slice(index - 8, index + 1).reduce((a, b) => a + b, 0) / 9;
    const above = (index: number): boolean => close[index] > sma(index);
    const below = (index: number): boolean => close[index] < sma(index);
    const steps = (index: number, length: number, sign: number): boolean =>
        index >= length &&
        Array.from({ length }, (_, back) => close[index - back] - close[index - back - 1]).every(
            (step) => step * sign > 0,
        );
    const crossover = (i: number): boolean => above(i) && close[i - 1] <= sma(i - 1);
    const crossunder = (i: number): boolean => below(i) && close[i - 1] >= sma(i - 1);
    const expected: ReadonlyArray<readonly [number, (index: number) => boolean]> = [
        [9, crossover],
        [9, crossunder],
        [9, (i) => crossover(i) || crossunder(i)],
        [3, (i) => steps(i, 3, 1)],
        [2, (i) => steps(i, 2, -1)],
    ];

    it("matches a hand-computed series and is never true while cold", async () => {
        const results = await measure(
            BOOLEANS.map((call) => ({ call: `(${call}.current ? 1 : 0)`, outputs: one })),
        );
        results.forEach((result, index) => {
            const [offset, truth] = expected[index] ?? [Number.NaN, () => false];
            expect(result.manifest.warmup, BOOLEANS[index]).toEqual({ offset, complete: true });
            const actual = [...(result.outputs[0]?.values() ?? [])];
            expect(actual, BOOLEANS[index]).toEqual(close.map((_, i) => Number(truth(i))));
            expect(actual.indexOf(1), BOOLEANS[index]).toBeGreaterThanOrEqual(offset);
        });
    }, 60_000);
});

describe("warmup that follows an input", () => {
    let module: CompiledModuleExport;
    let manifest: ScriptManifest;

    beforeAll(async () => {
        module = await load(
            `export default ${script(
                "        plot(ta.sma(ta.rsi(bar.close, inputs.len), 4));",
                "inputs: { len: input.int(14, { min: 2, max: 50 }) },",
            )};`,
        );
        const bundle = buildBundleFromModule(module);
        const primary: CompiledScriptObject = "primary" in bundle ? bundle.primary : bundle;
        manifest = primary.manifest;
    }, 60_000);

    it.each([
        ["the default", {}, 18],
        ["an override", { len: 30 }, 34],
        ["an override above max, which the runtime does not clamp", { len: 80 }, 84],
        ["an override of the wrong type", { len: "30" }, 18],
    ])("%s", async (_name, inputs, bars) => {
        expect(resolveWarmup(manifest, inputs)).toEqual({ bars, complete: true, capped: false });
        const [series] = (await run(module, BARS, inputs)).values();
        expect(firstBar(series ?? new Map())).toBe(bars - 1);
    });
});

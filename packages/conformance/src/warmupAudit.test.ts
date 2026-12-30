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
import { generateGoldenBars } from "./fixtures/generateGoldenBars.js";

type Case = Readonly<{
    call: string;
    /** Result members to plot; none for a primitive that returns one series. */
    outputs: ReadonlyArray<string>;
    /**
     * Bar of the first value per output, where it is not the declared offset. Also
     * the evidence for the `@warmup` tag, which states the first value.
     */
    early?: Readonly<{ because: string; firstAt: ReadonlyArray<number> }>;
    /** The value depends on nothing before the declared window. */
    windowed?: boolean;
}>;

const one: ReadonlyArray<string> = [];

/** Finite windows: first value at the offset, and no memory of earlier bars. */
const WINDOWED: ReadonlyArray<Case> = [
    ...[7, 14].flatMap((length) => [
        ...[
            "sma",
            "stdev",
            "bbPercentB",
            "bbw",
            "highest",
            "lowest",
            "highestbars",
            "lowestbars",
            "wma",
            "vwma",
            "hma",
            "alma",
            "lsma",
            "cci",
            "dpo",
            "median",
            "trendStrengthIndex",
            "cmo",
            "momentum",
            "roc",
            "historicalVolatility",
        ].map((name) => ({ call: `ta.${name}(bar.close, ${length})`, outputs: one })),
        ...["williamsR", "cmf", "mfi", "eom", "aroonOsc"].map((name) => ({
            call: `ta.${name}(${length})`,
            outputs: one,
        })),
        { call: `ta.bb(bar.close, ${length})`, outputs: ["upper", "middle", "lower"] },
        { call: `ta.donchian(${length})`, outputs: ["upper", "middle", "lower"] },
        { call: `ta.vortex(${length})`, outputs: ["plus", "minus"] },
        { call: `ta.aroon(${length})`, outputs: ["up", "down"] },
    ]),
    // The last window of `hma` is rounded, not raised, to whole bars.
    ...[5, 10, 20].map((length) => ({ call: `ta.hma(bar.close, ${length})`, outputs: one })),
    { call: "ta.change(bar.close)", outputs: one },
    { call: "ta.change(bar.close, { length: 5 })", outputs: one },
    { call: "ta.envelope(bar.close)", outputs: ["upper", "middle", "lower"] },
    { call: "ta.envelope(bar.close, { length: 7 })", outputs: ["upper", "middle", "lower"] },
    { call: "ta.maRibbon(bar.close)", outputs: ["ma_10", "ma_50"] },
    { call: "ta.maRibbon(bar.close, { lengths: [5, 9] })", outputs: ["ma_5", "ma_9"] },
    { call: "ta.ao()", outputs: one },
    { call: "ta.ao({ fastLength: 9, slowLength: 4 })", outputs: one },
    { call: "ta.stoch()", outputs: ["k", "d"] },
    { call: "ta.stoch({ kLength: 7, kSmoothing: 2, dLength: 4 })", outputs: ["k", "d"] },
    { call: "ta.coppock(bar.close)", outputs: one },
    { call: "ta.coppock(bar.close, { roc1Length: 9, roc2Length: 4, wmaLength: 5 })", outputs: one },
    { call: "ta.kst(bar.close)", outputs: ["kst", "signal"] },
    {
        call: "ta.kst(bar.close, { roc1Length: 5, roc1Smooth: 41, signalLength: 4 })",
        outputs: ["kst", "signal"],
    },
    { call: "ta.rvgi()", outputs: ["rvgi", "signal"] },
    { call: "ta.rvgi({ length: 5 })", outputs: ["rvgi", "signal"] },
    { call: "ta.ichimoku()", outputs: ["tenkan", "kijun", "senkouA", "senkouB", "chikou"] },
    {
        call: "ta.ichimoku({ conversionLength: 30, baseLength: 5, leadingSpanBLength: 10, displacement: 4 })",
        outputs: ["tenkan", "kijun", "senkouA", "senkouB", "chikou"],
    },
    { call: "ta.vol()", outputs: one },
    { call: "ta.bop()", outputs: one },
];

/**
 * The first value waits for a full window, but keeps a trace of the bar history
 * started at: the averages are recursive, and the first true range has no prior
 * close to compare with.
 */
const SEEDED: ReadonlyArray<Case> = [
    ...[7, 14].flatMap((length) => [
        ...["smma", "mcginley", "rsi"].map((name) => ({
            call: `ta.${name}(bar.close, ${length})`,
            outputs: one,
        })),
        { call: `ta.atr(${length})`, outputs: one },
        { call: `ta.chop(${length})`, outputs: one },
        { call: `ta.adx(${length})`, outputs: one },
        { call: `ta.dmi(${length})`, outputs: ["plusDi", "minusDi"] },
        // `bull` / `bear` are left out: NaN while the trend points the other way.
        { call: `ta.supertrend({ length: ${length} })`, outputs: ["line", "direction"] },
    ]),
    { call: "ta.ultimateOsc()", outputs: one },
    { call: "ta.ultimateOsc({ shortLength: 3, mediumLength: 5, longLength: 9 })", outputs: one },
    { call: "ta.supertrend()", outputs: ["line", "direction"] },
    { call: "ta.adx(7, { smoothing: 5 })", outputs: one },
    { call: "ta.kama(bar.close)", outputs: one },
    { call: "ta.kama(bar.close, { length: 6 })", outputs: one },
    { call: "ta.volatilityStop()", outputs: ["value", "direction"] },
    { call: "ta.volatilityStop({ length: 5 })", outputs: ["value", "direction"] },
    { call: "ta.chandelier()", outputs: ["long", "short"] },
    { call: "ta.chandelier({ length: 5 })", outputs: ["long", "short"] },
    { call: "ta.chandeKrollStop()", outputs: ["long", "short"] },
    { call: "ta.chandeKrollStop({ length: 5, smoothingLength: 4 })", outputs: ["long", "short"] },
];

/** Running totals: finite at once, at a level that depends on where history starts. */
const TOTALS: ReadonlyArray<Case> = [
    ...["obv", "adl", "pvt", "nvi", "pvi", "netVolume", "vwap"].map((name) => ({
        call: `ta.${name}()`,
        outputs: one,
    })),
    { call: "ta.cum(bar.close)", outputs: one },
];

const recursive = "a recursive average emits from its first bar; the offset is its nominal length";
const seedless = (call: string, outputs: ReadonlyArray<string>, firstAt = 0): Case => ({
    call,
    outputs,
    early: {
        because: recursive,
        firstAt: (outputs.length === 0 ? [""] : outputs).map(() => firstAt),
    },
});

/** Finite before they are warm; each with the reason and the measured first value. */
const EARLY: ReadonlyArray<Case> = [
    ...[7, 14].flatMap((length) => [
        ...["ema", "dema", "tema"].map((name) => seedless(`ta.${name}(bar.close, ${length})`, one)),
        // One prior source, then three EMAs that emit at once.
        seedless(`ta.trix(bar.close, ${length})`, ["trix", "signal"], 1),
        // The deviation window, then an EMA that emits at once.
        seedless(`ta.rvi(bar.close, ${length})`, one, length - 1),
    ]),
    ...["macd", "ppo"].flatMap((name) => [
        seedless(`ta.${name}(bar.close)`, [name, "signal", "hist"]),
        seedless(`ta.${name}(bar.close, { fastLength: 3, slowLength: 7, signalLength: 4 })`, [
            name,
            "signal",
            "hist",
        ]),
    ]),
    seedless("ta.pvo()", ["pvo", "signal", "hist"]),
    seedless("ta.pvo({ fastLength: 9, slowLength: 7, signalLength: 4 })", [
        "pvo",
        "signal",
        "hist",
    ]),
    seedless("ta.klinger()", ["klinger", "signal"]),
    seedless("ta.klinger({ fastLength: 5, slowLength: 9, signalLength: 4 })", [
        "klinger",
        "signal",
    ]),
    seedless("ta.chaikinOsc()", one),
    seedless("ta.chaikinOsc({ fastLength: 5, slowLength: 21 })", one),
    seedless("ta.tsi(bar.close)", ["tsi", "signal"], 1),
    seedless(
        "ta.tsi(bar.close, { firstSmoothing: 6, secondSmoothing: 4, signalLength: 3 })",
        ["tsi", "signal"],
        1,
    ),
    // Both smoothing stages are seeded, only the signal EMA is not.
    seedless("ta.pmo(bar.close)", ["pmo", "signal"], 54),
    seedless("ta.pmo(bar.close, { firstSmoothing: 6, secondSmoothing: 4 })", ["pmo", "signal"], 9),
    seedless("ta.smi()", ["smi", "signal"], 9),
    seedless("ta.smi({ kLength: 6, firstSmoothing: 4, secondSmoothing: 7 })", ["smi", "signal"], 5),
    seedless("ta.massIndex()", one, 24),
    seedless("ta.massIndex({ emaLength: 4, sumLength: 6 })", one, 5),
    seedless("ta.envelope(bar.close, { maType: 'ema' })", ["upper", "middle", "lower"]),
    seedless("ta.maRibbon(bar.close, { lengths: [5, 9], maType: 'ema' })", ["ma_5", "ma_9"]),
    ...(
        [
            ["", 20],
            ["{ length: 7 }", 7],
        ] as const
    ).map(([options, length]) => ({
        call: `ta.keltner(${options})`,
        outputs: ["upper", "middle", "lower"],
        early: {
            because: "`middle` is a bare EMA; the bands wait for the ATR",
            firstAt: [length - 1, 0, length - 1],
        },
    })),
    ...(
        [
            ["", 17, 19],
            [", { rsiLength: 5, stochLength: 6, kSmoothing: 2, dSmoothing: 4 }", 7, 10],
        ] as const
    ).map(([options, k, d]) => ({
        call: `ta.stochRsi(bar.close${options})`,
        outputs: ["k", "d"],
        early: {
            because: "the high / low of the RSI skip NaN, so they start with a partial window",
            firstAt: [k, d],
        },
    })),
    {
        call: "ta.ultimateOsc({ shortLength: 9, mediumLength: 5, longLength: 3 })",
        outputs: one,
        early: { because: "only `longLength` gates the first value", firstAt: [2] },
    },
    ...[7, 14].map((length) => ({
        call: `ta.ulcerIndex(bar.close, ${length})`,
        outputs: one,
        early: {
            because: "averages the drawdowns that exist; they start after the rolling high",
            firstAt: [length - 1],
        },
    })),
    ...["", ", { rsiLength: 20, rocLength: 9 }"].map((options) => ({
        call: `ta.connorsRsi(bar.close${options})`,
        outputs: one,
        early: { because: "averages the parts that exist", firstAt: [1] },
    })),
    ...[7, 9].map((length) => ({
        call: `ta.fisher(${length})`,
        outputs: ["fisher", "trigger"],
        early: { because: "`trigger` reads the zero seed first", firstAt: [length - 1, 1] },
    })),
    {
        call: "ta.psar()",
        outputs: ["sar", "direction"],
        early: { because: "bar 0 emits the seed, bar 1 decides the direction", firstAt: [0, 0] },
    },
    {
        call: "ta.nz(ta.sma(bar.close, 7).current, -1)",
        outputs: one,
        early: { because: "a placeholder until its source is warm", firstAt: [0] },
    },
];

/** Chained reads: `[expression, expected offset]`. */
const CHAINS: ReadonlyArray<readonly [string, number, number?]> = [
    ["ta.sma(ta.rsi(bar.close, 14), 9)", 22],
    ["ta.rsi(ta.sma(bar.close, 5), 14)", 18],
    ["ta.stochRsi(ta.sma(bar.close, 5)).d", 35, 23],
    ["ta.ema(ta.macd(bar.close).hist, 5)", 37, 0],
    ["ta.sma(ta.sma(bar.close, 20).current + ta.sma(bar.close, 30).current, 4)", 32],
    ["ta.sma(bar.close, 20)[5]", 24],
    // Windows that skip NaN start early behind a cold source.
    ["ta.highest(ta.sma(bar.close, 6), 7)", 11, 6],
];

/** `[call, outputs]`: only a lower bound exists. */
const UNBOUNDED: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
    ["ta.valuewhen(ta.crossover(bar.close, ta.sma(bar.close, 9)), bar.close)", one],
    ["ta.barssince(ta.crossover(bar.close, ta.sma(bar.close, 9)))", one],
    ["ta.zigZag()", ["value", "direction"]],
    ["ta.anchoredVwap(1700345600000)", one],
    ["ta.pivotsHighLow()", ["high", "low", "nearestUnbrokenHigh", "nearestUnbrokenLow"]],
    ["ta.williamsFractal()", ["up", "down", "lastUp", "lastDown"]],
    ["ta.williamsFractal({ length: 4 })", ["up", "down", "lastUp", "lastDown"]],
    ["ta.adr()", one],
    ["ta.adr({ length: 5 })", one],
    ["ta.pivotsStandard()", ["pp", "r3", "s3"]],
    ["ta.anchoredVolumeProfile({ anchor: time.timestamp(2023, 11, 20) })", ["poc"]],
    [
        "ta.fixedRangeVolumeProfile({ from: time.timestamp(2023, 11, 20), to: time.timestamp(2023, 12, 20) })",
        ["poc"],
    ],
    ["ta.sessionVolumeProfile()", ["poc"]],
    ["ta.visibleRangeVolumeProfile()", ["poc"]],
];

/** Checked by hand-computed first `true`, see the last test. */
const BOOLEANS: ReadonlyArray<string> = [
    "ta.crossover(bar.close, ta.sma(bar.close, 9))",
    "ta.crossunder(bar.close, ta.sma(bar.close, 9))",
    "ta.cross(bar.close, ta.sma(bar.close, 9))",
    "ta.rising(bar.close, 3)",
    "ta.falling(bar.close, 2)",
];

const ZONES =
    "ta.supportResistanceZones({ lookback: 30, minSpan: 5, leftBars: 2, rightBars: 3, atrLength: 6 })";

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

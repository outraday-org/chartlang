// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

// Real calls of every `ta.*` primitive, by how their warmup behaves. Read by the
// warmup audit and by the live parity suite; both fail when a primitive of the
// registry has no call here.

export type Case = Readonly<{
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

export const one: ReadonlyArray<string> = [];

/** Finite windows: first value at the offset, and no memory of earlier bars. */
export const WINDOWED: ReadonlyArray<Case> = [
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
export const SEEDED: ReadonlyArray<Case> = [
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
export const TOTALS: ReadonlyArray<Case> = [
    ...["obv", "adl", "pvt", "nvi", "pvi", "netVolume", "vwap"].map((name) => ({
        call: `ta.${name}()`,
        outputs: one,
    })),
    { call: "ta.cum(bar.close)", outputs: one },
];

export const recursive =
    "a recursive average emits from its first bar; the offset is its nominal length";
export const seedless = (call: string, outputs: ReadonlyArray<string>, firstAt = 0): Case => ({
    call,
    outputs,
    early: {
        because: recursive,
        firstAt: (outputs.length === 0 ? [""] : outputs).map(() => firstAt),
    },
});

/** Finite before they are warm; each with the reason and the measured first value. */
export const EARLY: ReadonlyArray<Case> = [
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
export const CHAINS: ReadonlyArray<readonly [string, number, number?]> = [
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
export const UNBOUNDED: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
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
export const BOOLEANS: ReadonlyArray<string> = [
    "ta.crossover(bar.close, ta.sma(bar.close, 9))",
    "ta.crossunder(bar.close, ta.sma(bar.close, 9))",
    "ta.cross(bar.close, ta.sma(bar.close, 9))",
    "ta.rising(bar.close, 3)",
    "ta.falling(bar.close, 2)",
];

export const ZONES =
    "ta.supportResistanceZones({ lookback: 30, minSpan: 5, leftBars: 2, rightBars: 3, atrLength: 6 })";

/** Every read as `[call, result members]`. */
export const TA_READS: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
    ...[WINDOWED, SEEDED, TOTALS, EARLY]
        .flat()
        .map(({ call, outputs }) => [call, outputs] as const),
    ...CHAINS.map(([call]) => [call, one] as const),
    ...UNBOUNDED,
    ...BOOLEANS.map((call) => [`${call}.current ? 1 : 0`, one] as const),
    [`${ZONES}.frame.index`, one],
    [`${ZONES}.support1.lower`, one],
    [`${ZONES}.resistance1.upper`, one],
];

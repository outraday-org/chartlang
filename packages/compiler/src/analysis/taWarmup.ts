// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { WarmupExpr } from "@invinite-org/chartlang-core";

import { addWarmup, maxWarmup, scaleWarmup } from "./warmupExpr.js";

/**
 * The arguments of one `ta.*` call, as a warmup rule reads them. Lengths the
 * compiler cannot resolve answer their smallest possible value, and the caller
 * marks the result incomplete.
 *
 * @since 1.20
 * @stable
 * @example
 *     const own = (args: TaArgs) => addWarmup([args.length(1), -1]);
 *     void own;
 */
export type TaArgs = Readonly<{
    /** The length at a positional index. */
    length: (index: number) => WarmupExpr;
    /**
     * A numeric option of the object literal at a positional index. `fallback`
     * is the runtime's default, `least` the smallest legal value (default 1).
     */
    option: (index: number, name: string, fallback: WarmupExpr, least?: number) => WarmupExpr;
    /** The largest element of an array option. */
    largestOption: (index: number, name: string, fallback: number) => WarmupExpr;
    /** The bar count `ta.supportResistanceZones` replays, from its options' maxima. */
    zoneWarmup: () => number;
}>;

/**
 * How many bars one `ta.*` primitive needs.
 *
 * @since 1.20
 * @stable
 * @example
 *     const sma: TaWarmupRule = {
 *         sources: [0],
 *         own: (args) => addWarmup([args.length(1), -1]),
 *         bounded: true,
 *     };
 *     void sma;
 */
export type TaWarmupRule = Readonly<{
    /** Positional arguments that are series sources; their warmup is added. */
    sources: ReadonlyArray<number>;
    /**
     * Bars before the current one until every stage has a full window. This can
     * be later than the first finite value.
     */
    own: (args: TaArgs) => WarmupExpr;
    /** `false`: depends on the data, so only a lower bound exists. */
    bounded: boolean;
}>;

function rule(
    sources: ReadonlyArray<number>,
    own: TaWarmupRule["own"],
    bounded = true,
): TaWarmupRule {
    return Object.freeze({ sources: Object.freeze(sources), own, bounded });
}

/** `length` bars plus a constant; `length` is the positional argument `index`. */
function lengthPlus(index: number, constant: number): TaWarmupRule["own"] {
    return (args) => addWarmup([args.length(index), constant]);
}

/** The slower of two EMAs feeds a signal EMA: `max(fast, slow) − 1 + signal − 1`. */
function macdLike(options: number, fast: number, slow: number, signal: number) {
    return (args: TaArgs): WarmupExpr =>
        addWarmup([
            maxWarmup([
                args.option(options, "fastLength", fast),
                args.option(options, "slowLength", slow),
            ]),
            args.option(options, "signalLength", signal),
            -2,
        ]);
}

const none = (): WarmupExpr => 0;

/**
 * One rule per `ta.*` name in `STATEFUL_PRIMITIVES`. The runtime files under
 * `packages/runtime/src/ta/` are the source of every formula and default;
 * `packages/conformance/src/warmupAudit.test.ts` runs each rule against them.
 *
 * Recursive averages emit from their first bar. They count their nominal length
 * minus one, and stages that feed each other add up.
 *
 * `opts.offset` only shifts where a plot is drawn, so no rule reads it.
 *
 * @since 1.20
 * @stable
 * @example
 *     TA_WARMUP["ta.sma"].sources; // [0]
 */
export const TA_WARMUP: Readonly<Record<string, TaWarmupRule>> = Object.freeze({
    // One full window of `length` bars.
    "ta.sma": rule([0], lengthPlus(1, -1)),
    "ta.stdev": rule([0], lengthPlus(1, -1)),
    "ta.bb": rule([0], lengthPlus(1, -1)),
    "ta.bbPercentB": rule([0], lengthPlus(1, -1)),
    "ta.bbw": rule([0], lengthPlus(1, -1)),
    "ta.highest": rule([0], lengthPlus(1, -1)),
    "ta.lowest": rule([0], lengthPlus(1, -1)),
    "ta.highestbars": rule([0], lengthPlus(1, -1)),
    "ta.lowestbars": rule([0], lengthPlus(1, -1)),
    "ta.wma": rule([0], lengthPlus(1, -1)),
    "ta.vwma": rule([0], lengthPlus(1, -1)),
    // `opts.offset` of `ta.alma` is the Gaussian centre, not a shift.
    "ta.alma": rule([0], lengthPlus(1, -1)),
    "ta.lsma": rule([0], lengthPlus(1, -1)),
    "ta.cci": rule([0], lengthPlus(1, -1)),
    "ta.dpo": rule([0], lengthPlus(1, -1)),
    "ta.median": rule([0], lengthPlus(1, -1)),
    "ta.trendStrengthIndex": rule([0], lengthPlus(1, -1)),
    "ta.williamsR": rule([], lengthPlus(0, -1)),
    "ta.donchian": rule([], lengthPlus(0, -1)),
    "ta.cmf": rule([], lengthPlus(0, -1)),
    // The true range of the first bar is high − low, so no prior bar is needed.
    "ta.chop": rule([], lengthPlus(0, -1)),
    "ta.envelope": rule([0], (args) => addWarmup([args.option(1, "length", 20), -1])),
    "ta.maRibbon": rule([0], (args) => addWarmup([args.largestOption(1, "lengths", 50), -1])),

    // Recursive, but seeded with the average of the first `length` bars.
    "ta.smma": rule([0], lengthPlus(1, -1)),
    "ta.mcginley": rule([0], lengthPlus(1, -1)),
    "ta.atr": rule([], lengthPlus(0, -1)),
    "ta.chandelier": rule([], (args) => addWarmup([args.option(0, "length", 22), -1])),
    // `bull` and `bear` stay NaN while the trend points the other way; `line` and
    // `direction` do not.
    "ta.supertrend": rule([], (args) => addWarmup([args.option(0, "length", 10), -1])),

    // `length` changes from one bar to the next.
    "ta.rsi": rule([0], lengthPlus(1, 0)),
    "ta.cmo": rule([0], lengthPlus(1, 0)),
    "ta.momentum": rule([0], lengthPlus(1, 0)),
    "ta.roc": rule([0], lengthPlus(1, 0)),
    "ta.historicalVolatility": rule([0], lengthPlus(1, 0)),
    "ta.change": rule([0], (args) => args.option(1, "length", 1)),
    "ta.kama": rule([0], (args) => args.option(1, "length", 10)),
    "ta.mfi": rule([], lengthPlus(0, 0)),
    "ta.eom": rule([], lengthPlus(0, 0)),
    "ta.dmi": rule([], lengthPlus(0, 0)),
    "ta.vortex": rule([], lengthPlus(0, 0)),
    "ta.aroon": rule([], lengthPlus(0, 0)),
    "ta.aroonOsc": rule([], lengthPlus(0, 0)),
    // The first bar with an ATR only seeds the direction.
    "ta.volatilityStop": rule([], (args) => args.option(0, "length", 20)),
    // The DI lines need `length` changes, their average `smoothing` DX values.
    "ta.adx": rule([], (args) => addWarmup([args.length(0), args.option(1, "smoothing", 14), -1])),

    // Boolean results read `false`, not NaN, while they are cold.
    "ta.crossover": rule([0, 1], () => 1),
    "ta.crossunder": rule([0, 1], () => 1),
    "ta.cross": rule([0, 1], () => 1),
    "ta.rising": rule([0], lengthPlus(1, 0)),
    "ta.falling": rule([0], lengthPlus(1, 0)),

    // Recursive averages with one stage: nominal length − 1.
    "ta.ema": rule([0], lengthPlus(1, -1)),
    "ta.chaikinOsc": rule([], (args) =>
        addWarmup([
            maxWarmup([args.option(0, "fastLength", 3), args.option(0, "slowLength", 10)]),
            -1,
        ]),
    ),
    // `middle` alone would be one EMA; the ATR of the bands has the same length.
    "ta.keltner": rule([], (args) => addWarmup([args.option(0, "length", 20), -1])),
    // Two and three EMAs of the same length in a row.
    "ta.dema": rule([0], (args) => addWarmup([scaleWarmup(args.length(1), 2), -2])),
    "ta.tema": rule([0], (args) => addWarmup([scaleWarmup(args.length(1), 3), -3])),
    "ta.macd": rule([0], macdLike(1, 12, 26, 9)),
    "ta.ppo": rule([0], macdLike(1, 12, 26, 9)),
    "ta.pvo": rule([], macdLike(0, 12, 26, 9)),
    // Like MACD, one bar later: the volume force compares with a prior bar.
    "ta.klinger": rule([], (args) => addWarmup([macdLike(0, 34, 55, 13)(args), 1])),
    // A one-bar change, two EMAs in a row, then the signal EMA.
    "ta.tsi": rule([0], (args) =>
        addWarmup([
            args.option(1, "firstSmoothing", 25),
            args.option(1, "secondSmoothing", 13),
            args.option(1, "signalLength", 13),
            -2,
        ]),
    ),
    "ta.pmo": rule([0], (args) =>
        addWarmup([
            args.option(1, "firstSmoothing", 35),
            args.option(1, "secondSmoothing", 20),
            args.option(1, "signalLength", 10),
            -2,
        ]),
    ),
    // Three EMAs in a row, a one-bar change, then the signal EMA.
    "ta.trix": rule([0], (args) =>
        addWarmup([scaleWarmup(args.length(1), 3), args.option(2, "signalLength", 9), -3]),
    ),
    // The high/low window, two EMAs in a row, then the signal EMA.
    "ta.smi": rule([], (args) =>
        addWarmup([
            args.option(0, "kLength", 10),
            args.option(0, "firstSmoothing", 3),
            args.option(0, "secondSmoothing", 5),
            args.option(0, "dLength", 3),
            -4,
        ]),
    ),
    // Two EMAs in a row feed the sum window.
    "ta.massIndex": rule([], (args) =>
        addWarmup([
            scaleWarmup(args.option(0, "emaLength", 9), 2),
            args.option(0, "sumLength", 25),
            -3,
        ]),
    ),
    // The deviation window feeds an EMA of the same length.
    "ta.rvi": rule([0], (args) => addWarmup([scaleWarmup(args.length(1), 2), -2])),

    // Several windows.
    // `hma.ts` rounds the last window. The exact value needs a square root, so an
    // input length uses `2 * length`, which is never less.
    "ta.hma": rule([0], (args) => {
        const length = args.length(1);
        return typeof length === "number"
            ? length + Math.round(Math.sqrt(length)) - 2
            : scaleWarmup(length, 2);
    }),
    "ta.ao": rule([], (args) =>
        addWarmup([
            maxWarmup([args.option(0, "fastLength", 5), args.option(0, "slowLength", 34)]),
            -1,
        ]),
    ),
    "ta.stoch": rule([], (args) =>
        addWarmup([
            args.option(0, "kLength", 14),
            args.option(0, "kSmoothing", 3),
            args.option(0, "dLength", 3),
            -3,
        ]),
    ),
    // Emits early: the drawdowns from the rolling high fill a window of their own.
    "ta.ulcerIndex": rule([0], (args) => addWarmup([scaleWarmup(args.length(1), 2), -2])),
    // Emits early: the high/low of the RSI skip its NaN bars.
    "ta.stochRsi": rule([0], (args) =>
        addWarmup([
            args.option(1, "rsiLength", 14),
            args.option(1, "stochLength", 14),
            args.option(1, "kSmoothing", 3),
            args.option(1, "dSmoothing", 3),
            -3,
        ]),
    ),
    "ta.ultimateOsc": rule([], (args) =>
        addWarmup([
            maxWarmup([
                args.option(0, "shortLength", 7),
                args.option(0, "mediumLength", 14),
                args.option(0, "longLength", 28),
            ]),
            -1,
        ]),
    ),
    "ta.coppock": rule([0], (args) =>
        addWarmup([
            maxWarmup([args.option(1, "roc1Length", 11), args.option(1, "roc2Length", 14)]),
            args.option(1, "wmaLength", 10),
            -1,
        ]),
    ),
    // Emits early: averages the parts that exist. Streak and rate of change start
    // one bar after the source.
    "ta.connorsRsi": rule([0], (args) =>
        maxWarmup([
            args.option(1, "rsiLength", 3),
            addWarmup([args.option(1, "streakLength", 2), 1]),
            addWarmup([args.option(1, "rocLength", 100), 1]),
        ]),
    ),
    "ta.kst": rule([0], (args) =>
        addWarmup([
            maxWarmup([
                addWarmup([args.option(1, "roc1Length", 10), args.option(1, "roc1Smooth", 10)]),
                addWarmup([args.option(1, "roc2Length", 15), args.option(1, "roc2Smooth", 10)]),
                addWarmup([args.option(1, "roc3Length", 20), args.option(1, "roc3Smooth", 10)]),
                addWarmup([args.option(1, "roc4Length", 30), args.option(1, "roc4Smooth", 15)]),
            ]),
            args.option(1, "signalLength", 9),
            -2,
        ]),
    ),
    // `trigger` is the prior `fisher`; it emits early, with the zero seed.
    "ta.fisher": rule([], lengthPlus(0, 0)),
    // Two four-bar weightings around the `length` window.
    "ta.rvgi": rule([], (args) => addWarmup([args.option(0, "length", 10), 5])),
    "ta.chandeKrollStop": rule([], (args) =>
        addWarmup([args.option(0, "length", 10), args.option(0, "smoothingLength", 9), -2]),
    ),
    // The leading spans are read `displacement` bars late.
    "ta.ichimoku": rule([], (args) =>
        addWarmup([
            maxWarmup([
                args.option(0, "conversionLength", 9),
                args.option(0, "baseLength", 26),
                args.option(0, "leadingSpanBLength", 52),
            ]),
            args.option(0, "displacement", 26, 0),
            -1,
        ]),
    ),
    // The second bar decides the direction; the first one only seeds.
    "ta.psar": rule([], () => 1),
    // A constant upper bound from the inputs' maxima (`readZoneWarmup`), so it
    // does not follow input overrides.
    "ta.supportResistanceZones": rule([], (args) => args.zoneWarmup()),

    // These emit at once. The level of the running totals depends on where the
    // loaded history starts, that of `vwap` on where the session starts.
    "ta.obv": rule([], none),
    "ta.adl": rule([], none),
    "ta.pvt": rule([], none),
    "ta.nvi": rule([], none),
    "ta.pvi": rule([], none),
    "ta.netVolume": rule([], none),
    "ta.vwap": rule([], none),
    "ta.cum": rule([0], none),
    "ta.vol": rule([], none),
    "ta.bop": rule([], none),
    // Finite at once, but a placeholder until its source is warm.
    "ta.nz": rule([0], none),

    // Unbounded: wait for an event, an anchor or a range.
    "ta.valuewhen": rule([0, 1], none, false),
    "ta.barssince": rule([0], none, false),
    "ta.zigZag": rule([], none, false),
    "ta.anchoredVwap": rule([], none, false),
    "ta.anchoredVolumeProfile": rule([], none, false),
    "ta.fixedRangeVolumeProfile": rule([], none, false),
    "ta.sessionVolumeProfile": rule([], none, false),
    "ta.visibleRangeVolumeProfile": rule([], none, false),
    // NaN until a pivot occurs; the earliest one closes its window here.
    "ta.williamsFractal": rule([], (args) => scaleWarmup(args.option(0, "length", 2), 2), false),
    "ta.pivotsHighLow": rule(
        [],
        (args) => {
            const side = (name: string, shared: string): WarmupExpr =>
                args.option(0, name, args.option(0, shared, 4));
            return maxWarmup([
                addWarmup([
                    side("highLeftLength", "leftLength"),
                    side("highRightLength", "rightLength"),
                ]),
                addWarmup([
                    side("lowLeftLength", "leftLength"),
                    side("lowRightLength", "rightLength"),
                ]),
            ]);
        },
        false,
    ),
    // Whole UTC days, of which an intraday chart has many bars each.
    "ta.adr": rule([], (args) => args.option(0, "length", 14), false),
    "ta.pivotsStandard": rule([], () => 1, false),
});

// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import ts from "typescript";

/**
 * Virtual on-disk path the in-memory `@invinite-org/chartlang-core` ambient
 * declaration file is served from. Kept stable so the analysis passes can
 * detect callee declarations coming from core (vs. user-shadowed names).
 *
 * @since 0.1
 * @example
 *     import { CORE_MODULE_PATH } from "@invinite-org/chartlang-compiler/program";
 *     void CORE_MODULE_PATH;
 */
export const CORE_MODULE_PATH = "/__chartlang__/core.d.ts";

/**
 * Ambient `.d.ts` shim covering the exact `@invinite-org/chartlang-core`
 * surface the compiler needs for symbol resolution. Lives in-memory so the
 * compiler is deterministic and host-machine independent — no on-disk
 * resolution of `workspace:*` packages required.
 *
 * The shim mirrors the runtime types; it does NOT carry the throw-sentinel
 * bodies the real callable holes ship. That doesn't matter — the compiler
 * only does static analysis; it never executes script source.
 */
const CORE_AMBIENT_SHIM = `
declare module "@invinite-org/chartlang-core" {
    export type Time = number;
    export type Price = number;
    export type Volume = number;
    export type Color = string;
    export type GradientStop = Readonly<{ at: number; color: Color }>;
    export type LineStyle = "solid" | "dashed" | "dotted";
    export type AlertSeverity = "info" | "warning" | "critical";
    export type CapabilityId =
        | "indicators"
        | "drawings"
        | "alerts"
        | "alertConditions"
        | "orders";
    export type IntervalDescriptor = Readonly<{
        readonly value: string;
        readonly label: string;
        readonly group: string;
        readonly intervalSeconds?: number;
    }>;
    export type ValueFormat = "price" | "volume" | "percent" | "compact";
    export type ScaleAxis = "price" | "left" | "right" | "new";
    export type DrawingCounts = {
        readonly lines: number;
        readonly labels: number;
        readonly boxes: number;
        readonly polylines: number;
        readonly other: number;
    };
    export type ScriptOverrides = Readonly<{
        maxBarsBack?: number;
        format?: ValueFormat;
        precision?: number;
        scale?: ScaleAxis;
        requiresIntervals?: ReadonlyArray<string>;
        shortName?: string;
    }>;
    export type BarViewport = Readonly<{
        readonly fromTime: Time;
        readonly toTime: Time;
    }>;
    export type Bar = {
        readonly time: Time;
        readonly open: Price;
        readonly high: Price;
        readonly low: Price;
        readonly close: Price;
        readonly volume: Volume;
        readonly symbol: string;
        readonly interval: string;
        readonly hl2: Price;
        readonly hlc3: Price;
        readonly ohlc4: Price;
        readonly hlcc4: Price;
        /** Optional host-supplied per-bar VWAP; absent/null/<=0 falls back to hlc3. */
        readonly vwap?: Price | null | undefined;
        readonly viewport?: BarViewport;
        /** The host's real close instant for THIS bar; absent means absent. */
        readonly closeTime?: Time | undefined;
        point(offset: number, price: Price): WorldPoint;
    };
    export type Series<T> = {
        readonly current: T;
        readonly [n: number]: T;
        readonly length: number;
    };
    /**
     * A bar price field — both a scalar \`Price\` (\`bar.close * 2\`,
     * \`plot(bar.close)\`, \`ta.ema(bar.close, 12)\`) and an indexable
     * \`Series<Price>\` (\`bar.close[1]\`). Mirrors core's \`PriceSeries\`.
     */
    export type PriceSeries = Price & Series<Price>;
    /** Volume counterpart of \`PriceSeries\`. Mirrors core's \`VolumeSeries\`. */
    export type VolumeSeries = Volume & Series<Volume>;
    /**
     * A user-allocated, writable, indexable number series — the value half of
     * \`state.series(init)\`. Both a writable scalar slot (\`s.value = x\`) and
     * an indexable \`Series<number>\` (\`s[1]\`, \`s.current\`, \`+s\`). Mirrors
     * core's \`NumberSeriesSlot\`.
     */
    export type NumberSeriesSlot = MutableSlot<number> & Series<number>;
    /**
     * Boolean counterpart of \`NumberSeriesSlot\` — the value half of
     * \`state.boolSeries(init)\`. First-bar / out-of-range history reads are
     * \`false\` (Pine v6). Mirrors core's \`BoolSeriesSlot\`.
     */
    export type BoolSeriesSlot = MutableSlot<boolean> & Series<boolean>;
    /**
     * String counterpart of \`NumberSeriesSlot\` — the value half of
     * \`state.stringSeries(init)\`. First-bar / out-of-range history reads are
     * \`""\`. Mirrors core's \`StringSeriesSlot\`.
     */
    export type StringSeriesSlot = MutableSlot<string> & Series<string>;
    /**
     * The \`compute\`-facing bar (\`ComputeContext.bar\`): like \`Bar\` but the
     * OHLCV + derived fields are indexable \`PriceSeries\` / \`VolumeSeries\`.
     * Mirrors core's \`BarSeries\`.
     */
    export type BarSeries = Omit<
        Bar,
        "open" | "high" | "low" | "close" | "volume" | "hl2" | "hlc3" | "ohlc4" | "hlcc4"
    > & {
        readonly open: PriceSeries;
        readonly high: PriceSeries;
        readonly low: PriceSeries;
        readonly close: PriceSeries;
        readonly volume: VolumeSeries;
        readonly hl2: PriceSeries;
        readonly hlc3: PriceSeries;
        readonly ohlc4: PriceSeries;
        readonly hlcc4: PriceSeries;
    };
    /**
     * A \`ta.*\` source-position argument. The runtime
     * (\`packages/runtime/src/ta/lib/sourceValue.ts\`) accepts either a
     * series reference or a scalar; the script-author surface mirrors
     * that contract so \`ta.ema(bar.close, 12)\` and
     * \`ta.ema(other, 12)\` (series) both typecheck — \`bar.close\` is now a
     * \`PriceSeries\` (\`Price & Series<Price>\`), assignable as both.
     */
    export type ScalarOrSeries = Series<number> | number;
    export type SmaOpts = Readonly<{ offset?: number }>;
    export type EmaOpts = Readonly<{ offset?: number }>;
    export type StdevOpts = Readonly<{ biased?: boolean; offset?: number }>;
    export type BbOpts = Readonly<{ multiplier?: number; offset?: number }>;
    export type RsiOpts = Readonly<{ offset?: number }>;
    export type MacdOpts = Readonly<{
        fastLength?: number;
        slowLength?: number;
        signalLength?: number;
        offset?: number;
    }>;
    export type AtrOpts = Readonly<{ offset?: number }>;
    export type CrossoverOpts = Readonly<{ offset?: number }>;
    export type CrossunderOpts = Readonly<{ offset?: number }>;
    export type HighestOpts = Readonly<{ offset?: number }>;
    export type LowestOpts = Readonly<{ offset?: number }>;
    export type HighestbarsOpts = Readonly<{ offset?: number }>;
    export type LowestbarsOpts = Readonly<{ offset?: number }>;
    export type ChangeOpts = Readonly<{ length?: number; offset?: number }>;
    export type RisingOpts = Readonly<Record<string, never>>;
    export type FallingOpts = Readonly<Record<string, never>>;
    export type CrossOpts = Readonly<Record<string, never>>;
    export type CumOpts = Readonly<Record<string, never>>;
    export type PlotLineStyle = "line" | "step" | "dashed" | "circles" | "cross";
    export type WmaOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type VwmaOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type HmaOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type SmmaOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type DemaOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type TemaOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type KamaOpts = Readonly<{
        length?: number;
        fastLength?: number;
        slowLength?: number;
        offset?: number;
        lineStyle?: PlotLineStyle;
    }>;
    export type AlmaOpts = Readonly<{
        offset?: number;
        sigma?: number;
        barShift?: number;
        lineStyle?: PlotLineStyle;
    }>;
    export type LsmaOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type McginleyOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type MaTypeNoVolume = "sma" | "ema" | "wma" | "smma";
    export type MaRibbonOpts = Readonly<{
        lengths?: ReadonlyArray<number>;
        maType?: MaTypeNoVolume;
        offset?: number;
        outputs?: Readonly<Record<string, { lineStyle?: PlotLineStyle }>>;
    }>;
    export type MaRibbonResult = Readonly<Record<string, Series<number>>>;
    export type AoOpts = Readonly<{
        fastLength?: number;
        slowLength?: number;
        offset?: number;
        lineStyle?: PlotLineStyle;
    }>;
    export type CmoOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type MomentumOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type RocOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type CciOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type StochOpts = Readonly<{
        kLength?: number;
        kSmoothing?: number;
        dLength?: number;
        offset?: number;
    }>;
    export type WilliamsROpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type StochResult = Readonly<{
        k: Series<number>;
        d: Series<number>;
    }>;
    export type StochRsiOpts = Readonly<{
        rsiLength?: number;
        stochLength?: number;
        kSmoothing?: number;
        dSmoothing?: number;
        offset?: number;
    }>;
    export type StochRsiResult = Readonly<{
        k: Series<number>;
        d: Series<number>;
    }>;
    export type UltimateOscOpts = Readonly<{
        shortLength?: number;
        mediumLength?: number;
        longLength?: number;
        offset?: number;
        lineStyle?: PlotLineStyle;
    }>;
    export type CoppockOpts = Readonly<{
        roc1Length?: number;
        roc2Length?: number;
        wmaLength?: number;
        offset?: number;
        lineStyle?: PlotLineStyle;
    }>;
    export type PpoOpts = Readonly<{
        fastLength?: number;
        slowLength?: number;
        signalLength?: number;
        offset?: number;
    }>;
    export type PpoResult = Readonly<{
        ppo: Series<number>;
        signal: Series<number>;
        hist: Series<number>;
    }>;
    export type DpoOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type ConnorsRsiOpts = Readonly<{
        rsiLength?: number;
        streakLength?: number;
        rocLength?: number;
        offset?: number;
    }>;
    export type KstOpts = Readonly<{
        roc1Length?: number;
        roc2Length?: number;
        roc3Length?: number;
        roc4Length?: number;
        roc1Smooth?: number;
        roc2Smooth?: number;
        roc3Smooth?: number;
        roc4Smooth?: number;
        signalLength?: number;
        offset?: number;
    }>;
    export type KstResult = Readonly<{
        kst: Series<number>;
        signal: Series<number>;
    }>;
    export type FisherOpts = Readonly<{ offset?: number }>;
    export type FisherResult = Readonly<{
        fisher: Series<number>;
        trigger: Series<number>;
    }>;
    export type KlingerOpts = Readonly<{
        fastLength?: number;
        slowLength?: number;
        signalLength?: number;
        offset?: number;
    }>;
    export type KlingerResult = Readonly<{
        klinger: Series<number>;
        signal: Series<number>;
    }>;
    export type RvgiOpts = Readonly<{
        length?: number;
        offset?: number;
    }>;
    export type RvgiResult = Readonly<{
        rvgi: Series<number>;
        signal: Series<number>;
    }>;
    export type AroonOpts = Readonly<{
        offset?: number;
        outputs?: Readonly<Record<"up" | "down", { lineStyle?: PlotLineStyle }>>;
    }>;
    export type AroonOscOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type VolOpts = Readonly<{ offset?: number }>;
    export type VwapOpts = Readonly<{
        source?: "hlc3" | "close" | "hl2" | "ohlc4" | "hlcc4";
        offset?: number;
    }>;
    export type AnchoredVwapOpts = Readonly<{
        source?: "hlc3" | "close" | "hl2" | "ohlc4" | "hlcc4";
        offset?: number;
    }>;
    export type VisibleRangeVolumeProfileOpts = Readonly<{
        rowSize?: number;
        valueAreaPct?: number;
        offset?: number;
        bucketColor?: string;
    }>;
    export type VisibleRangeVolumeProfileResult = Readonly<{
        poc: Series<number>;
        valHigh: Series<number>;
        valLow: Series<number>;
        buckets: ReadonlyArray<Readonly<{ price: number; volume: number; color?: string }>>;
    }>;
    export type AnchoredVolumeProfileOpts = Readonly<{
        anchor: Time;
        rowSize?: number;
        valueAreaPct?: number;
        offset?: number;
        bucketColor?: string;
    }>;
    export type SessionVolumeProfileOpts = Readonly<{
        rowSize?: number;
        valueAreaPct?: number;
        offset?: number;
        bucketColor?: string;
        sessionStart?: Time;
    }>;
    export type SessionVolumeProfileResult = Readonly<{
        poc: Series<number>;
        valHigh: Series<number>;
        valLow: Series<number>;
        buckets: ReadonlyArray<Readonly<{ price: number; volume: number; color?: string }>>;
    }>;
    export type FixedRangeVolumeProfileOpts = Readonly<{
        from: Time;
        to: Time;
        rowSize?: number;
        valueAreaPct?: number;
        offset?: number;
        bucketColor?: string;
    }>;
    export type FixedRangeVolumeProfileResult = Readonly<{
        poc: Series<number>;
        valHigh: Series<number>;
        valLow: Series<number>;
        buckets: ReadonlyArray<Readonly<{ price: number; volume: number; color?: string }>>;
    }>;
    export type AnchoredVolumeProfileResult = Readonly<{
        poc: Series<number>;
        valHigh: Series<number>;
        valLow: Series<number>;
        buckets: ReadonlyArray<Readonly<{ price: number; volume: number; color?: string }>>;
    }>;
    export type ObvOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type AdlOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type BopOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type CmfOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type ChaikinOscOpts = Readonly<{
        fastLength?: number;
        slowLength?: number;
        offset?: number;
    }>;
    export type MfiOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type NetVolumeOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type PvoOpts = Readonly<{
        fastLength?: number;
        slowLength?: number;
        signalLength?: number;
        offset?: number;
    }>;
    export type PvoResult = Readonly<{
        pvo: Series<number>;
        signal: Series<number>;
        hist: Series<number>;
    }>;
    export type PvtOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type EomOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type NviOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type PviOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type PsarOpts = Readonly<{
        accelerationStart?: number;
        accelerationStep?: number;
        accelerationMax?: number;
        offset?: number;
    }>;
    export type PsarResult = Readonly<{
        sar: Series<number>;
        direction: Series<number>;
    }>;
    export type SupertrendOpts = Readonly<{
        length?: number;
        multiplier?: number;
        offset?: number;
    }>;
    export type SupertrendResult = Readonly<{
        line: Series<number>;
        direction: Series<number>;
        bull: Series<number>;
        bear: Series<number>;
    }>;
    export type ChandelierOpts = Readonly<{
        length?: number;
        multiplier?: number;
        offset?: number;
    }>;
    export type ChandelierResult = Readonly<{
        long: Series<number>;
        short: Series<number>;
    }>;
    export type ChandeKrollStopOpts = Readonly<{
        length?: number;
        multiplier?: number;
        smoothingLength?: number;
        offset?: number;
    }>;
    export type ChandeKrollStopResult = Readonly<{
        long: Series<number>;
        short: Series<number>;
    }>;
    export type WilliamsFractalOpts = Readonly<{
        length?: number;
        offset?: number;
    }>;
    export type WilliamsFractalResult = Readonly<{
        up: Series<number>;
        down: Series<number>;
        lastUp: Series<number>;
        lastDown: Series<number>;
    }>;
    export type ZigZagOpts = Readonly<{
        deviation?: number;
        depth?: number;
        offset?: number;
    }>;
    export type ZigZagResult = Readonly<{
        value: Series<number>;
        direction: Series<number>;
    }>;
    export type PivotsHighLowOpts = Readonly<{
        leftLength?: number;
        rightLength?: number;
        highLeftLength?: number;
        highRightLength?: number;
        lowLeftLength?: number;
        lowRightLength?: number;
        breakRule?: "wick" | "close";
        offset?: number;
    }>;
    export type PivotsHighLowResult = Readonly<{
        high: Series<number>;
        low: Series<number>;
        lastHigh: Series<number>;
        lastLow: Series<number>;
        nearestUnbrokenHigh: Series<number>;
        nearestUnbrokenLow: Series<number>;
        unbrokenHighBreak: Series<boolean>;
        unbrokenLowBreak: Series<boolean>;
    }>;
    export type PivotsStandardSystem = "classic" | "fibonacci" | "camarilla" | "woodie";
    export type PivotsStandardOpts = Readonly<{
        system?: PivotsStandardSystem;
        offset?: number;
    }>;
    export type PivotsStandardResult = Readonly<{
        pp: Series<number>;
        r1: Series<number>;
        s1: Series<number>;
        r2: Series<number>;
        s2: Series<number>;
        r3: Series<number>;
        s3: Series<number>;
    }>;
    export type VolatilityStopOpts = Readonly<{
        length?: number;
        multiplier?: number;
        offset?: number;
    }>;
    export type VolatilityStopResult = Readonly<{
        value: Series<number>;
        direction: Series<number>;
    }>;
    export type BbPercentBOpts = Readonly<{
        multiplier?: number;
        offset?: number;
        lineStyle?: PlotLineStyle;
    }>;
    export type BbwOpts = Readonly<{
        multiplier?: number;
        offset?: number;
        lineStyle?: PlotLineStyle;
    }>;
    export type DonchianOpts = Readonly<{
        offset?: number;
        outputs?: Readonly<
            Record<"upper" | "middle" | "lower", { lineStyle?: PlotLineStyle }>
        >;
    }>;
    export type DonchianResult = Readonly<{
        upper: Series<number>;
        middle: Series<number>;
        lower: Series<number>;
    }>;
    export type KeltnerOpts = Readonly<{
        length?: number;
        multiplier?: number;
        maType?: MaTypeNoVolume;
        offset?: number;
        outputs?: Readonly<
            Record<"upper" | "middle" | "lower", { lineStyle?: PlotLineStyle }>
        >;
    }>;
    export type KeltnerResult = Readonly<{
        upper: Series<number>;
        middle: Series<number>;
        lower: Series<number>;
    }>;
    export type EnvelopeOpts = Readonly<{
        length?: number;
        percent?: number;
        maType?: MaTypeNoVolume;
        offset?: number;
    }>;
    export type EnvelopeResult = Readonly<{
        upper: Series<number>;
        middle: Series<number>;
        lower: Series<number>;
    }>;
    export type ChopOpts = Readonly<{
        offset?: number;
        lineStyle?: PlotLineStyle;
    }>;
    export type HvOpts = Readonly<{
        annualisationFactor?: number;
        offset?: number;
        lineStyle?: PlotLineStyle;
    }>;
    export type RviOpts = Readonly<{
        offset?: number;
        lineStyle?: PlotLineStyle;
    }>;
    export type MassIndexOpts = Readonly<{
        emaLength?: number;
        sumLength?: number;
        offset?: number;
        lineStyle?: PlotLineStyle;
    }>;
    export type AroonResult = Readonly<{
        up: Series<number>;
        down: Series<number>;
    }>;
    export type BbResult = Readonly<{
        upper: Series<number>;
        middle: Series<number>;
        lower: Series<number>;
    }>;
    export type MacdResult = Readonly<{
        macd: Series<number>;
        signal: Series<number>;
        hist: Series<number>;
    }>;
    export type AdxOpts = Readonly<{
        smoothing?: number;
        offset?: number;
        lineStyle?: PlotLineStyle;
    }>;
    export type DmiOpts = Readonly<{
        offset?: number;
        outputs?: Readonly<
            Record<"plusDi" | "minusDi", { lineStyle?: PlotLineStyle }>
        >;
    }>;
    export type DmiResult = Readonly<{
        plusDi: Series<number>;
        minusDi: Series<number>;
    }>;
    export type TrixOpts = Readonly<{ offset?: number; signalLength?: number }>;
    export type TrixResult = Readonly<{
        trix: Series<number>;
        signal: Series<number>;
    }>;
    export type VortexOpts = Readonly<{
        offset?: number;
        outputs?: Readonly<Record<"plus" | "minus", { lineStyle?: PlotLineStyle }>>;
    }>;
    export type VortexResult = Readonly<{
        plus: Series<number>;
        minus: Series<number>;
    }>;
    export type TrendStrengthIndexOpts = Readonly<{
        offset?: number;
        lineStyle?: PlotLineStyle;
    }>;
    export type IchimokuOpts = Readonly<{
        conversionLength?: number;
        baseLength?: number;
        leadingSpanBLength?: number;
        displacement?: number;
        offset?: number;
        outputs?: Readonly<
            Record<
                "tenkan" | "kijun" | "senkouA" | "senkouB" | "chikou",
                { lineStyle?: PlotLineStyle }
            >
        >;
    }>;
    export type IchimokuResult = Readonly<{
        tenkan: Series<number>;
        kijun: Series<number>;
        senkouA: Series<number>;
        senkouB: Series<number>;
        chikou: Series<number>;
    }>;
    export type MedianOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type AdrOpts = Readonly<{
        length?: number;
        offset?: number;
        lineStyle?: PlotLineStyle;
    }>;
    export type UlcerIndexOpts = Readonly<{ offset?: number; lineStyle?: PlotLineStyle }>;
    export type PmoOpts = Readonly<{
        firstSmoothing?: number;
        secondSmoothing?: number;
        signalLength?: number;
        offset?: number;
        lineStyle?: PlotLineStyle;
        /** @deprecated Ignored, as it always was. Use \`firstSmoothing\` / \`secondSmoothing\`. */
        length?: number;
    }>;
    export type PmoResult = Readonly<{
        pmo: Series<number>;
        signal: Series<number>;
    }>;
    export type SmiOpts = Readonly<{
        kLength?: number;
        firstSmoothing?: number;
        secondSmoothing?: number;
        dLength?: number;
        offset?: number;
        lineStyle?: PlotLineStyle;
        /** @deprecated Ignored, as it always was. Use \`firstSmoothing\` / \`secondSmoothing\`. */
        smoothLength?: number;
    }>;
    export type SmiResult = Readonly<{
        smi: Series<number>;
        signal: Series<number>;
    }>;
    export type TsiOpts = Readonly<{
        firstSmoothing?: number;
        secondSmoothing?: number;
        signalLength?: number;
        offset?: number;
        lineStyle?: PlotLineStyle;
        /** @deprecated Ignored, as it always was. Use \`firstSmoothing\` / \`secondSmoothing\`. */
        shortLength?: number;
        /** @deprecated Ignored, as it always was. Use \`firstSmoothing\` / \`secondSmoothing\`. */
        longLength?: number;
    }>;
    export type TsiResult = Readonly<{
        tsi: Series<number>;
        signal: Series<number>;
    }>;
    export type ValuewhenOpts = Readonly<{ offset?: number }>;
    export type BarssinceOpts = Readonly<{ offset?: number }>;
    export interface SupportResistanceBar {
        readonly time: number;
        readonly open: number;
        readonly high: number;
        readonly low: number;
        readonly close: number;
        readonly closed: boolean;
    }
    export interface SupportResistanceSettings {
        readonly lookback: number;
        readonly leftBars: number;
        readonly rightBars: number;
        readonly atrLength: number;
        readonly minTouches: number;
        readonly touchSpacing: number;
        readonly minSpan: number;
        readonly maxZones: number;
        readonly minWidthAtr: number;
        readonly breakBufferAtr: number;
        readonly correctionBars: number;
    }
    export type SupportResistanceClustering = {
        readonly mode: "atr";
        readonly toleranceAtr: number;
    } | {
        readonly mode: "percent";
        readonly tolerancePercent: number;
    };
    export type SupportResistanceOptions = Partial<SupportResistanceSettings> & ({
        readonly mode?: "atr";
        readonly toleranceAtr?: number;
    } | {
        readonly mode: "percent";
        readonly tolerancePercent?: number;
    });
    export type NormalizedSupportResistanceOptions = SupportResistanceSettings & SupportResistanceClustering;
    export interface SupportResistanceTouch {
        readonly index: number;
        readonly time: number;
        readonly price: number;
    }
    export interface SupportResistanceZone {
        readonly id: string;
        readonly generation: number;
        readonly lower: number;
        readonly upper: number;
        readonly side: "support" | "resistance";
        readonly confirmedAt: number;
        readonly confirmedIndex: number;
        readonly formationAtr: number;
        readonly firstTouch: SupportResistanceTouch;
        readonly lastTouch: SupportResistanceTouch;
        readonly touchCount: number;
        readonly evidence: readonly SupportResistanceTouch[];
        readonly strength: number;
    }
    export interface SupportResistanceTerminalEvent {
        readonly kind: "break";
        readonly time: number;
        readonly index: number;
        readonly close: number;
        readonly zone: SupportResistanceZone;
    }
    export type SupportResistanceReadiness = "insufficient-history" | "zero-atr" | "ready";
    export interface SupportResistanceFrame {
        readonly status: SupportResistanceReadiness;
        readonly time: number | null;
        readonly index: number;
        readonly atr: number | null;
        readonly zones: readonly SupportResistanceZone[];
        readonly support: readonly SupportResistanceZone[];
        readonly resistance: readonly SupportResistanceZone[];
        readonly events: readonly SupportResistanceTerminalEvent[];
    }
    export type SupportResistancePushOutcome = {
        readonly kind: "committed" | "duplicate";
        readonly frame: SupportResistanceFrame;
    } | {
        readonly kind: "forming" | "invalid-input" | "out-of-order" | "correction-required" | "reset-required" | "history-limit";
    };
    export interface SupportResistanceCandidate {
        readonly serial: number;
        readonly side: "support" | "resistance";
        readonly seedAtr: number;
        readonly evidence: readonly SupportResistanceTouch[];
    }
    export interface SupportResistanceState {
        readonly index: number;
        readonly startTime: number | null;
        readonly generation: number;
        readonly candidateSerial: number;
        readonly atr: number | null;
        readonly seedSum: number;
        readonly bars: readonly SupportResistanceBar[];
        readonly candidates: readonly SupportResistanceCandidate[];
        readonly active: readonly SupportResistanceZone[];
        readonly events: readonly SupportResistanceTerminalEvent[];
    }
    export interface SupportResistanceSnapshot {
        readonly version: 1;
        readonly options: NormalizedSupportResistanceOptions;
        readonly checkpoint: SupportResistanceState;
        readonly suffix: readonly SupportResistanceBar[];
    }
    export type SupportResistanceCorrectionOutcome = {
        readonly kind: "corrected";
        readonly frames: readonly SupportResistanceFrame[];
        readonly frame: SupportResistanceFrame;
    } | {
        readonly kind: "duplicate" | "reset-required" | "invalid-input" | "forming" | "not-found";
    };
    export interface SupportResistanceEngine {
        readonly options: NormalizedSupportResistanceOptions;
        push(bar: SupportResistanceBar): SupportResistancePushOutcome;
        frame(): SupportResistanceFrame;
        snapshot(): SupportResistanceSnapshot;
        correct(bar: SupportResistanceBar): SupportResistanceCorrectionOutcome;
    }
    export interface SupportResistanceSelector {
        readonly lower: Series<number>;
        readonly upper: Series<number>;
        readonly generation: Series<number>;
        readonly active: Series<number>;
        readonly terminal: Series<number>;
    }
    export type SupportResistanceSelectorKey = (typeof SUPPORT_RESISTANCE_SELECTOR_KEYS)[number];
    export type SupportResistanceResult = Readonly<Record<SupportResistanceSelectorKey, SupportResistanceSelector>> & {
        readonly frame: SupportResistanceFrame;
    };
    export const SUPPORT_RESISTANCE_LIMITS: Readonly<{ readonly lookback: readonly [16, 4096]; readonly pivot: readonly [1, 64]; readonly atrLength: readonly [1, 256]; readonly minTouches: readonly [2, 16]; readonly touchSpacing: readonly [1, 512]; readonly minSpan: readonly [1, 4095]; readonly maxZones: readonly [1, 8]; readonly correctionBars: readonly [1, 512]; readonly toleranceAtr: readonly [0.01, 10]; readonly tolerancePercent: readonly [0.001, 20]; readonly minWidthAtr: readonly [0.01, 10]; readonly breakBufferAtr: readonly [0, 10]; readonly candidates: 128; readonly activeZones: 32; readonly evidence: 64; readonly snapshotNodes: 150000; readonly selectorHistory: 5001; readonly snapshotDepth: 12; readonly snapshotString: 128; readonly snapshotObjectKeys: 24; readonly maxBars: 1000000000; readonly maxPrice: 1e+100; }>;
    export const SUPPORT_RESISTANCE_DEFAULTS: Readonly<{ readonly lookback: 252; readonly leftBars: 5; readonly rightBars: 5; readonly atrLength: 14; readonly minTouches: 3; readonly touchSpacing: 8; readonly minSpan: 40; readonly maxZones: 6; readonly minWidthAtr: 0.5; readonly breakBufferAtr: 0.05; readonly correctionBars: 128; readonly mode: "atr"; readonly toleranceAtr: 1; }>;
    export const SUPPORT_RESISTANCE_DEFAULT_TOLERANCE_PERCENT: 0.5;
    export const SUPPORT_RESISTANCE_SELECTOR_KEYS: readonly ["support1", "support2", "support3", "support4", "support5", "support6", "support7", "support8", "resistance1", "resistance2", "resistance3", "resistance4", "resistance5", "resistance6", "resistance7", "resistance8"];
    export const SUPPORT_RESISTANCE_SELECTOR_FIELDS: readonly ["lower", "upper", "generation", "active", "terminal"];
    export type TaNamespace = {
        supportResistanceZones(opts?: SupportResistanceOptions): SupportResistanceResult;
        sma(source: ScalarOrSeries, length: number, opts?: SmaOpts): Series<number>;
        ema(source: ScalarOrSeries, length: number, opts?: EmaOpts): Series<number>;
        stdev(source: ScalarOrSeries, length: number, opts?: StdevOpts): Series<number>;
        bb(source: ScalarOrSeries, length: number, opts?: BbOpts): BbResult;
        rsi(source: ScalarOrSeries, length: number, opts?: RsiOpts): Series<number>;
        macd(source: ScalarOrSeries, opts?: MacdOpts): MacdResult;
        atr(length: number, opts?: AtrOpts): Series<number>;
        crossover(
            a: ScalarOrSeries,
            b: ScalarOrSeries,
            opts?: CrossoverOpts,
        ): Series<boolean>;
        crossunder(
            a: ScalarOrSeries,
            b: ScalarOrSeries,
            opts?: CrossunderOpts,
        ): Series<boolean>;
        rising(source: ScalarOrSeries, length: number, opts?: RisingOpts): Series<boolean>;
        falling(source: ScalarOrSeries, length: number, opts?: FallingOpts): Series<boolean>;
        cross(a: ScalarOrSeries, b: ScalarOrSeries, opts?: CrossOpts): Series<boolean>;
        cum(source: ScalarOrSeries, opts?: CumOpts): Series<number>;
        nz(value: number, replacement?: number): number;
        highest(source: ScalarOrSeries, length: number, opts?: HighestOpts): Series<number>;
        lowest(source: ScalarOrSeries, length: number, opts?: LowestOpts): Series<number>;
        highestbars(
            source: ScalarOrSeries,
            length: number,
            opts?: HighestbarsOpts,
        ): Series<number>;
        lowestbars(source: ScalarOrSeries, length: number, opts?: LowestbarsOpts): Series<number>;
        change(source: ScalarOrSeries, opts?: ChangeOpts): Series<number>;
        valuewhen(
            condition: Series<boolean>,
            source: ScalarOrSeries,
            occurrence?: number,
            opts?: ValuewhenOpts,
        ): Series<number>;
        barssince(condition: Series<boolean>, opts?: BarssinceOpts): Series<number>;
        wma(source: ScalarOrSeries, length: number, opts?: WmaOpts): Series<number>;
        vwma(source: ScalarOrSeries, length: number, opts?: VwmaOpts): Series<number>;
        hma(source: ScalarOrSeries, length: number, opts?: HmaOpts): Series<number>;
        smma(source: ScalarOrSeries, length: number, opts?: SmmaOpts): Series<number>;
        dema(source: ScalarOrSeries, length: number, opts?: DemaOpts): Series<number>;
        tema(source: ScalarOrSeries, length: number, opts?: TemaOpts): Series<number>;
        kama(source: ScalarOrSeries, opts?: KamaOpts): Series<number>;
        alma(source: ScalarOrSeries, length: number, opts?: AlmaOpts): Series<number>;
        lsma(source: ScalarOrSeries, length: number, opts?: LsmaOpts): Series<number>;
        mcginley(source: ScalarOrSeries, length: number, opts?: McginleyOpts): Series<number>;
        maRibbon(source: ScalarOrSeries, opts?: MaRibbonOpts): MaRibbonResult;
        ao(opts?: AoOpts): Series<number>;
        cmo(source: ScalarOrSeries, length: number, opts?: CmoOpts): Series<number>;
        momentum(source: ScalarOrSeries, length: number, opts?: MomentumOpts): Series<number>;
        roc(source: ScalarOrSeries, length: number, opts?: RocOpts): Series<number>;
        cci(source: ScalarOrSeries, length: number, opts?: CciOpts): Series<number>;
        stoch(opts?: StochOpts): StochResult;
        stochRsi(source: ScalarOrSeries, opts?: StochRsiOpts): StochRsiResult;
        ultimateOsc(opts?: UltimateOscOpts): Series<number>;
        coppock(source: ScalarOrSeries, opts?: CoppockOpts): Series<number>;
        williamsR(length: number, opts?: WilliamsROpts): Series<number>;
        aroon(length: number, opts?: AroonOpts): AroonResult;
        aroonOsc(length: number, opts?: AroonOscOpts): Series<number>;
        median(source: ScalarOrSeries, length: number, opts?: MedianOpts): Series<number>;
        adr(opts?: AdrOpts): Series<number>;
        ulcerIndex(
            source: ScalarOrSeries,
            length: number,
            opts?: UlcerIndexOpts,
        ): Series<number>;
        pmo(source: ScalarOrSeries, opts?: PmoOpts): PmoResult;
        smi(opts?: SmiOpts): SmiResult;
        tsi(source: ScalarOrSeries, opts?: TsiOpts): TsiResult;
        vol(opts?: VolOpts): Series<number>;
        vwap(opts?: VwapOpts): Series<number>;
        anchoredVwap(anchorTime: number, opts?: AnchoredVwapOpts): Series<number>;
        anchoredVolumeProfile(opts: AnchoredVolumeProfileOpts): AnchoredVolumeProfileResult;
        fixedRangeVolumeProfile(opts: FixedRangeVolumeProfileOpts): FixedRangeVolumeProfileResult;
        sessionVolumeProfile(opts?: SessionVolumeProfileOpts): SessionVolumeProfileResult;
        visibleRangeVolumeProfile(
            opts?: VisibleRangeVolumeProfileOpts,
        ): VisibleRangeVolumeProfileResult;
        obv(opts?: ObvOpts): Series<number>;
        adl(opts?: AdlOpts): Series<number>;
        bop(opts?: BopOpts): Series<number>;
        cmf(length: number, opts?: CmfOpts): Series<number>;
        chaikinOsc(opts?: ChaikinOscOpts): Series<number>;
        mfi(length: number, opts?: MfiOpts): Series<number>;
        netVolume(opts?: NetVolumeOpts): Series<number>;
        pvo(opts?: PvoOpts): PvoResult;
        pvt(opts?: PvtOpts): Series<number>;
        eom(length: number, opts?: EomOpts): Series<number>;
        nvi(opts?: NviOpts): Series<number>;
        pvi(opts?: PviOpts): Series<number>;
        psar(opts?: PsarOpts): PsarResult;
        supertrend(opts?: SupertrendOpts): SupertrendResult;
        chandelier(opts?: ChandelierOpts): ChandelierResult;
        chandeKrollStop(opts?: ChandeKrollStopOpts): ChandeKrollStopResult;
        williamsFractal(opts?: WilliamsFractalOpts): WilliamsFractalResult;
        zigZag(opts?: ZigZagOpts): ZigZagResult;
        pivotsHighLow(opts?: PivotsHighLowOpts): PivotsHighLowResult;
        pivotsStandard(opts?: PivotsStandardOpts): PivotsStandardResult;
        volatilityStop(opts?: VolatilityStopOpts): VolatilityStopResult;
        bbPercentB(
            source: ScalarOrSeries,
            length: number,
            opts?: BbPercentBOpts,
        ): Series<number>;
        bbw(source: ScalarOrSeries, length: number, opts?: BbwOpts): Series<number>;
        donchian(length: number, opts?: DonchianOpts): DonchianResult;
        keltner(opts?: KeltnerOpts): KeltnerResult;
        envelope(source: ScalarOrSeries, opts?: EnvelopeOpts): EnvelopeResult;
        chop(length: number, opts?: ChopOpts): Series<number>;
        historicalVolatility(
            source: ScalarOrSeries,
            length: number,
            opts?: HvOpts,
        ): Series<number>;
        rvi(source: ScalarOrSeries, length: number, opts?: RviOpts): Series<number>;
        massIndex(opts?: MassIndexOpts): Series<number>;
        ppo(source: ScalarOrSeries, opts?: PpoOpts): PpoResult;
        dpo(source: ScalarOrSeries, length: number, opts?: DpoOpts): Series<number>;
        connorsRsi(source: ScalarOrSeries, opts?: ConnorsRsiOpts): Series<number>;
        kst(source: ScalarOrSeries, opts?: KstOpts): KstResult;
        fisher(length: number, opts?: FisherOpts): FisherResult;
        klinger(opts?: KlingerOpts): KlingerResult;
        rvgi(opts?: RvgiOpts): RvgiResult;
        adx(length: number, opts?: AdxOpts): Series<number>;
        dmi(length: number, opts?: DmiOpts): DmiResult;
        trix(source: ScalarOrSeries, length: number, opts?: TrixOpts): TrixResult;
        vortex(length: number, opts?: VortexOpts): VortexResult;
        trendStrengthIndex(
            source: ScalarOrSeries,
            length: number,
            opts?: TrendStrengthIndexOpts,
        ): Series<number>;
        ichimoku(opts?: IchimokuOpts): IchimokuResult;
    };
    export const ta: TaNamespace;
    export type PlotKind =
        | "line"
        | "step-line"
        | "horizontal-line"
        | "histogram"
        | "columns"
        | "area"
        | "filled-band"
        | "label"
        | "marker"
        | "shape"
        | "character"
        | "arrow"
        | "candle-override"
        | "bar-override"
        | "bg-color"
        | "bar-color"
        | "horizontal-histogram";
    export type PlotGlyphShape =
        | "circle"
        | "triangle-up"
        | "triangle-down"
        | "square"
        | "diamond";
    export type PlotShapeGlyph = PlotGlyphShape | "cross" | "xcross" | "flag";
    export type PlotLocation = "above" | "below" | "absolute";
    export type HorizontalHistogramBucket = Readonly<{
        readonly price: number;
        readonly volume: number;
        readonly color?: Color;
    }>;
    export type PlotOptsStyle =
        | { readonly kind: "line" }
        | { readonly kind: "step-line" }
        | { readonly kind: "horizontal-line" }
        | { readonly kind: "histogram"; readonly baseline?: number }
        | { readonly kind: "columns"; readonly baseline?: number }
        | { readonly kind: "area"; readonly fillAlpha?: number }
        | {
              readonly kind: "marker";
              readonly shape: PlotGlyphShape;
              readonly size: number;
          }
        | {
              readonly kind: "shape";
              readonly shape: PlotShapeGlyph;
              readonly size: number;
              readonly location?: PlotLocation;
              readonly text?: string;
              readonly textColor?: Color;
          }
        | {
              readonly kind: "character";
              readonly char: string;
              readonly size: number;
              readonly location?: PlotLocation;
          }
        | { readonly kind: "arrow"; readonly direction: "up" | "down"; readonly size: number }
        | {
              readonly kind: "candle-override";
              readonly bull: Color;
              readonly bear: Color;
              readonly doji?: Color;
          }
        | { readonly kind: "bar-override"; readonly color: Color }
        | { readonly kind: "bg-color"; readonly color: Color; readonly transp?: number }
        | { readonly kind: "bar-color"; readonly color: Color }
        | {
              readonly kind: "horizontal-histogram";
              readonly buckets: ReadonlyArray<HorizontalHistogramBucket>;
          };
    export type PlotOpts = Readonly<{
        color?: Color;
        title?: string;
        lineWidth?: number;
        lineStyle?: LineStyle;
        pane?: "overlay" | "new" | string;
        style?: PlotOptsStyle;
        z?: number;
        visible?: boolean;
    }>;
    export type HLineOpts = Readonly<{
        color?: Color;
        title?: string;
        lineWidth?: number;
        lineStyle?: LineStyle;
        pane?: "overlay" | "new" | string;
        visible?: boolean;
    }>;
    export type BgColorOpts = Readonly<{
        transp?: number;
        title?: string;
    }>;
    export type BarColorOpts = Readonly<{
        title?: string;
    }>;
    export type PlotCandleOpts = Readonly<{
        bull?: Color;
        bear?: Color;
        doji?: Color;
        wickColor?: Color;
        borderColor?: Color;
        title?: string;
        visible?: boolean;
        z?: number;
        pane?: "overlay" | "new" | string;
    }>;
    export type PlotBarOpts = Readonly<{
        color?: Color;
        upColor?: Color;
        downColor?: Color;
        title?: string;
        visible?: boolean;
        z?: number;
        pane?: "overlay" | "new" | string;
    }>;
    export function plot(value: number | Series<number>, opts?: PlotOpts): void;
    export function hline(price: number, opts?: HLineOpts): void;
    export function bgcolor(color: Color, opts?: BgColorOpts): void;
    export function barcolor(color: Color, opts?: BarColorOpts): void;
    export function plotcandle(
        open: number | Series<number>,
        high: number | Series<number>,
        low: number | Series<number>,
        close: number | Series<number>,
        opts?: PlotCandleOpts,
    ): void;
    export function plotbar(
        open: number | Series<number>,
        high: number | Series<number>,
        low: number | Series<number>,
        close: number | Series<number>,
        opts?: PlotBarOpts,
    ): void;
    export type JsonValue =
        | null
        | boolean
        | number
        | string
        | ReadonlyArray<JsonValue>
        | { readonly [k: string]: JsonValue };
    export type StreamSnapshot = Readonly<{
        interval: string;
        headIndex: number;
        filled: number;
        buffers: Readonly<{
            time: ReadonlyArray<number | null>;
            open: ReadonlyArray<number | null>;
            high: ReadonlyArray<number | null>;
            low: ReadonlyArray<number | null>;
            close: ReadonlyArray<number | null>;
            volume: ReadonlyArray<number | null>;
        }>;
    }>;
    export type RunnerSnapshot = Readonly<{
        slots: Readonly<Record<string, JsonValue>>;
    }>;
    export type StateSnapshot = Readonly<{
        lastBarTime: number;
        barIndex: number;
        streams: Readonly<Record<string, StreamSnapshot>>;
        savedAt: number;
        snapshotVersion: 2;
        primary: RunnerSnapshot;
        siblings?: Readonly<Record<string, RunnerSnapshot>>;
        dependencies?: Readonly<Record<string, RunnerSnapshot>>;
        taSlotScope?: "runner";
    }>;
    export type StateStoreKey = Readonly<{
        scriptHash: string;
        compilerVersion: string;
        apiVersion: 1;
        capabilitiesHash: string;
        symbol: string;
        mainInterval: string;
        requestedIntervals: ReadonlyArray<string>;
    }>;
    export type AlertOpts = Readonly<{
        severity?: AlertSeverity;
        meta?: Readonly<Record<string, JsonValue>>;
    }>;
    export function alert(message: string, opts?: AlertOpts): void;
    // order.* market intents — mirrors \`packages/core/src/order/order.ts\`.
    // Core DERIVES \`OrderNamespace\` from the frozen object; the shim declares
    // the shape instead (no overloaded member, so the \`RequestNamespace\`
    // interface rule does not apply here).
    export type OrderAction = "buy" | "sell" | "close";
    export type OrderOpts = Readonly<{
        qty?: number;
        label?: string;
        marker?: boolean;
        meta?: Readonly<Record<string, JsonValue>>;
    }>;
    export type OrderPosition = Readonly<{
        size: number;
        avgPrice: number | null;
        entryBar: number | null;
    }>;
    export type OrderNamespace = Readonly<{
        buy(opts?: OrderOpts): void;
        sell(opts?: OrderOpts): void;
        close(opts?: OrderOpts): void;
        position(): OrderPosition;
    }>;
    export const order: OrderNamespace;
    export type LogLevel = "info" | "warn" | "error";
    export type RuntimeNamespace = Readonly<{
        log: Readonly<{
            info(message: string, meta?: Readonly<Record<string, JsonValue>>): void;
            warn(message: string, meta?: Readonly<Record<string, JsonValue>>): void;
            error(message: string, meta?: Readonly<Record<string, JsonValue>>): void;
        }>;
        error(message: string): never;
    }>;
    export const runtime: RuntimeNamespace;
    export function fromGradient(t: number, stops: ReadonlyArray<GradientStop>): Color;
    export function withAlpha(c: Color, alpha: number): Color;
    export function rgb(r: number, g: number, b: number, alpha?: number): Color;
    export function hsl(h: number, s: number, l: number, alpha?: number): Color;
    export const color: Readonly<{
        aqua: Color;
        black: Color;
        blue: Color;
        fuchsia: Color;
        gray: Color;
        green: Color;
        lime: Color;
        maroon: Color;
        navy: Color;
        olive: Color;
        orange: Color;
        purple: Color;
        red: Color;
        silver: Color;
        teal: Color;
        white: Color;
        yellow: Color;
        fromGradient: typeof fromGradient;
        withAlpha: typeof withAlpha;
        rgb: typeof rgb;
        hsl: typeof hsl;
    }>;
    export function roundTo(value: number, step: number): number;
    export function roundToMintick(value: number, mintick: number): number;
    export function na(value: number): boolean;
    export function nz(value: number, replacement?: number): number;
    export function fixnan(value: number, lastGood: number): number;
    export function sign(value: number): number;
    export function clamp(value: number, lo: number, hi: number): number;
    export function avg(...values: ReadonlyArray<number>): number;
    export function sum(...values: ReadonlyArray<number>): number;
    export const math: Readonly<{
        roundToMintick: typeof roundToMintick;
        roundTo: typeof roundTo;
        na: typeof na;
        nz: typeof nz;
        fixnan: typeof fixnan;
        sign: typeof sign;
        clamp: typeof clamp;
        avg: typeof avg;
        sum: typeof sum;
    }>;
    export function formatNumber(value: number, mask?: string): string;
    export function applyFormat(template: string, args: ReadonlyArray<string | number>): string;
    export const str: Readonly<{
        tostring(value: number | boolean | string, format?: string): string;
        format(template: string, ...args: ReadonlyArray<string | number>): string;
        length(s: string): number;
        contains(s: string, sub: string): boolean;
        startsWith(s: string, sub: string): boolean;
        endsWith(s: string, sub: string): boolean;
        replace(s: string, target: string, repl: string): string;
        replaceAll(s: string, target: string, repl: string): string;
        split(s: string, sep: string): ReadonlyArray<string>;
        substring(s: string, start: number, end?: number): string;
        upper(s: string): string;
        lower(s: string): string;
        trim(s: string): string;
        repeat(s: string, count: number): string;
    }>;
    export const array: Readonly<{
        sum(a: MutableArraySlot<number>): number;
        avg(a: MutableArraySlot<number>): number;
        min(a: MutableArraySlot<number>): number;
        max(a: MutableArraySlot<number>): number;
        range(a: MutableArraySlot<number>): number;
        variance(a: MutableArraySlot<number>, biased?: boolean): number;
        stdev(a: MutableArraySlot<number>, biased?: boolean): number;
        median(a: MutableArraySlot<number>): number;
        percentile(a: MutableArraySlot<number>, p: number): number;
        indexOf(a: MutableArraySlot<number>, v: number): number;
        includes(a: MutableArraySlot<number>, v: number): boolean;
        sort(a: MutableArraySlot<number>, order?: "asc" | "desc"): ReadonlyArray<number>;
    }>;
    export type InputKind =
        | "int"
        | "float"
        | "bool"
        | "string"
        | "enum"
        | "color"
        | "source"
        | "time"
        | "price"
        | "symbol"
        | "interval"
        | "session"
        | "external-series";
    export type SourceField =
        | "open"
        | "high"
        | "low"
        | "close"
        | "hl2"
        | "hlc3"
        | "ohlc4"
        | "hlcc4";
    export type Schema<T> = Readonly<{ kind: "external-series-schema"; __brand?: T }>;
    type NumericInputOpts = Readonly<{ min?: number; max?: number; step?: number }>;
    export type InputDisplay = "all" | "status-line" | "data-window" | "none";
    export type CommonInputOpts = Readonly<{
        group?: string;
        inline?: string;
        tooltip?: string;
        display?: InputDisplay;
        confirm?: boolean;
    }>;
    type CommonInputDescriptor<K extends InputKind, T> = Readonly<{
        kind: K;
        defaultValue: T;
        title?: string;
    }> & CommonInputOpts;
    export type IntDescriptor = CommonInputDescriptor<"int", number> & NumericInputOpts;
    export type FloatDescriptor = CommonInputDescriptor<"float", number> & NumericInputOpts;
    export type BoolDescriptor = CommonInputDescriptor<"bool", boolean>;
    export type StringDescriptor = CommonInputDescriptor<"string", string> & Readonly<{ multiline?: boolean }>;
    export type EnumDescriptor<T extends string | number> = CommonInputDescriptor<"enum", T> & Readonly<{ options: ReadonlyArray<T> }>;
    export type ColorDescriptor = CommonInputDescriptor<"color", Color>;
    export type SourceDescriptor = CommonInputDescriptor<"source", SourceField>;
    export type TimeDescriptor = CommonInputDescriptor<"time", number> & Readonly<{ pickFromChart?: boolean }>;
    export type PriceDescriptor = CommonInputDescriptor<"price", number>;
    export type SymbolDescriptor = CommonInputDescriptor<"symbol", string>;
    export type IntervalDescriptorInput = CommonInputDescriptor<"interval", string>;
    export type SessionDescriptor = CommonInputDescriptor<"session", string>;
    export type ExternalSeriesDescriptor<T> = Readonly<{
        kind: "external-series";
        name: string;
        schema: Schema<T>;
        title?: string;
    }> & CommonInputOpts;
    export type InputDescriptor<T> =
        | IntDescriptor
        | FloatDescriptor
        | BoolDescriptor
        | StringDescriptor
        | EnumDescriptor<string | number>
        | ColorDescriptor
        | SourceDescriptor
        | TimeDescriptor
        | PriceDescriptor
        | SymbolDescriptor
        | IntervalDescriptorInput
        | SessionDescriptor
        | ExternalSeriesDescriptor<T>;
    export const input: Readonly<{
        int(defaultValue: number, opts?: NumericInputOpts & Readonly<{ title?: string }> & CommonInputOpts): IntDescriptor;
        float(defaultValue: number, opts?: NumericInputOpts & Readonly<{ title?: string }> & CommonInputOpts): FloatDescriptor;
        bool(defaultValue: boolean, opts?: Readonly<{ title?: string }> & CommonInputOpts): BoolDescriptor;
        string(defaultValue: string, opts?: Readonly<{ title?: string; multiline?: boolean }> & CommonInputOpts): StringDescriptor;
        enum<T extends string | number>(
            defaultValue: T,
            options: ReadonlyArray<T>,
            opts?: Readonly<{ title?: string }> & CommonInputOpts,
        ): EnumDescriptor<T>;
        color(defaultValue: Color, opts?: Readonly<{ title?: string }> & CommonInputOpts): ColorDescriptor;
        source(defaultValue: SourceField, opts?: Readonly<{ title?: string }> & CommonInputOpts): SourceDescriptor;
        time(defaultValue: Time, opts?: Readonly<{ title?: string; pickFromChart?: boolean }> & CommonInputOpts): TimeDescriptor;
        price(defaultValue: Price, opts?: Readonly<{ title?: string }> & CommonInputOpts): PriceDescriptor;
        symbol(defaultValue: string, opts?: Readonly<{ title?: string }> & CommonInputOpts): SymbolDescriptor;
        interval(defaultValue: string, opts?: Readonly<{ title?: string }> & CommonInputOpts): IntervalDescriptorInput;
        session(defaultValue: string, opts?: Readonly<{ title?: string }> & CommonInputOpts): SessionDescriptor;
        externalSeries<T>(args: Readonly<{ name: string; schema: Schema<T>; title?: string } & CommonInputOpts>): ExternalSeriesDescriptor<T>;
    }>;
    export type InputSchema = Readonly<Record<string, InputDescriptor<unknown>>>;
    export type ResolveInputValue<D> = D extends ExternalSeriesDescriptor<infer T>
        ? Series<unknown extends T ? number : T>
        : D extends EnumDescriptor<infer U>
          ? U
          : D extends { kind: "int" | "float" | "time" | "price" }
            ? number
            : D extends { kind: "bool" }
              ? boolean
              : D extends { kind: "source" }
                ? SourceField
                : D extends { kind: "color" | "string" | "symbol" | "interval" | "session" }
                  ? string
                  : unknown;
    export type ResolvedInputs<I extends InputSchema> = Readonly<{
        [K in keyof I]: ResolveInputValue<I[K]>;
    }>;
    export type ResolveComputeInputs<I extends InputSchema> = string extends keyof I
        ? Readonly<Record<string, unknown>>
        : ResolvedInputs<I>;
    export type MutableSlot<T> = {
        value: T;
    };
    export type MutableArraySlot<T> = {
        push(value: T): void;
        get(n: number): T;
        last(): T;
        clear(): void;
        readonly size: number;
        readonly capacity: number;
        sum(): number;
        avg(): number;
        min(): number;
        max(): number;
        range(): number;
        variance(biased?: boolean): number;
        stdev(biased?: boolean): number;
        median(): number;
        percentile(p: number): number;
        indexOf(value: T): number;
        includes(value: T): boolean;
        sort(order?: "asc" | "desc"): ReadonlyArray<T>;
    };
    export type MutableMapSlot<K extends string | number, V> = {
        set(key: K, value: V): void;
        get(key: K): V | undefined;
        has(key: K): boolean;
        delete(key: K): boolean;
        clear(): void;
        readonly size: number;
        keyAt(index: number): K | undefined;
    };
    export type StateNamespace = Readonly<{
        float(init: number): MutableSlot<number>;
        int(init: number): MutableSlot<number>;
        bool(init: boolean): MutableSlot<boolean>;
        string(init: string): MutableSlot<string>;
        series(init: number): NumberSeriesSlot;
        color(init: Color): MutableSlot<Color>;
        boolSeries(init: boolean): BoolSeriesSlot;
        stringSeries(init: string): StringSeriesSlot;
        array<T>(capacity: number): MutableArraySlot<T>;
        map<K extends string | number, V>(capacity: number): MutableMapSlot<K, V>;
        tick: Readonly<{
            float(init: number): MutableSlot<number>;
            int(init: number): MutableSlot<number>;
            bool(init: boolean): MutableSlot<boolean>;
            string(init: string): MutableSlot<string>;
        }>;
    }>;
    export const state: StateNamespace;
    export type BarStateView = {
        readonly isfirst: boolean;
        readonly islast: boolean;
        readonly isnew: boolean;
        readonly ishistory: boolean;
        readonly isrealtime: boolean;
        readonly isconfirmed: boolean;
    };
    export const barstate: BarStateView;
    export type SymbolType =
        | "equity"
        | "futures"
        | "forex"
        | "crypto"
        | "index"
        | "fund"
        | "bond"
        | "commodity"
        | "custom";
    export type SymInfoView = {
        readonly ticker: string;
        readonly type: SymbolType;
        readonly mintick: number;
        readonly currency: string;
        readonly basecurrency: string;
        readonly exchange: string;
        readonly timezone: string;
        readonly session: string;
        readonly meta: Readonly<Record<string, JsonValue>>;
    };
    export const syminfo: SymInfoView;
    export type TimeframeView = {
        readonly period: string;
        readonly isintraday: boolean;
        readonly isdaily: boolean;
        readonly isweekly: boolean;
        readonly ismonthly: boolean;
        readonly inSeconds: number;
    };
    export const timeframe: TimeframeView;
    export type TimeNamespace = Readonly<{
        year(t: Time, tz?: string): number;
        month(t: Time, tz?: string): number;
        dayofmonth(t: Time, tz?: string): number;
        dayofweek(t: Time, tz?: string): number;
        hour(t: Time, tz?: string): number;
        minute(t: Time, tz?: string): number;
        second(t: Time, tz?: string): number;
        timestamp(
            year: number,
            month: number,
            day: number,
            hour?: number,
            minute?: number,
            second?: number,
            tz?: string,
        ): Time;
        now(): Time;
        timeClose(t: Time, tz?: string): Time;
    }>;
    export const time: TimeNamespace;
    export type SessionNamespace = Readonly<{
        isOpen(t: Time, spec: string, tz?: string): boolean;
    }>;
    export const session: SessionNamespace;
    export type RequestSecurityOpts = Readonly<{ symbol?: string; interval: string }>;
    export type RequestLowerTfOpts = Readonly<{ interval: string }>;
    export type SecurityBar = Readonly<{
        readonly time: Series<Time>;
        readonly open: Series<Price>;
        readonly high: Series<Price>;
        readonly low: Series<Price>;
        readonly close: Series<Price>;
        readonly volume: Series<Volume>;
        readonly hl2: Series<Price>;
        readonly hlc3: Series<Price>;
        readonly ohlc4: Series<Price>;
        readonly hlcc4: Series<Price>;
        readonly symbol: Series<string>;
        readonly interval: Series<string>;
    }>;
    export type SecurityExpr = (bar: SecurityBar) => Series<number> | number;
    // Declared as an interface (not a Readonly object type) so the two
    // security overloads survive. Readonly is a homomorphic mapped type, and
    // mapping over a member with multiple call signatures collapses it to a
    // single signature — which made the expression form fail type-check with
    // TS2554 ("Expected 1 arguments, but got 2").
    export interface RequestNamespace {
        security(opts: RequestSecurityOpts): SecurityBar;
        security(opts: RequestSecurityOpts, expr: SecurityExpr): Series<number>;
        lowerTf(opts: RequestLowerTfOpts): Series<ReadonlyArray<Bar>>;
    }
    export const request: RequestNamespace;
    export function intervalToSeconds(d: IntervalDescriptor): number;
    export type OutputDeclaration = Readonly<{
        readonly title: string;
        readonly kind: "series-number";
    }>;
    export type PlotSlotDescriptor = Readonly<{
        readonly slotId: string;
        readonly kind: PlotKind;
        readonly title?: string;
        readonly defaultVisible?: boolean;
    }>;
    export type SecurityExpressionDescriptor = Readonly<{
        readonly slotId: string;
        readonly symbol?: string;
        readonly interval: string;
        readonly paramName: string;
    }>;
    export type RequestedFeed = Readonly<{
        readonly symbol?: string;
        readonly interval: string;
    }>;
    export type DependencyDeclaration = Readonly<{
        readonly localId: string;
        readonly producerName: string;
        readonly producerSourcePath: string;
        readonly producerExportName: string;
        readonly effectiveInputs: Readonly<Record<string, JsonValue>>;
        readonly outputs: ReadonlyArray<OutputDeclaration>;
        readonly isDrawn: boolean;
    }>;
    export type WarmupExpr =
        | number
        | Readonly<{ op: "input"; key: string }>
        | Readonly<{ op: "add" | "max"; args: ReadonlyArray<WarmupExpr> }>
        | Readonly<{ op: "mul"; by: number; arg: WarmupExpr }>;
    export type WarmupDeclaration = Readonly<{
        offset: WarmupExpr;
        complete: boolean;
    }>;
    export type ScriptManifest = {
        readonly apiVersion: 1;
        readonly kind: "indicator" | "drawing" | "alert" | "alertCondition";
        readonly name: string;
        readonly inputs: InputSchema;
        readonly capabilities: ReadonlyArray<CapabilityId>;
        readonly requestedIntervals: ReadonlyArray<string>;
        readonly userPickableInterval: boolean;
        readonly seriesCapacities: Readonly<Record<string, number>>;
        readonly maxLookback: number;
        readonly compilerVersion?: string;
        readonly warmup?: WarmupDeclaration;
        readonly overlay?: boolean;
        readonly maxDrawings?: DrawingCounts;
        readonly maxBarsBack?: number;
        readonly format?: ValueFormat;
        readonly precision?: number;
        readonly scale?: ScaleAxis;
        readonly shortName?: string;
        readonly requiresIntervals?: ReadonlyArray<string>;
        readonly alertConditions?: ReadonlyArray<AlertConditionDefinition>;
        readonly dependencies?: ReadonlyArray<DependencyDeclaration>;
        readonly outputs?: ReadonlyArray<OutputDeclaration>;
        readonly plots?: ReadonlyArray<PlotSlotDescriptor>;
        readonly securityExpressions?: ReadonlyArray<SecurityExpressionDescriptor>;
        readonly requestedFeeds?: ReadonlyArray<RequestedFeed>;
        readonly exportName?: string;
        readonly siblings?: ReadonlyArray<ScriptManifest>;
        readonly isDrawn?: boolean;
    };
    export type AlertConditionDescriptor = Readonly<{
        title: string;
        description: string;
        defaultMessage: string;
    }>;
    export type AlertConditionDefinition = AlertConditionDescriptor & Readonly<{ id: string }>;
    export type Time = number;
    export type Price = number;
    export type WorldPoint = { readonly time: Time; readonly price: Price };
    export type AnchorPair = readonly [WorldPoint, WorldPoint];
    export type AnchorTriple = readonly [WorldPoint, WorldPoint, WorldPoint];
    export type AnchorQuad = readonly [WorldPoint, WorldPoint, WorldPoint, WorldPoint];
    export type AnchorQuint = readonly [
        WorldPoint,
        WorldPoint,
        WorldPoint,
        WorldPoint,
        WorldPoint,
    ];
    export type AnchorHept = readonly [
        WorldPoint,
        WorldPoint,
        WorldPoint,
        WorldPoint,
        WorldPoint,
        WorldPoint,
        WorldPoint,
    ];
    // Render-order mixin — intersected into every \`draw.*\` opts bag in
    // lockstep with core's \`drawingStyle.ts\` \`ZOrdered\`. \`z\` is a
    // presentation-only render-order key (default 0, higher on top); it is
    // a type/contract addition only, so the shim just surfaces the optional
    // field for type-checking.
    export type ZOrdered = Readonly<{ z?: number }>;
    export type LineDrawStyle = ZOrdered & Readonly<{
        color?: Color;
        lineWidth?: number;
        lineStyle?: LineStyle;
        extendLeft?: boolean;
        extendRight?: boolean;
    }>;
    export type ShapeStyle = ZOrdered & Readonly<{
        stroke?: Color;
        fill?: Color;
        lineWidth?: number;
        lineStyle?: LineStyle;
        fillAlpha?: number;
    }>;
    export type HighlighterStyle = ZOrdered & Readonly<{
        color: Color;
        alpha: number;
    }>;
    export type BrushStyle = ZOrdered & Readonly<{
        stroke: Color;
        fill: Color;
    }>;
    export type TextOpts = ZOrdered & Readonly<{
        color?: Color;
        size?: "tiny" | "small" | "normal" | "large" | "huge";
        halign?: "left" | "center" | "right";
        valign?: "top" | "middle" | "bottom";
        bgColor?: Color;
    }>;
    export type ArrowOpts = LineDrawStyle & Readonly<{ label?: string }>;
    export type ArrowMarkerOpts = ZOrdered & Readonly<{
        color?: Color;
        text?: string;
    }>;
    export type PathOpts = LineDrawStyle & Readonly<{ closed?: boolean }>;
    export type FillBetweenStyle = ZOrdered & Readonly<{
        color?: Color;
        lineWidth?: number;
        lineStyle?: LineStyle;
        fill?: Color;
        fillAlpha?: number;
    }>;
    export type FibOpts = ZOrdered & Readonly<{
        levels?: ReadonlyArray<number>;
        showLabels?: boolean;
        color?: Color;
        extendLeft?: boolean;
        extendRight?: boolean;
    }>;
    export type RegressionTrendOpts = ZOrdered & Readonly<{
        source?: "close" | "open" | "high" | "low" | "hl2" | "hlc3" | "ohlc4" | "hlcc4";
        stdevMultiplier?: number;
        showUpperBand?: boolean;
        showLowerBand?: boolean;
        color?: Color;
    }>;
    export type FrameOpts = ZOrdered & Readonly<{
        label?: string;
        bgColor?: Color;
    }>;
    export type TablePosition =
        | "top-left" | "top-center" | "top-right"
        | "middle-left" | "middle-center" | "middle-right"
        | "bottom-left" | "bottom-center" | "bottom-right";
    export type TableCell = Readonly<{
        text: string;
        bgColor?: Color;
        textColor?: Color;
        textHalign?: "left" | "center" | "right";
        textValign?: "top" | "middle" | "bottom";
        textSize?: "tiny" | "small" | "normal" | "large" | "huge";
    }>;
    export type TableOpts = Readonly<{
        position: TablePosition;
        cells: ReadonlyArray<ReadonlyArray<TableCell>>;
        borderColor?: Color;
        borderWidth?: number;
        frame?: Readonly<{ color: Color; width: number }>;
    }>;
    export type DrawingHandle = Readonly<{
        readonly id: string;
        update(patch: Readonly<Record<string, unknown>>): void;
        remove(): void;
    }>;
    // Phase-3 draw surface — every kind listed in
    // \`packages/core/src/draw/draw.ts:DrawNamespace\`. The shim must
    // stay in lockstep; missing methods make valid scripts fail the
    // semantic-typecheck gate added in PLAN §5.2 step 1.
    export type DrawNamespace = {
        // Lines / Rays
        line(a: WorldPoint, b: WorldPoint, opts?: LineDrawStyle): DrawingHandle;
        horizontalLine(price: Price, opts?: LineDrawStyle): DrawingHandle;
        horizontalRay(anchor: WorldPoint, opts?: LineDrawStyle): DrawingHandle;
        verticalLine(time: Time, opts?: LineDrawStyle): DrawingHandle;
        crossLine(anchor: WorldPoint, opts?: LineDrawStyle): DrawingHandle;
        trendAngle(a: WorldPoint, b: WorldPoint, opts?: LineDrawStyle): DrawingHandle;
        // Boxes A
        rectangle(a: WorldPoint, b: WorldPoint, opts?: ShapeStyle): DrawingHandle;
        rotatedRectangle(anchors: AnchorQuad, opts?: ShapeStyle): DrawingHandle;
        triangle(anchors: AnchorTriple, opts?: ShapeStyle): DrawingHandle;
        polyline(anchors: ReadonlyArray<WorldPoint>, opts?: LineDrawStyle): DrawingHandle;
        // Boxes B
        circle(centre: WorldPoint, radiusAnchor: WorldPoint, opts?: ShapeStyle): DrawingHandle;
        ellipse(a: WorldPoint, b: WorldPoint, opts?: ShapeStyle): DrawingHandle;
        path(anchors: ReadonlyArray<WorldPoint>, opts?: PathOpts): DrawingHandle;
        fillBetween(
            edgeA: ReadonlyArray<WorldPoint>,
            edgeB: ReadonlyArray<WorldPoint>,
            opts?: FillBetweenStyle,
        ): DrawingHandle;
        marker(
            anchor: WorldPoint,
            opts?: TextOpts & Readonly<{ text?: string; value?: number }>,
        ): DrawingHandle;
        // Curves
        arc(anchors: AnchorTriple, opts?: LineDrawStyle): DrawingHandle;
        curve(anchors: AnchorTriple, opts?: LineDrawStyle): DrawingHandle;
        doubleCurve(anchors: AnchorQuint, opts?: LineDrawStyle): DrawingHandle;
        // Freehand
        pen(anchors: ReadonlyArray<WorldPoint>, opts?: LineDrawStyle): DrawingHandle;
        highlighter(anchors: ReadonlyArray<WorldPoint>, opts: HighlighterStyle): DrawingHandle;
        brush(anchors: ReadonlyArray<WorldPoint>, opts: BrushStyle): DrawingHandle;
        // Annotations
        text(anchor: WorldPoint, body: string, opts?: TextOpts): DrawingHandle;
        arrow(a: WorldPoint, b: WorldPoint, opts?: ArrowOpts): DrawingHandle;
        arrowMarker(anchor: WorldPoint, opts?: ArrowMarkerOpts): DrawingHandle;
        arrowMarkUp(anchor: WorldPoint, opts?: ArrowMarkerOpts): DrawingHandle;
        arrowMarkDown(anchor: WorldPoint, opts?: ArrowMarkerOpts): DrawingHandle;
        // Channels
        trendChannel(anchors: AnchorTriple, opts?: LineDrawStyle): DrawingHandle;
        flatTopBottom(anchors: AnchorTriple, opts?: LineDrawStyle): DrawingHandle;
        disjointChannel(anchors: AnchorQuad, opts?: LineDrawStyle): DrawingHandle;
        regressionTrend(a: WorldPoint, b: WorldPoint, opts?: RegressionTrendOpts): DrawingHandle;
        // Fibonacci A
        fibRetracement(a: WorldPoint, b: WorldPoint, opts?: FibOpts): DrawingHandle;
        fibTrendExtension(anchors: AnchorTriple, opts?: FibOpts): DrawingHandle;
        fibChannel(anchors: AnchorTriple, opts?: FibOpts): DrawingHandle;
        fibTimeZone(a: WorldPoint, b: WorldPoint, opts?: FibOpts): DrawingHandle;
        fibWedge(anchors: AnchorTriple, opts?: FibOpts): DrawingHandle;
        // Fibonacci B
        fibSpeedFan(a: WorldPoint, b: WorldPoint, opts?: FibOpts): DrawingHandle;
        fibSpeedArcs(a: WorldPoint, b: WorldPoint, opts?: FibOpts): DrawingHandle;
        fibSpiral(a: WorldPoint, b: WorldPoint, opts?: FibOpts): DrawingHandle;
        fibCircles(a: WorldPoint, b: WorldPoint, opts?: FibOpts): DrawingHandle;
        fibTrendTime(anchors: AnchorTriple, opts?: FibOpts): DrawingHandle;
        // Gann
        gannBox(a: WorldPoint, b: WorldPoint, opts?: LineDrawStyle): DrawingHandle;
        gannSquareFixed(anchor: WorldPoint, opts?: LineDrawStyle): DrawingHandle;
        gannSquare(a: WorldPoint, b: WorldPoint, opts?: LineDrawStyle): DrawingHandle;
        gannFan(a: WorldPoint, b: WorldPoint, opts?: LineDrawStyle): DrawingHandle;
        // Pitchforks
        pitchfork(
            anchors: AnchorTriple,
            opts?: LineDrawStyle & Readonly<{
                variant?: "standard" | "schiff" | "modifiedSchiff" | "inside";
            }>,
        ): DrawingHandle;
        pitchfan(anchors: AnchorTriple, opts?: LineDrawStyle): DrawingHandle;
        // Harmonic Patterns
        xabcdPattern(anchors: AnchorQuint, opts?: LineDrawStyle): DrawingHandle;
        cypherPattern(anchors: AnchorQuint, opts?: LineDrawStyle): DrawingHandle;
        headAndShoulders(anchors: AnchorQuint, opts?: LineDrawStyle): DrawingHandle;
        abcdPattern(anchors: AnchorQuad, opts?: LineDrawStyle): DrawingHandle;
        trianglePattern(anchors: AnchorTriple, opts?: LineDrawStyle): DrawingHandle;
        threeDrivesPattern(anchors: AnchorHept, opts?: LineDrawStyle): DrawingHandle;
        // Elliott Waves
        elliottImpulseWave(anchors: AnchorQuint, opts?: LineDrawStyle): DrawingHandle;
        elliottCorrectionWave(anchors: AnchorTriple, opts?: LineDrawStyle): DrawingHandle;
        elliottTriangleWave(anchors: AnchorQuint, opts?: LineDrawStyle): DrawingHandle;
        elliottDoubleCombo(anchors: AnchorHept, opts?: LineDrawStyle): DrawingHandle;
        elliottTripleCombo(anchors: AnchorHept, opts?: LineDrawStyle): DrawingHandle;
        // Cycles
        cyclicLines(a: WorldPoint, b: WorldPoint, opts?: LineDrawStyle): DrawingHandle;
        timeCycles(a: WorldPoint, b: WorldPoint, opts?: LineDrawStyle): DrawingHandle;
        sineLine(a: WorldPoint, b: WorldPoint, opts?: LineDrawStyle): DrawingHandle;
        // Containers
        group(childHandleIds: ReadonlyArray<string>): DrawingHandle;
        frame(a: WorldPoint, b: WorldPoint, opts?: FrameOpts): DrawingHandle;
        // Viewport overlays
        table(opts: TableOpts): DrawingHandle;
    };
    export const draw: DrawNamespace;
    export type ComputeContext<TInputs = Readonly<Record<string, unknown>>> = {
        readonly bar: BarSeries;
        readonly inputs: TInputs;
        readonly ta: TaNamespace;
        readonly plot: typeof plot;
        readonly hline: typeof hline;
        readonly bgcolor: typeof bgcolor;
        readonly barcolor: typeof barcolor;
        readonly plotcandle: typeof plotcandle;
        readonly plotbar: typeof plotbar;
        readonly alert: typeof alert;
        readonly draw: DrawNamespace;
        readonly order: OrderNamespace;
        readonly state: StateNamespace;
        readonly barstate: BarStateView;
        readonly syminfo: SymInfoView;
        readonly timeframe: TimeframeView;
        readonly time: TimeNamespace;
        readonly session: SessionNamespace;
        readonly request: RequestNamespace;
        readonly runtime: RuntimeNamespace;
        readonly signal?: (conditionId: string, fired: boolean) => void;
    };
    export type ComputeFn<TInputs = Readonly<Record<string, unknown>>> = (
        ctx: ComputeContext<TInputs>,
    ) => void;
    export type CompiledScriptObject = {
        readonly manifest: ScriptManifest;
        readonly compute: ComputeFn;
        readonly output: (name: string) => Series<number>;
        readonly withInputs: (
            overrides: Readonly<Record<string, unknown>>,
        ) => CompiledScriptObject;
    };
    export type CompiledScriptBundle = Readonly<{
        readonly primary: CompiledScriptObject;
        readonly siblings: ReadonlyArray<{
            readonly exportName: string;
            readonly compiled: CompiledScriptObject;
        }>;
        readonly dependencies: ReadonlyArray<{
            readonly localId: string;
            readonly compiled: CompiledScriptObject;
            readonly inputOverrides?: Readonly<Record<string, unknown>>;
        }>;
    }>;
    export function isCompiledScriptBundle(
        v: CompiledScriptObject | CompiledScriptBundle,
    ): v is CompiledScriptBundle;
    export type DefineIndicatorOpts<I extends InputSchema = InputSchema> = Readonly<{
        name: string;
        apiVersion: 1;
        overlay?: boolean;
        inputs?: I;
        compute: ComputeFn<ResolveComputeInputs<I>>;
        maxDrawings?: DrawingCounts;
        outputs?: ReadonlyArray<OutputDeclaration>;
    }> & ScriptOverrides;
    export type DefineAlertOpts<I extends InputSchema = InputSchema> = Readonly<{
        name: string;
        apiVersion: 1;
        inputs?: I;
        compute: ComputeFn<ResolveComputeInputs<I>>;
    }> & Omit<ScriptOverrides, "scale" | "format" | "precision">;
    export type DefineAlertConditionOpts<I extends InputSchema = InputSchema> = Readonly<{
        name: string;
        apiVersion: 1;
        inputs?: I;
        conditions: Readonly<Record<string, AlertConditionDescriptor>>;
        compute: ComputeFn<ResolveComputeInputs<I>>;
    }>;
    export type DefineDrawingOpts<I extends InputSchema = InputSchema> = Readonly<{
        name: string;
        apiVersion: 1;
        inputs?: I;
        compute: ComputeFn<ResolveComputeInputs<I>>;
        maxDrawings?: DrawingCounts;
    }> & Omit<ScriptOverrides, "maxBarsBack" | "scale">;
    export function defineIndicator<I extends InputSchema = InputSchema>(opts: DefineIndicatorOpts<I>): CompiledScriptObject;
    export function defineAlert<I extends InputSchema = InputSchema>(opts: DefineAlertOpts<I>): CompiledScriptObject;
    export function defineAlertCondition<I extends InputSchema = InputSchema>(opts: DefineAlertConditionOpts<I>): CompiledScriptObject;
    export function defineDrawing<I extends InputSchema = InputSchema>(opts: DefineDrawingOpts<I>): CompiledScriptObject;
    export type StatefulPrimitiveEntry = Readonly<{ name: string; slot: boolean }>;
    export const STATEFUL_PRIMITIVES: ReadonlySet<StatefulPrimitiveEntry>;
    export const STATEFUL_PRIMITIVES_BY_NAME: ReadonlyMap<string, StatefulPrimitiveEntry>;
}

declare module "@invinite-org/chartlang-core/time" {
    import type { Time } from "@invinite-org/chartlang-core";
    export type SessionType = "regular" | "extended";
    export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;
    export type SessionBounds = Readonly<{ startMs: number; endMs: number }>;
    export type SessionCalendarDay =
        | Readonly<{ dayKey: string; kind: "closed" }>
        | Readonly<{ dayKey: string; kind: "halfDay"; closeMinutes: number }>;
    export type SessionCalendar = Readonly<{
        lookup(dayKey: string): SessionCalendarDay | null;
    }>;
    export function createSessionCalendar(days: ReadonlyArray<SessionCalendarDay>): SessionCalendar;
    export const session: Readonly<{
        regular(tz: string, t: Time, calendar?: SessionCalendar): SessionBounds | null;
        extended(tz: string, t: Time, calendar?: SessionCalendar): SessionBounds | null;
        isOpen(tz: string, t: Time, type: SessionType, calendar?: SessionCalendar): boolean;
    }>;
    export function weekday(tz: string, t: Time): Weekday;
    export function nyDayKey(t: Time): string;
    export function nySessionBounds(t: Time, calendar?: SessionCalendar): SessionBounds;
    export function weekKey(tz: string, t: Time): string;
}
`;

/**
 * The compiler options the compiler pins for every script. ES2022 target,
 * Bundler module resolution, strict mode, no DOM. Scripts that depend on
 * browser globals fail the `forbiddenConstructs` pass on the global access
 * itself; the `lib` setting keeps the typechecker from accepting them in the
 * first place.
 *
 * @since 0.1
 * @example
 *     import { COMPILER_OPTIONS } from "@invinite-org/chartlang-compiler/program";
 *     void COMPILER_OPTIONS;
 */
export const COMPILER_OPTIONS: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    noEmit: true,
    lib: ["lib.es2022.d.ts"],
    skipLibCheck: true,
    esModuleInterop: true,
    isolatedModules: true,
    verbatimModuleSyntax: false,
    allowJs: false,
};

/**
 * The return shape of `createProgramForSource`. Callers use `sourceFile` for
 * AST walks, `checker` for symbol resolution, and `program` as the root
 * handle when they need diagnostics from `tsc` itself (not used in Phase 1,
 * but kept on the type so Task 3 can plug in `program.getSemanticDiagnostics`
 * without an API change).
 *
 * @since 0.1
 * @example
 *     // const { sourceFile, checker } = createProgramForSource(src, opts);
 *     const shape: { sourceFile: unknown; checker: unknown; program: unknown } = {
 *         sourceFile: null,
 *         checker: null,
 *         program: null,
 *     };
 *     void shape;
 */
export type ProgramForSource = Readonly<{
    program: ts.Program;
    sourceFile: ts.SourceFile;
    checker: ts.TypeChecker;
}>;

/**
 * Build a single-file TypeScript program for an in-memory `.chart.ts`
 * source. The synthetic file lives at `sourcePath` (POSIX, as the user
 * would write it); imports of `@invinite-org/chartlang-core` resolve
 * against the in-memory ambient shim. Returns the source file and a
 * configured type checker — the caller never sees the underlying compiler
 * host plumbing.
 *
 * @since 0.1
 * @example
 *     // const { sourceFile, checker } = createProgramForSource(
 *     //     'export default defineIndicator({ name: "x", apiVersion: 1, compute: () => {} });',
 *     //     { sourcePath: "demo.chart.ts" },
 *     // );
 *     const fn: typeof createProgramForSource = createProgramForSource;
 *     void fn;
 */
export function createProgramForSource(
    source: string,
    opts: {
        readonly sourcePath: string;
        readonly chartImports?: ReadonlyArray<string>;
        readonly inMemoryChartImports?: ReadonlyArray<string>;
    },
): ProgramForSource {
    const sourcePath = normalisePath(opts.sourcePath);
    const sourceFile = ts.createSourceFile(
        sourcePath,
        source,
        ts.ScriptTarget.ES2022,
        true,
        ts.ScriptKind.TS,
    );
    const shimFile = ts.createSourceFile(
        CORE_MODULE_PATH,
        CORE_AMBIENT_SHIM,
        ts.ScriptTarget.ES2022,
        true,
        ts.ScriptKind.TS,
    );

    // Synthesise an ambient declaration for every `.chart` / `.chart.ts`
    // import the caller pre-scanned. Each module exports a default
    // `CompiledScriptObject` so consumer-side typecheck passes; the
    // analysis pass walks the real `ProducerSnapshot` for output-title
    // validation (see `extractDependencyGraph.ts`).
    const chartImports = opts.chartImports ?? [];
    const chartShimPath = "/__chartlang__/chart-imports.d.ts";
    const VIRTUAL_FILE_SET = new Set<string>([sourcePath, CORE_MODULE_PATH]);
    let chartShimFile: ts.SourceFile | undefined;
    if (chartImports.length > 0) {
        VIRTUAL_FILE_SET.add(chartShimPath);
        const body = chartImports
            .map(
                (specifier) => `
declare module ${JSON.stringify(specifier)} {
    import type { CompiledScriptObject } from "@invinite-org/chartlang-core";
    const value: CompiledScriptObject;
    export default value;
}`,
            )
            .join("\n");
        chartShimFile = ts.createSourceFile(
            chartShimPath,
            body,
            ts.ScriptTarget.ES2022,
            true,
            ts.ScriptKind.TS,
        );
    }

    // A host that compiles a single source string (the demo's
    // `/api/compile` route) cannot read sibling `./X.chart` producers from
    // disk. The ambient `declare module "./X.chart"` shim above does NOT
    // satisfy a *relative* import (TS only consults ambient declarations for
    // bare specifiers), so each in-memory specifier is served as its own
    // virtual stub `.ts` file — typed as `CompiledScriptObject`, identical to
    // the ambient shim's body — and mapped to the import via a host
    // `resolveModuleNames` hook. The analysis pass still validates the real
    // producer outputs (`extractDependencyGraph`); these stubs only keep the
    // consumer's `typecheck` clean. Empty list ⇒ no hook, default resolution
    // (byte-identical behaviour for the disk path).
    const inMemoryChartImports = opts.inMemoryChartImports ?? [];
    const chartStubPathBySpecifier = new Map<string, string>();
    const chartStubFileByPath = new Map<string, ts.SourceFile>();
    inMemoryChartImports.forEach((specifier, index) => {
        const stubPath = `/__chartlang__/chart-import-${index}.ts`;
        chartStubPathBySpecifier.set(specifier, stubPath);
        chartStubFileByPath.set(
            stubPath,
            ts.createSourceFile(
                stubPath,
                `import type { CompiledScriptObject } from "@invinite-org/chartlang-core";\ndeclare const value: CompiledScriptObject;\nexport default value;\n`,
                ts.ScriptTarget.ES2022,
                true,
                ts.ScriptKind.TS,
            ),
        );
        VIRTUAL_FILE_SET.add(stubPath);
    });

    const fallbackHost = ts.createCompilerHost(COMPILER_OPTIONS, true);

    const host: ts.CompilerHost = {
        ...fallbackHost,
        getSourceFile(
            fileName,
            languageVersionOrOptions,
            onError,
            shouldCreateNewSourceFile,
        ): ts.SourceFile | undefined {
            if (fileName === sourcePath) return sourceFile;
            if (fileName === CORE_MODULE_PATH) return shimFile;
            if (fileName === chartShimPath && chartShimFile !== undefined) {
                return chartShimFile;
            }
            const stub = chartStubFileByPath.get(fileName);
            if (stub !== undefined) return stub;
            return fallbackHost.getSourceFile(
                fileName,
                languageVersionOrOptions,
                onError,
                shouldCreateNewSourceFile,
            );
        },
        fileExists(fileName) {
            return VIRTUAL_FILE_SET.has(fileName) || fallbackHost.fileExists(fileName);
        },
    };

    // Only divert resolution when there are in-memory chart stubs to serve;
    // an in-memory specifier maps to its stub, everything else (core's ambient
    // module, any disk `.chart`) resolves exactly as the default host would.
    if (inMemoryChartImports.length > 0) {
        host.resolveModuleNames = (moduleNames, containingFile, _r, _rd, options) =>
            moduleNames.map((name) => {
                const stubPath = chartStubPathBySpecifier.get(name);
                if (stubPath !== undefined) {
                    return { resolvedFileName: stubPath, extension: ts.Extension.Ts };
                }
                return ts.resolveModuleName(name, containingFile, options, fallbackHost)
                    .resolvedModule;
            });
    }

    const rootNames: string[] = [sourcePath, CORE_MODULE_PATH];
    if (chartShimFile !== undefined) rootNames.push(chartShimPath);
    for (const stubPath of chartStubPathBySpecifier.values()) rootNames.push(stubPath);
    const program = ts.createProgram({
        rootNames,
        options: COMPILER_OPTIONS,
        host,
    });
    return Object.freeze({
        program,
        sourceFile,
        checker: program.getTypeChecker(),
    });
}

function normalisePath(p: string): string {
    return p.replace(/\\/g, "/").replace(/^\.\//, "");
}

// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type {
    CandleEvent,
    Capabilities,
    PlotOverride,
    RunnerEmissions,
} from "@invinite-org/chartlang-adapter-kit";
import type {
    Bar,
    CompiledScriptBundle,
    CompiledScriptObject,
    ComputeFn,
    ExternalSeriesFeedMap,
    RequestedFeed,
    ScriptManifest,
    SessionCalendarDay,
    StateSnapshot,
} from "@invinite-org/chartlang-core";
import {
    SnapshotError,
    createSessionCalendar,
    feedKey,
    isCompiledScriptBundle,
} from "@invinite-org/chartlang-core";

import {
    type DepOutputStore,
    type DepRunner,
    type LocateScriptError,
    type SiblingRunner,
    createDepOutputStore,
    createDepRunner,
    createSiblingRunner,
    installDepOutputGlobal,
} from "./dep/index.js";
import { pushDiagnostic, resolveDefaultPane, resolveScriptPane } from "./emit/index.js";
import {
    dispose as disposeImpl,
    drain as drainImpl,
    onBarClose as onBarCloseImpl,
    onBarTick as onBarTickImpl,
    onHistory as onHistoryImpl,
} from "./execution/index.js";
import { reportStaleBarEvent } from "./execution/mainStep.js";
import {
    createExternalSeriesSlots,
    isExternalSeriesFeed,
    replaceExternalSeriesFeedMap,
} from "./inputs/externalSeriesFeeds.js";
import { resolveInputs } from "./inputs/index.js";
import type { PersistentStateStore } from "./persistentStateStore.js";
import {
    PERSISTENCE_INTERVAL_MS,
    captureStateSnapshot,
    maybeSaveStateSnapshot,
    restoreStateSnapshot,
    saveStateSnapshot,
} from "./persistentStateStore.runtime.js";
import { validateSnapshot } from "./persistentStateStore.validate.js";
import {
    buildSecurityExprRunners,
    driveSecurityExpressions,
} from "./request/securityExprRunner.js";
import {
    type SecurityRoster,
    mountSecurityRoster,
    resolveFeedSymbol,
} from "./request/securityRoster.js";
import {
    FLAT_ORDER_POSITION,
    type MutableRunnerEmissions,
    type RuntimeContext,
} from "./runtimeContext.js";
import { type StateStore, inMemoryStateStore } from "./stateStore.js";
import { type StreamState, createStreamState, placeBarEvent, writeBar } from "./streamState.js";
import { type AdapterSymInfo, createRuntimeViews, makeSymInfoView } from "./views/index.js";

/**
 * Internal handle the execution functions read and mutate per step. Lives
 * inside `createScriptRunner`'s closure; never exposed on the public
 * barrel. `barIndex` is the only mutable field — `onBarClose` increments
 * it; `onBarTick` does not.
 *
 * @since 0.1
 * @example
 *     // RunnerState is internal — execution functions accept it as
 *     // their first argument:
 *     //   await onBarClose(state, rawBar);
 */
export type RunnerState = {
    readonly manifest: ScriptManifest;
    readonly compute: ComputeFn;
    readonly capabilities: Capabilities;
    readonly stateStore: StateStore;
    readonly persistenceIntervalMs: number;
    readonly now: () => number;
    readonly mainStream: StreamState;
    readonly runtimeContext: RuntimeContext;
    readonly emissions: MutableRunnerEmissions;
    /**
     * Sub-runners for every private dep entry of a
     * `CompiledScriptBundle`. Empty array for single-script callers.
     * Walked in declaration order before the primary's compute each
     * bar. @since 0.7
     */
    readonly depRunners: ReadonlyArray<DepRunner>;
    /**
     * Sub-runners for every drawn named-export entry of a
     * `CompiledScriptBundle`. Empty for single-script callers.
     * Walked in declaration order after deps, before the primary's
     * compute. @since 0.7
     */
    readonly siblingRunners: ReadonlyArray<SiblingRunner>;
    /**
     * Shared titled-output buffer for the bundle. `null` for
     * single-script callers (no deps to read from). @since 0.7
     */
    readonly depOutputStore: DepOutputStore | null;
    /**
     * Per-bar flag set by `runDepStep` when any dep halts. Read by
     * `onBarClose` / `onBarTick` after the primary's compute returns,
     * clearing the primary's plot/drawing/alert queues. Reset at the
     * top of every bar. @since 0.7
     */
    depErroredThisBar: boolean;
    /** Index of the open bar, or of the next one: it counts CLOSED bars. */
    barIndex: number;
    /**
     * The last step was a tick, so the `state.*` slots hold writes the next
     * step must not see.
     * @since 1.22
     */
    hasTentativeState?: boolean;
    /**
     * The `CreateScriptRunnerArgs` this state was built from. Stashed by
     * {@link buildPrimaryState} so {@link resetStateForHistoryReseed} can
     * rebuild the runner in place from `onHistoryImpl` — which has only
     * `state` in scope, not `args` / `primary`. Absent on dep / sibling
     * sub-runner states (built by `dep/DepRunner.ts`): they never take a
     * `history` re-push, so a re-seed on such a state is a documented no-op.
     * @since 1.10
     */
    args?: CreateScriptRunnerArgs;
    /**
     * The primary `CompiledScriptObject` this state was built from (the
     * bundle primary, or the single compiled script). Paired with `args`
     * for the in-place re-seed rebuild. Absent on sub-runner states.
     * @since 1.10
     */
    primary?: CompiledScriptObject;
    /**
     * Set by a `close` with `forming: true`: the state holds a bar that is
     * still open, so `saveStateSnapshot` never writes it to the persistent
     * store again, `dispose` included.
     * @since 1.21
     */
    holdsFormingBar?: true;
};

/**
 * The user-facing handle `createScriptRunner` returns. Hosts (Worker,
 * QuickJS, conformance harness) drive a `ScriptRunner` through the
 * standard lifecycle: `load → onHistory → onBarClose × N → onBarTick × M
 * → drain → dispose`. PLAN §6.1 fixes this shape; consumer-repo hosts
 * pin against it.
 *
 * `onHistory` / `onBarClose` / `onBarTick` return `Promise<void>` — the
 * runtime allows compute bodies to `await` (Phase 1 doesn't, but the
 * surface is forward-compatible with Phase-5 `request.security` warmup).
 *
 * @since 0.1
 * @example
 *     // import { createScriptRunner }
 *     //     from "@invinite-org/chartlang-runtime";
 *     // const runner = createScriptRunner({ compiled, capabilities });
 *     // await runner.onHistory(historicalBars);
 *     // const emissions = runner.drain();
 *     // runner.dispose();
 */
export type ScriptRunner = {
    onHistory(bars: ReadonlyArray<Bar>): Promise<void>;
    onBarClose(bar: Bar): Promise<void>;
    onBarTick(bar: Bar): Promise<void>;
    push(event: CandleEvent): Promise<void>;
    warmStart(currentMainBarTime: number): Promise<void>;
    drain(): RunnerEmissions;
    /**
     * Replace the per-slot presentation override map live. Cheap and
     * recompute-free — the swap takes effect on the NEXT push's
     * `compute`; the just-pushed bar's drain returns the pre-swap
     * emissions (already baked during that bar's `compute`). Entries
     * are frozen on assignment; overrides are presentation-only and
     * never feed `compute`.
     *
     * @since 0.8
     * @stable
     * @example
     *     // runner.setPlotOverrides({ "ema.chart.ts:12:5#0": { visible: false } });
     */
    setPlotOverrides(next: Readonly<Record<string, PlotOverride>>): void;
    /**
     * Replace the complete external-series feed map live. The swap is
     * recompute-free and affects the next `compute`; partial maps are not
     * merged with previous feeds.
     *
     * @since 1.9
     * @stable
     * @example
     *     // runner.setExternalSeries({ earnings: { values: [1, 2, 3] } });
     */
    setExternalSeries(feeds: ExternalSeriesFeedMap): void;
    /**
     * Capture the runner's whole persistable state on demand — OHLCV rings
     * for every stream, `ta.*` accumulators, and each runner section's
     * `state.*` slots. Same payload the cadence-driven persistent store
     * writes, without needing a store.
     *
     * Returns `null` when the captured state is not JSON-clean (the
     * validator rejects it), which is the same disposition
     * `saveStateSnapshot` takes before it downgrades to a diagnostic.
     *
     * @since 1.10
     * @stable
     * @example
     *     // const snapshot = runner.exportSnapshot();
     */
    exportSnapshot(): StateSnapshot | null;
    /**
     * Restore a snapshot captured by {@link ScriptRunner.exportSnapshot}
     * into this runner.
     *
     * Throws {@link SnapshotError} when the payload fails validation —
     * including a `snapshotVersion: 1` payload, which predates `barIndex`
     * and is rejected rather than coerced. The returned `barIndex` is the
     * last bar folded into the restored state (`-1` when the snapshot was
     * captured before any bar closed), so the caller resumes at
     * `barIndex + 1`; skipping already-folded bars is the caller's job.
     *
     * The runtime enforces no ordering rule here — hosts do (import is
     * legal only after `load` and before the first push).
     *
     * @since 1.10
     * @stable
     * @example
     *     // const { barIndex } = runner.importSnapshot(snapshot);
     */
    importSnapshot(snapshot: StateSnapshot): { barIndex: number };
    dispose(): Promise<void>;
};

/**
 * Constructor arguments for {@link createScriptRunner}. `stateStore`
 * defaults to {@link inMemoryStateStore} so callers without persistence
 * needs can omit it. `symInfo` defaults to empty sentinels and is gated
 * by `capabilities.symInfoFields` at mount. `resolveInputs` is called
 * once at mount with `manifest.name`; worker-backed callers can pass an
 * already structured-cloned `inputOverrides` record instead.
 * `persistentStateStore` is the PLAN §6.9 cross-mount snapshot store;
 * `persistenceIntervalMs` defaults to 60 seconds.
 *
 * @since 0.1
 * @example
 *     // const args: CreateScriptRunnerArgs = {
 *     //     compiled,
 *     //     capabilities,
 *     //     stateStore: inMemoryStateStore(),
 *     // };
 */
export type CreateScriptRunnerArgs = {
    /**
     * Either a single `CompiledScriptObject` (Phase-1 contract — preserved
     * byte-identically) or a `CompiledScriptBundle` whose primary script
     * is mounted alongside one `DepRunner` per private dep entry and one
     * `SiblingRunner` per drawn named export.
     *
     * The `.manifest` MUST be the compiler-derived one — obtained via
     * {@link buildBundleFromModule} (which merges the compiled `__manifest`
     * sidecar), NOT a raw `defineIndicator(...)` author-eval return. The
     * author stub zeroes `maxLookback` / `seriesCapacities` /
     * `requestedFeeds`, which would collapse every series ring to capacity 1
     * (all-NaN history reads) and drop every secondary feed. Pass the module
     * namespace through `buildBundleFromModule` first.
     *
     * @since 0.1 — widened to bundle in 0.7
     */
    readonly compiled: CompiledScriptObject | CompiledScriptBundle;
    readonly capabilities: Capabilities;
    readonly stateStore?: StateStore;
    readonly persistentStateStore?: PersistentStateStore;
    readonly persistenceIntervalMs?: number;
    readonly now?: () => number;
    readonly symInfo?: AdapterSymInfo;
    readonly resolveInputs?: (scriptId: string) => Readonly<Record<string, unknown>>;
    readonly inputOverrides?: Readonly<Record<string, unknown>>;
    readonly resolveExternalSeries?: (scriptId: string) => ExternalSeriesFeedMap;
    readonly externalSeriesFeeds?: ExternalSeriesFeedMap;
    readonly resolvePlotOverrides?: (scriptId: string) => Readonly<Record<string, PlotOverride>>;
    readonly plotOverrides?: Readonly<Record<string, PlotOverride>>;
    /**
     * Exchange-calendar ROWS (holidays + half days) for the mounted symbol.
     * chartlang is data-source-neutral, so the consumer supplies the rows and
     * the runner builds the O(1) `SessionCalendar` once at mount. Rows are the
     * wire form on purpose — a `lookup()` interface cannot cross the worker /
     * QuickJS membrane, so both hosts carry them on the `load` frame.
     * `session.isOpen` is the only accessor that reads them; bar AGGREGATION
     * stays the consumer's job.
     *
     * @since 1.10
     */
    readonly sessionCalendar?: ReadonlyArray<SessionCalendarDay>;
    /**
     * Where in the compiled module an error was thrown. A throwing dependency
     * or second export does not stop the script; with this its `dep-error`
     * diagnostic carries the answer as `positions`. The runtime knows neither
     * the module's address nor the engine's stack format, so the host says it
     * (`readScriptErrorPositions` in host-worker).
     *
     * @since 1.22
     */
    readonly locateScriptError?: LocateScriptError;
    /**
     * The `request.security` feeds as the host resolved them, with the inputs'
     * current values. Replaces the manifest's `requestedFeeds` and
     * `securityExpressions`; a request outside it is diagnosed and reads `NaN`.
     *
     * @since 1.23
     */
    readonly securityRoster?: SecurityRoster;
};

function resolveCapacity(manifest: ScriptManifest): number {
    const { ohlcv, dynamicFallback } = manifest.seriesCapacities;
    const fallback = manifest.maxLookback + 1;
    // `dynamicFallback` is the compiler's §6.6 safety net: a non-literal
    // series index (e.g. `trend[LOOKBACK]` with `const LOOKBACK = 20`)
    // cannot be sized statically, so `extractMaxLookback` emits a 5000-slot
    // request instead of bumping `maxLookback`. Honour it here — otherwise
    // the buffer collapses to `maxLookback + 1` and every dynamic-index read
    // past slot 0 returns NaN (the "forecast line never drawn" bug).
    return Math.max(1, ohlcv ?? fallback, dynamicFallback ?? 0);
}

// Every script of a bundle reads the one main stream (and the one set of
// secondary streams), so the buffers have to satisfy the deepest reader, not
// just the default export.
function resolveBundleCapacity(compiled: CompiledScriptObject | CompiledScriptBundle): number {
    if (!isCompiledScriptBundle(compiled)) return resolveCapacity(compiled.manifest);
    const scripts = [
        compiled.primary,
        ...[...compiled.siblings, ...compiled.dependencies].map((e) => e.compiled),
    ];
    return Math.max(...scripts.map((script) => resolveCapacity(script.manifest)));
}

// A manifest produced BEFORE the multi-symbol feature has no `requestedFeeds`
// field but may carry `requestedIntervals`; projecting the interval list to
// symbol-omitted feeds keeps such a manifest mounting its main-symbol HTF
// streams. This `requestedFeeds ?? …` fallback is the apiVersion-1
// forward-compat seam; because `feedKey(undefined, iv) === iv`, the resulting
// keys equal today's interval keys exactly.
function legacyFeedsFromIntervals(manifest: ScriptManifest): RequestedFeed[] {
    return manifest.requestedIntervals.map((interval) => ({ interval }));
}

function createSecondaryStreams(
    manifest: ScriptManifest,
    capacity: number,
    chartSymbol: string,
): Map<string, StreamState> {
    const streams = new Map<string, StreamState>();
    const feeds = manifest.requestedFeeds ?? legacyFeedsFromIntervals(manifest);
    for (const feed of feeds) {
        // Collapse a feed whose symbol IS the chart symbol (omitted, or the
        // author passed the chart's own ticker explicitly) to `undefined`
        // BEFORE keying, mirroring `requestNamespace`'s resolution: `feedKey`
        // then yields the bare interval, so both spellings hit one stream and
        // the chart-symbol path stays byte-identical to the baseline. A
        // genuinely different symbol survives as `"<symbol>@<interval>"`.
        const resolved = resolveFeedSymbol(feed.symbol, chartSymbol);
        const key = feedKey(resolved, feed.interval);
        if (streams.has(key)) continue;
        const symbol = feed.symbol ?? chartSymbol;
        streams.set(key, createStreamState({ interval: feed.interval, capacity, symbol }));
    }
    return streams;
}

function externalSeriesDescriptors(
    manifest: ScriptManifest,
): ReadonlyArray<Readonly<{ inputKey: string; feedName: string }>> {
    const descriptors: Array<Readonly<{ inputKey: string; feedName: string }>> = [];
    for (const [inputKey, descriptor] of Object.entries(manifest.inputs)) {
        if (descriptor.kind === "external-series") {
            descriptors.push(Object.freeze({ inputKey, feedName: descriptor.name }));
        }
    }
    return Object.freeze(descriptors);
}

function externalSeriesFeedsFromInputOverrides(
    manifest: ScriptManifest,
    overrides: Readonly<Record<string, unknown>>,
): ExternalSeriesFeedMap {
    const feeds: Record<string, ExternalSeriesFeedMap[string]> = {};
    for (const [inputKey, descriptor] of Object.entries(manifest.inputs)) {
        if (descriptor.kind !== "external-series") continue;
        const override = overrides[inputKey];
        if (isExternalSeriesFeed(override)) feeds[descriptor.name] = override;
    }
    return replaceExternalSeriesFeedMap(feeds);
}

function resolveInitialExternalSeriesFeeds(
    args: CreateScriptRunnerArgs,
    manifest: ScriptManifest,
    inputOverrides: Readonly<Record<string, unknown>>,
): ExternalSeriesFeedMap {
    if (args.externalSeriesFeeds !== undefined) {
        return replaceExternalSeriesFeedMap(args.externalSeriesFeeds);
    }
    const resolved = args.resolveExternalSeries?.(manifest.name);
    if (resolved !== undefined) {
        return replaceExternalSeriesFeedMap(resolved);
    }
    return externalSeriesFeedsFromInputOverrides(manifest, inputOverrides);
}

/**
 * Each step starts with empty queues. Only the first `dep-error` with a message
 * knows its place in the module, so that one waits for the next drain.
 */
async function keepErrorPlaces<T>(state: RunnerState, step: () => Promise<T>): Promise<T> {
    const located = state.emissions.diagnostics.filter((entry) => entry.positions !== undefined);
    try {
        return await step();
    } finally {
        const now = state.emissions.diagnostics;
        now.unshift(...located.filter((entry) => !now.includes(entry)));
    }
}

async function closeMainBar(state: RunnerState, bar: Bar): Promise<void> {
    if (!(await keepErrorPlaces(state, () => onBarCloseImpl(state, bar)))) return;
    await maybeSaveStateSnapshot(state, state.now(), state.persistenceIntervalMs);
}

async function tickMainBar(state: RunnerState, bar: Bar): Promise<void> {
    // Only a tick that closed the bar before it is worth persisting.
    const outcome = await keepErrorPlaces(state, () => onBarTickImpl(state, bar));
    if (outcome !== "closed") return;
    await maybeSaveStateSnapshot(state, state.now(), state.persistenceIntervalMs);
}

async function pushMainEvent(state: RunnerState, event: CandleEvent): Promise<void> {
    switch (event.kind) {
        case "history":
            await onHistoryImpl(state, event.bars, event.lastBarForming);
            return;
        case "close":
            if (event.forming === true) {
                // Runs on a throwaway copy, which commits an open bar and is
                // never persisted, a throwing compute included.
                if (placeBarEvent(state.mainStream, event.bar.time) !== "stale") {
                    state.holdsFormingBar = true;
                }
                await onBarCloseImpl(state, event.bar, "forming");
                return;
            }
            await closeMainBar(state, event.bar);
            return;
        case "tick":
            await tickMainBar(state, event.bar);
            return;
    }
}

function pushUnknownSecondaryDiagnostic(state: RunnerState, streamKey: string): void {
    pushDiagnostic(state.emissions, {
        kind: "diagnostic",
        severity: "warning",
        code: "unknown-secondary-stream",
        message: `Secondary stream "${streamKey}" was not registered by the script manifest`,
        slotId: null,
        bar: state.barIndex,
    });
}

function pushSecondaryEvent(state: RunnerState, streamKey: string, event: CandleEvent): void {
    const stream = state.runtimeContext.secondaryStreams.get(streamKey);
    if (stream === undefined) {
        pushUnknownSecondaryDiagnostic(state, streamKey);
        return;
    }
    switch (event.kind) {
        case "history":
            for (const [i, bar] of event.bars.entries()) {
                const isOpen = event.lastBarForming === true && i === event.bars.length - 1;
                stepSecondaryBar(state, streamKey, stream, bar, isOpen ? "tick" : "history");
            }
            return;
        case "close":
        case "tick":
            stepSecondaryBar(state, streamKey, stream, event.bar, event.kind);
            return;
    }
}

// The main stream's rules without a compute: a tick opens or revises the
// stream's open bar, a close confirms or appends one, and every mounted
// expression on the feed takes the same step.
function stepSecondaryBar(
    state: RunnerState,
    streamKey: string,
    stream: StreamState,
    bar: Bar,
    kind: CandleEvent["kind"],
): void {
    const ctx = state.runtimeContext;
    const placement = placeBarEvent(stream, bar.time);
    if (placement === "stale" && (kind !== "history" || stream.forming !== null)) {
        reportStaleBarEvent(state, stream, streamKey, bar.time);
        return;
    }
    if (placement === "supersedes" && stream.forming !== null) {
        const openBar = stream.forming.bar;
        writeBar(stream, openBar, true);
        driveSecurityExpressions(ctx, streamKey, openBar, true);
    }
    const firstTimes = ctx.securityRoster?.firstTimes;
    if (Number.isNaN(firstTimes?.get(stream))) firstTimes?.set(stream, bar.time);
    writeBar(stream, bar, kind !== "tick");
    driveSecurityExpressions(ctx, streamKey, bar, kind !== "tick");
}

function primaryOf(compiled: CompiledScriptObject | CompiledScriptBundle): CompiledScriptObject {
    return isCompiledScriptBundle(compiled) ? compiled.primary : compiled;
}

function maxExternalFeedLength(feeds: ExternalSeriesFeedMap): number {
    let max = 0;
    for (const feed of Object.values(feeds)) {
        if (feed.values.length > max) max = feed.values.length;
    }
    return max;
}

function buildPrimaryState(
    args: CreateScriptRunnerArgs,
    primary: CompiledScriptObject,
    // Feeds a re-seed rebuild hands in for slot SIZING only (the live,
    // post-`setExternalSeries` map). Absent on the fresh initial build — the
    // args-resolved feeds are then the sole sizing source. See
    // {@link resetStateForHistoryReseed}.
    sizingExternalSeriesFeeds?: ExternalSeriesFeedMap,
): RunnerState {
    const capacity = resolveBundleCapacity(args.compiled);
    // The chart symbol is the adapter's `syminfo.ticker` when supplied — the
    // single existing mount-time source (the main stream's `symbol` is `""`
    // until bars flow). A symbol-omitted / explicit-chart-symbol request
    // collapses against this value to the bare-interval feed key.
    const chartSymbol = args.symInfo?.ticker ?? "";
    const mainStream = createStreamState({ interval: "", capacity, symbol: "" });
    const roster =
        args.securityRoster === undefined
            ? undefined
            : mountSecurityRoster(args.securityRoster, chartSymbol, capacity);
    const secondaryStreams =
        roster?.streams ?? createSecondaryStreams(primary.manifest, capacity, chartSymbol);
    const stateStore = args.stateStore ?? inMemoryStateStore();
    const now = args.now ?? Date.now;
    const overrides =
        args.inputOverrides ?? args.resolveInputs?.(primary.manifest.name) ?? Object.freeze({});
    const externalSeriesFeeds = resolveInitialExternalSeriesFeeds(
        args,
        primary.manifest,
        overrides,
    );
    // Belt-and-suspenders sizing for external-series slots. The shared
    // `capacity` is derived ONLY from OHLCV reads (`resolveCapacity`), so a
    // consumer that touches OHLCV only through an external series collapses it
    // to 1 — starving the external buffer and NaN-ing any `bound[n]` lookback.
    // An external feed is a full historical array, so its length is the natural
    // upper bound on how deep the script can index it; size each slot to at
    // least that. Sizing considers BOTH the args-resolved feeds and any live
    // feeds a re-seed hands in (post-`setExternalSeries`), so a re-seed that
    // rebuilds through here never reintroduces capacity 1 when the live feed is
    // longer than the load-time one. The OHLCV / main-stream capacity is left
    // untouched. A host that sends one-value windows (`offset`, @since 1.15)
    // gives no length to size from, so the manifest's own lookback — the
    // compiler folds `bound[n]` reads into `maxLookback` / `dynamicFallback` —
    // is a sizing source too.
    const externalSeriesCapacity = Math.max(
        capacity,
        primary.manifest.maxLookback + 1,
        primary.manifest.seriesCapacities.dynamicFallback ?? 0,
        maxExternalFeedLength(externalSeriesFeeds),
        sizingExternalSeriesFeeds === undefined
            ? 0
            : maxExternalFeedLength(sizingExternalSeriesFeeds),
    );
    const externalSeriesSlots = createExternalSeriesSlots(
        externalSeriesDescriptors(primary.manifest),
        externalSeriesCapacity,
    );
    const views = createRuntimeViews({
        syminfo: makeSymInfoView(args.symInfo ?? {}, args.capabilities.symInfoFields),
    });
    const emissions: MutableRunnerEmissions = {
        plots: [],
        drawings: [],
        alerts: [],
        alertConditions: [],
        orders: [],
        logs: [],
        diagnostics: [],
        fromBar: 0,
        toBar: 0,
    };
    const alertConditions = new Map(
        (primary.manifest.alertConditions ?? []).map((condition) => [condition.id, condition]),
    );
    const sessionCalendar =
        args.sessionCalendar === undefined
            ? undefined
            : createSessionCalendar(args.sessionCalendar);

    const state: RunnerState = {
        manifest: primary.manifest,
        compute: primary.compute,
        capabilities: args.capabilities,
        stateStore,
        persistenceIntervalMs: args.persistenceIntervalMs ?? PERSISTENCE_INTERVAL_MS,
        now,
        mainStream,
        runtimeContext: {
            stream: mainStream,
            stateStore,
            ...(args.persistentStateStore === undefined
                ? {}
                : { persistentStateStore: args.persistentStateStore }),
            lastPersistTime: 0,
            capabilities: args.capabilities,
            emissions,
            barIndex: () => state.barIndex,
            isTick: false,
            commits: false,
            drawingSlots: new Map(),
            openBar: null,
            drawingSubIdCounters: new Map(),
            drawingBucketCounters: {
                lines: 0,
                labels: 0,
                boxes: 0,
                polylines: 0,
                other: 0,
            },
            scriptMaxDrawings: primary.manifest.maxDrawings ?? null,
            stateSlots: new Map(),
            seriesSlots: new Map(),
            arraySlots: new Map(),
            mapSlots: new Map(),
            objectSeriesSlots: new Map(),
            chartSymbol,
            secondaryStreams,
            ...(roster === undefined ? {} : { securityRoster: roster.mounted }),
            requestSecurityBars: new Map(),
            requestSecurityAlignments: new Map(),
            requestSecurityAscendingBars: new Map(),
            requestLowerTfViews: new Map(),
            diagnosedRequestKeys: new Set(),
            diagnosedTzKeys: new Set(),
            sessionCalendar,
            alertConditions,
            diagnosedAlertConditionKeys: new Set(),
            diagnosedOrderSlots: new Set(),
            pendingOrders: [],
            orderPosition: FLAT_ORDER_POSITION,
            logBudget: 0,
            logBudgetExceededDiagnosed: false,
            resolvedInputs: Object.freeze({}),
            externalSeriesFeeds,
            externalSeriesSlots,
            defaultPane: resolveDefaultPane(primary.manifest),
            scriptPane: resolveScriptPane(primary.manifest),
            plotOverrides: Object.freeze({}),
            diagnosedInputKeys: new Set(),
            diagnosedUnsupportedInputKeys: new Set(),
            views,
        },
        emissions,
        depRunners: [],
        siblingRunners: [],
        depOutputStore: null,
        depErroredThisBar: false,
        barIndex: 0,
    };
    state.runtimeContext.resolvedInputs = resolveInputs(
        primary.manifest,
        overrides,
        state.runtimeContext,
    );
    state.runtimeContext.plotOverrides =
        args.plotOverrides ??
        args.resolvePlotOverrides?.(primary.manifest.name) ??
        Object.freeze({});
    if (roster === undefined) {
        const built = buildSecurityExprRunners(primary.manifest, state.runtimeContext, capacity);
        state.runtimeContext.securityExprRunners = built.bySlot;
        state.runtimeContext.securityExprRunnersByFeed = built.byFeed;
    } else {
        // Filled by the script's first calls (`makeRosterExprSeries`).
        state.runtimeContext.securityExprRunners = roster.mounted.runners;
        state.runtimeContext.securityExprRunnersByFeed = roster.mounted.byFeed;
    }
    state.runtimeContext.requestSecurityExprSeries = new Map();
    // Stash the rebuild inputs so a `history` re-push on a non-fresh runner
    // can rebuild this state in place from `onHistoryImpl` (which sees only
    // `state`). See `resetStateForHistoryReseed`.
    state.args = args;
    state.primary = primary;
    return state;
}

function attachBundle(
    primary: RunnerState,
    bundle: CompiledScriptBundle,
    capabilities: Capabilities,
    now: () => number,
    locateScriptError: LocateScriptError | undefined,
): void {
    const consumerLookback = Math.max(
        primary.manifest.maxLookback,
        ...bundle.siblings.map((s) => s.compiled.manifest.maxLookback),
    );
    // The stream capacity adds what `maxLookback` alone misses: a dynamic index
    // into a producer's output (`dynamicFallback`).
    const storeCapacity = Math.max(consumerLookback + 1, primary.mainStream.ohlcv.close.capacity);
    const producers = [
        ...bundle.dependencies.map((d) => ({
            producerId: d.localId,
            outputs: (d.compiled.manifest.outputs ?? []).map((o) => ({
                title: o.title,
            })),
        })),
        ...bundle.siblings.map((s) => ({
            producerId: s.exportName,
            outputs: (s.compiled.manifest.outputs ?? []).map((o) => ({
                title: o.title,
            })),
        })),
    ];
    const store = createDepOutputStore({ producers, capacity: storeCapacity });
    const { chartSymbol, securityRoster } = primary.runtimeContext;
    const depRunners: DepRunner[] = bundle.dependencies.map((entry) =>
        createDepRunner({
            compiled: entry.compiled,
            localId: entry.localId,
            parentCapabilities: capabilities,
            chartSymbol,
            mainStream: primary.mainStream,
            secondaryStreams: primary.runtimeContext.secondaryStreams,
            securityRoster,
            depOutputStore: store,
            inputOverrides: entry.inputOverrides ?? Object.freeze({}),
            sessionCalendar: primary.runtimeContext.sessionCalendar,
            now,
            locateScriptError,
        }),
    );
    const siblingRunners: SiblingRunner[] = bundle.siblings.map((entry) =>
        createSiblingRunner({
            compiled: entry.compiled,
            exportName: entry.exportName,
            // A consumed export is mounted twice: as the dependency its
            // consumers read and as the script the host draws. Only the first
            // may feed the store, or every bar would count twice.
            capturesOutputs: bundle.dependencies.every((d) => d.localId !== entry.exportName),
            parentCapabilities: capabilities,
            chartSymbol,
            mainStream: primary.mainStream,
            secondaryStreams: primary.runtimeContext.secondaryStreams,
            securityRoster,
            depOutputStore: store,
            inputOverrides: Object.freeze({}),
            sessionCalendar: primary.runtimeContext.sessionCalendar,
            now,
            locateScriptError,
        }),
    );
    Object.assign(primary, {
        depRunners,
        siblingRunners,
        depOutputStore: store,
    });
    primary.runtimeContext.depOutputStore = store;
    installDepOutputGlobal();
}

/**
 * Re-seed a live runner's state for a `history` re-push. A `history` event
 * on a non-fresh runner (`state.barIndex > 0`) whose bars OVERLAP the
 * already-processed history (the caller in `execution/onHistory.ts` gates on
 * `bars[0].time <=` the last closed bar's time — a strictly-newer forward
 * continuation appends instead) is a full **re-seed**: the
 * whole `RunnerState` is rebuilt via {@link buildPrimaryState} (fresh main +
 * secondary streams, ta / `state.*` slots, dep / sibling runners,
 * external-series slots, emissions) and the caller then replays the supplied
 * bars from bar 0. This is the durable fix for feeds/overrides that changed
 * after the first seed but could never be re-read for past bars.
 *
 * **Preserved (latest LIVE values, not the load-time seed):** the
 * `externalSeriesFeeds` and `plotOverrides` maps — the whole point of a
 * re-seed is to re-read the post-`setExternalSeries` / `setPlotOverrides`
 * maps from bar 0. The persistence store handle, `now`, and capabilities ride
 * through `state.args` by reference; `warmStart` is **not** auto-run (a
 * re-seed mirrors a fresh load and leaves the snapshot untouched).
 *
 * **Rebuilt fresh:** everything else, including secondary streams (they start
 * empty — the host re-pushes secondary history), `diagnosedInputKeys`, and
 * `diagnosedUnsupportedInputKeys` — so a re-seed re-warns about a gated input
 * kind exactly once, like a fresh mount.
 *
 * **Dropped:** any undrained emissions queued before the re-seed — their bar
 * indices conflict with the replayed `0..N-1` range, and a host that re-pushes
 * history has abandoned the prior emission stream.
 *
 * Shape: an in-place `Object.assign(state, buildPrimaryState(...))`. The live
 * `state` object identity is preserved (every `ScriptRunner` closure + every
 * execution function holds this exact object), so no closure that captured it
 * needs touching — EXCEPT the `runtimeContext.barIndex` closure, which
 * `buildPrimaryState` bakes over its throwaway local and which is re-pointed
 * at the live `state` after the assign (otherwise the replayed computes would
 * read the discarded object's frozen `barIndex === 0`). The alternative — a
 * mutable holder + `getState()` — would touch every closure and is rejected
 * for a larger diff.
 *
 * Callable from `execution/onHistory.ts` via a direct value import: this
 * closes a runtime import cycle (`createScriptRunner → execution/index →
 * onHistory → createScriptRunner`), but the reference is resolved only at
 * call time (this hoisted function runs during execution, long after every
 * module has initialised), so the cycle is safe. `args` / `primary` are
 * stashed on `state` by `buildPrimaryState`; a `state` that lacks them (a
 * dep / sibling sub-runner, which never takes a `history` re-push) is a no-op.
 *
 * Exported so the symbol lands verbatim in bundled hosts (it doubles as the
 * invinite preflight probe marker against `worker-boot.js`).
 *
 * @since 1.10
 * @example
 *     // await runner.onHistory(firstBars); // seeds bars 0..N-1
 *     // runner.setExternalSeries(realFeeds);
 *     // await runner.onHistory(firstBars); // re-seeds; replays with real feeds
 */
export function resetStateForHistoryReseed(state: RunnerState): void {
    const { args, primary } = state;
    if (args === undefined || primary === undefined) return;
    // Capture the latest LIVE presentation + feed maps (post-setPlotOverrides /
    // setExternalSeries) before the rebuild discards the old context.
    const liveExternalSeriesFeeds = state.runtimeContext.externalSeriesFeeds;
    const livePlotOverrides = state.runtimeContext.plotOverrides;

    // Hand the live feeds to the rebuild for slot SIZING so a re-seed after a
    // `setExternalSeries` (which may bind a longer feed than the load-time one,
    // e.g. from unbound → a full history) never reintroduces a capacity-1
    // external buffer. The live feeds are restored as the runtime feeds below.
    const rebuilt = buildPrimaryState(args, primary, liveExternalSeriesFeeds);
    if (isCompiledScriptBundle(args.compiled)) {
        attachBundle(
            rebuilt,
            args.compiled,
            args.capabilities,
            rebuilt.now,
            args.locateScriptError,
        );
    }

    // In-place swap: keep the live `state` identity, overwrite its fields with
    // the freshly-built ones (this drops the old emissions + `barIndex`, and
    // re-stashes `args` / `primary` so a SECOND re-seed still works).
    Object.assign(state, rebuilt);

    // `buildPrimaryState` baked the `barIndex` closure over the throwaway
    // `rebuilt` object; re-point it at the live `state` so `onBarClose`'s
    // `state.barIndex += 1` is visible to primitives during the replay.
    // `Object.assign` is the no-`as` write past the `readonly barIndex` field.
    Object.assign(state.runtimeContext, { barIndex: () => state.barIndex });

    // Restore the preserved live maps onto the fresh context.
    state.runtimeContext.externalSeriesFeeds = liveExternalSeriesFeeds;
    state.runtimeContext.plotOverrides = livePlotOverrides;
}

/**
 * Build a `ScriptRunner` for a compiled chartlang script. The runner
 * owns one `StreamState`, one `MutableRunnerEmissions` queue set, and
 * the `RuntimeContext` Task 7-8 primitives read through
 * `ACTIVE_RUNTIME_CONTEXT`. Phase 1 ships a single-stream model; the
 * `requestedIntervals` field on the manifest is always empty.
 *
 * Capacity sizing follows PLAN §6.6: take the max of
 * `manifest.seriesCapacities.ohlcv` (compiler-emitted per-series
 * lookback) or the `manifest.maxLookback + 1` floor, and
 * `manifest.seriesCapacities.dynamicFallback` (the 5000-slot safety net the
 * compiler emits when a series is read at a non-literal index it cannot size
 * statically), clamped to a minimum of 1 so an empty-history script still has
 * a valid head slot. A `CompiledScriptBundle` takes the largest of these over
 * the primary, its siblings and its dependencies: they share the buffers.
 *
 * @since 0.1 — widened to accept `CompiledScriptBundle` in 0.7.
 * @example
 *     // import { createScriptRunner } from "@invinite-org/chartlang-runtime";
 *     // const runner = createScriptRunner({ compiled, capabilities });
 *     // await runner.onHistory([]);
 *     // runner.drain();
 *     // runner.dispose();
 */
export function createScriptRunner(args: CreateScriptRunnerArgs): ScriptRunner {
    const primary = primaryOf(args.compiled);
    const state = buildPrimaryState(args, primary);
    if (isCompiledScriptBundle(args.compiled)) {
        attachBundle(state, args.compiled, args.capabilities, state.now, args.locateScriptError);
    }

    return Object.freeze({
        async onHistory(bars) {
            await onHistoryImpl(state, bars);
        },
        async onBarClose(bar) {
            await closeMainBar(state, bar);
        },
        async onBarTick(bar) {
            await tickMainBar(state, bar);
        },
        async push(event) {
            if (event.streamKey === undefined) {
                await pushMainEvent(state, event);
                return;
            }
            pushSecondaryEvent(state, event.streamKey, event);
        },
        async warmStart(currentMainBarTime) {
            const store = state.runtimeContext.persistentStateStore;
            if (store === undefined) return;
            const snap = await store.load();
            if (snap === null) return;
            if (!validateSnapshot(snap)) {
                pushDiagnostic(state.emissions, {
                    kind: "diagnostic",
                    severity: "warning",
                    code: "state-snapshot-malformed",
                    message: "state snapshot failed validation",
                    slotId: null,
                    bar: state.barIndex,
                });
                return;
            }
            if (snap.lastBarTime >= currentMainBarTime) {
                pushDiagnostic(state.emissions, {
                    kind: "diagnostic",
                    severity: "warning",
                    code: "state-snapshot-future-dated",
                    message: "persistent state snapshot is ahead of the current bar cursor",
                    slotId: null,
                    bar: state.barIndex,
                });
                try {
                    await store.clear();
                } catch (err) {
                    pushDiagnostic(state.emissions, {
                        kind: "diagnostic",
                        severity: "warning",
                        code: "state-snapshot-save-failed",
                        message: err instanceof Error ? err.message : String(err),
                        slotId: null,
                        bar: state.barIndex,
                    });
                }
                return;
            }
            try {
                restoreStateSnapshot(state, snap);
            } catch (error) {
                if (!(error instanceof SnapshotError)) throw error;
                pushDiagnostic(state.emissions, {
                    kind: "diagnostic",
                    severity: "warning",
                    code: "state-snapshot-malformed",
                    message: error.message,
                    slotId: null,
                    bar: state.barIndex,
                });
                return;
            }
            state.runtimeContext.lastPersistTime = snap.savedAt;
            pushDiagnostic(state.emissions, {
                kind: "diagnostic",
                severity: "info",
                code: "state-snapshot-restored",
                message: `persistent state snapshot restored through bar ${snap.lastBarTime}`,
                slotId: null,
                bar: state.barIndex,
            });
        },
        drain() {
            return drainImpl(state);
        },
        setPlotOverrides(next) {
            state.runtimeContext.plotOverrides = Object.freeze({ ...next });
        },
        setExternalSeries(feeds) {
            state.runtimeContext.externalSeriesFeeds = replaceExternalSeriesFeedMap(feeds);
        },
        exportSnapshot() {
            return captureStateSnapshot(state, state.now());
        },
        importSnapshot(snapshot) {
            if (!validateSnapshot(snapshot)) {
                throw new SnapshotError("state snapshot failed validation");
            }
            restoreStateSnapshot(state, snapshot);
            // `restoreStateSnapshot` sets the cursor to the NEXT bar to fold;
            // the ack reports the LAST bar folded in, which is what a caller
            // resumes from (`barIndex + 1`).
            return { barIndex: state.barIndex - 1 };
        },
        async dispose() {
            const finalSave = saveStateSnapshot(state, state.now());
            disposeImpl(state);
            await finalSave;
        },
    });
}

// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { Capabilities, RuntimeDiagnostic } from "@invinite-org/chartlang-adapter-kit";
import type { CompiledScriptObject, SessionCalendar } from "@invinite-org/chartlang-core";

import type { RunnerState } from "../createScriptRunner.js";
import { pushDiagnostic } from "../emit/emissionsQueue.js";
import { resolveDefaultPane, resolveScriptPane } from "../emit/paneResolver.js";
import { type BarStep, resetBarEmissions, runComputeBody } from "../execution/runComputeStep.js";
import {
    advanceExternalSeriesFeeds,
    createExternalSeriesSlots,
    isExternalSeriesFeed,
    replaceExternalSeriesFeedMap,
} from "../inputs/externalSeriesFeeds.js";
import { resolveInputs } from "../inputs/resolveInputs.js";
import type { MountedSecurityRoster } from "../request/securityRoster.js";
import { FLAT_ORDER_POSITION, type MutableRunnerEmissions } from "../runtimeContext.js";
import { inMemoryStateStore } from "../stateStore.js";
import type { StreamState } from "../streamState.js";
import { createRuntimeViews } from "../views/index.js";
import type { EventKind } from "../views/index.js";
import type { DepOutputStore } from "./DepOutputStore.js";
import {
    type DepRunnerLike,
    type SiblingRunnerLike,
    applyDepEmissionPolicy,
} from "./emissionFilter.js";

/**
 * One mounted private dep — a `const X = defineIndicator(...)` binding
 * that another script in the same compiled bundle references via
 * `X.output("title")`. Owns its own `RunnerState`; shares the parent's
 * `mainStream` + `secondaryStreams`. Plot emissions are dropped from
 * the parent's queue and captured into the shared
 * {@link DepOutputStore}.
 *
 * @since 0.7
 * @stable
 * @example
 *     // const dep = createDepRunner({ compiled, localId: "fast", ... });
 *     // await runDepStep(dep, parent, "close", step);
 *     const x: number = 1;
 *     void x;
 */
export type DepRunner = Readonly<{
    readonly kind: "dep";
    readonly localId: string;
    readonly slotIdPrefix: string;
    readonly declaredOutputs: ReadonlyArray<string>;
    readonly locateError: ReturnType<typeof locateFirst>;
    readonly state: RunnerState;
}>;

/**
 * One mounted drawn sibling — a `export const X = defineIndicator(...)`
 * binding whose emissions ARE forwarded to the parent's queue, with
 * slot ids prefixed by `export:<exportName>/`. Siblings can also expose
 * outputs consumed by the primary or by other siblings.
 *
 * @since 0.7
 * @stable
 * @example
 *     // const sib = createSiblingRunner({ compiled, exportName: "slow", ... });
 *     // await runSiblingStep(sib, parent, "close", step);
 *     const x: number = 1;
 *     void x;
 */
export type SiblingRunner = Readonly<{
    readonly kind: "sibling";
    readonly exportName: string;
    readonly slotIdPrefix: string;
    readonly declaredOutputs: ReadonlyArray<string>;
    readonly locateError: ReturnType<typeof locateFirst>;
    readonly state: RunnerState;
}>;

/**
 * Constructor arguments for {@link createDepRunner} /
 * {@link createSiblingRunner}.
 *
 * `mainStream` + `secondaryStreams` are SHARED with the parent runner
 * (same OHLCV history); `depOutputStore` is also shared so every
 * sibling + dep + primary read from the same store. `inputOverrides`
 * is the merged effective-inputs record the compiler attached to the
 * dep's `DependencyDeclaration`.
 *
 * @since 0.7
 * @stable
 * @example
 *     // const args: CreateDepRunnerArgs = {
 *     //     compiled, localId: "x",
 *     //     parentCapabilities, mainStream, secondaryStreams,
 *     //     depOutputStore, inputOverrides: {}, now: Date.now,
 *     // };
 *     const x: number = 1;
 *     void x;
 */
export type CreateDepRunnerArgs = Readonly<{
    readonly compiled: CompiledScriptObject;
    readonly parentCapabilities: Capabilities;
    /**
     * The bundle's chart symbol (the parent runner's resolved
     * `syminfo.ticker`). A `request.security` inside a dep / sibling resolves a
     * symbol-omitted / explicit-chart-symbol request against it, exactly like
     * the primary runner. @since 1.4
     */
    readonly chartSymbol: string;
    readonly mainStream: StreamState;
    readonly secondaryStreams: Map<string, StreamState>;
    /** The parent's mounted roster. @since 1.23 */
    readonly securityRoster?: MountedSecurityRoster | undefined;
    readonly depOutputStore: DepOutputStore;
    readonly inputOverrides: Readonly<Record<string, unknown>>;
    /**
     * The parent's mount-built exchange calendar. Inherited so a dep / sibling
     * script's `session.isOpen` answers the same holiday and half-day
     * questions the primary does. @since 1.10
     */
    readonly sessionCalendar?: SessionCalendar | undefined;
    readonly now: () => number;
    /** See `CreateScriptRunnerArgs.locateScriptError`. @since 1.22 */
    readonly locateScriptError?: LocateScriptError | undefined;
}>;

/**
 * The places in the compiled module an error passed through, innermost first.
 *
 * @since 1.22
 * @stable
 * @example
 *     const locate: LocateScriptError = () => [{ line: 12, column: 5 }];
 *     void locate;
 */
export type LocateScriptError = (error: unknown) => NonNullable<RuntimeDiagnostic["positions"]>;

// A script that throws does so on every bar, and reading a stack is slow (each
// frame spells out the module's whole address). So each message is located once,
// and only the first few: messages may hold values.
const MAX_LOCATED_ERRORS = 8;

function locateFirst(
    locate: LocateScriptError | undefined,
): (error: unknown, message: string) => Pick<RuntimeDiagnostic, "positions"> {
    const seen = new Set<string>();
    return (error, message) => {
        if (locate === undefined || seen.size >= MAX_LOCATED_ERRORS || seen.has(message)) return {};
        seen.add(message);
        try {
            const positions = locate(error);
            return positions.length === 0 ? {} : { positions };
        } catch {
            // The host's own function; the script's error matters more.
            return {};
        }
    };
}

function freshEmissions(barIndex: number): MutableRunnerEmissions {
    return {
        plots: [],
        drawings: [],
        alerts: [],
        alertConditions: [],
        orders: [],
        logs: [],
        diagnostics: [],
        fromBar: barIndex,
        toBar: barIndex,
    };
}

function externalSeriesDescriptors(
    manifest: CompiledScriptObject["manifest"],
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
    manifest: CompiledScriptObject["manifest"],
    overrides: Readonly<Record<string, unknown>>,
) {
    const feeds: Record<string, { readonly values: ReadonlyArray<number> }> = {};
    for (const [inputKey, descriptor] of Object.entries(manifest.inputs)) {
        if (descriptor.kind !== "external-series") continue;
        const override = overrides[inputKey];
        if (isExternalSeriesFeed(override)) feeds[descriptor.name] = override;
    }
    return replaceExternalSeriesFeedMap(feeds);
}

/** A runner's own corner of the shared `ta.*` slot map. */
class ScopedTaSlots extends Map<string, unknown> {
    constructor(
        private readonly shared: Map<string, unknown>,
        private readonly prefix: string,
    ) {
        super();
    }

    override get(slotId: string): unknown {
        return this.shared.get(this.prefix + slotId);
    }

    override set(slotId: string, slot: unknown): this {
        this.shared.set(this.prefix + slotId, slot);
        return this;
    }
}

/**
 * The shared stream with `ta.*` slots scoped to one runner. Two runners can
 * execute the same callsite (two `withInputs` aliases of one producer, a named
 * export that is also a dependency, a shared helper), and one slot fed by both
 * would advance twice per bar. The slots stay in the shared map, so snapshots
 * and `dispose` keep covering them.
 */
function scopedStream(stream: StreamState, prefix: string): StreamState {
    return Object.create(stream, {
        taSlots: { value: new ScopedTaSlots(stream.taSlots, prefix), enumerable: true },
    }) as StreamState;
}

function buildSubRunnerState(
    args: CreateDepRunnerArgs,
    slotIdPrefix: string,
    isDep: boolean,
): RunnerState {
    const mainStream = scopedStream(args.mainStream, slotIdPrefix);
    const stateStore = inMemoryStateStore();
    const emissions = freshEmissions(0);
    const alertConditions = new Map(
        (args.compiled.manifest.alertConditions ?? []).map((c) => [c.id, c]),
    );
    const externalSeriesSlots = createExternalSeriesSlots(
        externalSeriesDescriptors(args.compiled.manifest),
        args.mainStream.ohlcv.close.capacity,
    );
    const state: RunnerState = {
        manifest: args.compiled.manifest,
        compute: args.compiled.compute,
        capabilities: args.parentCapabilities,
        stateStore,
        persistenceIntervalMs: Number.POSITIVE_INFINITY,
        now: args.now,
        mainStream,
        runtimeContext: {
            stream: mainStream,
            stateStore,
            lastPersistTime: 0,
            capabilities: args.parentCapabilities,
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
            scriptMaxDrawings: args.compiled.manifest.maxDrawings ?? null,
            stateSlots: new Map(),
            seriesSlots: new Map(),
            arraySlots: new Map(),
            mapSlots: new Map(),
            objectSeriesSlots: new Map(),
            chartSymbol: args.chartSymbol,
            secondaryStreams: args.secondaryStreams,
            ...(args.securityRoster === undefined ? {} : { securityRoster: args.securityRoster }),
            requestSecurityBars: new Map(),
            requestSecurityAlignments: new Map(),
            requestSecurityAscendingBars: new Map(),
            requestLowerTfViews: new Map(),
            diagnosedRequestKeys: new Set(),
            diagnosedTzKeys: new Set(),
            sessionCalendar: args.sessionCalendar,
            alertConditions,
            diagnosedAlertConditionKeys: new Set(),
            diagnosedOrderSlots: new Set(),
            pendingOrders: [],
            orderPosition: FLAT_ORDER_POSITION,
            logBudget: 0,
            logBudgetExceededDiagnosed: false,
            resolvedInputs: Object.freeze({}),
            externalSeriesFeeds: externalSeriesFeedsFromInputOverrides(
                args.compiled.manifest,
                args.inputOverrides,
            ),
            externalSeriesSlots,
            defaultPane: resolveDefaultPane(args.compiled.manifest),
            scriptPane: resolveScriptPane(args.compiled.manifest),
            // Overrides target the primary script's slots only in v1;
            // dep-output plots are not host-overridable.
            plotOverrides: Object.freeze({}),
            diagnosedInputKeys: new Set(),
            diagnosedUnsupportedInputKeys: new Set(),
            views: createRuntimeViews(),
            slotIdPrefix,
            isDep,
            depOutputStore: args.depOutputStore,
        },
        emissions,
        depRunners: [],
        siblingRunners: [],
        depOutputStore: args.depOutputStore,
        depErroredThisBar: false,
        barIndex: 0,
    };
    state.runtimeContext.resolvedInputs = resolveInputs(
        args.compiled.manifest,
        args.inputOverrides,
        state.runtimeContext,
    );
    return state;
}

function declaredOutputTitles(compiled: CompiledScriptObject): ReadonlyArray<string> {
    return (compiled.manifest.outputs ?? []).map((o) => o.title);
}

/**
 * Construct a {@link DepRunner} for one private dep entry of a
 * `CompiledScriptBundle`. The runner shares the parent's `mainStream`
 * + `secondaryStreams`, owns a fresh `inMemoryStateStore`, and feeds
 * its plot emissions into the shared `DepOutputStore`.
 *
 * @since 0.7
 * @stable
 * @example
 *     // const dep = createDepRunner({ compiled, localId: "fast",
 *     //     parentCapabilities, mainStream, secondaryStreams,
 *     //     depOutputStore, inputOverrides: { length: 20 }, now: Date.now });
 *     const x: number = 1;
 *     void x;
 */
export function createDepRunner(
    args: CreateDepRunnerArgs & { readonly localId: string },
): DepRunner {
    const slotIdPrefix = `dep:${args.localId}/`;
    return Object.freeze({
        kind: "dep" as const,
        localId: args.localId,
        slotIdPrefix,
        declaredOutputs: declaredOutputTitles(args.compiled),
        locateError: locateFirst(args.locateScriptError),
        state: buildSubRunnerState(args, slotIdPrefix, true),
    });
}

/**
 * Construct a {@link SiblingRunner} for one drawn named-export entry of
 * a `CompiledScriptBundle`. Shares streams + store with the parent;
 * emissions forward to the parent with `export:<exportName>/` slot-id
 * prefixes.
 *
 * @since 0.7
 * @stable
 * @example
 *     // const sib = createSiblingRunner({ compiled, exportName: "slow", ... });
 *     const x: number = 1;
 *     void x;
 */
export function createSiblingRunner(
    args: CreateDepRunnerArgs & {
        readonly exportName: string;
        /** `false` when a dependency mount already feeds this export's outputs. */
        readonly capturesOutputs?: boolean;
    },
): SiblingRunner {
    const slotIdPrefix = `export:${args.exportName}/`;
    return Object.freeze({
        kind: "sibling" as const,
        exportName: args.exportName,
        slotIdPrefix,
        declaredOutputs: args.capturesOutputs === false ? [] : declaredOutputTitles(args.compiled),
        locateError: locateFirst(args.locateScriptError),
        state: buildSubRunnerState(args, slotIdPrefix, false),
    });
}

function depRunnerLike(dep: DepRunner): DepRunnerLike {
    return {
        kind: "dep",
        localId: dep.localId,
        slotIdPrefix: dep.slotIdPrefix,
        declaredOutputs: dep.declaredOutputs,
        emissions: dep.state.emissions,
    };
}

function siblingRunnerLike(sib: SiblingRunner): SiblingRunnerLike {
    return {
        kind: "sibling",
        exportName: sib.exportName,
        slotIdPrefix: sib.slotIdPrefix,
        declaredOutputs: sib.declaredOutputs,
        emissions: sib.state.emissions,
    };
}

type SubStepFailure = Readonly<{ message: string }> & Pick<RuntimeDiagnostic, "positions">;

/** Run one bar of a sub-runner. `null`: it did not fail. */
async function executeSubStep(
    { state, locateError }: DepRunner | SiblingRunner,
    eventKind: EventKind,
    step: BarStep,
): Promise<SubStepFailure | null> {
    advanceExternalSeriesFeeds(
        state.runtimeContext.externalSeriesSlots,
        state.runtimeContext.externalSeriesFeeds,
        state.barIndex,
    );
    resetBarEmissions(state);
    try {
        const outcome = await runComputeBody({ state, eventKind, ...step });
        return outcome.kind === "halt" ? { message: outcome.message } : null;
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { message, ...locateError(err, message) };
    } finally {
        // What the step showed is settled by the primary, over the merged queues.
        if (step.commit) state.runtimeContext.openBar = null;
    }
}

/**
 * Drive one bar of execution for a {@link DepRunner}. Runs the dep's
 * `compute`, captures its titled-plot output into the shared
 * `DepOutputStore` via {@link applyDepEmissionPolicy}, namespaces
 * diagnostics with `dep:<localId>/`, and on halt sets
 * `parentState.depErroredThisBar = true` so the parent's primary
 * step drops its emissions for the bar (per task spec §6).
 *
 * @since 0.7
 * @stable
 * @example
 *     // await runDepStep(dep, parent, "close", step);
 *     const x: number = 1;
 *     void x;
 */
export async function runDepStep(
    dep: DepRunner,
    parentState: RunnerState,
    eventKind: EventKind,
    step: BarStep,
): Promise<void> {
    if (parentState.depOutputStore === null) {
        throw new Error("runDepStep called on a runner with no dep output store");
    }
    const failure = await executeSubStep(dep, eventKind, step);
    if (failure !== null) {
        // Use an empty slot id so the filter's prefix call produces the
        // runner's slotIdPrefix (`dep:<localId>/`) — preserves the
        // distinguished slotId in the parent's diagnostic queue.
        pushDiagnostic(dep.state.emissions, {
            kind: "diagnostic",
            severity: "error",
            code: "dep-error",
            slotId: "",
            bar: dep.state.barIndex,
            ...failure,
        });
        parentState.depErroredThisBar = true;
    }
    if (step.commit) {
        dep.state.barIndex += 1;
    }
    applyDepEmissionPolicy(depRunnerLike(dep), parentState.emissions, parentState.depOutputStore);
}

/**
 * Drive one bar of execution for a {@link SiblingRunner}. Same shape
 * as {@link runDepStep} but the sibling's emissions are forwarded to
 * the parent with `export:<exportName>/` slot-id prefixes, and a
 * sibling halt does NOT clear the primary's emissions — only the
 * sibling's own bar emissions are lost.
 *
 * @since 0.7
 * @stable
 * @example
 *     // await runSiblingStep(sibling, parent, "close", step);
 *     const x: number = 1;
 *     void x;
 */
export async function runSiblingStep(
    sibling: SiblingRunner,
    parentState: RunnerState,
    eventKind: EventKind,
    step: BarStep,
): Promise<void> {
    if (parentState.depOutputStore === null) {
        throw new Error("runSiblingStep called on a runner with no dep output store");
    }
    const failure = await executeSubStep(sibling, eventKind, step);
    if (failure !== null) {
        pushDiagnostic(sibling.state.emissions, {
            kind: "diagnostic",
            severity: "error",
            code: "dep-error",
            slotId: "",
            bar: sibling.state.barIndex,
            ...failure,
        });
        // sibling halt does NOT set parentState.depErroredThisBar.
    }
    if (step.commit) {
        sibling.state.barIndex += 1;
    }
    applyDepEmissionPolicy(
        siblingRunnerLike(sibling),
        parentState.emissions,
        parentState.depOutputStore,
    );
}

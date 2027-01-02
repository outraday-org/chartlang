// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { Capabilities, RunnerEmissions } from "@invinite-org/chartlang-adapter-kit";
import type {
    CompiledScriptBundle,
    CompiledScriptObject,
    ScriptManifest,
    StateStoreKey,
} from "@invinite-org/chartlang-core";
import { stateStoreKeysEqual } from "@invinite-org/chartlang-core";
import { buildBundleFromModule } from "@invinite-org/chartlang-runtime";
import type { CompiledModuleExport, createScriptRunner } from "@invinite-org/chartlang-runtime";

import { moduleSourceToScript } from "./moduleSourceToScript.js";
import type { HostToQuickJs, QuickJsToHost } from "./protocol.js";

type LoadFrame = Extract<HostToQuickJs, { readonly kind: "load" }>;
type PushFrame = Extract<HostToQuickJs, { readonly kind: "candleEvent" }>;
type SetPlotOverridesFrame = Extract<HostToQuickJs, { readonly kind: "setPlotOverrides" }>;
type SetExternalSeriesFrame = Extract<HostToQuickJs, { readonly kind: "setExternalSeries" }>;
type DrainFrame = Extract<HostToQuickJs, { readonly kind: "drain" }>;
type ExportSnapshotFrame = Extract<HostToQuickJs, { readonly kind: "exportSnapshot" }>;
type ImportSnapshotFrame = Extract<HostToQuickJs, { readonly kind: "importSnapshot" }>;
type ScriptRunnerHandle = ReturnType<typeof createScriptRunner>;

/**
 * Dependencies injected into {@link createDispatcher}. Lifting these out of
 * module scope lets the unit tests exercise dispatcher behaviour in the host
 * realm without the side effects (eval-deletion, globalThis writes) that the
 * production guest entry — `dispatcher.ts` — performs.
 *
 * @since 0.5
 * @internal
 * @stable
 * @example
 *     const deps: DispatcherDeps = {
 *         loadEval: (src) => src,
 *         runnerFactory: () => ({ push: async () => {}, drain: () => ({}) as never, dispose: () => {} }) as never,
 *         getCompiledDefault: () => undefined,
 *         setCompiledDefault: () => {},
 *     };
 *     void deps;
 */
export type DispatcherDeps = Readonly<{
    loadEval: (source: string) => unknown;
    runnerFactory: typeof createScriptRunner;
    getCompiledDefault: () => CompiledScriptObject | undefined;
    setCompiledDefault: (value: CompiledScriptObject | undefined) => void;
    /**
     * Named-export slot for §22.10 indicator-composition multi-export
     * bundles. The guest module's rewritten source assigns
     * `globalThis.__chartlang_compiled_named[exportName] = compiled;` for
     * every drawn sibling; the host realm reads back through this getter.
     * Single-script bundles return `undefined`.
     *
     * @since 0.7
     */
    getCompiledNamed?: () => Readonly<Record<string, CompiledScriptObject>> | undefined;
    /** @since 0.7 */
    setCompiledNamed?: (value: Readonly<Record<string, CompiledScriptObject>> | undefined) => void;
    /**
     * Private-dep slot for §22.10 indicator-composition bundles. The
     * guest's `export const __dependencies = [...]` rewrites to
     * `globalThis.__chartlang_compiled_dependencies = [...]`; the host
     * realm reads it here. Single-script bundles return `undefined`.
     *
     * @since 0.7
     */
    getCompiledDependencies?: () =>
        | ReadonlyArray<{
              readonly localId: string;
              readonly compiled: CompiledScriptObject;
              readonly inputOverrides?: Readonly<Record<string, unknown>>;
          }>
        | undefined;
    /** @since 0.7 */
    setCompiledDependencies?: (
        value:
            | ReadonlyArray<{
                  readonly localId: string;
                  readonly compiled: CompiledScriptObject;
                  readonly inputOverrides?: Readonly<Record<string, unknown>>;
              }>
            | undefined,
    ) => void;
    /**
     * Sidecar manifest slot. Single object for back-compat single-script
     * bundles; array for multi-export bundles. Drives the dispatcher's
     * bundle-detection branch when paired with `getCompiledNamed` /
     * `getCompiledDependencies`.
     *
     * @since 0.7
     */
    getCompiledManifest?: () => ScriptManifest | ReadonlyArray<ScriptManifest> | undefined;
    /** @since 0.7 */
    setCompiledManifest?: (
        value: ScriptManifest | ReadonlyArray<ScriptManifest> | undefined,
    ) => void;
}>;

/**
 * The QuickJS-guest entrypoints the host calls across the JSON-string
 * membrane. They mirror {@link HostToQuickJs} kinds and always return a
 * JSON-string reply matching a {@link QuickJsToHost} frame.
 *
 * @since 0.5
 * @internal
 * @stable
 * @example
 *     declare const h: DispatcherHandlers;
 *     void h.load("{}");
 */
export type DispatcherHandlers = Readonly<{
    load: (json: string) => Promise<string>;
    push: (json: string) => Promise<string>;
    setPlotOverrides: (json: string) => string;
    setExternalSeries: (json: string) => string;
    drain: (json: string) => string;
    /** @since 1.5 */
    exportSnapshot: (json: string) => string;
    /** @since 1.5 */
    importSnapshot: (json: string) => string;
    dispose: () => string;
}>;

function reply(frame: QuickJsToHost): string {
    return JSON.stringify(frame);
}

function message(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
}

function reviveSet<T>(value: unknown): ReadonlySet<T> {
    if (Array.isArray(value)) {
        return new Set<T>(value as Array<T>);
    }
    return new Set<T>();
}

function reviveCapabilities(value: Capabilities): Capabilities {
    return {
        ...value,
        plots: reviveSet(value.plots),
        drawings: reviveSet(value.drawings),
        alerts: reviveSet(value.alerts),
        inputs: reviveSet(value.inputs),
        symInfoFields: reviveSet(value.symInfoFields),
    };
}

/**
 * Build the dispatcher handlers around a host-injected dependency bag.
 * The factory keeps the per-context `runner` reference in closure so the
 * caller (`dispatcher.ts` in the guest realm, or a unit test in the host
 * realm) only has to wire the entrypoints onto the appropriate `globalThis`.
 *
 * Behaviour is identical to the in-realm dispatcher: `load` evaluates the
 * compiled module source via `deps.loadEval`, instantiates a runner, and
 * replies with `loaded` or `loadError`; `push` forwards the event and replies
 * with `ack` or `fatal`; `drain` snapshots emissions; `exportSnapshot` /
 * `importSnapshot` capture and restore the runner's persistable state, with
 * import legal only after `load` and before the first push and only for a
 * matching `StateStoreKey` (every refusal is a typed `snapshotError`, never
 * `fatal`); `dispose` tears the runner down. Errors are coerced to a string
 * message and never thrown across the membrane.
 *
 * @since 0.5
 * @internal
 * @stable
 * @example
 *     const handlers = createDispatcher({
 *         loadEval: () => undefined,
 *         runnerFactory: createScriptRunner,
 *         getCompiledDefault: () => undefined,
 *         setCompiledDefault: () => {},
 *     });
 *     void handlers.dispose();
 */
export function createDispatcher(deps: DispatcherDeps): DispatcherHandlers {
    let runner: ScriptRunnerHandle | null = null;
    let stateStoreKey: StateStoreKey | null = null;
    let pushed = false;

    function loadCompiled(source: string): CompiledScriptObject | CompiledScriptBundle {
        deps.setCompiledDefault(undefined);
        deps.setCompiledNamed?.(undefined);
        deps.setCompiledDependencies?.(undefined);
        deps.setCompiledManifest?.(undefined);
        deps.loadEval(
            `((Function, eval) => {\n${moduleSourceToScript(source)}\n})(undefined, undefined);`,
        );
        const compiledDefault = deps.getCompiledDefault();
        if (compiledDefault === undefined) {
            throw new Error("compiled module did not set a default export");
        }
        const manifest = deps.getCompiledManifest?.();
        const dependencies = deps.getCompiledDependencies?.() ?? [];
        const named = deps.getCompiledNamed?.() ?? {};
        // QuickJS has no ESM importer, so the dispatcher captured `default`,
        // `__manifest`, `__dependencies`, and each sibling export into host
        // globals as the guest evaluated the module. Reassemble them into the
        // module-namespace shape the shared runtime loader expects, then let it
        // apply the SAME `__manifest`-merge + stub guard as every other host
        // (cross-host parity with host-worker's `data:`-URL import path).
        const mod: CompiledModuleExport = {
            ...named,
            default: compiledDefault,
            __dependencies: dependencies,
            ...(manifest === undefined ? {} : { __manifest: manifest }),
        };
        return buildBundleFromModule(mod);
    }

    async function load(json: string): Promise<string> {
        try {
            const frame = JSON.parse(json) as LoadFrame;
            const compiled = loadCompiled(frame.compiled.moduleSource);
            runner = deps.runnerFactory({
                compiled,
                capabilities: reviveCapabilities(frame.capabilities),
                ...(frame.symInfo === undefined ? {} : { symInfo: frame.symInfo }),
                ...(frame.inputOverrides === undefined
                    ? {}
                    : { inputOverrides: frame.inputOverrides }),
                ...(frame.plotOverrides === undefined
                    ? {}
                    : { plotOverrides: frame.plotOverrides }),
                ...(frame.externalSeriesFeeds === undefined
                    ? {}
                    : { externalSeriesFeeds: frame.externalSeriesFeeds }),
                // Rows, not a built calendar: a `lookup()` object cannot cross
                // the JSON membrane, so the runner builds the interface here.
                ...(frame.sessionCalendar === undefined
                    ? {}
                    : { sessionCalendar: frame.sessionCalendar }),
                ...(frame.securityRoster === undefined
                    ? {}
                    : { securityRoster: frame.securityRoster }),
            });
            stateStoreKey = frame.stateStoreKey ?? null;
            pushed = false;
            return reply({ kind: "loaded" });
        } catch (err) {
            return reply({ kind: "loadError", message: message(err) });
        }
    }

    async function push(json: string): Promise<string> {
        try {
            if (runner === null) {
                throw new Error("candleEvent before load");
            }
            const frame = JSON.parse(json) as PushFrame;
            pushed = true;
            await runner.push(frame.event);
            return reply({ kind: "ack" });
        } catch (err) {
            return reply({ kind: "fatal", message: message(err) });
        }
    }

    function setPlotOverrides(json: string): string {
        try {
            if (runner === null) {
                throw new Error("setPlotOverrides before load");
            }
            const frame = JSON.parse(json) as SetPlotOverridesFrame;
            runner.setPlotOverrides(frame.overrides);
            return reply({ kind: "ack" });
        } catch (err) {
            return reply({ kind: "fatal", message: message(err) });
        }
    }

    function setExternalSeries(json: string): string {
        try {
            if (runner === null) {
                throw new Error("setExternalSeries before load");
            }
            const frame = JSON.parse(json) as SetExternalSeriesFrame;
            runner.setExternalSeries(frame.feeds);
            return reply({ kind: "ack" });
        } catch (err) {
            return reply({ kind: "fatal", message: message(err) });
        }
    }

    function drain(json: string): string {
        try {
            if (runner === null) {
                throw new Error("drain before load");
            }
            const frame = JSON.parse(json) as DrainFrame;
            const emissions: RunnerEmissions = runner.drain();
            return reply({ kind: "emissions", nonce: frame.nonce, emissions });
        } catch (err) {
            return reply({ kind: "fatal", message: message(err) });
        }
    }

    function exportSnapshot(json: string): string {
        const frame = JSON.parse(json) as ExportSnapshotFrame;
        if (runner === null) {
            return reply({
                kind: "snapshotError",
                nonce: frame.nonce,
                message: "exportSnapshot before load",
            });
        }
        // Mirrors host-worker: "before load" is this verb's only refusal, and
        // an unvalidatable capture returns `null` instead of throwing.
        return reply({
            kind: "snapshot",
            nonce: frame.nonce,
            snapshot: runner.exportSnapshot(),
            key: stateStoreKey,
        });
    }

    function importSnapshot(json: string): string {
        const frame = JSON.parse(json) as ImportSnapshotFrame;
        if (runner === null) {
            return reply({
                kind: "snapshotError",
                nonce: frame.nonce,
                message: "importSnapshot before load",
            });
        }
        if (pushed) {
            return reply({
                kind: "snapshotError",
                nonce: frame.nonce,
                message: "importSnapshot after the first push",
            });
        }
        if (!stateStoreKeysEqual(frame.key, stateStoreKey)) {
            return reply({
                kind: "snapshotError",
                nonce: frame.nonce,
                message: "importSnapshot state store key mismatch",
            });
        }
        try {
            const { barIndex } = runner.importSnapshot(frame.snapshot);
            return reply({ kind: "snapshotImported", nonce: frame.nonce, barIndex });
        } catch (err) {
            return reply({ kind: "snapshotError", nonce: frame.nonce, message: message(err) });
        }
    }

    function dispose(): string {
        try {
            void runner?.dispose();
            runner = null;
            stateStoreKey = null;
            pushed = false;
            deps.setCompiledDefault(undefined);
            deps.setCompiledNamed?.(undefined);
            deps.setCompiledDependencies?.(undefined);
            deps.setCompiledManifest?.(undefined);
            return reply({ kind: "ack" });
        } catch (err) {
            return reply({ kind: "fatal", message: message(err) });
        }
    }

    return Object.freeze({
        load,
        push,
        setPlotOverrides,
        setExternalSeries,
        drain,
        exportSnapshot,
        importSnapshot,
        dispose,
    });
}

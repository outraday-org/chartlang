// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type {
    AdapterSymInfo,
    Capabilities,
    ExternalSeriesFeedMap,
    PlotOverride,
    RunnerEmissions,
} from "@invinite-org/chartlang-adapter-kit";

import type { SessionCalendarDay, StateStoreKey } from "@invinite-org/chartlang-core";
import { SnapshotError } from "@invinite-org/chartlang-core";
import type { SecurityRoster } from "@invinite-org/chartlang-runtime";

import { defaultWorkerFactory } from "./defaultWorkerFactory.js";
import { DEFAULT_LIMITS } from "./limits.js";
import type { HostToWorker, WorkerToHost } from "./protocol.js";
import {
    type ScriptError,
    type ScriptPosition,
    createScriptPositionMapper,
} from "./scriptError.js";
import type {
    HostLimits,
    HostSnapshot,
    ScriptHost,
    StepOvershoot,
    WorkerErrorEvent,
    WorkerLike,
    WorkerPersistence,
} from "./types.js";

/**
 * Constructor options for {@link createWorkerHost}.
 *
 * - `capabilities` — the adapter's declared capability bag. Bolted onto every
 *   `load` postMessage; the worker boot never falls back to a default.
 * - `symInfo` — optional adapter-supplied metadata for runtime `syminfo.*`.
 * - `resolveInputs` — optional adapter callback. The host resolves it during
 *   `load()` and sends the plain override record to the worker.
 * - `resolvePlotOverrides` — optional adapter callback for the initial per-slot
 *   presentation overrides. Resolved during `load()`; the plain record is sent
 *   to the worker beside `inputOverrides`.
 * - `resolveExternalSeries` — optional adapter callback for initial
 *   external-series feeds. Resolved during `load()`; live updates use
 *   `setExternalSeries(feeds)` and replace the whole feed map.
 * - `stateStoreKey` — the snapshot identity this host runs under. Stamped on
 *   every `exportSnapshot()` result and required to match on every
 *   `importSnapshot(...)`; omit it and the host exchanges only key-less
 *   snapshots. Caller-supplied because the host cannot derive `scriptHash`
 *   (a digest of the module source), `symbol`, or `mainInterval` on its own.
 * - `persistence` — opt into the packaged IDB store inside the worker boot.
 *   Requires `stateStoreKey`; independent of the manual snapshot verbs.
 * - `sessionCalendar` — exchange-calendar rows (holidays + half days) for the
 *   mounted symbol. Sent once on the `load` frame; the runner builds the O(1)
 *   lookup inside the worker so a script's `session.isOpen` is holiday-aware.
 *   Consumer-supplied — chartlang is data-source-neutral and ships no rows.
 * - `securityRoster` — the `request.security` feeds as the caller resolved
 *   them (input values, spellings of the own symbol), instead of the ones in
 *   the compiled manifest. See `CreateScriptRunnerArgs.securityRoster`.
 * - `workerLike` — injection seam for tests. Production callers omit it; the
 *   host then constructs a real `Worker` via {@link defaultWorkerFactory}.
 * - `limits` — partial `HostLimits` overrides; missing fields fall through to
 *   {@link DEFAULT_LIMITS}.
 * - `onStepOvershoot` — called with the worker's structured, workload-aware
 *   measurement when a candle dispatch exceeds `maxCpuMsPerStep`. History
 *   events include their replay bar count; close and tick remain distinct.
 * - `onWorkerError` — called for `fatal` frames and browser Worker errors.
 *   Overshoots have their own callback so consumers never need to parse an
 *   error-message prefix to classify them.
 * - `onScriptError` — called instead of `onWorkerError` when the SCRIPT threw,
 *   with the line in its author's text if the script was loaded with its
 *   `sourcemap`. A script that throws while it loads rejects `load()` as
 *   before and is reported here too when its place is known. Without this
 *   callback `onWorkerError` gets every error.
 *
 * @since 0.1
 * @stable
 * @example
 *     const opts: CreateWorkerHostOpts = {
 *         capabilities: {} as Capabilities,
 *     };
 *     void opts;
 */
export type CreateWorkerHostOpts = {
    readonly capabilities: Capabilities;
    readonly symInfo?: AdapterSymInfo;
    readonly resolveInputs?: (scriptId: string) => Readonly<Record<string, unknown>>;
    readonly resolvePlotOverrides?: (scriptId: string) => Readonly<Record<string, PlotOverride>>;
    readonly resolveExternalSeries?: (scriptId: string) => ExternalSeriesFeedMap;
    readonly stateStoreKey?: StateStoreKey;
    readonly persistence?: WorkerPersistence;
    readonly sessionCalendar?: ReadonlyArray<SessionCalendarDay>;
    readonly securityRoster?: SecurityRoster;
    readonly workerLike?: WorkerLike;
    readonly limits?: Partial<HostLimits>;
    readonly onStepOvershoot?: (overshoot: StepOvershoot) => void;
    readonly onWorkerError?: (message: string) => void;
    readonly onScriptError?: (error: ScriptError) => void;
};

function hasTerminate(w: WorkerLike): w is WorkerLike & { terminate: () => void } {
    return typeof w.terminate === "function";
}

function describeWorkerError(ev: WorkerErrorEvent): string {
    if (typeof ev.message === "string" && ev.message.length > 0) return ev.message;
    if (ev.error instanceof Error && ev.error.message.length > 0) return ev.error.message;
    if (typeof ev.error === "string" && ev.error.length > 0) return ev.error;
    return "unknown worker error";
}

/**
 * Build a browser-default `ScriptHost` around a Web Worker. The host
 * round-trips `load` / `push` / `drain` / `dispose` calls across the worker
 * boundary via structured-clone-safe postMessage frames defined in
 * {@link HostToWorker} / {@link WorkerToHost}.
 *
 * The host owns the `nonce` counter for `drain` correlation, the in-flight
 * `load` promise, and the in-flight drain registry. `dispose` posts the
 * tear-down message, calls `terminate()` when the underlying `WorkerLike`
 * supports it, and clears the pending-drain map.
 *
 * @since 0.1
 * @stable
 * @example
 *     import { createWorkerHost } from "@invinite-org/chartlang-host-worker";
 *     // const host = createWorkerHost({ capabilities });
 *     const fn: typeof createWorkerHost = createWorkerHost;
 *     void fn;
 */
export function createWorkerHost(opts: CreateWorkerHostOpts): ScriptHost {
    const limits: HostLimits = Object.freeze({ ...DEFAULT_LIMITS, ...opts.limits });
    // The `defaultWorkerFactory` branch is browser-only — tests always inject
    // `workerLike`. Excluded from coverage to keep the production-only
    // `new Worker(...)` path uncounted, consistent with the file-level
    // exclusion of `defaultWorkerFactory.ts` itself.
    /* v8 ignore next */
    const worker: WorkerLike = opts.workerLike ?? defaultWorkerFactory();

    let nonceCounter = 0;
    const pendingDrains = new Map<number, (e: RunnerEmissions) => void>();
    // Snapshot verbs share `drain`'s nonce sequence, so a reply always lands
    // in exactly one of these registries; `snapshotError` can answer either.
    const pendingExports = new Map<
        number,
        { resolve: (value: HostSnapshot | null) => void; reject: (err: Error) => void }
    >();
    const pendingImports = new Map<
        number,
        { resolve: (value: { barIndex: number }) => void; reject: (err: Error) => void }
    >();
    let loadedResolve: (() => void) | null = null;
    let loadedReject: ((err: Error) => void) | null = null;
    let loadTimeoutHandle: ReturnType<typeof setTimeout> | null = null;
    // Latches the first worker-level error so a subsequent `load()` call
    // refuses to wait on a dead worker (no `loaded` reply will ever arrive).
    let fatalError: string | null = null;

    type PositionMapper = ReturnType<typeof createScriptPositionMapper>;
    // The worker answers in order: until it says `loaded`, what arrives is the
    // script before, and after a failed load that one goes on.
    let toSource: PositionMapper | null = null;
    const loading: PositionMapper[] = [];

    /** Whether the error was the script's and somebody took it. */
    function reportScriptError(
        message: string,
        positions: ReadonlyArray<ScriptPosition> | undefined,
        mapper: PositionMapper | null,
    ): boolean {
        if (opts.onScriptError === undefined || positions === undefined) return false;
        opts.onScriptError({ message, ...mapper?.(positions) });
        return true;
    }

    /** Name the author's line on the diagnostics that carry places in the module. */
    function withSourcePositions(emissions: RunnerEmissions): RunnerEmissions {
        if (emissions.diagnostics.every(({ positions }) => positions === undefined)) {
            return emissions;
        }
        return {
            ...emissions,
            diagnostics: emissions.diagnostics.map((diagnostic) => {
                const sourcePosition = toSource?.(diagnostic.positions ?? []) ?? null;
                return sourcePosition === null ? diagnostic : { ...diagnostic, sourcePosition };
            }),
        };
    }

    function clearLoadTimeout(): void {
        if (loadTimeoutHandle !== null) {
            clearTimeout(loadTimeoutHandle);
            loadTimeoutHandle = null;
        }
    }

    function failLoad(err: Error): void {
        clearLoadTimeout();
        loadedReject?.(err);
        loadedResolve = null;
        loadedReject = null;
    }

    worker.addEventListener("message", (ev: MessageEvent<unknown>) => {
        const msg = ev.data as WorkerToHost;
        switch (msg.kind) {
            case "loaded": {
                toSource = loading.shift() ?? toSource;
                clearLoadTimeout();
                loadedResolve?.();
                loadedResolve = null;
                loadedReject = null;
                break;
            }
            case "loadError": {
                failLoad(new Error(msg.message));
                reportScriptError(msg.message, msg.positions, loading.shift() ?? null);
                break;
            }
            case "emissions": {
                const resolve = pendingDrains.get(msg.nonce);
                if (resolve !== undefined) {
                    pendingDrains.delete(msg.nonce);
                    resolve(withSourcePositions(msg.emissions));
                }
                break;
            }
            case "snapshot": {
                const waiter = pendingExports.get(msg.nonce);
                if (waiter !== undefined) {
                    pendingExports.delete(msg.nonce);
                    waiter.resolve(
                        msg.snapshot === null ? null : { key: msg.key, snapshot: msg.snapshot },
                    );
                }
                break;
            }
            case "snapshotImported": {
                const waiter = pendingImports.get(msg.nonce);
                if (waiter !== undefined) {
                    pendingImports.delete(msg.nonce);
                    waiter.resolve({ barIndex: msg.barIndex });
                }
                break;
            }
            case "snapshotError": {
                const exportWaiter = pendingExports.get(msg.nonce);
                if (exportWaiter !== undefined) {
                    pendingExports.delete(msg.nonce);
                    exportWaiter.reject(new SnapshotError(msg.message));
                }
                const importWaiter = pendingImports.get(msg.nonce);
                if (importWaiter !== undefined) {
                    pendingImports.delete(msg.nonce);
                    importWaiter.reject(new SnapshotError(msg.message));
                }
                break;
            }
            case "step-overshoot": {
                opts.onStepOvershoot?.(msg);
                break;
            }
            case "fatal": {
                if (!reportScriptError(msg.message, msg.positions, toSource)) {
                    opts.onWorkerError?.(msg.message);
                }
                break;
            }
        }
    });

    // The error channel is fed by browser `Worker`'s `onerror` event.
    // `MessagePort`-backed fakes accept the subscription silently and never
    // fire it, which is the right behaviour: a port doesn't have its own
    // boot/error channel. The cast narrows `addEventListener`'s overload
    // signature to the error variant.
    const addErrorListener = worker.addEventListener as (
        type: "error",
        listener: (ev: WorkerErrorEvent) => void,
    ) => void;
    addErrorListener("error", (ev) => {
        const description = describeWorkerError(ev);
        fatalError = description;
        const message = `worker failed to boot: ${description}`;
        failLoad(new Error(message));
        opts.onWorkerError?.(message);
    });

    return Object.freeze<ScriptHost>({
        load(compiled) {
            return new Promise<void>((resolve, reject) => {
                if (fatalError !== null) {
                    reject(new Error(`worker failed to boot: ${fatalError}`));
                    return;
                }
                if (loadedResolve !== null) {
                    reject(new Error("load() already in flight"));
                    return;
                }
                loading.push(createScriptPositionMapper(compiled));
                loadedResolve = resolve;
                loadedReject = reject;
                loadTimeoutHandle = setTimeout(() => {
                    failLoad(
                        new Error(
                            `worker load() timed out after ${limits.maxLoadTimeoutMs}ms — worker never replied with 'loaded'`,
                        ),
                    );
                }, limits.maxLoadTimeoutMs);
                const frame: HostToWorker = {
                    kind: "load",
                    compiled: {
                        moduleSource: compiled.moduleSource,
                        manifest: compiled.manifest,
                    },
                    capabilities: opts.capabilities,
                    ...(opts.symInfo !== undefined ? { symInfo: opts.symInfo } : {}),
                    ...(opts.resolveInputs !== undefined
                        ? { inputOverrides: opts.resolveInputs(compiled.manifest.name) }
                        : {}),
                    ...(opts.resolvePlotOverrides !== undefined
                        ? { plotOverrides: opts.resolvePlotOverrides(compiled.manifest.name) }
                        : {}),
                    ...(opts.resolveExternalSeries !== undefined
                        ? {
                              externalSeriesFeeds: opts.resolveExternalSeries(
                                  compiled.manifest.name,
                              ),
                          }
                        : {}),
                    ...(opts.stateStoreKey !== undefined
                        ? { stateStoreKey: opts.stateStoreKey }
                        : {}),
                    ...(opts.persistence !== undefined ? { persistence: opts.persistence } : {}),
                    ...(opts.sessionCalendar !== undefined
                        ? { sessionCalendar: opts.sessionCalendar }
                        : {}),
                    ...(opts.securityRoster !== undefined
                        ? { securityRoster: opts.securityRoster }
                        : {}),
                    limits,
                };
                worker.postMessage(frame);
            });
        },
        push(event) {
            const frame: HostToWorker = { kind: "candleEvent", event };
            worker.postMessage(frame);
            return Promise.resolve();
        },
        setPlotOverrides(overrides) {
            const frame: HostToWorker = { kind: "setPlotOverrides", overrides };
            worker.postMessage(frame);
        },
        setExternalSeries(feeds) {
            const frame: HostToWorker = { kind: "setExternalSeries", feeds };
            worker.postMessage(frame);
        },
        drain() {
            const n = nonceCounter;
            nonceCounter += 1;
            return new Promise<RunnerEmissions>((resolve) => {
                pendingDrains.set(n, resolve);
                const frame: HostToWorker = { kind: "drain", nonce: n };
                worker.postMessage(frame);
            });
        },
        exportSnapshot() {
            const n = nonceCounter;
            nonceCounter += 1;
            return new Promise<HostSnapshot | null>((resolve, reject) => {
                pendingExports.set(n, { resolve, reject });
                const frame: HostToWorker = { kind: "exportSnapshot", nonce: n };
                worker.postMessage(frame);
            });
        },
        importSnapshot(exported) {
            const n = nonceCounter;
            nonceCounter += 1;
            return new Promise<{ barIndex: number }>((resolve, reject) => {
                pendingImports.set(n, { resolve, reject });
                const frame: HostToWorker = {
                    kind: "importSnapshot",
                    nonce: n,
                    snapshot: exported.snapshot,
                    key: exported.key,
                };
                worker.postMessage(frame);
            });
        },
        dispose() {
            const frame: HostToWorker = { kind: "dispose" };
            worker.postMessage(frame);
            if (hasTerminate(worker)) {
                worker.terminate();
            }
            clearLoadTimeout();
            pendingDrains.clear();
            pendingExports.clear();
            pendingImports.clear();
        },
        limits,
    });
}

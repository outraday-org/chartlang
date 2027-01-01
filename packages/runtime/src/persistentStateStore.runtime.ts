// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { SnapshotError } from "@invinite-org/chartlang-core";
import type {
    JsonValue,
    OrderPosition,
    RunnerSnapshot,
    StateSnapshot,
    StreamSnapshot,
} from "@invinite-org/chartlang-core";

import type { RunnerState } from "./createScriptRunner.js";
import { discardTentativeState } from "./execution/runComputeStep.js";
import { pushDiagnostic } from "./emit/index.js";
import { validateSnapshot } from "./persistentStateStore.validate.js";
import { type StreamState, createStreamState } from "./streamState.js";
import { FLAT_ORDER_POSITION, type RuntimeContext } from "./runtimeContext.js";
import {
    isArraySlotSnapshotKey,
    isMapSlotSnapshotKey,
    isObjectSeriesSlotSnapshotKey,
    isSeriesSlotSnapshotKey,
    restoreArraySlots,
    restoreMapSlots,
    restoreObjectSeriesSlots,
    restoreSeriesSlots,
    restoreStateSlots,
    serialiseArraySlots,
    serialiseMapSlots,
    serialiseObjectSeriesSlots,
    serialiseSeriesSlots,
    serialiseStateSlots,
} from "./state/index.js";
import { isTaSlotSnapshotKey, stageTaSlots, serialiseTaSlots } from "./ta/persistence.js";

/**
 * Default PLAN §6.9 write cadence for persistent snapshots.
 *
 * @since 0.5
 * @internal
 * @example
 *     const stale = Date.now() - PERSISTENCE_INTERVAL_MS;
 *     void stale;
 */
export const PERSISTENCE_INTERVAL_MS = 60_000;

function firstStreamKey(snapshot: StateSnapshot): string | null {
    const entries = Object.entries(snapshot.streams);
    const first = entries[0];
    return first === undefined ? null : first[0];
}

function captureStreams(state: RunnerState): Readonly<Record<string, StreamSnapshot>> {
    const main = state.mainStream.serialiseSnapshot();
    const streams: Record<string, StreamSnapshot> = {
        [main.interval === "" ? "main" : main.interval]: main,
    };
    for (const [key, stream] of state.runtimeContext.secondaryStreams) {
        streams[key] = stream.serialiseSnapshot();
    }
    return Object.freeze(streams);
}

function primarySectionSlots(state: RunnerState): Readonly<Record<string, JsonValue>> {
    return Object.freeze({
        ...serialiseStateSlots(state.runtimeContext),
        ...serialiseSeriesSlots(state.runtimeContext),
        ...serialiseObjectSeriesSlots(state.runtimeContext),
        ...serialiseArraySlots(state.runtimeContext),
        ...serialiseMapSlots(state.runtimeContext),
        ...serialiseTaSlots(state.mainStream),
    } as Record<string, JsonValue>);
}

// Omit-when-flat, the same idiom `xShift` / `z` / `visible` use on the plot
// wire: a script that emits no orders leaves every captured section
// byte-identical to the pre-`orders` shape, so no existing snapshot assertion
// moves. Absence is read back as `FLAT_ORDER_POSITION`.
function orderPositionSection(ctx: RuntimeContext): { orderPosition?: OrderPosition } {
    const position = ctx.orderPosition;
    if (position.size === 0 && position.avgPrice === null && position.entryBar === null) {
        return {};
    }
    return { orderPosition: position };
}

function runnerSection(ctx: RuntimeContext): RunnerSnapshot {
    return Object.freeze({
        slots: Object.freeze({
            ...serialiseStateSlots(ctx),
            ...serialiseSeriesSlots(ctx),
            ...serialiseObjectSeriesSlots(ctx),
            ...serialiseArraySlots(ctx),
            ...serialiseMapSlots(ctx),
        } as Record<string, JsonValue>),
        ...orderPositionSection(ctx),
    });
}

function captureSiblings(state: RunnerState): Readonly<Record<string, RunnerSnapshot>> | undefined {
    if (state.siblingRunners.length === 0) return undefined;
    const out: Record<string, RunnerSnapshot> = {};
    for (const sibling of state.siblingRunners) {
        out[sibling.exportName] = runnerSection(sibling.state.runtimeContext);
    }
    return Object.freeze(out);
}

function captureDependencies(
    state: RunnerState,
): Readonly<Record<string, RunnerSnapshot>> | undefined {
    if (state.depRunners.length === 0) return undefined;
    const out: Record<string, RunnerSnapshot> = {};
    for (const dep of state.depRunners) {
        out[dep.localId] = runnerSection(dep.state.runtimeContext);
    }
    return Object.freeze(out);
}

/**
 * Capture the runner's current stream + per-runner state-slot snapshot.
 *
 * Returns the structured shape carrying `primary.slots`, optional
 * `siblings[exportName].slots`, and optional `dependencies[localId].slots`.
 * TA slots live in `primary.slots` because the bundle's deps and siblings
 * share the primary's `mainStream`; theirs carry the runner's slot-id prefix. Each section also carries
 * its own nominal `order.*` position, **omitted while flat** so a script that
 * emits no orders captures a byte-identical payload.
 *
 * `state.barIndex` counts closed bars — `onBarClose` increments it AFTER
 * the compute body, and every capture site runs after that increment — so
 * the last bar folded into the snapshot is `state.barIndex - 1`. That is
 * what `StateSnapshot.barIndex` carries, hence `-1` on a runner that has
 * not closed a bar yet.
 *
 * Nothing of an open bar is in the snapshot: for the time of the capture its
 * clock is put back to before that bar. A restored runner takes the bar up again
 * with the next tick or close of it.
 *
 * @since 0.5 — widened to per-runner sections in 0.7, stamps `barIndex` in 1.10.
 * @internal
 * @example
 *     // const snapshot = captureStateSnapshot(state, Date.now());
 *     const captured = true;
 *     void captured;
 */
export function captureStateSnapshot(state: RunnerState, savedAt: number): StateSnapshot | null {
    const streams = [state.mainStream, ...state.runtimeContext.secondaryStreams.values()];
    const open = streams.flatMap(({ forming }) => (forming === null ? [] : [forming.before]));
    const runners = [...state.depRunners, ...state.siblingRunners].map((runner) => runner.state);
    for (const runner of [state, ...runners]) discardTentativeState(runner);
    for (const before of open) before.swap();
    try {
        return captureClosedBars(state, savedAt);
    } finally {
        for (const before of open) before.swap();
    }
}

function captureClosedBars(state: RunnerState, savedAt: number): StateSnapshot | null {
    const streams = captureStreams(state);
    const siblings = captureSiblings(state);
    const dependencies = captureDependencies(state);
    const candidate: StateSnapshot = {
        lastBarTime: state.mainStream.bar.time,
        barIndex: state.barIndex - 1,
        streams,
        savedAt,
        snapshotVersion: 2,
        primary: {
            slots: primarySectionSlots(state),
            ...orderPositionSection(state.runtimeContext),
        },
        ...(siblings === undefined ? {} : { siblings }),
        ...(dependencies === undefined ? {} : { dependencies }),
        ...(siblings === undefined && dependencies === undefined
            ? {}
            : { taSlotScope: "runner" as const }),
    };
    if (!validateSnapshot(candidate)) return null;
    return candidate;
}

// Phase-1 mounts have `bar.interval === ""` until the first bar lands; in that
// window the snapshot is keyed by whatever captureStreams used ("main" or the
// explicit interval). Fall back to the snapshot's first-entered stream so warm
// restart still finds the buffer.
function resolveMainStreamSnapshot(
    snapshot: StateSnapshot,
    mainInterval: string,
): StreamSnapshot | undefined {
    const direct = mainInterval === "" ? undefined : snapshot.streams[mainInterval];
    if (direct !== undefined) return direct;
    const fallback = firstStreamKey(snapshot);
    return fallback === null ? undefined : snapshot.streams[fallback];
}

// Scalar `state.*` keys only — strip `ta:` (restored onto the stream),
// `:series` (restored into `ctx.seriesSlots`), `:objseries` (restored into
// `ctx.objectSeriesSlots`), `:array` (restored into `ctx.arraySlots`), and
// `:map` (restored into `ctx.mapSlots`) so the scalar slot store receives none
// of them. `state.color` rides the scalar `:state` path (a persistent string),
// so it is deliberately NOT stripped here.
function scalarStateSlots(slots: Readonly<Record<string, unknown>>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [slotKey, value] of Object.entries(slots)) {
        if (
            !isTaSlotSnapshotKey(slotKey) &&
            !isSeriesSlotSnapshotKey(slotKey) &&
            !isObjectSeriesSlotSnapshotKey(slotKey) &&
            !isArraySlotSnapshotKey(slotKey) &&
            !isMapSlotSnapshotKey(slotKey)
        ) {
            out[slotKey] = value;
        }
    }
    return out;
}

// Restore a runner's scalar `state.*`, numeric `state.series`, non-numeric
// `state.boolSeries`/`stringSeries`, `state.array`, and `state.map` slots from
// one merged `slots` record. Series rings are sized to the runner's current
// ring capacity (the close buffer's capacity).
function restoreRunnerSlots(
    ctx: RuntimeContext,
    slots: Readonly<Record<string, unknown>>,
    capacity: number,
): void {
    restoreStateSlots(ctx, scalarStateSlots(slots));
    restoreSeriesSlots(ctx, slots, capacity);
    restoreObjectSeriesSlots(ctx, slots, capacity);
    restoreArraySlots(ctx, slots);
    restoreMapSlots(ctx, slots);
}

function pushMalformedSection(state: RunnerState, message: string): void {
    pushDiagnostic(state.emissions, {
        kind: "diagnostic",
        severity: "warning",
        code: "state-snapshot-malformed",
        message,
        slotId: null,
        bar: state.barIndex,
    });
}

function restoreSiblingSections(
    state: RunnerState,
    siblings: Readonly<Record<string, RunnerSnapshot>>,
): void {
    const lookup = new Map(state.siblingRunners.map((sib) => [sib.exportName, sib]));
    for (const [exportName, section] of Object.entries(siblings)) {
        const sibling = lookup.get(exportName);
        if (sibling === undefined) {
            pushMalformedSection(
                state,
                `persistent state snapshot referenced unknown sibling "${exportName}"`,
            );
            continue;
        }
        restoreRunnerSlots(
            sibling.state.runtimeContext,
            section.slots,
            state.mainStream.ohlcv.close.capacity,
        );
        sibling.state.runtimeContext.orderPosition = section.orderPosition ?? FLAT_ORDER_POSITION;
    }
}

function restoreDependencySections(
    state: RunnerState,
    dependencies: Readonly<Record<string, RunnerSnapshot>>,
): void {
    const lookup = new Map(state.depRunners.map((dep) => [dep.localId, dep]));
    for (const [localId, section] of Object.entries(dependencies)) {
        const dep = lookup.get(localId);
        if (dep === undefined) {
            pushMalformedSection(
                state,
                `persistent state snapshot referenced unknown dependency "${localId}"`,
            );
            continue;
        }
        restoreRunnerSlots(
            dep.state.runtimeContext,
            section.slots,
            state.mainStream.ohlcv.close.capacity,
        );
        dep.state.runtimeContext.orderPosition = section.orderPosition ?? FLAT_ORDER_POSITION;
    }
}

/**
 * Restore a validated snapshot into the runner's stream + slot stores.
 *
 * Walks every per-runner section: `primary.slots` rehydrates the
 * primary's `state.*` slots (and TA slots on the shared mainStream);
 * `siblings[exportName].slots` and `dependencies[localId].slots`
 * rehydrate each matching sub-runner. Snapshot sections whose id is not
 * declared by the current bundle are skipped with a
 * `state-snapshot-malformed` diagnostic.
 *
 * Legacy flat-shape snapshots (pre-0.7) restore into the primary only.
 *
 * Every restored section's nominal `order.*` position is written too, and an
 * absent field restores {@link FLAT_ORDER_POSITION} — a lost position would
 * silently invert the direction of every later signal, which presents as a
 * strategy that changed its mind rather than as a missing field.
 *
 * The runner's cursor comes from the snapshot's explicit `barIndex` (the
 * last bar folded in), so the next bar the host feeds is `barIndex + 1` —
 * exact even for a wrapped ring, whose `filled` count saturates at the
 * ring capacity. `Math.max` keeps the cursor from rewinding a runner that
 * has already consumed more bars than the snapshot holds, and makes a
 * bar-less snapshot (`barIndex === -1`) a no-op.
 *
 * @since 0.5 — widened to per-runner sections in 0.7, cursor from `barIndex` in 1.10.
 * @internal
 * @example
 *     // restoreStateSnapshot(state, snapshot);
 *     const restored = true;
 *     void restored;
 */
export function restoreStateSnapshot(state: RunnerState, snapshot: StateSnapshot): void {
    const primarySlots = primarySlotsOf(snapshot);
    const subRunners = [...state.depRunners, ...state.siblingRunners];
    const prefixes = subRunners.map((runner) => runner.slotIdPrefix);
    // Runtimes before 1.20 let the runners of a bundle share the slot of a common
    // callsite. Two `withInputs` aliases then had one length and advanced twice
    // per bar, and a restored slot keeps its length, so such state must be replayed.
    if (
        subRunners.length > 0 &&
        snapshot.taSlotScope === undefined &&
        Object.keys(primarySlots).some(isTaSlotSnapshotKey)
    ) {
        throw new SnapshotError("state-snapshot-shared-ta-slots");
    }
    const stagedTa = stageTaSlots(primarySlots, state.mainStream.ohlcv.close.capacity);
    for (const slot of stagedTa.values()) {
        if (
            slot.kind === "ta.supportResistanceZones" &&
            slot.lastTime !== snapshot.lastBarTime &&
            !(snapshot.barIndex < 0 && slot.lastTime === null)
        ) {
            throw new SnapshotError("support-resistance-snapshot-clock-mismatch");
        }
    }
    // Compiler-pinned zone callsites are required on a nonempty main-clock restore.
    // A missing slot is a replay refusal, never silent first-observation initialization.
    if (snapshot.barIndex >= 0)
        for (const key of Object.keys(state.primary?.manifest.seriesCapacities ?? {})) {
            if (!key.startsWith("sr:")) continue;
            const slotId = key.slice(3);
            if (!["", ...prefixes].some((prefix) => stagedTa.has(prefix + slotId))) {
                throw new SnapshotError("support-resistance-snapshot-missing-slot");
            }
        }
    if ([...stagedTa.values()].some((slot) => slot.kind === "ta.supportResistanceZones")) {
        // A later raw-buffer failure must not leave an advanced cursor or a
        // partially restored stream beneath otherwise valid zone histories.
        try {
            const mainSnapshot = resolveMainStreamSnapshot(snapshot, state.mainStream.bar.interval);
            if (mainSnapshot === undefined)
                throw new SnapshotError("support-resistance-snapshot-missing-stream");
            const stagedMain = createStreamState({
                interval: state.mainStream.interval,
                symbol: state.mainStream.bar.symbol,
                capacity: state.mainStream.ohlcv.close.capacity,
            });
            stagedMain.restoreFromSnapshot(mainSnapshot);
            for (const slot of stagedTa.values())
                if (
                    slot.kind === "ta.supportResistanceZones" &&
                    slot.interval !== null &&
                    slot.interval !== mainSnapshot.interval
                ) {
                    throw new SnapshotError("support-resistance-snapshot-stream-mismatch");
                }
            if (stagedMain.bar.time !== snapshot.lastBarTime)
                throw new SnapshotError("support-resistance-snapshot-clock-mismatch");
            for (const [key, secondary] of state.runtimeContext.secondaryStreams) {
                const secondarySnapshot = snapshot.streams[key];
                if (secondarySnapshot === undefined) continue;
                const stagedSecondary = createStreamState({
                    interval: secondary.interval,
                    symbol: secondary.bar.symbol,
                    capacity: secondary.ohlcv.close.capacity,
                });
                stagedSecondary.restoreFromSnapshot(secondarySnapshot);
            }
        } catch (error) {
            if (error instanceof SnapshotError) throw error;
            throw new SnapshotError("support-resistance-snapshot-stream-invalid");
        }
    }
    const stream = resolveMainStreamSnapshot(snapshot, state.mainStream.bar.interval);
    // Refuse a snapshot whose rings have another size before anything is
    // written: a runtime that sizes the buffers differently (multi-export files
    // since 1.20) must lead to a replay, not to a plain error mid-restore.
    if (stream !== undefined) assertRingSize(stream, state.mainStream);
    for (const [secondaryKey, secondary] of state.runtimeContext.secondaryStreams) {
        const secondarySnapshot = snapshot.streams[secondaryKey];
        if (secondarySnapshot !== undefined) assertRingSize(secondarySnapshot, secondary);
    }
    state.barIndex = Math.max(state.barIndex, snapshot.barIndex + 1);
    // Every runner of a bundle counts the same bars.
    for (const runner of subRunners) {
        runner.state.barIndex = state.barIndex;
        runner.state.hasTentativeState = true;
    }
    // Runtimes before 1.22 could save in the middle of a bar, with the tentative
    // `state.*` values of its last tick; the next step must not see them.
    state.hasTentativeState = true;
    if (stream !== undefined) {
        state.mainStream.restoreFromSnapshot(stream);
    }
    for (const [secondaryKey, secondary] of state.runtimeContext.secondaryStreams) {
        const secondarySnapshot = snapshot.streams[secondaryKey];
        if (secondarySnapshot !== undefined) {
            secondary.restoreFromSnapshot(secondarySnapshot);
        }
    }

    state.mainStream.taSlots.clear();
    for (const [slotId, slot] of stagedTa) state.mainStream.taSlots.set(slotId, slot);
    restoreRunnerSlots(state.runtimeContext, primarySlots, state.mainStream.ohlcv.close.capacity);
    state.runtimeContext.orderPosition = primaryOrderPositionOf(snapshot);

    if (snapshot.siblings !== undefined) {
        restoreSiblingSections(state, snapshot.siblings);
    }
    if (snapshot.dependencies !== undefined) {
        restoreDependencySections(state, snapshot.dependencies);
    }
}

function assertRingSize(snapshot: StreamSnapshot, stream: StreamState): void {
    if (snapshot.buffers.close.length !== stream.ohlcv.close.capacity) {
        throw new SnapshotError("state-snapshot-capacity-mismatch");
    }
}

/**
 * Resolve the primary runner's slot map from either the structured shape
 * (`snapshot.primary.slots`) or the legacy flat shape (`snapshot.slots`).
 * The validator accepts both but the strict `StateSnapshot` type only
 * mirrors the structured shape; the dual shape is read through this
 * legacy-aware view. {@link validateSnapshot} guarantees at least one of
 * the two shapes is present so we never fall through.
 *
 * @internal
 */
type LegacySnapshotView = Readonly<{
    readonly primary?: RunnerSnapshot;
    readonly slots?: Readonly<Record<string, JsonValue>>;
}>;

const EMPTY_SLOTS: Readonly<Record<string, JsonValue>> = Object.freeze({});

function primarySlotsOf(snapshot: StateSnapshot): Readonly<Record<string, JsonValue>> {
    const view = snapshot as LegacySnapshotView;
    if (view.primary !== undefined) return view.primary.slots;
    /* c8 ignore next 2 — validateSnapshot guarantees one of primary/slots is present. */
    if (view.slots === undefined) return EMPTY_SLOTS;
    return view.slots;
}

// Absence means flat — both for a legacy flat-shape payload (no `primary`
// section at all) and for a structured one captured while the position was flat.
// Read through the same legacy-aware view as the slots above.
function primaryOrderPositionOf(snapshot: StateSnapshot): OrderPosition {
    const view = snapshot as LegacySnapshotView;
    return view.primary?.orderPosition ?? FLAT_ORDER_POSITION;
}

/**
 * Save one snapshot and convert malformed/save failures into diagnostics.
 *
 * @since 0.5
 * @internal
 * @example
 *     // await saveStateSnapshot(state, Date.now());
 *     const saved = true;
 *     void saved;
 */
export async function saveStateSnapshot(state: RunnerState, savedAt: number): Promise<boolean> {
    const store = state.runtimeContext.persistentStateStore;
    if (store === undefined || state.holdsFormingBar === true) return false;
    const snapshot = captureStateSnapshot(state, savedAt);
    if (snapshot === null) {
        pushDiagnostic(state.emissions, {
            kind: "diagnostic",
            severity: "warning",
            code: "state-snapshot-malformed",
            message: "persistent state snapshot was not JSON-clean",
            slotId: null,
            bar: state.barIndex,
        });
        return false;
    }
    try {
        await store.save(snapshot);
        state.runtimeContext.lastPersistTime = savedAt;
        return true;
    } catch (err) {
        pushDiagnostic(state.emissions, {
            kind: "diagnostic",
            severity: "warning",
            code: "state-snapshot-save-failed",
            message: err instanceof Error ? err.message : String(err),
            slotId: null,
            bar: state.barIndex,
        });
        return false;
    }
}

/**
 * Save when the configured PLAN §6.9 wall-clock cadence is stale.
 *
 * @since 0.5
 * @internal
 * @example
 *     // await maybeSaveStateSnapshot(state, Date.now(), 60_000);
 *     const maybe = true;
 *     void maybe;
 */
export async function maybeSaveStateSnapshot(
    state: RunnerState,
    savedAt: number,
    intervalMs: number,
): Promise<void> {
    if (state.runtimeContext.persistentStateStore === undefined) return;
    if (savedAt - state.runtimeContext.lastPersistTime >= intervalMs) {
        await saveStateSnapshot(state, savedAt);
    }
}

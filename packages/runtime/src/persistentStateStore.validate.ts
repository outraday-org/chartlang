// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import {
    SUPPORT_RESISTANCE_LIMITS,
    SUPPORT_RESISTANCE_SELECTOR_KEYS,
    SUPPORT_RESISTANCE_SELECTOR_FIELDS,
} from "@invinite-org/chartlang-core";
import type { JsonValue, StateSnapshot, StreamSnapshot } from "@invinite-org/chartlang-core";

import { readSnapshot as readZoneEngineSnapshot } from "./structures/snapshot.js";

const bufferKeys = ["time", "open", "high", "low", "close", "volume"] as const;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isJsonValue(value: unknown): value is JsonValue {
    if (value === null) return true;
    if (typeof value === "string" || typeof value === "boolean") return true;
    if (typeof value === "number") return Number.isFinite(value);
    if (Array.isArray(value)) return value.every((entry) => isJsonValue(entry));
    if (isRecord(value)) {
        return Object.values(value).every((entry) => isJsonValue(entry));
    }
    return false;
}

function isSnapshotNumber(value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value);
}

// The captured cursor: an integer bar index, or the `-1` sentinel for a
// snapshot taken before any bar closed.
function isBarIndex(value: unknown): value is number {
    return typeof value === "number" && Number.isInteger(value) && value >= -1;
}

function isBufferArray(value: unknown): value is ReadonlyArray<number | null> {
    return (
        Array.isArray(value) && value.every((entry) => entry === null || isSnapshotNumber(entry))
    );
}

function isFormingBar(value: unknown): boolean {
    if (!isRecord(value) || !isSnapshotNumber(value.time)) return false;
    const { closedTime } = value;
    return closedTime === null || (isSnapshotNumber(closedTime) && closedTime < value.time);
}

function isStreamSnapshot(value: unknown): value is StreamSnapshot {
    if (!isRecord(value)) return false;
    if (typeof value.interval !== "string") return false;
    if (!Number.isInteger(value.headIndex) || !Number.isInteger(value.filled)) return false;
    if (value.forming !== undefined && !isFormingBar(value.forming)) return false;
    const buffers = value.buffers;
    if (!isRecord(buffers)) return false;
    return bufferKeys.every((key) => isBufferArray(buffers[key]));
}

function isSlotsRecord(value: unknown): boolean {
    return (
        isRecord(value) &&
        Object.values(value).every((entry) => {
            // Bound the new slot's shape before the generic JSON walker can traverse
            // attacker-sized histories. Semantic validation/allocation is staged by restore.
            if (isRecord(entry) && entry.kind === "ta.supportResistanceZones") {
                const fields = [
                    "kind",
                    "version",
                    "engine",
                    "lastTime",
                    "stream",
                    "assignments",
                    "channels",
                ];
                if (Object.keys(entry).some((key) => !fields.includes(key))) return false;
                if (
                    typeof entry.version !== "number" ||
                    !(
                        entry.lastTime === null ||
                        (typeof entry.lastTime === "number" && Number.isSafeInteger(entry.lastTime))
                    )
                )
                    return false;
                if (
                    !Array.isArray(entry.assignments) ||
                    entry.assignments.length > SUPPORT_RESISTANCE_LIMITS.maxZones[1]
                )
                    return false;
                if (
                    !entry.assignments.every(
                        (assignment: unknown) =>
                            isRecord(assignment) &&
                            Object.keys(assignment).length === 3 &&
                            typeof assignment.key === "string" &&
                            typeof assignment.generation === "number" &&
                            typeof assignment.terminal === "boolean",
                    )
                )
                    return false;
                if (
                    !isRecord(entry.stream) ||
                    Object.keys(entry.stream).length !== 2 ||
                    ![entry.stream.symbol, entry.stream.interval].every(
                        (identity) =>
                            identity === null ||
                            (typeof identity === "string" &&
                                identity.length <= SUPPORT_RESISTANCE_LIMITS.snapshotString),
                    )
                )
                    return false;
                try {
                    readZoneEngineSnapshot(entry.engine, undefined);
                } catch {
                    return false;
                }
                if (
                    !isRecord(entry.channels) ||
                    Object.keys(entry.channels).length !== SUPPORT_RESISTANCE_SELECTOR_KEYS.length
                )
                    return false;
                for (const channel of Object.values(entry.channels)) {
                    if (
                        !isRecord(channel) ||
                        Object.keys(channel).length !== SUPPORT_RESISTANCE_SELECTOR_FIELDS.length
                    )
                        return false;
                    for (const buffer of Object.values(channel)) {
                        if (
                            !isRecord(buffer) ||
                            Object.keys(buffer).length !== 3 ||
                            typeof buffer.headIndex !== "number" ||
                            typeof buffer.filled !== "number" ||
                            !Array.isArray(buffer.values) ||
                            buffer.values.length > SUPPORT_RESISTANCE_LIMITS.selectorHistory ||
                            !buffer.values.every(
                                (cell: unknown) => cell === null || typeof cell === "number",
                            )
                        )
                            return false;
                    }
                }
            }
            return isJsonValue(entry);
        })
    );
}

// A per-runner nominal `order.*` position: finite signed `size`, an average of
// nominal prices that is finite or an explicit `null`, and the bar the position
// opened (or `null` when flat).
function isOrderPosition(value: unknown): boolean {
    if (!isRecord(value)) return false;
    if (!isSnapshotNumber(value.size)) return false;
    if (value.avgPrice !== null && !isSnapshotNumber(value.avgPrice)) return false;
    return value.entryBar === null || isBarIndex(value.entryBar);
}

function isRunnerSnapshot(value: unknown): boolean {
    if (!isRecord(value)) return false;
    if (!isSlotsRecord(value.slots)) return false;
    // Optional-additive, like the `siblings?` / `dependencies?` sections: absent
    // means the flat position, so a pre-orders payload validates unchanged.
    return value.orderPosition === undefined || isOrderPosition(value.orderPosition);
}

function isRunnerSnapshotMap(value: unknown): boolean {
    return isRecord(value) && Object.values(value).every((entry) => isRunnerSnapshot(entry));
}

/**
 * Validate a PLAN §6.9 persistent state snapshot before restore/save.
 *
 * Accepted are `snapshotVersion: 2` (every bar closed) and `3` (at least one
 * stream carries `forming`, its still-open bar). Version-1 payloads predate the
 * required `barIndex` field and are rejected outright (no migration): a
 * rejected snapshot means the host replays from scratch, which is what a
 * rejection has always meant. `barIndex` must be an integer `>= -1`, the
 * `-1` sentinel meaning "captured before any bar closed".
 *
 * Accepts two shapes:
 *
 * - **Legacy flat shape** (pre-0.7): `slots: Record<string, JsonValue>`
 *   carries every primary-runner slot — both `state.*` and `ta.*`. Loaded
 *   into the primary runner; dep / sibling sections default to absent.
 * - **Structured shape** (0.7+): `primary.slots` is required.
 *   `siblings[exportName].slots` and `dependencies[localId].slots`
 *   are optional; each section is independently restored into its
 *   matching runner. Each section's `orderPosition` is optional too and
 *   **absence means the flat position** — the additive field that let the
 *   `orders` channel ride without a version bump.
 *
 * @since 0.5 — widened in 0.7 to accept structured per-runner sections,
 *   `orderPosition` accepted in 1.11.
 * @internal
 * @stable
 * @example
 *     // import { validateSnapshot }
 *     //     from "@invinite-org/chartlang-runtime/internal";
 *     // validateSnapshot(snapshot); // true when the shape is JSON-clean
 */
export function validateSnapshot(snap: unknown): snap is StateSnapshot {
    if (!isRecord(snap)) return false;
    if (snap.snapshotVersion !== 2 && snap.snapshotVersion !== 3) return false;
    if (!isBarIndex(snap.barIndex)) return false;
    if (!isSnapshotNumber(snap.lastBarTime) || !isSnapshotNumber(snap.savedAt)) return false;
    if (!isRecord(snap.streams)) return false;
    const streams = Object.values(snap.streams);
    if (!streams.every((stream) => isStreamSnapshot(stream))) return false;
    // The version says whether a bar is open; a payload that disagrees with
    // itself is refused, not guessed at.
    const holdsOpenBar = streams.some((stream) => stream.forming !== undefined);
    if (holdsOpenBar !== (snap.snapshotVersion === 3)) return false;

    if ("primary" in snap) {
        if (!isRunnerSnapshot(snap.primary)) return false;
        if (snap.siblings !== undefined && !isRunnerSnapshotMap(snap.siblings)) return false;
        if (snap.dependencies !== undefined && !isRunnerSnapshotMap(snap.dependencies)) {
            return false;
        }
        return snap.taSlotScope === undefined || snap.taSlotScope === "runner";
    }

    return isSlotsRecord(snap.slots);
}

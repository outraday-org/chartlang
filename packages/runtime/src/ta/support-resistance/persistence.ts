// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import {
    SnapshotError,
    SUPPORT_RESISTANCE_SELECTOR_FIELDS,
    SUPPORT_RESISTANCE_SELECTOR_KEYS,
    SUPPORT_RESISTANCE_LIMITS,
    type JsonValue,
    type SupportResistanceEngine,
    type SupportResistanceFrame,
    type SupportResistanceSelectorKey,
} from "@invinite-org/chartlang-core";
import {
    isBufferSnapshot,
    isRecord,
    restoreBuffer,
    serialiseBuffer,
} from "../../bufferSnapshot.js";
import {
    restoreSupportResistanceEngine,
    SupportResistanceError,
} from "../../structures/structures.js";
import {
    createSupportResistanceSlot,
    selectSupportResistanceAssignments,
    type SelectorAssignment,
    type SelectorBuffers,
    type SupportResistanceSlot,
} from "../supportResistanceZones.js";

const MAX_SELECTOR_CAPACITY = SUPPORT_RESISTANCE_LIMITS.selectorHistory;
const invalid = (): never => {
    throw new SnapshotError("support-resistance-snapshot-invalid");
};

function jsonData(value: unknown): JsonValue {
    if (value === null || typeof value === "string" || typeof value === "boolean") return value;
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (Array.isArray(value)) return value.map((entry: unknown) => jsonData(entry));
    if (isRecord(value))
        return Object.fromEntries(
            Object.entries(value).map(([key, entry]) => [key, jsonData(entry)]),
        );
    return invalid();
}

/** Serialize the complete engine and selector ring state into JSON-clean data.
 * @since 1.16
 * @formula Serialize the complete engine and selector ring state into JSON-clean data.
 * @stable
 * @internal
 * @example
 * ```ts
 * declare const slot: Parameters<typeof serialiseSupportResistanceSlot>[0];
 * const payload = serialiseSupportResistanceSlot(slot);
 * ```
 */
export function serialiseSupportResistanceSlot(slot: SupportResistanceSlot): JsonValue {
    return {
        kind: slot.kind,
        version: 1,
        engine: jsonData(slot.engine.snapshot()),
        lastTime: slot.lastTime,
        stream: { symbol: slot.symbol, interval: slot.interval },
        assignments: [...slot.assignments].map(([key, entry]) => ({
            key,
            generation: entry.zone.generation,
            terminal: entry.terminal,
        })),
        channels: Object.fromEntries(
            [...slot.buffers].map(([key, channel]) => [
                key,
                Object.fromEntries(
                    SUPPORT_RESISTANCE_SELECTOR_FIELDS.map((field) => [
                        field,
                        serialiseBuffer(channel[field]),
                    ]),
                ),
            ]),
        ),
    };
}

function channelBuffer(value: unknown, capacity: number, headIndex: number) {
    if (
        !isRecord(value) ||
        !Array.isArray(value.values) ||
        value.values.length !== capacity ||
        value.headIndex !== headIndex ||
        !isBufferSnapshot(value)
    )
        return invalid();
    return restoreBuffer(value, capacity) ?? invalid();
}
function readChannel(value: unknown, capacity: number, headIndex: number): SelectorBuffers {
    if (!isRecord(value) || Object.keys(value).length !== SUPPORT_RESISTANCE_SELECTOR_FIELDS.length)
        return invalid();
    return {
        lower: channelBuffer(value.lower, capacity, headIndex),
        upper: channelBuffer(value.upper, capacity, headIndex),
        generation: channelBuffer(value.generation, capacity, headIndex),
        active: channelBuffer(value.active, capacity, headIndex),
        terminal: channelBuffer(value.terminal, capacity, headIndex),
    };
}
function selectorKey(value: unknown): SupportResistanceSelectorKey | null {
    return SUPPORT_RESISTANCE_SELECTOR_KEYS.find((key) => key === value) ?? null;
}

type Assignments = Map<SupportResistanceSelectorKey, SelectorAssignment>;

/** Shape check of the envelope; returns the selector ring capacity it declares. */
function readCapacity(
    value: unknown,
    expectedCapacity: number | undefined,
): {
    readonly record: Readonly<Record<string, unknown>>;
    readonly channels: Readonly<Record<string, unknown>>;
    readonly capacity: number;
} {
    if (
        !isRecord(value) ||
        value.kind !== "ta.supportResistanceZones" ||
        value.version !== 1 ||
        !isRecord(value.channels)
    )
        return invalid();
    if (Object.keys(value.channels).length !== SUPPORT_RESISTANCE_SELECTOR_KEYS.length)
        return invalid();
    const firstChannel = value.channels.support1;
    if (
        !isRecord(firstChannel) ||
        !isRecord(firstChannel.lower) ||
        !Array.isArray(firstChannel.lower.values) ||
        firstChannel.lower.values.length > MAX_SELECTOR_CAPACITY ||
        !isBufferSnapshot(firstChannel.lower)
    )
        return invalid();
    const capacity = firstChannel.lower.values.length;
    if (
        capacity < 1 ||
        capacity > MAX_SELECTOR_CAPACITY ||
        (expectedCapacity !== undefined && expectedCapacity !== capacity)
    )
        return invalid();
    return { record: value, channels: value.channels, capacity };
}
/** Each sample is empty (NaN geometry), active or terminal; a terminal follows its active self. */
function validateChannelHistory(
    channel: SelectorBuffers,
    expectedLength: number,
    frameIndex: number,
): void {
    for (let age = 0; age < expectedLength; age += 1) {
        const lower = channel.lower.at(age);
        const upper = channel.upper.at(age);
        const generation = channel.generation.at(age);
        const active = channel.active.at(age);
        const terminal = channel.terminal.at(age);
        if (
            (active !== 0 && active !== 1) ||
            (terminal !== 0 && terminal !== 1) ||
            active + terminal > 1
        )
            invalid();
        if (active + terminal === 0) {
            if (![lower, upper, generation].every(Number.isNaN)) invalid();
        } else if (
            !(
                lower > 0 &&
                upper >= lower &&
                Number.isSafeInteger(generation) &&
                generation > 0 &&
                generation <= 2 * (frameIndex + 1)
            )
        )
            invalid();
        if (
            terminal === 1 &&
            age + 1 < expectedLength &&
            (channel.generation.at(age + 1) !== generation ||
                channel.active.at(age + 1) !== 1 ||
                channel.lower.at(age + 1) !== lower ||
                channel.upper.at(age + 1) !== upper)
        )
            invalid();
    }
}
function readChannels(
    channels: Readonly<Record<string, unknown>>,
    capacity: number,
    frame: SupportResistanceFrame,
    expectedLength: number,
): Map<SupportResistanceSelectorKey, SelectorBuffers> {
    const buffers = new Map<SupportResistanceSelectorKey, SelectorBuffers>();
    for (const key of SUPPORT_RESISTANCE_SELECTOR_KEYS) {
        const channel = readChannel(
            channels[key],
            capacity,
            frame.index < 0 ? -1 : frame.index % capacity,
        );
        if (
            SUPPORT_RESISTANCE_SELECTOR_FIELDS.some(
                (field) => channel[field].length !== expectedLength,
            )
        )
            return invalid();
        validateChannelHistory(channel, expectedLength, frame.index);
        buffers.set(key, channel);
    }
    return buffers;
}
/** At every retained close, generations are unique across channels and within the budget. */
function validateOccupancy(
    buffers: ReadonlyMap<SupportResistanceSelectorKey, SelectorBuffers>,
    expectedLength: number,
): void {
    for (let age = 0; age < expectedLength; age += 1) {
        const seen = new Set<number>();
        let occupied = 0;
        for (const channel of buffers.values()) {
            const generation = channel.generation.at(age);
            if (Number.isNaN(generation)) continue;
            if (seen.has(generation)) invalid();
            seen.add(generation);
            occupied += 1;
        }
        if (occupied > SUPPORT_RESISTANCE_LIMITS.maxZones[1]) invalid();
    }
}
/** Resolve each persisted assignment against the engine's live zones or current breaks. */
function readAssignments(entries: readonly unknown[], frame: SupportResistanceFrame): Assignments {
    const assignments: Assignments = new Map();
    const generations = new Set<number>();
    for (const rawEntry of entries) {
        if (!isRecord(rawEntry) || typeof rawEntry.terminal !== "boolean") return invalid();
        const key = selectorKey(rawEntry.key);
        const zone = rawEntry.terminal
            ? frame.events.find((event) => event.zone.generation === rawEntry.generation)?.zone
            : frame.zones.find((entry) => entry.generation === rawEntry.generation);
        if (
            key === null ||
            zone === undefined ||
            !key.startsWith(zone.side) ||
            assignments.has(key) ||
            generations.has(zone.generation)
        )
            return invalid();
        assignments.set(key, { zone, terminal: rawEntry.terminal });
        generations.add(zone.generation);
    }
    return assignments;
}
/** The newest ring sample must carry exactly the assigned geometry, or nothing. */
function validateHeads(
    buffers: ReadonlyMap<SupportResistanceSelectorKey, SelectorBuffers>,
    assignments: Assignments,
    expectedLength: number,
): void {
    if (expectedLength === 0) return;
    for (const [key, channel] of buffers) {
        const assignment = assignments.get(key);
        if (assignment === undefined) {
            if (!Number.isNaN(channel.generation.at(0))) invalid();
        } else if (
            channel.generation.at(0) !== assignment.zone.generation ||
            channel.lower.at(0) !== assignment.zone.lower ||
            channel.upper.at(0) !== assignment.zone.upper ||
            channel.terminal.at(0) !== Number(assignment.terminal)
        )
            invalid();
    }
}
/** Individual channel validity is not enough: a damaged snapshot can otherwise
 * erase every selector while retaining the engine's zones. Re-project the
 * current close through the live assignment owner. */
function validateCanonicalAssignments(
    buffers: ReadonlyMap<SupportResistanceSelectorKey, SelectorBuffers>,
    assignments: Assignments,
    frame: SupportResistanceFrame,
    capacity: number,
    expectedLength: number,
): void {
    const previousActive = new Map<SupportResistanceSelectorKey, number>();
    for (const [key, channel] of buffers) {
        if (expectedLength > 1 && channel.active.at(1) === 1)
            previousActive.set(key, channel.generation.at(1));
        else if (capacity === 1 && assignments.get(key)?.terminal)
            // A one-value ring has no prior sample. Its terminal assignment
            // was already checked against the engine's current break events.
            previousActive.set(key, channel.generation.at(0));
    }
    const expectedAssignments = selectSupportResistanceAssignments(frame, previousActive);
    if (
        assignments.size !== expectedAssignments.size ||
        [...expectedAssignments].some(([key, expected]) => {
            const actual = assignments.get(key);
            return (
                actual === undefined ||
                actual.zone.generation !== expected.zone.generation ||
                actual.terminal !== expected.terminal
            );
        })
    )
        invalid();
}
function readStreamIdentity(stream: unknown): {
    readonly symbol: string | null;
    readonly interval: string | null;
} {
    const validIdentity = (entry: unknown): entry is string | null =>
        entry === null ||
        (typeof entry === "string" && entry.length <= SUPPORT_RESISTANCE_LIMITS.snapshotString);
    if (
        !isRecord(stream) ||
        Object.keys(stream).length !== 2 ||
        !validIdentity(stream.symbol) ||
        !validIdentity(stream.interval)
    )
        return invalid();
    return { symbol: stream.symbol, interval: stream.interval };
}
function stageSlot(value: unknown, expectedCapacity: number | undefined): SupportResistanceSlot {
    const { record, channels, capacity } = readCapacity(value, expectedCapacity);
    // The engine validator bounds nodes/depth/candidates/rolling and replay history BEFORE allocation.
    const engine: SupportResistanceEngine = restoreSupportResistanceEngine(record.engine);
    const frame = engine.frame();
    if (record.lastTime !== frame.time) return invalid();
    if (
        !Array.isArray(record.assignments) ||
        record.assignments.length > SUPPORT_RESISTANCE_LIMITS.maxZones[1]
    )
        return invalid();
    const expectedLength = Math.min(frame.index + 1, capacity);
    const buffers = readChannels(channels, capacity, frame, expectedLength);
    validateOccupancy(buffers, expectedLength);
    const slot = createSupportResistanceSlot(engine, capacity, buffers);
    const assignments = readAssignments(record.assignments, frame);
    validateHeads(buffers, assignments, expectedLength);
    validateCanonicalAssignments(buffers, assignments, frame, capacity, expectedLength);
    const stream = readStreamIdentity(record.stream);
    slot.symbol = stream.symbol;
    slot.interval = stream.interval;
    slot.assignments = assignments;
    slot.lastTime = frame.time;
    return slot;
}

/** Stage the entire slot before any stream/cursor changes; malformed state never becomes a fresh zone.
 * @since 1.16
 * @formula Stage and validate engine, selector ranking and terminal reservations before restore.
 * @stable
 * @internal
 * @example
 * ```ts
 * declare const payload: unknown;
 * const slot = restoreSupportResistanceSlot(payload);
 * ```
 */
export function restoreSupportResistanceSlot(
    value: unknown,
    expectedCapacity?: number,
): SupportResistanceSlot {
    try {
        return stageSlot(value, expectedCapacity);
    } catch (error) {
        if (error instanceof SnapshotError) throw error;
        // Every named engine refusal is a malformed slot; anything else is a bug.
        if (error instanceof SupportResistanceError) return invalid();
        throw error;
    }
}

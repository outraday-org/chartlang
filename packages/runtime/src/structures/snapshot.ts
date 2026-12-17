// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import { SUPPORT_RESISTANCE_LIMITS as LIMITS } from "@invinite-org/chartlang-core";
import type {
    NormalizedSupportResistanceOptions,
    SupportResistanceBar,
    SupportResistanceCandidate,
    SupportResistanceSnapshot,
    SupportResistanceState,
    SupportResistanceTerminalEvent,
    SupportResistanceTouch,
    SupportResistanceZone,
} from "@invinite-org/chartlang-core";
import {
    isPlainRecord,
    readOptions,
    sameSupportResistanceOptions,
    SupportResistanceError,
} from "./options.js";
import { strengthOf } from "./transition.js";

/** Recursively freeze detached public snapshots rather than engine-owned mutable state.
 * @since 1.16
 * @internal
 * @example
 * ```ts
 * const snapshot = freezePublic({ zones: [] });
 * ```
 */
export function freezePublic<T>(value: T): T {
    if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
        for (const child of Object.values(value)) freezePublic(child);
        Object.freeze(value);
    }
    return value;
}
function malformed(): never {
    throw new SupportResistanceError("snapshot-malformed");
}
function object(value: unknown): Record<string, unknown> {
    return isPlainRecord(value) ? value : malformed();
}
function number(value: unknown, min: number, max: number, integer = false): number {
    if (
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        value < min ||
        value > max ||
        (integer && !Number.isSafeInteger(value))
    )
        return malformed();
    return value;
}
function array(value: unknown, max: number): readonly unknown[] {
    if (!Array.isArray(value)) return malformed();
    if (value.length > max) throw new SupportResistanceError("snapshot-oversized");
    return value;
}
const price = (value: unknown): number => number(value, Number.MIN_VALUE, LIMITS.maxPrice);
const time = (value: unknown): number => number(value, 0, Number.MAX_SAFE_INTEGER, true);
const cursor = (value: unknown): number => number(value, 0, LIMITS.maxBars - 1, true);
/** Parse and validate closed-bar input shape, positive OHLC and bounded epoch time.
 * @since 1.16
 * @internal
 * @example
 * ```ts
 * const bar = readBar({ time: 0, open: 100, high: 101, low: 99, close: 100, closed: true });
 * ```
 */
export function readBar(value: unknown): SupportResistanceBar {
    const bag = object(value);
    if (typeof bag.closed !== "boolean") return malformed();
    const result = {
        time: time(bag.time),
        open: price(bag.open),
        high: price(bag.high),
        low: price(bag.low),
        close: price(bag.close),
        closed: bag.closed,
    };
    if (
        result.high < Math.max(result.open, result.low, result.close) ||
        result.low > Math.min(result.open, result.close)
    )
        return malformed();
    return result;
}
function touchOf(value: unknown): SupportResistanceTouch {
    const bag = object(value);
    return { index: cursor(bag.index), time: time(bag.time), price: price(bag.price) };
}
function evidenceOf(
    value: unknown,
    options: NormalizedSupportResistanceOptions,
    index: number,
    latestTime: number,
): SupportResistanceTouch[] {
    const evidence = array(value, LIMITS.evidence).map(touchOf);
    if (evidence.length === 0) return malformed();
    for (let position = 0; position < evidence.length; position += 1) {
        const touch = evidence[position];
        const previous = evidence[position - 1];
        if (
            touch.index > index - options.rightBars ||
            touch.time > latestTime ||
            (previous !== undefined &&
                (touch.index - previous.index < options.touchSpacing ||
                    touch.time <= previous.time))
        )
            return malformed();
    }
    return evidence;
}
function sideOf(value: unknown): SupportResistanceZone["side"] {
    if (value !== "support" && value !== "resistance") return malformed();
    return value;
}
function zoneOf(
    value: unknown,
    options: NormalizedSupportResistanceOptions,
    stateIndex: number,
    latestTime: number,
    startTime: number | null,
    generation: number,
): SupportResistanceZone {
    const bag = object(value);
    const zoneGeneration = number(bag.generation, 1, generation, true);
    const id = `sr:${startTime}:${zoneGeneration}`;
    if (bag.id !== id) return malformed();
    const evidence = evidenceOf(bag.evidence, options, stateIndex, latestTime);
    const firstTouch = touchOf(bag.firstTouch);
    const lastTouch = touchOf(bag.lastTouch);
    const touchCount = number(
        bag.touchCount,
        options.minTouches,
        Math.min(LIMITS.maxBars, stateIndex + 1),
        true,
    );
    const confirmedIndex = cursor(bag.confirmedIndex);
    const confirmedAt = time(bag.confirmedAt);
    const lower = price(bag.lower);
    const upper = number(bag.upper, lower, LIMITS.maxPrice * 100);
    const formationAtr = number(bag.formationAtr, Number.MIN_VALUE, LIMITS.maxPrice * 2);
    const strength = number(bag.strength, options.minTouches, LIMITS.maxBars + 1);
    if (
        confirmedIndex > stateIndex ||
        confirmedIndex < firstTouch.index + options.rightBars ||
        confirmedAt > latestTime ||
        confirmedAt <= firstTouch.time ||
        firstTouch.index > lastTouch.index ||
        firstTouch.time > lastTouch.time ||
        firstTouch.time < (startTime ?? 0) ||
        lastTouch.index !== evidence.at(-1)?.index ||
        lastTouch.time !== evidence.at(-1)?.time ||
        lastTouch.price !== evidence.at(-1)?.price ||
        firstTouch.index > evidence[0].index ||
        touchCount < evidence.length ||
        strength !== strengthOf(touchCount, firstTouch, lastTouch, options.lookback)
    )
        return malformed();
    if (
        evidence.some(
            (entry) => entry.price < lower || entry.price > upper || entry.time < (startTime ?? 0),
        ) ||
        firstTouch.price < lower ||
        firstTouch.price > upper ||
        touchCount > Math.floor((lastTouch.index - firstTouch.index) / options.touchSpacing) + 1 ||
        evidence.length !== Math.min(touchCount, LIMITS.evidence) ||
        confirmedIndex < firstTouch.index + options.minSpan + options.rightBars
    )
        return malformed();
    if (
        touchCount <= LIMITS.evidence &&
        (firstTouch.index !== evidence[0].index ||
            firstTouch.time !== evidence[0].time ||
            firstTouch.price !== evidence[0].price)
    )
        return malformed();
    return {
        id,
        generation: zoneGeneration,
        lower,
        upper,
        side: sideOf(bag.side),
        confirmedAt,
        confirmedIndex,
        formationAtr,
        firstTouch,
        lastTouch,
        touchCount,
        evidence,
        strength,
    };
}
function stateOf(
    value: unknown,
    options: NormalizedSupportResistanceOptions,
): SupportResistanceState {
    const bag = object(value);
    const index = number(bag.index, -1, LIMITS.maxBars - 1, true);
    const startTime = bag.startTime === null ? null : time(bag.startTime);
    const generation = number(bag.generation, 0, 2 * (index + 1), true);
    const candidateSerial = number(bag.candidateSerial, 0, 2 * (index + 1), true);
    const atr = bag.atr === null ? null : number(bag.atr, 0, LIMITS.maxPrice * 2);
    const seedSum = number(bag.seedSum, 0, LIMITS.maxPrice * 2 * options.atrLength);
    const bars = array(bag.bars, options.lookback).map(readBar);
    if (
        bars.length !== Math.min(index + 1, options.lookback) ||
        bars.some(
            (bar, position) => !bar.closed || (position > 0 && bar.time <= bars[position - 1].time),
        ) ||
        (index === -1
            ? startTime !== null || generation !== 0 || candidateSerial !== 0 || seedSum !== 0
            : startTime === null || startTime > bars[0].time) ||
        index + 1 < options.atrLength !== (atr === null)
    )
        return malformed();
    if (index + 1 <= options.lookback && index >= 0 && startTime !== bars[0].time)
        return malformed();
    const latestTime = bars.at(-1)?.time ?? 0;
    const candidates: SupportResistanceCandidate[] = array(bag.candidates, LIMITS.candidates).map(
        (entry) => {
            const candidate = object(entry);
            const evidence = evidenceOf(candidate.evidence, options, index, latestTime);
            if (evidence.some((anchor) => index - anchor.index >= options.lookback))
                return malformed();
            return {
                serial: number(candidate.serial, 1, candidateSerial, true),
                side: sideOf(candidate.side),
                seedAtr: number(candidate.seedAtr, Number.MIN_VALUE, LIMITS.maxPrice * 2),
                evidence,
            };
        },
    );
    const active = array(bag.active, LIMITS.activeZones).map((entry) =>
        zoneOf(entry, options, index, latestTime, startTime, generation),
    );
    if (
        new Set(candidates.map((entry) => entry.serial)).size !== candidates.length ||
        new Set(active.map((entry) => entry.id)).size !== active.length ||
        active.some(
            (zone, position) =>
                index - zone.lastTouch.index > options.lookback ||
                active
                    .slice(position + 1)
                    .some((other) => zone.lower <= other.upper && zone.upper >= other.lower),
        )
    )
        return malformed();
    const events: SupportResistanceTerminalEvent[] = array(bag.events, LIMITS.activeZones).map(
        (entry) => {
            const event = object(entry);
            if (
                event.kind !== "break" ||
                event.index !== index ||
                event.time !== latestTime ||
                event.close !== bars.at(-1)?.close
            )
                return malformed();
            const zone = zoneOf(event.zone, options, index, latestTime, startTime, generation);
            const buffer = zone.formationAtr * options.breakBufferAtr;
            const close = price(event.close);
            if (
                zone.confirmedIndex >= index ||
                (zone.side === "support"
                    ? close >= zone.lower - buffer
                    : close <= zone.upper + buffer)
            )
                return malformed();
            return { kind: "break", index, time: latestTime, close, zone };
        },
    );
    if (
        new Set([...active.map((entry) => entry.id), ...events.map((entry) => entry.zone.id)])
            .size !==
        active.length + events.length
    )
        return malformed();
    return {
        index,
        startTime,
        generation,
        candidateSerial,
        atr,
        seedSum,
        bars,
        candidates,
        active,
        events,
    };
}
/** Walk bounded shape before parsing/copying; rejects cycles, deep nesting, foreign payloads. */
function preflight(value: unknown): void {
    let remaining: number = LIMITS.snapshotNodes;
    const seen = new Set<object>();
    function visit(node: unknown, depth: number): void {
        remaining -= 1;
        if (remaining < 0 || depth > LIMITS.snapshotDepth)
            throw new SupportResistanceError("snapshot-oversized");
        if (typeof node === "string") {
            if (node.length > LIMITS.snapshotString)
                throw new SupportResistanceError("snapshot-oversized");
            return;
        }
        if (typeof node === "number") {
            if (!Number.isFinite(node)) malformed();
            return;
        }
        if (node === null || typeof node === "boolean") return;
        if (typeof node !== "object" || seen.has(node)) malformed();
        seen.add(node);
        if (Array.isArray(node)) {
            if (node.length > LIMITS.lookback[1])
                throw new SupportResistanceError("snapshot-oversized");
            if (Object.getPrototypeOf(node) !== Array.prototype) malformed();
            for (const key in node) {
                const position = Number(key);
                if (
                    !Number.isInteger(position) ||
                    position < 0 ||
                    position >= node.length ||
                    String(position) !== key
                )
                    malformed();
            }
            for (let position = 0; position < node.length; position += 1) {
                const element = Object.getOwnPropertyDescriptor(node, position);
                if (element === undefined || !("value" in element)) malformed();
                visit(element.value, depth + 1);
            }
        } else {
            const bag = object(node);
            let keyCount = 0;
            for (const key in bag) {
                keyCount += 1;
                if (keyCount > LIMITS.snapshotObjectKeys || key.length > LIMITS.snapshotString)
                    throw new SupportResistanceError("snapshot-oversized");
                const descriptor = Object.getOwnPropertyDescriptor(bag, key);
                if (descriptor === undefined || !("value" in descriptor)) malformed();
                visit(descriptor.value, depth + 1);
            }
        }
        seen.delete(node);
    }
    visit(value, 0);
}
/** Bound hostile payload shape before parsing options, checkpoint and retained suffix.
 * @since 1.16
 * @internal
 * @example
 * ```ts
 * declare const payload: unknown;
 * const snapshot = readSnapshot(payload, undefined);
 * ```
 */
export function readSnapshot(
    value: unknown,
    expected: NormalizedSupportResistanceOptions | undefined,
): SupportResistanceSnapshot {
    preflight(value);
    const bag = object(value);
    if (bag.version !== 1) throw new SupportResistanceError("snapshot-version");
    let options: NormalizedSupportResistanceOptions;
    try {
        options = readOptions(bag.options);
        const optionBag = object(bag.options);
        if (Object.keys(optionBag).length !== Object.keys(options).length)
            throw new SupportResistanceError("snapshot-options");
    } catch (error) {
        // Any named option/shape refusal is an options incompatibility; a
        // foreign failure is a bug and must not be relabelled.
        if (error instanceof SupportResistanceError)
            throw new SupportResistanceError("snapshot-options");
        throw error;
    }
    if (expected !== undefined && !sameSupportResistanceOptions(options, expected))
        throw new SupportResistanceError("snapshot-options");
    const checkpoint = stateOf(bag.checkpoint, options);
    const suffix = array(bag.suffix, options.correctionBars).map(readBar);
    if (checkpoint.index >= 0 && suffix.length !== options.correctionBars) return malformed();
    let previousTime = checkpoint.bars.at(-1)?.time ?? -1;
    for (const bar of suffix) {
        if (!bar.closed || bar.time <= previousTime) return malformed();
        previousTime = bar.time;
    }
    if (checkpoint.index + suffix.length >= LIMITS.maxBars) return malformed();
    return { version: 1, options, checkpoint, suffix };
}

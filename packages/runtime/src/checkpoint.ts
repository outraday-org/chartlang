// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { RewindableRing } from "./ringBuffer.js";

/**
 * What a clock's state was before its open bar. `rewind` puts it back, as often
 * as needed; `swap` exchanges it with the present state, so calling it twice
 * changes nothing; `release` ends the bookkeeping once the bar is closed.
 *
 * @since 1.22
 * @example
 *     // const before = captureCheckpoint([stream.ohlcv, stream.taSlots]);
 *     // before.rewind();
 */
export type Checkpoint = Readonly<{
    rewind(): void;
    swap(): void;
    release(): void;
}>;

type Saved = Readonly<{ rewind(): void; swap(): void }>;

function saveFields(target: Record<string, unknown>, keys: ReadonlyArray<string>): Saved {
    const values = keys.map((key) => target[key]);
    return {
        rewind(): void {
            for (let i = 0; i < keys.length; i += 1) target[keys[i]] = values[i];
        },
        swap(): void {
            for (let i = 0; i < keys.length; i += 1) {
                const now = target[keys[i]];
                target[keys[i]] = values[i];
                values[i] = now;
            }
        },
    };
}

function saveArray(target: unknown[]): Saved {
    let before = target.slice();
    const write = (from: ReadonlyArray<unknown>): void => {
        target.length = from.length;
        for (let i = 0; i < from.length; i += 1) target[i] = from[i];
    };
    return {
        rewind: () => write(before),
        swap(): void {
            const now = target.slice();
            write(before);
            before = now;
        },
    };
}

function saveFloats(target: Float64Array): Saved {
    let before = target.slice();
    return {
        rewind: () => target.set(before),
        swap(): void {
            const now = target.slice();
            target.set(before);
            before = now;
        },
    };
}

function saveMap(target: Map<unknown, unknown>): Saved {
    let before = new Map(target);
    const write = (from: ReadonlyMap<unknown, unknown>): void => {
        if (from.size === 0 && target.size === 0) return;
        for (const key of target.keys()) if (!from.has(key)) target.delete(key);
        for (const [key, value] of from) if (target.get(key) !== value) target.set(key, value);
    };
    return {
        rewind: () => write(before),
        swap(): void {
            const now = new Map(target);
            write(before);
            before = now;
        },
    };
}

/**
 * Save everything mutable that is reachable from `roots`: rings (in constant
 * time, whatever their capacity), maps, arrays, `Float64Array`s and the fields of
 * plain objects. Frozen objects cannot change and are skipped.
 *
 * Two rules for what may be reached, both about state this walk cannot see: an
 * object inside an array is a value, so replace it instead of writing to it; and
 * nothing may hide in a closure or a private field unless it only changes on a
 * step that commits.
 *
 * @since 1.22
 * @example
 *     // const checkpoint = captureCheckpoint([stream.taSlots]);
 */
export function captureCheckpoint(roots: ReadonlyArray<unknown>): Checkpoint {
    const rings: RewindableRing<unknown>[] = [];
    const saved: Saved[] = [];
    const seen = new Set<object>();
    const visit = (value: unknown): void => {
        if (typeof value !== "object" || value === null || seen.has(value)) return;
        seen.add(value);
        if (value instanceof RewindableRing) {
            value.mark();
            rings.push(value);
        } else if (value instanceof Map) {
            saved.push(saveMap(value));
            for (const entry of value.values()) visit(entry);
        } else if (Object.isFrozen(value)) {
            return;
        } else if (Array.isArray(value)) {
            saved.push(saveArray(value));
        } else if (value instanceof Float64Array) {
            saved.push(saveFloats(value));
        } else {
            const fields = value as Record<string, unknown>;
            const keys = Object.keys(fields);
            // Series views are empty proxies.
            if (keys.length === 0) return;
            saved.push(saveFields(fields, keys));
            for (const key of keys) visit(fields[key]);
        }
    };
    for (const root of roots) visit(root);
    return {
        rewind(): void {
            for (const ring of rings) ring.rewind();
            for (const entry of saved) entry.rewind();
        },
        swap(): void {
            for (const ring of rings) ring.swapWithMark();
            for (const entry of saved) entry.swap();
        },
        release(): void {
            for (const ring of rings) ring.unmark();
        },
    };
}

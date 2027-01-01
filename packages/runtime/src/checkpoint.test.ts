// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { captureCheckpoint } from "./checkpoint.js";
import { Float64RingBuffer, ObjectRingBuffer, RingBuffer } from "./ringBuffer.js";

type AnyRing = Float64RingBuffer | RingBuffer<number> | ObjectRingBuffer<number>;
const read = (ring: AnyRing): unknown[] => [
    ring.length,
    ...Array.from({ length: ring.capacity }, (_, n) => ring.at(n)),
];

const write = fc.oneof(
    { weight: 6, arbitrary: fc.record({ op: fc.constant("append" as const), v: fc.integer() }) },
    {
        weight: 3,
        arbitrary: fc.record({ op: fc.constant("replaceHead" as const), v: fc.integer() }),
    },
    { weight: 1, arbitrary: fc.record({ op: fc.constant("reset" as const), v: fc.integer() }) },
);

describe("ring marks", () => {
    it.each([
        ["Float64RingBuffer", (n: number) => new Float64RingBuffer(n)],
        ["RingBuffer", (n: number) => new RingBuffer<number>(n)],
        ["ObjectRingBuffer", (n: number) => new ObjectRingBuffer<number>(n, -1)],
    ] as const)("%s: rewinds and swaps any writes, as often as asked", (_name, make) => {
        const apply = (ring: AnyRing, writes: ReadonlyArray<{ op: string; v: number }>): void => {
            for (const { op, v } of writes) {
                if (op === "append") ring.append(v);
                else if (op === "replaceHead") ring.replaceHead(v);
                else ring.reset();
            }
        };
        const writes = fc.array(write, { maxLength: 12 });
        fc.assert(
            fc.property(fc.integer({ min: 1, max: 5 }), writes, writes, writes, (n, a, b, c) => {
                const ring = make(n);
                apply(ring, a);
                const before = read(ring);
                ring.mark();
                for (const step of [b, c]) {
                    apply(ring, step);
                    const after = read(ring);
                    ring.swapWithMark();
                    expect(read(ring)).toEqual(before);
                    ring.swapWithMark();
                    expect(read(ring)).toEqual(after);
                    ring.rewind();
                    expect(read(ring)).toEqual(before);
                }
                ring.unmark();
                apply(ring, b);
                const kept = read(ring);
                ring.rewind();
                ring.swapWithMark();
                expect(read(ring)).toEqual(kept);
            }),
        );
    });
});

describe("captureCheckpoint", () => {
    const build = () => {
        const shared = new Float64RingBuffer(3);
        const nested = { level: 1, trend: "up" as string, window: shared };
        const slot = {
            kind: "ta.demo",
            sum: 5,
            nested,
            queue: [1, 2, 3],
            sums: new Float64Array([1, 2]),
            result: Object.freeze({ deep: { untouched: true } }),
            views: new Map<number, string>([[1, "a"]]),
            last: null as { price: number } | null,
            self: null as unknown,
        };
        slot.self = slot;
        shared.append(7);
        return { slots: new Map<string, unknown>([["a", slot]]), slot, shared };
    };
    const picture = ({ slots, slot, shared }: ReturnType<typeof build>): string =>
        JSON.stringify([
            [...slots.keys()],
            slot.sum,
            slot.nested.level,
            slot.nested.trend,
            slot.queue,
            [...slot.sums],
            [...slot.views],
            slot.last,
            read(shared),
        ]);
    const disturb = ({ slots, slot, shared }: ReturnType<typeof build>): void => {
        slot.sum = 99;
        slot.nested.level += 1;
        slot.nested.trend = "down";
        slot.queue.shift();
        slot.queue.push(8, 9);
        slot.sums[0] = -1;
        slot.views.set(2, "b");
        slot.views.delete(1);
        slot.last = { price: 3 };
        shared.append(8);
        slots.set("b", { kind: "new" });
        slots.set("a", { kind: "replaced" });
    };

    it("puts back fields, arrays, floats, maps and rings, again and again", () => {
        const state = build();
        const before = picture(state);
        const checkpoint = captureCheckpoint([state.slots]);
        for (let step = 0; step < 3; step += 1) {
            disturb(state);
            expect(picture(state)).not.toBe(before);
            checkpoint.rewind();
            expect(picture(state)).toBe(before);
            expect(state.slots.get("a")).toBe(state.slot);
        }
    });

    it("swaps to the state before and back without losing either", () => {
        const state = build();
        const before = picture(state);
        const checkpoint = captureCheckpoint([state.slots]);
        disturb(state);
        const after = picture(state);
        for (let round = 0; round < 2; round += 1) {
            checkpoint.swap();
            expect(picture(state)).toBe(before);
            checkpoint.swap();
            expect(picture(state)).toBe(after);
        }
        checkpoint.rewind();
        expect(picture(state)).toBe(before);
    });

    it("stops following the rings once released", () => {
        const ring = new Float64RingBuffer(2);
        const checkpoint = captureCheckpoint([ring, null, 3]);
        ring.append(1);
        checkpoint.release();
        checkpoint.rewind();
        expect(ring.at(0)).toBe(1);
    });
});

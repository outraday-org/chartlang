// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

/**
 * Shared contract for the two ring-buffer flavours the runtime ships
 * (`RingBuffer<T>` for object payloads, `Float64RingBuffer` for numeric
 * payloads). Both share one read contract — `at(n)` returns `undefined` on
 * out-of-range reads in the generic shape; `Float64RingBuffer` narrows
 * the return to `number` with `NaN` as the OOR sentinel.
 *
 * @since 0.1
 * @example
 *     const buf: RingBufferLike<number> = new Float64RingBuffer(8);
 *     buf.append(42);
 *     buf.at(0); // 42
 */
export interface RingBufferLike<T> {
    readonly capacity: number;
    readonly length: number;
    append(v: T): void;
    replaceHead(v: T): void;
    at(n: number): T | undefined;
    reset(): void;
}

/**
 * Write side and rewind mechanics shared by the three ring buffers. `mark`
 * remembers the present state in constant time: from then on each write notes the
 * cell it overwrites, and `rewind` puts those cells back. An open bar needs
 * exactly this: every step of it starts from the state before the bar.
 *
 * @since 1.22
 * @example
 *     const ring = new Float64RingBuffer(4);
 *     ring.append(1);
 *     ring.mark();
 *     ring.append(2);
 *     ring.rewind();
 *     ring.at(0); // 1
 */
export abstract class RewindableRing<T, B extends { [index: number]: T } = { [index: number]: T }> {
    protected head = -1;
    protected filled = 0;
    private marked: {
        buf: B;
        head: number;
        filled: number;
        /** The array the noted cells belong to. */
        readonly cellsOf: B;
        /** The first `noted` entries of `cells` and `values` count. */
        noted: number;
        readonly cells: number[];
        readonly values: T[];
    } | null = null;

    protected constructor(
        public readonly capacity: number,
        protected buf: B,
    ) {}

    append(v: T): void {
        this.head = (this.head + 1) % this.capacity;
        this.write(v);
        if (this.filled < this.capacity) this.filled += 1;
    }

    replaceHead(v: T): void {
        if (this.head === -1) {
            this.append(v);
            return;
        }
        this.write(v);
    }

    get length(): number {
        return this.filled;
    }

    /** Remember the present state. @since 1.22 */
    mark(): void {
        const { buf, head, filled } = this;
        this.marked = { buf, head, filled, cellsOf: buf, noted: 0, cells: [], values: [] };
    }

    /** Go back to the marked state and keep the mark. @since 1.22 */
    rewind(): void {
        const { marked } = this;
        if (marked === null) return;
        const { cells, values, cellsOf } = marked;
        for (let i = marked.noted - 1; i >= 0; i -= 1) cellsOf[cells[i]] = values[i];
        marked.noted = 0;
        this.buf = marked.buf;
        this.head = marked.head;
        this.filled = marked.filled;
    }

    /** Exchange the present state with the marked one. Twice is a no-op. @since 1.22 */
    swapWithMark(): void {
        const { marked, buf, head, filled } = this;
        if (marked === null) return;
        const { cellsOf, noted } = marked;
        const cells: number[] = [];
        const values: T[] = [];
        for (let i = noted - 1; i >= 0; i -= 1) {
            const index = marked.cells[i];
            cells.push(index);
            values.push(cellsOf[index]);
            cellsOf[index] = marked.values[i];
        }
        this.buf = marked.buf;
        this.head = marked.head;
        this.filled = marked.filled;
        this.marked = { buf, head, filled, cellsOf, noted, cells, values };
    }

    /** Forget the mark. @since 1.22 */
    unmark(): void {
        this.marked = null;
    }

    private write(v: T): void {
        const { marked, buf, head } = this;
        if (marked !== null && marked.cellsOf === buf) {
            marked.cells[marked.noted] = head;
            marked.values[marked.noted] = buf[head];
            marked.noted += 1;
        }
        buf[head] = v;
    }
}

/**
 * Generic ring buffer over an `Array<T>`. Backs object-valued
 * `Series<T>` (e.g. Phase-3 drawing handles). For numeric series use
 * `Float64RingBuffer` — it avoids the array-pointer indirection on
 * every read.
 *
 * Out-of-range `at(n)` returns `undefined`. `replaceHead` on an empty
 * buffer behaves like `append` so the first call after construction
 * does not need a special-case branch in callers.
 *
 * @since 0.1
 * @example
 *     const buf = new RingBuffer<string>(3);
 *     buf.append("a");
 *     buf.append("b");
 *     buf.append("c");
 *     buf.append("d"); // overwrites "a"
 *     buf.at(0); // "d"
 *     buf.at(2); // "b"
 */
export class RingBuffer<T>
    extends RewindableRing<T | undefined, Array<T | undefined>>
    implements RingBufferLike<T>
{
    constructor(capacity: number) {
        super(capacity, new Array<T | undefined>(capacity));
    }

    at(n: number): T | undefined {
        if (n < 0 || n >= this.filled) return undefined;
        return this.buf[(this.head - n + this.capacity) % this.capacity];
    }

    reset(): void {
        this.buf = new Array<T | undefined>(this.capacity);
        this.head = -1;
        this.filled = 0;
    }
}

/**
 * Non-numeric ring buffer over a plain `Array<T>` that, unlike
 * {@link RingBuffer}, returns a fixed `defaultValue` (not `undefined`) on
 * out-of-range reads — the object-payload analogue of {@link Float64RingBuffer}
 * returning `NaN`. This is what lets a non-numeric `state.*Series` view read a
 * deterministic first-bar / out-of-range default (`false` for `boolSeries`,
 * `""` for `stringSeries`) through the same {@link makeSeriesView} `buf.at(n)`
 * path the numeric series uses.
 *
 * The backing array is pre-filled with `defaultValue` so unwritten cells (and
 * the snapshot they serialise to) are deterministic JSON values, never `null`
 * holes. `boolean` / `string` payloads are JSON-clean, so the snapshot stores
 * the raw `values` array verbatim (no `NaN`→`null` mapping the numeric buffer
 * needs).
 *
 * @since 1.5
 * @example
 *     const buf = new ObjectRingBuffer<boolean>(4, false);
 *     buf.append(true);
 *     buf.at(0); // true
 *     buf.at(3); // false (out of range → default)
 */
export class ObjectRingBuffer<T> extends RewindableRing<T, T[]> implements RingBufferLike<T> {
    constructor(
        capacity: number,
        public readonly defaultValue: T,
    ) {
        super(capacity, new Array<T>(capacity).fill(defaultValue));
    }

    at(n: number): T {
        if (n < 0 || n >= this.filled) return this.defaultValue;
        return this.buf[(this.head - n + this.capacity) % this.capacity];
    }

    serialiseSnapshotBuffer(): Readonly<{
        headIndex: number;
        filled: number;
        values: ReadonlyArray<T>;
    }> {
        return Object.freeze({
            headIndex: this.head,
            filled: this.filled,
            values: Object.freeze([...this.buf]),
        });
    }

    restoreFromSnapshotBuffer(
        args: Readonly<{
            headIndex: number;
            filled: number;
            values: ReadonlyArray<T>;
        }>,
    ): void {
        if (
            args.values.length !== this.capacity ||
            !Number.isInteger(args.headIndex) ||
            args.headIndex < -1 ||
            args.headIndex >= this.capacity ||
            !Number.isInteger(args.filled) ||
            args.filled < 0 ||
            args.filled > this.capacity ||
            (args.filled === 0 && args.headIndex !== -1) ||
            (args.filled > 0 && args.headIndex < 0)
        ) {
            throw new Error("invalid ring buffer snapshot");
        }
        this.buf = [...args.values];
        this.head = args.headIndex;
        this.filled = args.filled;
    }

    reset(): void {
        this.buf = new Array<T>(this.capacity).fill(this.defaultValue);
        this.head = -1;
        this.filled = 0;
    }
}

/**
 * Numeric ring buffer backed by a `Float64Array`. Reads are direct
 * memory hits — no boxing, no map lookup. Out-of-range reads return
 * `NaN` (the language-wide warmup sentinel), which
 * is the correct value for unwarmed indicator slots.
 *
 * `at(n)` narrows the shared `RingBufferLike<T>`'s `T | undefined`
 * return to plain `number` in a covariant return position; callers
 * that hold this concrete class see `number`, callers that hold
 * the wider interface see `number | undefined`.
 *
 * @since 0.1
 * @example
 *     const buf = new Float64RingBuffer(4);
 *     buf.append(1.0);
 *     buf.append(2.0);
 *     buf.at(0); // 2
 *     buf.at(5); // NaN
 */
export class Float64RingBuffer
    extends RewindableRing<number, Float64Array>
    implements RingBufferLike<number>
{
    constructor(capacity: number) {
        super(capacity, new Float64Array(capacity));
    }

    at(n: number): number {
        if (n < 0 || n >= this.filled) return Number.NaN;
        return this.buf[(this.head - n + this.capacity) % this.capacity];
    }

    serialiseSnapshotBuffer(): Readonly<{
        headIndex: number;
        filled: number;
        values: ReadonlyArray<number | null>;
    }> {
        const values: Array<number | null> = [];
        for (const value of this.buf) {
            values.push(Number.isNaN(value) ? null : value);
        }
        return Object.freeze({
            headIndex: this.head,
            filled: this.filled,
            values: Object.freeze(values),
        });
    }

    restoreFromSnapshotBuffer(
        args: Readonly<{
            headIndex: number;
            filled: number;
            values: ReadonlyArray<number | null>;
        }>,
    ): void {
        if (
            args.values.length !== this.capacity ||
            !Number.isInteger(args.headIndex) ||
            args.headIndex < -1 ||
            args.headIndex >= this.capacity ||
            !Number.isInteger(args.filled) ||
            args.filled < 0 ||
            args.filled > this.capacity ||
            (args.filled === 0 && args.headIndex !== -1) ||
            (args.filled > 0 && args.headIndex < 0)
        ) {
            throw new Error("invalid ring buffer snapshot");
        }
        const next = new Float64Array(this.capacity);
        for (let i = 0; i < args.values.length; i += 1) {
            const value = args.values[i];
            next[i] = value === null ? Number.NaN : value;
        }
        this.buf = next;
        this.head = args.headIndex;
        this.filled = args.filled;
    }

    reset(): void {
        this.buf = new Float64Array(this.capacity);
        this.head = -1;
        this.filled = 0;
    }

    /**
     * The newest `count` values as a plain array, oldest first (fewer when the
     * ring holds fewer). Two block copies, so walking a deep window this way
     * costs far less than one `at(n)` call per value, above all in QuickJS.
     *
     * @since 1.20
     * @stable
     * @example
     *     const buf = new Float64RingBuffer(2);
     *     buf.append(1);
     *     buf.append(2);
     *     buf.append(3);
     *     buf.latest(2); // Float64Array [2, 3]
     */
    latest(count: number): Float64Array {
        const size = Math.min(count, this.filled);
        const end = this.head + 1;
        const recent = Math.min(size, end);
        const out = new Float64Array(size);
        // The part that wrapped around the end of the backing array is older.
        out.set(this.buf.subarray(this.capacity - (size - recent)), 0);
        out.set(this.buf.subarray(end - recent, end), size - recent);
        return out;
    }

    /**
     * Overwrite this ring's entire state with a copy of `other`'s. A single
     * `Float64Array.prototype.set()` memcpy plus a head/filled copy — `O(capacity)`
     * with a small constant, not an element loop. `state.array`'s two-ring tick
     * discipline (`packages/runtime/src/state/arrayStateSlot.ts`) calls this every
     * tick to roll the tentative ring back to committed (and on close to commit it),
     * so the typed-array `set()` is load-bearing for the hot path. Both rings in a
     * slot share `capacity`, so this never reshapes the backing array.
     *
     * @since 1.3
     * @stable
     * @example
     *     const a = new Float64RingBuffer(4);
     *     const b = new Float64RingBuffer(4);
     *     a.append(1);
     *     b.copyFrom(a);
     *     b.at(0); // 1
     */
    copyFrom(other: Float64RingBuffer): void {
        this.buf.set(other.buf);
        this.head = other.head;
        this.filled = other.filled;
    }
}

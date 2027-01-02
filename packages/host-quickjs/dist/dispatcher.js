var __defProp = Object.defineProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

// ../runtime/dist/ringBuffer.js
var RewindableRing = class {
  constructor(capacity, buf) {
    __publicField(this, "capacity");
    __publicField(this, "buf");
    __publicField(this, "head", -1);
    __publicField(this, "filled", 0);
    __publicField(this, "marked", null);
    this.capacity = capacity;
    this.buf = buf;
  }
  append(v) {
    this.head = (this.head + 1) % this.capacity;
    this.write(v);
    if (this.filled < this.capacity)
      this.filled += 1;
  }
  replaceHead(v) {
    if (this.head === -1) {
      this.append(v);
      return;
    }
    this.write(v);
  }
  get length() {
    return this.filled;
  }
  /** Remember the present state. @since 1.22 */
  mark() {
    const { buf, head, filled } = this;
    this.marked = { buf, head, filled, cellsOf: buf, noted: 0, cells: [], values: [] };
  }
  /** Go back to the marked state and keep the mark. @since 1.22 */
  rewind() {
    const { marked } = this;
    if (marked === null)
      return;
    const { cells, values, cellsOf } = marked;
    for (let i = marked.noted - 1; i >= 0; i -= 1)
      cellsOf[cells[i]] = values[i];
    marked.noted = 0;
    this.buf = marked.buf;
    this.head = marked.head;
    this.filled = marked.filled;
  }
  /** Exchange the present state with the marked one. Twice is a no-op. @since 1.22 */
  swapWithMark() {
    const { marked, buf, head, filled } = this;
    if (marked === null)
      return;
    const { cellsOf, noted } = marked;
    const cells = [];
    const values = [];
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
  unmark() {
    this.marked = null;
  }
  write(v) {
    const { marked, buf, head } = this;
    if (marked !== null && marked.cellsOf === buf) {
      marked.cells[marked.noted] = head;
      marked.values[marked.noted] = buf[head];
      marked.noted += 1;
    }
    buf[head] = v;
  }
};
var RingBuffer = class extends RewindableRing {
  constructor(capacity) {
    super(capacity, new Array(capacity));
  }
  at(n) {
    if (n < 0 || n >= this.filled)
      return void 0;
    return this.buf[(this.head - n + this.capacity) % this.capacity];
  }
  reset() {
    this.buf = new Array(this.capacity);
    this.head = -1;
    this.filled = 0;
  }
};
var ObjectRingBuffer = class extends RewindableRing {
  constructor(capacity, defaultValue) {
    super(capacity, new Array(capacity).fill(defaultValue));
    __publicField(this, "defaultValue");
    this.defaultValue = defaultValue;
  }
  at(n) {
    if (n < 0 || n >= this.filled)
      return this.defaultValue;
    return this.buf[(this.head - n + this.capacity) % this.capacity];
  }
  serialiseSnapshotBuffer() {
    return Object.freeze({
      headIndex: this.head,
      filled: this.filled,
      values: Object.freeze([...this.buf])
    });
  }
  restoreFromSnapshotBuffer(args) {
    if (args.values.length !== this.capacity || !Number.isInteger(args.headIndex) || args.headIndex < -1 || args.headIndex >= this.capacity || !Number.isInteger(args.filled) || args.filled < 0 || args.filled > this.capacity || args.filled === 0 && args.headIndex !== -1 || args.filled > 0 && args.headIndex < 0) {
      throw new Error("invalid ring buffer snapshot");
    }
    this.buf = [...args.values];
    this.head = args.headIndex;
    this.filled = args.filled;
  }
  reset() {
    this.buf = new Array(this.capacity).fill(this.defaultValue);
    this.head = -1;
    this.filled = 0;
  }
};
var Float64RingBuffer = class extends RewindableRing {
  constructor(capacity) {
    super(capacity, new Float64Array(capacity));
  }
  at(n) {
    if (n < 0 || n >= this.filled)
      return Number.NaN;
    return this.buf[(this.head - n + this.capacity) % this.capacity];
  }
  serialiseSnapshotBuffer() {
    const values = [];
    for (const value of this.buf) {
      values.push(Number.isNaN(value) ? null : value);
    }
    return Object.freeze({
      headIndex: this.head,
      filled: this.filled,
      values: Object.freeze(values)
    });
  }
  restoreFromSnapshotBuffer(args) {
    if (args.values.length !== this.capacity || !Number.isInteger(args.headIndex) || args.headIndex < -1 || args.headIndex >= this.capacity || !Number.isInteger(args.filled) || args.filled < 0 || args.filled > this.capacity || args.filled === 0 && args.headIndex !== -1 || args.filled > 0 && args.headIndex < 0) {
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
  reset() {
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
  latest(count) {
    const size = Math.min(count, this.filled);
    const end = this.head + 1;
    const recent = Math.min(size, end);
    const out = new Float64Array(size);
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
  copyFrom(other) {
    this.buf.set(other.buf);
    this.head = other.head;
    this.filled = other.filled;
  }
};

// ../runtime/dist/seriesView.js
function makeSeriesView(buf) {
  return new Proxy({}, {
    get(_target, prop) {
      if (prop === "current")
        return buf.at(0);
      if (prop === "length")
        return buf.length;
      if (prop === "valueOf")
        return () => buf.at(0);
      if (prop === Symbol.toPrimitive)
        return () => buf.at(0);
      if (typeof prop === "string") {
        const n = Number(prop);
        if (Number.isInteger(n) && n >= 0)
          return buf.at(n);
      }
      return void 0;
    },
    has(_target, prop) {
      if (prop === "current" || prop === "length")
        return true;
      if (prop === "valueOf" || prop === Symbol.toPrimitive)
        return true;
      if (typeof prop === "string") {
        const n = Number(prop);
        return Number.isInteger(n) && n >= 0;
      }
      return false;
    }
  });
}
var seriesOffsets = /* @__PURE__ */ new WeakMap();
function makeShiftedSeriesView(buf, offset) {
  const view = makeSeriesView(buf);
  if (offset !== 0)
    seriesOffsets.set(view, offset);
  return view;
}
function seriesOffsetOf(series) {
  return seriesOffsets.get(series) ?? 0;
}

// ../core/dist/types.js
var isCompiledScriptBundle = (v) => Object.prototype.hasOwnProperty.call(v, "primary");

// ../core/dist/interval/intervalToSeconds.js
var MULTIPLIERS = Object.freeze({
  s: 1,
  "": 60,
  m: 60,
  H: 3600,
  h: 3600,
  D: 86400,
  W: 604800,
  M: 2592e3,
  Y: 31536e3
});
function intervalToSeconds(d) {
  if (d.intervalSeconds !== void 0) {
    if (!Number.isFinite(d.intervalSeconds) || d.intervalSeconds <= 0) {
      throw new Error(`intervalToSeconds: intervalSeconds must be a positive finite number; received ${d.intervalSeconds}`);
    }
    return Math.round(d.intervalSeconds);
  }
  const match = /^(\d+)([smHhDWMY]?)$/.exec(d.value);
  if (match === null) {
    throw new Error(`intervalToSeconds: cannot parse interval value ${JSON.stringify(d.value)}`);
  }
  const n = Number.parseInt(match[1], 10);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(`intervalToSeconds: numeric prefix must be a positive integer; received ${JSON.stringify(d.value)}`);
  }
  const suffix = match[2];
  const multiplier = MULTIPLIERS[suffix];
  return n * multiplier;
}

// ../core/dist/ta/support-resistance.js
var frozenBounds = (minimum, maximum) => Object.freeze([minimum, maximum]);
var SUPPORT_RESISTANCE_LIMITS = Object.freeze({
  lookback: frozenBounds(16, 4096),
  pivot: frozenBounds(1, 64),
  atrLength: frozenBounds(1, 256),
  minTouches: frozenBounds(2, 16),
  touchSpacing: frozenBounds(1, 512),
  minSpan: frozenBounds(1, 4095),
  maxZones: frozenBounds(1, 8),
  correctionBars: frozenBounds(1, 512),
  toleranceAtr: frozenBounds(0.01, 10),
  tolerancePercent: frozenBounds(1e-3, 20),
  minWidthAtr: frozenBounds(0.01, 10),
  breakBufferAtr: frozenBounds(0, 10),
  candidates: 128,
  activeZones: 32,
  evidence: 64,
  snapshotNodes: 15e4,
  selectorHistory: 5001,
  snapshotDepth: 12,
  snapshotString: 128,
  snapshotObjectKeys: 24,
  maxBars: 1e9,
  maxPrice: 1e100
});
var SUPPORT_RESISTANCE_DEFAULTS = Object.freeze({
  lookback: 252,
  leftBars: 5,
  rightBars: 5,
  atrLength: 14,
  minTouches: 3,
  touchSpacing: 8,
  minSpan: 40,
  maxZones: 6,
  minWidthAtr: 0.5,
  breakBufferAtr: 0.05,
  correctionBars: 128,
  mode: "atr",
  toleranceAtr: 1
});
var SUPPORT_RESISTANCE_DEFAULT_TOLERANCE_PERCENT = 0.5;
var SUPPORT_RESISTANCE_SELECTOR_FIELDS = Object.freeze([
  "lower",
  "upper",
  "generation",
  "active",
  "terminal"
]);
var SUPPORT_RESISTANCE_SELECTOR_KEYS = Object.freeze([
  "support1",
  "support2",
  "support3",
  "support4",
  "support5",
  "support6",
  "support7",
  "support8",
  "resistance1",
  "resistance2",
  "resistance3",
  "resistance4",
  "resistance5",
  "resistance6",
  "resistance7",
  "resistance8"
]);

// ../core/dist/input/input.js
function definedExternalSeriesMetadata(args) {
  return {
    ...args.title === void 0 ? {} : { title: args.title },
    ...args.group === void 0 ? {} : { group: args.group },
    ...args.inline === void 0 ? {} : { inline: args.inline },
    ...args.tooltip === void 0 ? {} : { tooltip: args.tooltip },
    ...args.display === void 0 ? {} : { display: args.display },
    ...args.confirm === void 0 ? {} : { confirm: args.confirm }
  };
}
var input = Object.freeze({
  /**
   * Build an integer input descriptor.
   *
   * @since 0.4
   * @stable
   * @example
   *     const length = input.int(20, { min: 1, max: 200 });
   *     void length;
   */
  int(defaultValue, opts) {
    return Object.freeze({ kind: "int", defaultValue, ...opts });
  },
  /**
   * Build a floating-point input descriptor.
   *
   * @since 0.4
   * @stable
   * @example
   *     const multiplier = input.float(2.5, { step: 0.5 });
   *     void multiplier;
   */
  float(defaultValue, opts) {
    return Object.freeze({ kind: "float", defaultValue, ...opts });
  },
  /**
   * Build a boolean input descriptor.
   *
   * @since 0.4
   * @stable
   * @example
   *     const enabled = input.bool(true);
   *     void enabled;
   */
  bool(defaultValue, opts) {
    return Object.freeze({ kind: "bool", defaultValue, ...opts });
  },
  /**
   * Build a string input descriptor.
   *
   * @since 0.4
   * @stable
   * @example
   *     const symbol = input.string("AAPL");
   *     void symbol;
   */
  string(defaultValue, opts) {
    return Object.freeze({ kind: "string", defaultValue, ...opts });
  },
  /**
   * Build an enum input descriptor (a fixed-options dropdown). Options are
   * either string labels or numeric values; the default must be one of the
   * options.
   *
   * @since 0.4 — numeric (`number`) options added in 1.6
   * @stable
   * @example
   *     const mode = input.enum("fast", ["fast", "slow"]);
   *     const length = input.enum(21, [8, 21, 30, 50, 100]);
   *     void mode;
   *     void length;
   */
  enum(defaultValue, options, opts) {
    return Object.freeze({
      kind: "enum",
      defaultValue,
      options: Object.freeze(options.slice()),
      ...opts
    });
  },
  /**
   * Build a color input descriptor.
   *
   * @since 0.4
   * @stable
   * @example
   *     const c = input.color("#26a69a");
   *     void c;
   */
  color(defaultValue, opts) {
    return Object.freeze({ kind: "color", defaultValue, ...opts });
  },
  /**
   * Build a source-field input descriptor. `input.source` selects only the
   * built-in OHLC and derived bar fields (`open`, `high`, `low`, `close`,
   * `hl2`, `hlc3`, `ohlc4`, `hlcc4`). Host-supplied numeric series belong
   * in `input.externalSeries`.
   *
   * @since 0.4
   * @stable
   * @example
   *     const source = input.source("close");
   *     void source;
   */
  source(defaultValue, opts) {
    return Object.freeze({ kind: "source", defaultValue, ...opts });
  },
  /**
   * Build a time input descriptor.
   *
   * @since 0.4
   * @stable
   * @example
   *     const anchor = input.time(1_700_000_000_000, { pickFromChart: true });
   *     void anchor;
   */
  time(defaultValue, opts) {
    return Object.freeze({ kind: "time", defaultValue, ...opts });
  },
  /**
   * Build a price input descriptor.
   *
   * @since 0.4
   * @stable
   * @example
   *     const level = input.price(101.25);
   *     void level;
   */
  price(defaultValue, opts) {
    return Object.freeze({ kind: "price", defaultValue, ...opts });
  },
  /**
   * Build a symbol input descriptor.
   *
   * @since 0.4
   * @stable
   * @example
   *     const ticker = input.symbol("AAPL");
   *     void ticker;
   */
  symbol(defaultValue, opts) {
    return Object.freeze({ kind: "symbol", defaultValue, ...opts });
  },
  /**
   * Build a main-interval input descriptor.
   *
   * @since 0.4
   * @stable
   * @example
   *     const interval = input.interval("1D");
   *     void interval;
   */
  interval(defaultValue, opts) {
    return Object.freeze({ kind: "interval", defaultValue, ...opts });
  },
  /**
   * Build a session-window input descriptor (`"HH:MM-HH:MM"`). The value is
   * a free string in v1 (the grammar is parsed at runtime by
   * `session.isOpen`), mirroring `input.string`.
   *
   * @since 1.5
   * @stable
   * @example
   *     const sess = input.session("0930-1600", { title: "Session" });
   *     void sess;
   */
  session(defaultValue, opts) {
    return Object.freeze({ kind: "session", defaultValue, ...opts });
  },
  /**
   * Build a host-supplied external numeric series input descriptor. Use this
   * for another indicator output, another script output, fundamentals, or
   * app data aligned by the host to the primary chart stream. Missing feed
   * values read as `NaN`.
   *
   * @since 0.4
   * @stable
   * @example
   *     const earnings = input.externalSeries({
   *         name: "earnings",
   *         schema: { kind: "external-series-schema" },
   *     });
   *     void earnings;
   */
  externalSeries(args) {
    return Object.freeze({
      kind: "external-series",
      name: args.name,
      schema: args.schema,
      ...definedExternalSeriesMetadata(args)
    });
  }
});

// ../core/dist/state/state.js
var sentinel = (name) => {
  throw new Error(`${name} called outside an active script step`);
};
var state = Object.freeze({
  /**
   * Allocate or read a persistent number slot.
   *
   * @since 0.4
   * @stable
   * @example
   *     const fn: typeof state.float = state.float;
   *     void fn;
   */
  float(_init) {
    return sentinel("state.float");
  },
  /**
   * Allocate or read a persistent integer slot.
   *
   * @since 0.4
   * @stable
   * @example
   *     const fn: typeof state.int = state.int;
   *     void fn;
   */
  int(_init) {
    return sentinel("state.int");
  },
  /**
   * Allocate or read a persistent boolean slot.
   *
   * @since 0.4
   * @stable
   * @example
   *     const fn: typeof state.bool = state.bool;
   *     void fn;
   */
  bool(_init) {
    return sentinel("state.bool");
  },
  /**
   * Allocate or read a persistent string slot.
   *
   * @since 0.4
   * @stable
   * @example
   *     const fn: typeof state.string = state.string;
   *     void fn;
   */
  string(_init) {
    return sentinel("state.string");
  },
  /**
   * Allocate or read a persistent **series** slot — a writable, indexable
   * number history. `s.value = expr` writes the current bar's value;
   * `s[0]` / `s.current` / `+s` read it back, `s[1]` reads one bar ago.
   * The allocation bar's pre-write head is seeded with `init`; unwritten later
   * bars and out-of-range history reads are `NaN`. Unlike `state.float`, the
   * slot retains a bounded window of prior committed values (sized to the
   * script's deepest literal `s[n]` lookback).
   *
   * @since 1.3
   * @stable
   * @example
   *     const fn: typeof state.series = state.series;
   *     void fn;
   */
  series(_init) {
    return sentinel("state.series");
  },
  /**
   * Allocate or read a persistent **color** scalar slot — Pine's
   * `var color c = …`. `c.value = expr` writes the current bar's color;
   * `c.value` reads it back. A {@link Color} is a CSS color string the
   * adapter round-trips verbatim, so the slot stores the string directly.
   * The allocation bar's pre-write head is seeded with `init`; unlike
   * {@link state}.series there is no history window — it is a scalar, not an
   * indexable series.
   *
   * @since 1.5
   * @stable
   * @example
   *     const fn: typeof state.color = state.color;
   *     void fn;
   */
  color(_init) {
    return sentinel("state.color");
  },
  /**
   * Allocate or read a persistent **boolean series** slot — the non-numeric
   * sibling of {@link state}.series for Pine's `var bool` history. `s.value =
   * entered` writes the current bar's value; `s[1]` reads one bar ago,
   * `s.current` the current bar. Out-of-range / first-bar history reads are
   * **`false`** (Pine v6: a `bool` `[]` no longer returns `na`). The
   * allocation bar's pre-write head is seeded with `init`. The slot retains a
   * bounded window sized to the script's deepest literal `s[n]` lookback.
   *
   * @since 1.5
   * @stable
   * @example
   *     const fn: typeof state.boolSeries = state.boolSeries;
   *     void fn;
   */
  boolSeries(_init) {
    return sentinel("state.boolSeries");
  },
  /**
   * Allocate or read a persistent **string series** slot — the non-numeric
   * sibling of {@link state}.series for Pine's `var string` history.
   * `s.value = label` writes the current bar's value; `s[1]` reads one bar
   * ago, `s.current` the current bar. Out-of-range / first-bar history reads
   * are the empty string **`""`**. The allocation bar's pre-write head is
   * seeded with `init`. The slot retains a bounded window sized to the
   * script's deepest literal `s[n]` lookback.
   *
   * @since 1.5
   * @stable
   * @example
   *     const fn: typeof state.stringSeries = state.stringSeries;
   *     void fn;
   */
  stringSeries(_init) {
    return sentinel("state.stringSeries");
  },
  /**
   * Allocate or read a persistent **bounded collection** slot — a
   * fixed-capacity FIFO ring you push values into across bars. `a.push(v)`
   * appends (evicting the oldest once full); `a.get(n)` reads the `n`-th
   * element from the newest; `a.last()` is the newest; `a.size` is the
   * filled count; `a.capacity` is the bound; `a.clear()` empties it.
   * `capacity` must be a compile-time numeric literal (the slot is bounded
   * so it serializes). Unlike {@link state}.series (one value's bar-indexed
   * history), this is a collection of many pushed values. v1 supports
   * `number` element type.
   *
   * @since 1.3
   * @stable
   * @example
   *     const fn: typeof state.array = state.array;
   *     void fn;
   */
  array(_capacity) {
    return sentinel("state.array");
  },
  /**
   * Allocate or read a persistent **bounded keyed collection** slot — a
   * fixed-capacity key→value store that persists across bars. `m.set(k, v)`
   * inserts/updates; `m.get(k)` returns the value or `undefined` for an
   * absent key (distinct from a stored `0`); `m.has(k)` / `m.delete(k)`
   * test/remove a key; `m.size` is the entry count (`≤ capacity`);
   * `m.keyAt(i)` reads the `i`-th key in insertion order (`0` = oldest);
   * `m.clear()` empties it. Inserting a NEW key once full evicts the
   * oldest-inserted key (insertion-order FIFO). `capacity` must be a
   * compile-time numeric literal (the slot is bounded so it serializes).
   * Keys are `string | number`; v1 value type is `number`. Unlike
   * {@link state}.series this is a collection, not a number-coercible value.
   *
   * @since 1.4
   * @stable
   * @example
   *     const fn: typeof state.map = state.map;
   *     void fn;
   */
  map(_capacity) {
    return sentinel("state.map");
  },
  /**
   * Tick-persistent state slots, Pine `varip` semantics. Writes commit
   * immediately, even during a tick.
   *
   * @since 0.4
   * @stable
   * @example
   *     const fn: typeof state.tick.float = state.tick.float;
   *     void fn;
   */
  tick: Object.freeze({
    float(_init) {
      return sentinel("state.tick.float");
    },
    int(_init) {
      return sentinel("state.tick.int");
    },
    bool(_init) {
      return sentinel("state.tick.bool");
    },
    string(_init) {
      return sentinel("state.tick.string");
    }
  })
});

// ../core/dist/state/snapshot.js
function stateStoreKeyId(key) {
  return JSON.stringify({
    scriptHash: key.scriptHash,
    compilerVersion: key.compilerVersion,
    apiVersion: key.apiVersion,
    capabilitiesHash: key.capabilitiesHash,
    symbol: key.symbol,
    mainInterval: key.mainInterval,
    requestedIntervals: key.requestedIntervals.join(",")
  });
}
function stateStoreKeysEqual(a, b) {
  if (a === null || b === null)
    return a === b;
  return stateStoreKeyId(a) === stateStoreKeyId(b);
}

// ../core/dist/state/snapshotError.js
var SnapshotError = class extends Error {
  constructor(message2) {
    super(message2);
    this.name = "SnapshotError";
  }
};

// ../core/dist/time-accessors/sessionAccessors.js
var sentinel2 = (name) => {
  throw new Error(`${name} called outside an active script step`);
};
var session = Object.freeze({
  /**
   * `true` when `t` falls inside the daily session window `spec`. `spec` is
   * an `"HH:MM-HH:MM"` (or `"HHMM-HHMM"`) intraday window, e.g.
   * `"0930-1600"`. The window is interpreted in `tz` (default
   * `syminfo.timezone`, fallback `"UTC"`).
   *
   * Fixed offsets and the bundled exchange zones (e.g. `"America/New_York"`)
   * resolve with daylight saving; any other name counts as UTC plus a
   * one-time diagnostic.
   *
   * @since 1.5
   * @stable
   * @example
   *     const fn: typeof session.isOpen = session.isOpen;
   *     void fn;
   */
  isOpen(_t, _spec, _tz) {
    return sentinel2("session.isOpen");
  }
});

// ../core/dist/time-accessors/timeAccessors.js
var sentinel3 = (name) => {
  throw new Error(`${name} called outside an active script step`);
};
var time = Object.freeze({
  /**
   * Calendar year of `t` (e.g. `2024`).
   *
   * @since 1.5
   * @stable
   * @example
   *     const fn: typeof time.year = time.year;
   *     void fn;
   */
  year(_t, _tz) {
    return sentinel3("time.year");
  },
  /**
   * Calendar month of `t`, `1..12`.
   *
   * @since 1.5
   * @stable
   * @example
   *     const fn: typeof time.month = time.month;
   *     void fn;
   */
  month(_t, _tz) {
    return sentinel3("time.month");
  },
  /**
   * Day of the month of `t`, `1..31`.
   *
   * @since 1.5
   * @stable
   * @example
   *     const fn: typeof time.dayofmonth = time.dayofmonth;
   *     void fn;
   */
  dayofmonth(_t, _tz) {
    return sentinel3("time.dayofmonth");
  },
  /**
   * Day of the week of `t`, following Pine's convention `1=Sunday .. 7=Saturday`
   * (note: NOT the ISO `1=Monday` convention).
   *
   * @since 1.5
   * @stable
   * @example
   *     const fn: typeof time.dayofweek = time.dayofweek;
   *     void fn;
   */
  dayofweek(_t, _tz) {
    return sentinel3("time.dayofweek");
  },
  /**
   * Hour-of-day of `t`, `0..23`.
   *
   * @since 1.5
   * @stable
   * @example
   *     const fn: typeof time.hour = time.hour;
   *     void fn;
   */
  hour(_t, _tz) {
    return sentinel3("time.hour");
  },
  /**
   * Minute-of-hour of `t`, `0..59`.
   *
   * @since 1.5
   * @stable
   * @example
   *     const fn: typeof time.minute = time.minute;
   *     void fn;
   */
  minute(_t, _tz) {
    return sentinel3("time.minute");
  },
  /**
   * Second-of-minute of `t`, `0..59`.
   *
   * @since 1.5
   * @stable
   * @example
   *     const fn: typeof time.second = time.second;
   *     void fn;
   */
  second(_t, _tz) {
    return sentinel3("time.second");
  },
  /**
   * Build a `Time` (UTC ms epoch) from calendar fields. `month` is `1..12`
   * and `day` is `1..31`; `hour`/`minute`/`second` default to `0`. The
   * fields are interpreted in `tz` (default `syminfo.timezone`, fallback
   * `"UTC"`). A local time skipped by a clock change moves forward by the
   * skipped amount; a repeated one resolves to its first occurrence.
   *
   * @since 1.5
   * @stable
   * @example
   *     const fn: typeof time.timestamp = time.timestamp;
   *     void fn;
   */
  timestamp(_year, _month, _day, _hour, _minute, _second, _tz) {
    return sentinel3("time.timestamp");
  },
  /**
   * Host-injected wall-clock time as a UTC ms epoch. The runtime reads the
   * active mount's `now` provider at call time; unlike the calendar accessors
   * this is intentionally not a deterministic function of bar data.
   *
   * @since 1.7
   * @stable
   * @example
   *     const fn: typeof time.now = time.now;
   *     void fn;
   */
  now() {
    return sentinel3("time.now");
  },
  /**
   * Close timestamp of the bar that starts at `t` — Pine's no-arg
   * `time_close()`. When `t` identifies the CURRENT bar and the host supplied
   * that bar's real close instant (`Bar.closeTime`), this returns that
   * instant, so a `1D` NASDAQ bar reports its 16:00 America/New_York close
   * and an early-close day reports 13:00. Otherwise it falls back to
   * `t + interval`, where the interval is the active bar's
   * `timeframe.inSeconds` the runtime reads internally (mirroring Pine's
   * "current bar's interval" without an explicit interval argument). A
   * historical `t`, an absent close fact and a malformed one all take that
   * fallback. `tz` is accepted for surface symmetry with the other `time.*`
   * accessors.
   *
   * @since 1.5
   * @stable
   * @example
   *     const fn: typeof time.timeClose = time.timeClose;
   *     void fn;
   */
  timeClose(_t, _tz) {
    return sentinel3("time.timeClose");
  }
});

// ../core/dist/time/sessionCalendar.js
var MAX_MINUTE_OF_DAY = 1440;
function createSessionCalendar(days) {
  const byDayKey = /* @__PURE__ */ new Map();
  for (const day of days) {
    if (day.kind === "halfDay") {
      const close2 = day.closeMinutes;
      if (!Number.isInteger(close2) || close2 < 0 || close2 > MAX_MINUTE_OF_DAY) {
        throw new Error(`session calendar: half-day ${day.dayKey} needs an integer closeMinutes in [0, ${MAX_MINUTE_OF_DAY}], got ${String(close2)}`);
      }
    }
    byDayKey.set(day.dayKey, day);
  }
  return Object.freeze({
    lookup(dayKey) {
      return byDayKey.get(dayKey) ?? null;
    }
  });
}

// ../core/dist/views/barstate.js
var barstate = Object.freeze({
  isfirst: false,
  islast: false,
  isnew: false,
  ishistory: false,
  isrealtime: false,
  isconfirmed: false
});

// ../core/dist/views/syminfo.js
var syminfo = Object.freeze({
  ticker: "",
  type: "custom",
  mintick: Number.NaN,
  currency: "",
  basecurrency: "",
  exchange: "",
  timezone: "",
  session: "",
  meta: Object.freeze({})
});

// ../core/dist/views/timeframe.js
var timeframe = Object.freeze({
  period: "",
  isintraday: false,
  isdaily: false,
  isweekly: false,
  ismonthly: false,
  inSeconds: Number.NaN
});

// ../core/dist/request/request.js
var sentinel4 = (name) => {
  throw new Error(`${name} called outside an active script step`);
};
function security(_opts, _expr) {
  return sentinel4("request.security");
}
function lowerTf(_opts) {
  return sentinel4("request.lowerTf");
}
var request = Object.freeze({ security, lowerTf });

// ../core/dist/request/feedKey.js
function feedKey(symbol, interval) {
  return symbol === void 0 || symbol === "" ? interval : `${symbol}@${interval}`;
}

// ../core/dist/runtime/runtime.js
function _logInfo(_message, _meta) {
  throw new Error("runtime.log.info called outside compiled runtime");
}
function _logWarn(_message, _meta) {
  throw new Error("runtime.log.warn called outside compiled runtime");
}
function _logError(_message, _meta) {
  throw new Error("runtime.log.error called outside compiled runtime");
}
function _error(_message) {
  throw new Error("runtime.error called outside compiled runtime");
}
var runtime = Object.freeze({
  log: Object.freeze({
    info: _logInfo,
    warn: _logWarn,
    error: _logError
  }),
  error: _error
});

// ../core/dist/color/parseColor.js
var COLOR_PALETTE = Object.freeze({
  aqua: "#00ffff",
  black: "#000000",
  blue: "#0000ff",
  fuchsia: "#ff00ff",
  gray: "#808080",
  green: "#008000",
  lime: "#00ff00",
  maroon: "#800000",
  navy: "#000080",
  olive: "#808000",
  orange: "#ffa500",
  purple: "#800080",
  red: "#ff0000",
  silver: "#c0c0c0",
  teal: "#008080",
  white: "#ffffff",
  yellow: "#ffff00"
});
var HEX_SHORT = /^#([0-9a-f]{3})$/i;
var HEX_LONG = /^#([0-9a-f]{6})$/i;
var RGB = /^rgba?\(\s*([^,\s]+)\s*,\s*([^,\s]+)\s*,\s*([^,\s]+)(?:\s*,\s*([^,\s]+))?\s*\)$/i;
var HSL = /^hsla?\(\s*([^,\s]+)\s*,\s*([^,\s%]+)%\s*,\s*([^,\s%]+)%(?:\s*,\s*([^,\s]+))?\s*\)$/i;
function isPaletteName(value) {
  return Object.prototype.hasOwnProperty.call(COLOR_PALETTE, value);
}
function clampByte(value) {
  return Math.min(255, Math.max(0, Math.floor(value)));
}
function clampRoundedByte(value) {
  return Math.min(255, Math.max(0, Math.round(value)));
}
function clampUnit(value) {
  return Math.min(1, Math.max(0, value));
}
function parseNumber(value) {
  const parsed = Number(value);
  if (Number.isNaN(parsed))
    return null;
  return parsed;
}
function hslToRgb(h, s, l) {
  const hue = Math.min(359.999, Math.max(0, h)) / 360;
  const sat = Math.min(100, Math.max(0, s)) / 100;
  const light = Math.min(100, Math.max(0, l)) / 100;
  if (sat === 0) {
    const gray = clampRoundedByte(light * 255);
    return { r: gray, g: gray, b: gray };
  }
  const q = light < 0.5 ? light * (1 + sat) : light + sat - light * sat;
  const p = 2 * light - q;
  const channel = (t) => {
    let adjusted = t;
    if (adjusted < 0)
      adjusted += 1;
    if (adjusted > 1)
      adjusted -= 1;
    if (adjusted < 1 / 6)
      return p + (q - p) * 6 * adjusted;
    if (adjusted < 1 / 2)
      return q;
    if (adjusted < 2 / 3)
      return p + (q - p) * (2 / 3 - adjusted) * 6;
    return p;
  };
  return {
    r: clampRoundedByte(channel(hue + 1 / 3) * 255),
    g: clampRoundedByte(channel(hue) * 255),
    b: clampRoundedByte(channel(hue - 1 / 3) * 255)
  };
}
function parseColor(c) {
  const value = c.trim().toLowerCase();
  if (isPaletteName(value))
    return parseColor(COLOR_PALETTE[value]);
  const shortHex = HEX_SHORT.exec(value);
  if (shortHex) {
    const hex = shortHex[1];
    return {
      r: Number.parseInt(`${hex[0]}${hex[0]}`, 16),
      g: Number.parseInt(`${hex[1]}${hex[1]}`, 16),
      b: Number.parseInt(`${hex[2]}${hex[2]}`, 16),
      a: 1
    };
  }
  const longHex = HEX_LONG.exec(value);
  if (longHex) {
    const hex = longHex[1];
    return {
      r: Number.parseInt(hex.slice(0, 2), 16),
      g: Number.parseInt(hex.slice(2, 4), 16),
      b: Number.parseInt(hex.slice(4, 6), 16),
      a: 1
    };
  }
  const rgbMatch = RGB.exec(value);
  if (rgbMatch) {
    const r = parseNumber(rgbMatch[1]);
    const g = parseNumber(rgbMatch[2]);
    const b = parseNumber(rgbMatch[3]);
    const a = rgbMatch[4] === void 0 ? 1 : parseNumber(rgbMatch[4]);
    if (r === null || g === null || b === null || a === null)
      return null;
    return { r: clampByte(r), g: clampByte(g), b: clampByte(b), a: clampUnit(a) };
  }
  const hslMatch = HSL.exec(value);
  if (hslMatch) {
    const h = parseNumber(hslMatch[1]);
    const s = parseNumber(hslMatch[2]);
    const l = parseNumber(hslMatch[3]);
    const a = hslMatch[4] === void 0 ? 1 : parseNumber(hslMatch[4]);
    if (h === null || s === null || l === null || a === null)
      return null;
    return { ...hslToRgb(h, s, l), a: clampUnit(a) };
  }
  return null;
}

// ../core/dist/color/colorHelpers.js
var TRANSPARENT_BLACK = "rgba(0, 0, 0, 0)";
function clampUnit2(value) {
  if (Number.isNaN(value))
    return 0;
  return Math.min(1, Math.max(0, value));
}
function clampByte2(value) {
  if (Number.isNaN(value))
    return 0;
  return Math.min(255, Math.max(0, Math.floor(value)));
}
function clampHue(value) {
  if (Number.isNaN(value))
    return 0;
  return Math.min(359.999, Math.max(0, value));
}
function clampPercent(value) {
  if (Number.isNaN(value))
    return 0;
  return Math.min(100, Math.max(0, value));
}
function formatNumber(value) {
  const rounded = Math.round(value * 1e3) / 1e3;
  return String(rounded);
}
function emitRgb(r, g, b, alpha) {
  if (alpha >= 1)
    return `rgb(${r}, ${g}, ${b})`;
  return `rgba(${r}, ${g}, ${b}, ${formatNumber(alpha)})`;
}
function emitRgba(r, g, b, alpha) {
  return `rgba(${r}, ${g}, ${b}, ${formatNumber(alpha)})`;
}
function fromGradient(t, stops) {
  const first = stops[0];
  if (first === void 0)
    return TRANSPARENT_BLACK;
  if (stops.length === 1 || Number.isNaN(t))
    return first.color;
  const position2 = clampUnit2(t);
  if (position2 <= first.at)
    return first.color;
  const last = stops[stops.length - 1];
  if (position2 >= last.at)
    return last.color;
  let previous = first;
  let next = last;
  for (let i = 1; i < stops.length; i += 1) {
    const candidate = stops[i];
    if (position2 <= candidate.at) {
      next = candidate;
      break;
    }
    previous = candidate;
  }
  const left = parseColor(previous.color);
  const right = parseColor(next.color);
  if (left === null || right === null)
    return previous.color;
  const ratio = (position2 - previous.at) / (next.at - previous.at);
  const alpha = left.a + (right.a - left.a) * ratio;
  return emitRgb(clampByte2(left.r + (right.r - left.r) * ratio), clampByte2(left.g + (right.g - left.g) * ratio), clampByte2(left.b + (right.b - left.b) * ratio), clampUnit2(alpha));
}
function withAlpha(c, alpha) {
  if (Number.isNaN(alpha))
    return c;
  const parsed = parseColor(c);
  if (parsed === null)
    return c;
  return emitRgba(parsed.r, parsed.g, parsed.b, clampUnit2(alpha));
}
function rgb(r, g, b, alpha) {
  const red = clampByte2(r);
  const green = clampByte2(g);
  const blue = clampByte2(b);
  if (alpha === void 0)
    return `rgb(${red}, ${green}, ${blue})`;
  return emitRgba(red, green, blue, clampUnit2(alpha));
}
function hsl(h, s, l, alpha) {
  const hue = formatNumber(clampHue(h));
  const sat = formatNumber(clampPercent(s));
  const light = formatNumber(clampPercent(l));
  if (alpha === void 0)
    return `hsl(${hue}, ${sat}%, ${light}%)`;
  return `hsla(${hue}, ${sat}%, ${light}%, ${formatNumber(clampUnit2(alpha))})`;
}

// ../core/dist/color/index.js
var color = Object.freeze({
  ...COLOR_PALETTE,
  fromGradient,
  withAlpha,
  rgb,
  hsl
});

// ../core/dist/math/mathHelpers.js
var roundTo = (value, step2) => step2 > 0 && Number.isFinite(step2) ? Math.round(value / step2) * step2 : value;
var roundToMintick = (value, mintick) => roundTo(value, mintick);
var na = (value) => !Number.isFinite(value);
var nz = (value, replacement = 0) => Number.isFinite(value) ? value : replacement;
var fixnan = (value, lastGood) => Number.isFinite(value) ? value : lastGood;
var sign = (value) => Number.isNaN(value) ? Number.NaN : Math.sign(value);
var clamp = (value, lo, hi) => value < lo ? lo : value > hi ? hi : value;
var avg = (...values) => {
  let total = 0;
  let count = 0;
  for (const value of values) {
    const n = Number(value);
    if (Number.isFinite(n)) {
      total += n;
      count++;
    }
  }
  return count === 0 ? Number.NaN : total / count;
};
var sum = (...values) => {
  let total = 0;
  let count = 0;
  for (const value of values) {
    const n = Number(value);
    if (Number.isFinite(n)) {
      total += n;
      count++;
    }
  }
  return count === 0 ? Number.NaN : total;
};

// ../core/dist/math/index.js
var math = Object.freeze({
  roundToMintick,
  roundTo,
  na,
  nz,
  fixnan,
  sign,
  clamp,
  avg,
  sum
});

// ../core/dist/str/strHelpers.js
var parseMask = (mask) => {
  const dot = mask.indexOf(".");
  if (dot < 0) {
    return null;
  }
  const fraction = mask.slice(dot + 1);
  const padded = fraction.includes("0");
  return { digits: fraction.length, padded };
};
var formatNumber2 = (value, mask) => {
  if (Number.isNaN(value)) {
    return "NaN";
  }
  if (value === Number.POSITIVE_INFINITY) {
    return "\u221E";
  }
  if (value === Number.NEGATIVE_INFINITY) {
    return "-\u221E";
  }
  const normalized = value === 0 ? 0 : value;
  const parsed = mask === void 0 ? null : parseMask(mask);
  if (parsed === null) {
    return String(normalized);
  }
  const fixed = normalized.toFixed(parsed.digits);
  if (parsed.padded || parsed.digits === 0) {
    return fixed;
  }
  return fixed.replace(/\.?0+$/, "");
};
var applyFormat = (template, args) => {
  return template.replace(/\{\{|\}\}|\{(\d+)(?:,number,([^}]*))?\}/g, (match, indexText, mask) => {
    if (match === "{{") {
      return "{";
    }
    if (match === "}}") {
      return "}";
    }
    const index = Number(indexText);
    const arg = args[index];
    if (arg === void 0) {
      return match;
    }
    if (mask !== void 0) {
      return formatNumber2(Number(arg), mask);
    }
    return String(arg);
  });
};

// ../core/dist/str/index.js
var str = Object.freeze({
  tostring: (value, format) => typeof value === "number" ? formatNumber2(value, format) : String(value),
  format: (template, ...args) => applyFormat(template, args),
  length: (s) => s.length,
  contains: (s, sub) => s.includes(sub),
  startsWith: (s, sub) => s.startsWith(sub),
  endsWith: (s, sub) => s.endsWith(sub),
  replace: (s, target, repl) => s.replace(target, repl),
  replaceAll: (s, target, repl) => s.split(target).join(repl),
  split: (s, sep) => s.split(sep),
  substring: (s, start, end) => s.substring(start, end),
  upper: (s) => s.toUpperCase(),
  lower: (s) => s.toLowerCase(),
  trim: (s) => s.trim(),
  repeat: (s, count) => s.repeat(Math.max(0, Math.trunc(count)))
});

// ../core/dist/array/index.js
var array = Object.freeze({
  sum: (a) => a.sum(),
  avg: (a) => a.avg(),
  min: (a) => a.min(),
  max: (a) => a.max(),
  range: (a) => a.range(),
  variance: (a, biased) => a.variance(biased),
  stdev: (a, biased) => a.stdev(biased),
  median: (a) => a.median(),
  percentile: (a, p) => a.percentile(p),
  indexOf: (a, v) => a.indexOf(v),
  includes: (a, v) => a.includes(v),
  sort: (a, order2) => a.sort(order2)
});

// ../core/dist/statefulPrimitives.js
var STATEFUL_PRIMITIVE_ENTRIES = [
  { name: "ta.sma", slot: true },
  { name: "ta.ema", slot: true },
  { name: "ta.stdev", slot: true },
  { name: "ta.bb", slot: true },
  { name: "ta.rsi", slot: true },
  { name: "ta.macd", slot: true },
  { name: "ta.atr", slot: true },
  { name: "ta.crossover", slot: true },
  { name: "ta.crossunder", slot: true },
  { name: "ta.cross", slot: true },
  { name: "ta.cum", slot: true },
  { name: "ta.highest", slot: true },
  { name: "ta.lowest", slot: true },
  { name: "ta.highestbars", slot: true },
  { name: "ta.lowestbars", slot: true },
  { name: "ta.change", slot: true },
  { name: "ta.rising", slot: true },
  { name: "ta.falling", slot: true },
  { name: "ta.valuewhen", slot: true },
  { name: "ta.barssince", slot: true },
  { name: "ta.wma", slot: true },
  { name: "ta.vwma", slot: true },
  { name: "ta.hma", slot: true },
  { name: "ta.smma", slot: true },
  { name: "ta.dema", slot: true },
  { name: "ta.tema", slot: true },
  { name: "ta.kama", slot: true },
  { name: "ta.alma", slot: true },
  { name: "ta.lsma", slot: true },
  { name: "ta.mcginley", slot: true },
  { name: "ta.maRibbon", slot: true },
  { name: "ta.cci", slot: true },
  { name: "ta.stoch", slot: true },
  { name: "ta.williamsR", slot: true },
  { name: "ta.stochRsi", slot: true },
  { name: "ta.ultimateOsc", slot: true },
  { name: "ta.coppock", slot: true },
  { name: "ta.ppo", slot: true },
  { name: "ta.dpo", slot: true },
  { name: "ta.connorsRsi", slot: true },
  { name: "ta.kst", slot: true },
  { name: "ta.fisher", slot: true },
  { name: "ta.klinger", slot: true },
  { name: "ta.rvgi", slot: true },
  { name: "ta.ao", slot: true },
  { name: "ta.cmo", slot: true },
  { name: "ta.momentum", slot: true },
  { name: "ta.roc", slot: true },
  { name: "ta.pmo", slot: true },
  { name: "ta.smi", slot: true },
  { name: "ta.tsi", slot: true },
  { name: "ta.aroon", slot: true },
  { name: "ta.aroonOsc", slot: true },
  { name: "ta.adx", slot: true },
  { name: "ta.dmi", slot: true },
  { name: "ta.trix", slot: true },
  { name: "ta.vortex", slot: true },
  { name: "ta.trendStrengthIndex", slot: true },
  { name: "ta.ichimoku", slot: true },
  { name: "ta.vol", slot: true },
  { name: "ta.vwap", slot: true },
  { name: "ta.anchoredVwap", slot: true },
  { name: "ta.obv", slot: true },
  { name: "ta.adl", slot: true },
  { name: "ta.bop", slot: true },
  { name: "ta.cmf", slot: true },
  { name: "ta.chaikinOsc", slot: true },
  { name: "ta.mfi", slot: true },
  { name: "ta.netVolume", slot: true },
  { name: "ta.pvo", slot: true },
  { name: "ta.pvt", slot: true },
  { name: "ta.eom", slot: true },
  { name: "ta.nvi", slot: true },
  { name: "ta.pvi", slot: true },
  { name: "ta.visibleRangeVolumeProfile", slot: true },
  { name: "ta.anchoredVolumeProfile", slot: true },
  { name: "ta.sessionVolumeProfile", slot: true },
  { name: "ta.fixedRangeVolumeProfile", slot: true },
  { name: "ta.median", slot: true },
  { name: "ta.adr", slot: true },
  { name: "ta.ulcerIndex", slot: true },
  { name: "ta.bbPercentB", slot: true },
  { name: "ta.bbw", slot: true },
  { name: "ta.donchian", slot: true },
  { name: "ta.keltner", slot: true },
  { name: "ta.envelope", slot: true },
  { name: "ta.chop", slot: true },
  { name: "ta.historicalVolatility", slot: true },
  { name: "ta.rvi", slot: true },
  { name: "ta.massIndex", slot: true },
  { name: "ta.psar", slot: true },
  { name: "ta.supertrend", slot: true },
  { name: "ta.chandelier", slot: true },
  { name: "ta.chandeKrollStop", slot: true },
  { name: "ta.williamsFractal", slot: true },
  { name: "ta.zigZag", slot: true },
  { name: "ta.supportResistanceZones", slot: true },
  { name: "ta.pivotsHighLow", slot: true },
  { name: "ta.pivotsStandard", slot: true },
  { name: "ta.volatilityStop", slot: true },
  { name: "ta.nz", slot: false },
  { name: "plot", slot: true },
  { name: "hline", slot: true },
  // Pine-ergonomic aliases lowering to the `bg-color` / `bar-color` plot
  // styles. Slot-injected like `plot`/`hline` so each callsite gets a
  // stable slot id and is listed in `manifest.plots` with its kind.
  { name: "bgcolor", slot: true },
  { name: "barcolor", slot: true },
  // Derived candle / OHLC-bar series (Pine `plotcandle` / `plotbar`),
  // lowering to the value-carrying `candle` / `ohlc-bar` plot styles.
  // Slot-injected like `plot`/`hline` so each callsite owns a per-bar
  // accumulator on the adapter side and a stable slot id.
  { name: "plotcandle", slot: true },
  { name: "plotbar", slot: true },
  { name: "alert", slot: true },
  // order.* market intents. Slot-injected so each callsite owns a stable id
  // for its emissions, its once-per-slot capability diagnostic, and its
  // synthetic auto-marker slots. `order.position` is a pure read of the
  // nominal position — it allocates nothing, so it is `slot: false` (and
  // therefore legal inside a bounded loop) while still riding the in-loop
  // diagnostic set.
  { name: "order.buy", slot: true },
  { name: "order.sell", slot: true },
  { name: "order.close", slot: true },
  { name: "order.position", slot: false },
  // Phase 3 — draw.* namespace. One entry per kind in DRAWING_KINDS
  // order. Names are camelCase (`draw.<kindCamelCase>`); the wire
  // format keeps the kebab-case `DrawingKind`.
  { name: "draw.line", slot: true },
  { name: "draw.horizontalLine", slot: true },
  { name: "draw.horizontalRay", slot: true },
  { name: "draw.verticalLine", slot: true },
  { name: "draw.crossLine", slot: true },
  { name: "draw.trendAngle", slot: true },
  { name: "draw.rectangle", slot: true },
  { name: "draw.rotatedRectangle", slot: true },
  { name: "draw.triangle", slot: true },
  { name: "draw.polyline", slot: true },
  { name: "draw.circle", slot: true },
  { name: "draw.ellipse", slot: true },
  { name: "draw.path", slot: true },
  { name: "draw.fillBetween", slot: true },
  { name: "draw.marker", slot: true },
  { name: "draw.arc", slot: true },
  { name: "draw.curve", slot: true },
  { name: "draw.doubleCurve", slot: true },
  { name: "draw.pen", slot: true },
  { name: "draw.highlighter", slot: true },
  { name: "draw.brush", slot: true },
  { name: "draw.text", slot: true },
  { name: "draw.arrow", slot: true },
  { name: "draw.arrowMarker", slot: true },
  { name: "draw.arrowMarkUp", slot: true },
  { name: "draw.arrowMarkDown", slot: true },
  { name: "draw.trendChannel", slot: true },
  { name: "draw.flatTopBottom", slot: true },
  { name: "draw.disjointChannel", slot: true },
  { name: "draw.regressionTrend", slot: true },
  { name: "draw.fibRetracement", slot: true },
  { name: "draw.fibTrendExtension", slot: true },
  { name: "draw.fibChannel", slot: true },
  { name: "draw.fibTimeZone", slot: true },
  { name: "draw.fibWedge", slot: true },
  { name: "draw.fibSpeedFan", slot: true },
  { name: "draw.fibSpeedArcs", slot: true },
  { name: "draw.fibSpiral", slot: true },
  { name: "draw.fibCircles", slot: true },
  { name: "draw.fibTrendTime", slot: true },
  { name: "draw.gannBox", slot: true },
  { name: "draw.gannSquareFixed", slot: true },
  { name: "draw.gannSquare", slot: true },
  { name: "draw.gannFan", slot: true },
  { name: "draw.pitchfork", slot: true },
  { name: "draw.pitchfan", slot: true },
  { name: "draw.xabcdPattern", slot: true },
  { name: "draw.cypherPattern", slot: true },
  { name: "draw.headAndShoulders", slot: true },
  { name: "draw.abcdPattern", slot: true },
  { name: "draw.trianglePattern", slot: true },
  { name: "draw.threeDrivesPattern", slot: true },
  { name: "draw.elliottImpulseWave", slot: true },
  { name: "draw.elliottCorrectionWave", slot: true },
  { name: "draw.elliottTriangleWave", slot: true },
  { name: "draw.elliottDoubleCombo", slot: true },
  { name: "draw.elliottTripleCombo", slot: true },
  { name: "draw.cyclicLines", slot: true },
  { name: "draw.timeCycles", slot: true },
  { name: "draw.sineLine", slot: true },
  { name: "draw.group", slot: true },
  { name: "draw.frame", slot: true },
  { name: "draw.table", slot: true },
  { name: "state.float", slot: true },
  { name: "state.int", slot: true },
  { name: "state.bool", slot: true },
  { name: "state.string", slot: true },
  { name: "state.series", slot: true },
  { name: "state.color", slot: true },
  { name: "state.boolSeries", slot: true },
  { name: "state.stringSeries", slot: true },
  { name: "state.tick.float", slot: true },
  { name: "state.tick.int", slot: true },
  { name: "state.tick.bool", slot: true },
  { name: "state.tick.string", slot: true },
  { name: "state.array", slot: true },
  { name: "state.map", slot: true },
  // Both the data form `request.security({ interval })` and the expression
  // form `request.security({ interval }, (bar) => …)` route through this one
  // entry: `slot: true` injects the slot id as the first argument regardless
  // of the optional second (callback) argument.
  { name: "request.security", slot: true },
  { name: "request.lowerTf", slot: true },
  // Calendar / session accessors — stateless (slot: false). Like `ta.nz`,
  // they ride the registry for the `stateful-call-inside-loop` diagnostic
  // (Pine-parity) but take NO injected slot id: the runtime function
  // receives the author's arguments directly.
  { name: "time.year", slot: false },
  { name: "time.month", slot: false },
  { name: "time.dayofmonth", slot: false },
  { name: "time.dayofweek", slot: false },
  { name: "time.hour", slot: false },
  { name: "time.minute", slot: false },
  { name: "time.second", slot: false },
  { name: "time.timestamp", slot: false },
  { name: "time.now", slot: false },
  { name: "time.timeClose", slot: false },
  { name: "session.isOpen", slot: false },
  { name: "defineAlertCondition.signal", slot: false },
  { name: "runtime.log", slot: false },
  { name: "runtime.error", slot: false }
];
var STATEFUL_PRIMITIVES = Object.freeze(new Set(STATEFUL_PRIMITIVE_ENTRIES));
var STATEFUL_PRIMITIVES_BY_NAME = new Map(STATEFUL_PRIMITIVE_ENTRIES.map((entry) => [entry.name, entry]));

// ../core/dist/draw/drawingKind.js
var DRAWING_KINDS = Object.freeze([
  "line",
  "horizontal-line",
  "horizontal-ray",
  "vertical-line",
  "cross-line",
  "trend-angle",
  "rectangle",
  "rotated-rectangle",
  "triangle",
  "polyline",
  "circle",
  "ellipse",
  "path",
  "fill-between",
  "marker",
  "arc",
  "curve",
  "double-curve",
  "pen",
  "highlighter",
  "brush",
  "text",
  "arrow",
  "arrow-marker",
  "arrow-mark-up",
  "arrow-mark-down",
  "trend-channel",
  "flat-top-bottom",
  "disjoint-channel",
  "regression-trend",
  "fib-retracement",
  "fib-trend-extension",
  "fib-channel",
  "fib-time-zone",
  "fib-wedge",
  "fib-speed-fan",
  "fib-speed-arcs",
  "fib-spiral",
  "fib-circles",
  "fib-trend-time",
  "gann-box",
  "gann-square-fixed",
  "gann-square",
  "gann-fan",
  "pitchfork",
  "pitchfan",
  "xabcd-pattern",
  "cypher-pattern",
  "head-and-shoulders",
  "abcd-pattern",
  "triangle-pattern",
  "three-drives-pattern",
  "elliott-impulse-wave",
  "elliott-correction-wave",
  "elliott-triangle-wave",
  "elliott-double-combo",
  "elliott-triple-combo",
  "cyclic-lines",
  "time-cycles",
  "sine-line",
  "group",
  "frame",
  "table"
]);
var KIND_CAMELCASE = /* @__PURE__ */ new Map([
  ["line", "line"],
  ["horizontal-line", "horizontalLine"],
  ["horizontal-ray", "horizontalRay"],
  ["vertical-line", "verticalLine"],
  ["cross-line", "crossLine"],
  ["trend-angle", "trendAngle"],
  ["rectangle", "rectangle"],
  ["rotated-rectangle", "rotatedRectangle"],
  ["triangle", "triangle"],
  ["polyline", "polyline"],
  ["circle", "circle"],
  ["ellipse", "ellipse"],
  ["path", "path"],
  ["fill-between", "fillBetween"],
  ["marker", "marker"],
  ["arc", "arc"],
  ["curve", "curve"],
  ["double-curve", "doubleCurve"],
  ["pen", "pen"],
  ["highlighter", "highlighter"],
  ["brush", "brush"],
  ["text", "text"],
  ["arrow", "arrow"],
  ["arrow-marker", "arrowMarker"],
  ["arrow-mark-up", "arrowMarkUp"],
  ["arrow-mark-down", "arrowMarkDown"],
  ["trend-channel", "trendChannel"],
  ["flat-top-bottom", "flatTopBottom"],
  ["disjoint-channel", "disjointChannel"],
  ["regression-trend", "regressionTrend"],
  ["fib-retracement", "fibRetracement"],
  ["fib-trend-extension", "fibTrendExtension"],
  ["fib-channel", "fibChannel"],
  ["fib-time-zone", "fibTimeZone"],
  ["fib-wedge", "fibWedge"],
  ["fib-speed-fan", "fibSpeedFan"],
  ["fib-speed-arcs", "fibSpeedArcs"],
  ["fib-spiral", "fibSpiral"],
  ["fib-circles", "fibCircles"],
  ["fib-trend-time", "fibTrendTime"],
  ["gann-box", "gannBox"],
  ["gann-square-fixed", "gannSquareFixed"],
  ["gann-square", "gannSquare"],
  ["gann-fan", "gannFan"],
  ["pitchfork", "pitchfork"],
  ["pitchfan", "pitchfan"],
  ["xabcd-pattern", "xabcdPattern"],
  ["cypher-pattern", "cypherPattern"],
  ["head-and-shoulders", "headAndShoulders"],
  ["abcd-pattern", "abcdPattern"],
  ["triangle-pattern", "trianglePattern"],
  ["three-drives-pattern", "threeDrivesPattern"],
  ["elliott-impulse-wave", "elliottImpulseWave"],
  ["elliott-correction-wave", "elliottCorrectionWave"],
  ["elliott-triangle-wave", "elliottTriangleWave"],
  ["elliott-double-combo", "elliottDoubleCombo"],
  ["elliott-triple-combo", "elliottTripleCombo"],
  ["cyclic-lines", "cyclicLines"],
  ["time-cycles", "timeCycles"],
  ["sine-line", "sineLine"],
  ["group", "group"],
  ["frame", "frame"],
  ["table", "table"]
]);
var KIND_KEBABCASE = new Map(Array.from(KIND_CAMELCASE, ([kebab, camel]) => [camel, kebab]));

// ../core/dist/draw/buckets.js
var KIND_BUCKET = /* @__PURE__ */ new Map([
  ["line", "lines"],
  ["horizontal-line", "lines"],
  ["horizontal-ray", "lines"],
  ["vertical-line", "lines"],
  ["cross-line", "lines"],
  ["trend-angle", "lines"],
  ["rectangle", "boxes"],
  ["rotated-rectangle", "boxes"],
  ["triangle", "boxes"],
  ["polyline", "polylines"],
  ["circle", "boxes"],
  ["ellipse", "boxes"],
  ["path", "polylines"],
  ["fill-between", "polylines"],
  ["marker", "labels"],
  ["arc", "polylines"],
  ["curve", "polylines"],
  ["double-curve", "polylines"],
  ["pen", "polylines"],
  ["highlighter", "polylines"],
  ["brush", "polylines"],
  ["text", "labels"],
  ["arrow", "labels"],
  ["arrow-marker", "labels"],
  ["arrow-mark-up", "labels"],
  ["arrow-mark-down", "labels"],
  ["trend-channel", "polylines"],
  ["flat-top-bottom", "polylines"],
  ["disjoint-channel", "polylines"],
  ["regression-trend", "polylines"],
  ["fib-retracement", "other"],
  ["fib-trend-extension", "other"],
  ["fib-channel", "other"],
  ["fib-time-zone", "other"],
  ["fib-wedge", "other"],
  ["fib-speed-fan", "other"],
  ["fib-speed-arcs", "other"],
  ["fib-spiral", "other"],
  ["fib-circles", "other"],
  ["fib-trend-time", "other"],
  ["gann-box", "other"],
  ["gann-square-fixed", "other"],
  ["gann-square", "other"],
  ["gann-fan", "other"],
  ["pitchfork", "polylines"],
  ["pitchfan", "polylines"],
  ["xabcd-pattern", "polylines"],
  ["cypher-pattern", "polylines"],
  ["head-and-shoulders", "polylines"],
  ["abcd-pattern", "polylines"],
  ["triangle-pattern", "polylines"],
  ["three-drives-pattern", "polylines"],
  ["elliott-impulse-wave", "polylines"],
  ["elliott-correction-wave", "polylines"],
  ["elliott-triangle-wave", "polylines"],
  ["elliott-double-combo", "polylines"],
  ["elliott-triple-combo", "polylines"],
  ["cyclic-lines", "other"],
  ["time-cycles", "other"],
  ["sine-line", "other"],
  ["group", "other"],
  ["frame", "other"],
  ["table", "other"]
]);
function bucketFor(kind) {
  const bucket = KIND_BUCKET.get(kind);
  if (bucket === void 0) {
    throw new Error(`No bucket assigned for drawing kind '${kind}'`);
  }
  return bucket;
}

// ../core/dist/draw/draw.js
var draw = createDrawStub();
function createDrawStub() {
  const handler = {
    get(_target, property) {
      const name = String(property);
      return throwingMethod(`draw.${name}`);
    }
  };
  return new Proxy({}, handler);
}
function throwingMethod(qualified) {
  return () => {
    throw new Error(`${qualified} called outside compiled runtime`);
  };
}

// ../runtime/dist/barPoint.js
function intervalSpacingMs(interval) {
  try {
    return intervalToSeconds({ value: interval, label: interval, group: "" }) * 1e3;
  } catch {
    return Number.NaN;
  }
}
function medianSpacingMs(time3) {
  const pairs = Math.min(time3.length - 1, 100);
  if (pairs < 1)
    return Number.NaN;
  const deltas = [];
  for (let i = 0; i < pairs; i += 1) {
    const delta = time3.at(i) - time3.at(i + 1);
    if (Number.isFinite(delta))
      deltas.push(delta);
  }
  if (deltas.length === 0)
    return Number.NaN;
  deltas.sort((a, b) => a - b);
  const mid = deltas.length >> 1;
  return deltas.length % 2 === 1 ? deltas[mid] : (deltas[mid - 1] + deltas[mid]) / 2;
}
function resolveBarPoint(time3, interval, currentTime, offset, price2) {
  const p = Number(price2);
  if (offset === 0)
    return { time: currentTime, price: p };
  if (!Number.isFinite(offset))
    return { time: Number.NaN, price: p };
  if (offset < 0) {
    const distance2 = -offset;
    const newerIndex = Math.floor(distance2);
    const fraction = distance2 - newerIndex;
    const newerTime = time3.at(newerIndex);
    if (fraction === 0)
      return { time: newerTime, price: p };
    const olderTime = time3.at(newerIndex + 1);
    return { time: newerTime + (olderTime - newerTime) * fraction, price: p };
  }
  const spacing = (() => {
    const median2 = medianSpacingMs(time3);
    return Number.isFinite(median2) ? median2 : intervalSpacingMs(interval);
  })();
  return { time: currentTime + offset * spacing, price: p };
}

// ../runtime/dist/checkpoint.js
function saveFields(target, keys) {
  const values = keys.map((key) => target[key]);
  return {
    rewind() {
      for (let i = 0; i < keys.length; i += 1)
        target[keys[i]] = values[i];
    },
    swap() {
      for (let i = 0; i < keys.length; i += 1) {
        const now = target[keys[i]];
        target[keys[i]] = values[i];
        values[i] = now;
      }
    }
  };
}
function saveArray(target) {
  let before = target.slice();
  const write = (from) => {
    target.length = from.length;
    for (let i = 0; i < from.length; i += 1)
      target[i] = from[i];
  };
  return {
    rewind: () => write(before),
    swap() {
      const now = target.slice();
      write(before);
      before = now;
    }
  };
}
function saveFloats(target) {
  let before = target.slice();
  return {
    rewind: () => target.set(before),
    swap() {
      const now = target.slice();
      target.set(before);
      before = now;
    }
  };
}
function saveMap(target) {
  let before = new Map(target);
  const write = (from) => {
    if (from.size === 0 && target.size === 0)
      return;
    for (const key of target.keys())
      if (!from.has(key))
        target.delete(key);
    for (const [key, value] of from)
      if (target.get(key) !== value)
        target.set(key, value);
  };
  return {
    rewind: () => write(before),
    swap() {
      const now = new Map(target);
      write(before);
      before = now;
    }
  };
}
function captureCheckpoint(roots) {
  const rings = [];
  const saved = [];
  const seen = /* @__PURE__ */ new Set();
  const visit = (value) => {
    if (typeof value !== "object" || value === null || seen.has(value))
      return;
    seen.add(value);
    if (value instanceof RewindableRing) {
      value.mark();
      rings.push(value);
    } else if (value instanceof Map) {
      saved.push(saveMap(value));
      for (const entry of value.values())
        visit(entry);
    } else if (Object.isFrozen(value)) {
      return;
    } else if (Array.isArray(value)) {
      saved.push(saveArray(value));
    } else if (value instanceof Float64Array) {
      saved.push(saveFloats(value));
    } else {
      const fields = value;
      const keys = Object.keys(fields);
      if (keys.length === 0)
        return;
      saved.push(saveFields(fields, keys));
      for (const key of keys)
        visit(fields[key]);
    }
  };
  for (const root of roots)
    visit(root);
  return {
    rewind() {
      for (const ring of rings)
        ring.rewind();
      for (const entry of saved)
        entry.rewind();
    },
    swap() {
      for (const ring of rings)
        ring.swapWithMark();
      for (const entry of saved)
        entry.swap();
    },
    release() {
      for (const ring of rings)
        ring.unmark();
    }
  };
}

// ../runtime/dist/streamState.js
function deriveBarSources(rawBar) {
  return {
    hl2: (rawBar.high + rawBar.low) / 2,
    hlc3: (rawBar.high + rawBar.low + rawBar.close) / 3,
    ohlc4: (rawBar.open + rawBar.high + rawBar.low + rawBar.close) / 4,
    hlcc4: (rawBar.high + rawBar.low + rawBar.close + rawBar.close) / 4
  };
}
function resolveHostCloseTime(rawBar) {
  const { closeTime } = rawBar;
  if (closeTime === void 0)
    return void 0;
  if (!Number.isFinite(closeTime))
    return void 0;
  return closeTime > rawBar.time ? closeTime : void 0;
}
function resolveHostVwap(rawBar) {
  const { vwap: vwap2 } = rawBar;
  if (vwap2 === void 0 || vwap2 === null)
    return void 0;
  if (!Number.isFinite(vwap2) || vwap2 <= 0)
    return void 0;
  return vwap2;
}
var rawBufferKeys = ["time", "open", "high", "low", "close", "volume"];
function rawBuffers(ohlcv) {
  return {
    time: ohlcv.time,
    open: ohlcv.open,
    high: ohlcv.high,
    low: ohlcv.low,
    close: ohlcv.close,
    volume: ohlcv.volume
  };
}
function valueAt(values, index) {
  const value = values[index];
  return value === null || value === void 0 ? Number.NaN : value;
}
function recomputeDerivedBuffers(ohlcv, snapshot6) {
  const { headIndex, filled, buffers } = snapshot6;
  const capacity = ohlcv.hl2.capacity;
  const derived = {
    hl2: new Array(capacity),
    hlc3: new Array(capacity),
    ohlc4: new Array(capacity),
    hlcc4: new Array(capacity)
  };
  for (let i = 0; i < capacity; i += 1) {
    const high = valueAt(buffers.high, i);
    const low = valueAt(buffers.low, i);
    const open = valueAt(buffers.open, i);
    const close2 = valueAt(buffers.close, i);
    derived.hl2[i] = Number.isNaN(high) || Number.isNaN(low) ? null : (high + low) / 2;
    derived.hlc3[i] = Number.isNaN(high) || Number.isNaN(low) || Number.isNaN(close2) ? null : (high + low + close2) / 3;
    derived.ohlc4[i] = Number.isNaN(open) || Number.isNaN(high) || Number.isNaN(low) || Number.isNaN(close2) ? null : (open + high + low + close2) / 4;
    derived.hlcc4[i] = Number.isNaN(high) || Number.isNaN(low) || Number.isNaN(close2) ? null : (high + low + close2 + close2) / 4;
  }
  ohlcv.hl2.restoreFromSnapshotBuffer({ headIndex, filled, values: derived.hl2 });
  ohlcv.hlc3.restoreFromSnapshotBuffer({ headIndex, filled, values: derived.hlc3 });
  ohlcv.ohlc4.restoreFromSnapshotBuffer({ headIndex, filled, values: derived.ohlc4 });
  ohlcv.hlcc4.restoreFromSnapshotBuffer({ headIndex, filled, values: derived.hlcc4 });
  ohlcv.vwap.restoreFromSnapshotBuffer({
    headIndex,
    filled,
    values: new Array(capacity).fill(null)
  });
}
function createStreamState(args) {
  const { interval, capacity, symbol } = args;
  const ohlcv = {
    time: new Float64RingBuffer(capacity),
    open: new Float64RingBuffer(capacity),
    high: new Float64RingBuffer(capacity),
    low: new Float64RingBuffer(capacity),
    close: new Float64RingBuffer(capacity),
    volume: new Float64RingBuffer(capacity),
    vwap: new Float64RingBuffer(capacity),
    hl2: new Float64RingBuffer(capacity),
    hlc3: new Float64RingBuffer(capacity),
    ohlc4: new Float64RingBuffer(capacity),
    hlcc4: new Float64RingBuffer(capacity)
  };
  const seriesViews = {
    time: makeSeriesView(ohlcv.time),
    open: makeSeriesView(ohlcv.open),
    high: makeSeriesView(ohlcv.high),
    low: makeSeriesView(ohlcv.low),
    close: makeSeriesView(ohlcv.close),
    volume: makeSeriesView(ohlcv.volume),
    hl2: makeSeriesView(ohlcv.hl2),
    hlc3: makeSeriesView(ohlcv.hlc3),
    ohlc4: makeSeriesView(ohlcv.ohlc4),
    hlcc4: makeSeriesView(ohlcv.hlcc4)
  };
  const bar = {
    time: 0,
    open: seriesViews.open,
    high: seriesViews.high,
    low: seriesViews.low,
    close: seriesViews.close,
    volume: seriesViews.volume,
    hl2: seriesViews.hl2,
    hlc3: seriesViews.hlc3,
    ohlc4: seriesViews.ohlc4,
    hlcc4: seriesViews.hlcc4,
    vwap: void 0,
    symbol,
    interval,
    closeTime: void 0,
    viewport: Object.freeze({ fromTime: 0, toTime: 0 }),
    // Closes over the stream's time history + the live scalar `bar.time` /
    // `bar.interval` so offset-anchored drawings resolve against the real /
    // extrapolated time at compute time. The `WorldPoint` it returns is the
    // only persisted anchor frame — `bar.point` adds no new wire shape.
    point: (offset, price2) => resolveBarPoint(ohlcv.time, bar.interval, bar.time, offset, price2)
  };
  const stream = {
    interval,
    ohlcv,
    bar,
    seriesViews,
    taSlots: /* @__PURE__ */ new Map(),
    forming: null,
    serialiseSnapshot() {
      const close2 = ohlcv.close.serialiseSnapshotBuffer();
      const buffers = rawBuffers(ohlcv);
      return Object.freeze({
        interval: bar.interval,
        headIndex: close2.headIndex,
        filled: close2.filled,
        buffers: Object.freeze({
          time: buffers.time.serialiseSnapshotBuffer().values,
          open: buffers.open.serialiseSnapshotBuffer().values,
          high: buffers.high.serialiseSnapshotBuffer().values,
          low: buffers.low.serialiseSnapshotBuffer().values,
          close: close2.values,
          volume: buffers.volume.serialiseSnapshotBuffer().values
        })
      });
    },
    restoreFromSnapshot(snapshot6) {
      stream.forming?.before.release();
      stream.forming = null;
      const buffers = rawBuffers(ohlcv);
      for (const key of rawBufferKeys) {
        buffers[key].restoreFromSnapshotBuffer({
          headIndex: snapshot6.headIndex,
          filled: snapshot6.filled,
          values: snapshot6.buffers[key]
        });
      }
      recomputeDerivedBuffers(ohlcv, snapshot6);
      const current = snapshot6.headIndex;
      bar.time = snapshot6.filled === 0 || current < 0 ? 0 : valueAt(snapshot6.buffers.time, current);
      bar.interval = snapshot6.interval;
      bar.closeTime = void 0;
      bar.vwap = void 0;
    }
  };
  return stream;
}
function appendBarToStream(stream, rawBar) {
  const values = deriveBarSources(rawBar);
  const vwap2 = resolveHostVwap(rawBar);
  const { ohlcv, bar } = stream;
  ohlcv.time.append(rawBar.time);
  ohlcv.open.append(rawBar.open);
  ohlcv.high.append(rawBar.high);
  ohlcv.low.append(rawBar.low);
  ohlcv.close.append(rawBar.close);
  ohlcv.volume.append(rawBar.volume);
  ohlcv.vwap.append(vwap2 ?? Number.NaN);
  ohlcv.hl2.append(values.hl2);
  ohlcv.hlc3.append(values.hlc3);
  ohlcv.ohlc4.append(values.ohlc4);
  ohlcv.hlcc4.append(values.hlcc4);
  bar.time = rawBar.time;
  bar.symbol = rawBar.symbol;
  bar.interval = rawBar.interval;
  bar.vwap = vwap2;
  bar.closeTime = resolveHostCloseTime(rawBar);
}
function lastClosedTime(stream) {
  return stream.forming === null ? stream.ohlcv.time.at(0) : stream.forming.closedTime;
}
function placeBarEvent(stream, time3) {
  const { forming } = stream;
  if (forming !== null) {
    if (time3 === forming.bar.time)
      return "revises";
    return time3 > forming.bar.time ? "supersedes" : "stale";
  }
  if (stream.ohlcv.time.length === 0)
    return "opens";
  return time3 > stream.ohlcv.time.at(0) ? "opens" : "stale";
}
function writeBar(stream, rawBar, commit, clockState) {
  const { forming } = stream;
  if (commit) {
    if (forming !== null) {
      forming.before.rewind();
      forming.before.release();
      stream.forming = null;
    }
    appendBarToStream(stream, rawBar);
    return;
  }
  if (forming === null) {
    const closedTime = stream.ohlcv.time.at(0);
    const own = [stream.ohlcv, stream.bar, stream.taSlots];
    const before = captureCheckpoint([...own, ...clockState?.() ?? []]);
    appendBarToStream(stream, rawBar);
    stream.forming = { bar: rawBar, closedTime, before };
    return;
  }
  const { open } = forming.bar;
  const bar = rawBar.open === open ? rawBar : { ...rawBar, open };
  forming.before.rewind();
  appendBarToStream(stream, bar);
  stream.forming = { ...forming, bar };
}
function updateFallbackViewport(stream, limit = 100) {
  const length = stream.ohlcv.time.length;
  if (length === 0) {
    stream.bar.viewport = Object.freeze({ fromTime: 0, toTime: 0 });
    return;
  }
  const lookback = Math.min(length - 1, Math.max(0, limit - 1));
  const fromTime = stream.ohlcv.time.at(lookback);
  const toTime = stream.ohlcv.time.at(0);
  stream.bar.viewport = Object.freeze({
    fromTime: Number.isFinite(fromTime) ? fromTime : toTime,
    toTime
  });
}

// ../runtime/dist/stateStore.js
function inMemoryStateStore() {
  const store = /* @__PURE__ */ new Map();
  return {
    get(id) {
      return store.get(id);
    },
    set(id, value) {
      store.set(id, value);
    },
    has(id) {
      return store.has(id);
    },
    clear() {
      store.clear();
    }
  };
}

// ../runtime/dist/bufferSnapshot.js
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isInteger(value) {
  return typeof value === "number" && Number.isInteger(value);
}
function finiteOrNull(value) {
  return Number.isFinite(value) ? value : null;
}
function restoreNumber(value) {
  if (value === null)
    return Number.NaN;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function isBufferSnapshot(value) {
  if (!isRecord(value))
    return false;
  if (!isInteger(value.headIndex) || !isInteger(value.filled))
    return false;
  return Array.isArray(value.values) && value.values.every((entry) => entry === null || typeof entry === "number" && Number.isFinite(entry));
}
function serialiseBuffer(buffer) {
  const snapshot6 = buffer.serialiseSnapshotBuffer();
  return {
    headIndex: snapshot6.headIndex,
    filled: snapshot6.filled,
    values: snapshot6.values
  };
}
function restoreBuffer(snapshot6, capacity) {
  const buffer = new Float64RingBuffer(capacity);
  try {
    buffer.restoreFromSnapshotBuffer(snapshot6);
    return buffer;
  } catch {
    return null;
  }
}

// ../runtime/dist/state/arrayReductions.js
var isSkipped = (v) => Number.isNaN(v);
function reduceSum(ring) {
  const n = ring.length;
  let sum2 = 0;
  let count = 0;
  for (let i = 0; i < n; i += 1) {
    const v = ring.at(i);
    if (isSkipped(v))
      continue;
    sum2 += v;
    count += 1;
  }
  return count === 0 ? Number.NaN : sum2;
}
function reduceAvg(ring) {
  const n = ring.length;
  let sum2 = 0;
  let count = 0;
  for (let i = 0; i < n; i += 1) {
    const v = ring.at(i);
    if (isSkipped(v))
      continue;
    sum2 += v;
    count += 1;
  }
  return count === 0 ? Number.NaN : sum2 / count;
}
function reduceMin(ring) {
  const n = ring.length;
  let min = Number.POSITIVE_INFINITY;
  let count = 0;
  for (let i = 0; i < n; i += 1) {
    const v = ring.at(i);
    if (isSkipped(v))
      continue;
    if (v < min)
      min = v;
    count += 1;
  }
  return count === 0 ? Number.NaN : min;
}
function reduceMax(ring) {
  const n = ring.length;
  let max = Number.NEGATIVE_INFINITY;
  let count = 0;
  for (let i = 0; i < n; i += 1) {
    const v = ring.at(i);
    if (isSkipped(v))
      continue;
    if (v > max)
      max = v;
    count += 1;
  }
  return count === 0 ? Number.NaN : max;
}
function reduceRange(ring) {
  const n = ring.length;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let count = 0;
  for (let i = 0; i < n; i += 1) {
    const v = ring.at(i);
    if (isSkipped(v))
      continue;
    if (v < min)
      min = v;
    if (v > max)
      max = v;
    count += 1;
  }
  return count === 0 ? Number.NaN : max - min;
}
function reduceVariance(ring, biased = true) {
  const n = ring.length;
  let count = 0;
  let mean = 0;
  let m2 = 0;
  for (let i = 0; i < n; i += 1) {
    const v = ring.at(i);
    if (isSkipped(v))
      continue;
    count += 1;
    const delta = v - mean;
    mean += delta / count;
    m2 += delta * (v - mean);
  }
  const denom = biased ? count : count - 1;
  return denom <= 0 ? Number.NaN : m2 / denom;
}
function reduceStdev(ring, biased = true) {
  return Math.sqrt(reduceVariance(ring, biased));
}
function collectSortedFinite(ring) {
  const n = ring.length;
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const v = ring.at(i);
    if (isSkipped(v))
      continue;
    out.push(v);
  }
  out.sort((a, b) => a - b);
  return out;
}
function quantile(sorted, q) {
  const k = sorted.length;
  if (k === 0)
    return Number.NaN;
  const pos = q * (k - 1);
  const lo = Math.floor(pos);
  if (lo === k - 1)
    return sorted[lo];
  const frac = pos - lo;
  return sorted[lo] + (sorted[lo + 1] - sorted[lo]) * frac;
}
function reduceMedian(ring) {
  return quantile(collectSortedFinite(ring), 0.5);
}
function reducePercentile(ring, p) {
  const clamped = Math.min(100, Math.max(0, p));
  return quantile(collectSortedFinite(ring), clamped / 100);
}
function reduceIndexOf(ring, value) {
  const n = ring.length;
  for (let i = 0; i < n; i += 1) {
    if (ring.at(i) === value)
      return i;
  }
  return -1;
}
function reduceIncludes(ring, value) {
  const n = ring.length;
  const targetIsNaN = Number.isNaN(value);
  for (let i = 0; i < n; i += 1) {
    const v = ring.at(i);
    if (v === value || targetIsNaN && Number.isNaN(v))
      return true;
  }
  return false;
}
function reduceSort(ring, order2) {
  const n = ring.length;
  const out = [];
  for (let i = 0; i < n; i += 1) {
    out.push(ring.at(i));
  }
  out.sort((a, b) => a - b);
  if (order2 === "desc")
    out.reverse();
  return out;
}

// ../runtime/dist/state/arrayStateSlot.js
var ArrayStateSlot = class {
  constructor(capacity) {
    __publicField(this, "capacity");
    __publicField(this, "committedRing");
    __publicField(this, "tentativeRing");
    __publicField(this, "handle");
    this.capacity = capacity;
    this.committedRing = new Float64RingBuffer(capacity);
    this.tentativeRing = new Float64RingBuffer(capacity);
    this.handle = buildArrayHandle(this);
  }
  /** Commit the tentative ring into the committed ring (bar close). */
  onBarClose() {
    this.committedRing.copyFrom(this.tentativeRing);
  }
  /** Roll the tentative ring back to the committed ring (head-replacing tick). */
  onBarTick() {
    this.tentativeRing.copyFrom(this.committedRing);
  }
};
function buildArrayHandle(slot) {
  return {
    push(value) {
      slot.tentativeRing.append(value);
    },
    get(n) {
      return slot.tentativeRing.at(n);
    },
    last() {
      return slot.tentativeRing.at(0);
    },
    clear() {
      slot.tentativeRing.reset();
    },
    get size() {
      return slot.tentativeRing.length;
    },
    get capacity() {
      return slot.capacity;
    },
    // Reductions read the tentative ring's filled region directly (O(size)
    // via `at(i)`), never the handle's own `get(n)`. See arrayReductions.ts.
    sum() {
      return reduceSum(slot.tentativeRing);
    },
    avg() {
      return reduceAvg(slot.tentativeRing);
    },
    min() {
      return reduceMin(slot.tentativeRing);
    },
    max() {
      return reduceMax(slot.tentativeRing);
    },
    range() {
      return reduceRange(slot.tentativeRing);
    },
    variance(biased) {
      return reduceVariance(slot.tentativeRing, biased);
    },
    stdev(biased) {
      return reduceStdev(slot.tentativeRing, biased);
    },
    median() {
      return reduceMedian(slot.tentativeRing);
    },
    percentile(p) {
      return reducePercentile(slot.tentativeRing, p);
    },
    indexOf(value) {
      return reduceIndexOf(slot.tentativeRing, value);
    },
    includes(value) {
      return reduceIncludes(slot.tentativeRing, value);
    },
    sort(order2) {
      return reduceSort(slot.tentativeRing, order2);
    }
  };
}
function createArrayStateSlot(capacity) {
  return new ArrayStateSlot(capacity);
}
function restoreArrayStateSlot(committedRing, tentativeRing) {
  const slot = new ArrayStateSlot(committedRing.capacity);
  slot.committedRing.copyFrom(committedRing);
  slot.tentativeRing.copyFrom(tentativeRing);
  return slot;
}

// ../runtime/dist/state/arrayPersistence.js
var ARRAY_SLOT_SUFFIX = ":array";
function isArraySlotSnapshotKey(key) {
  return key.endsWith(ARRAY_SLOT_SUFFIX);
}
function serialiseArraySlots(ctx) {
  const out = {};
  for (const [key, slot] of ctx.arraySlots.entries()) {
    out[key] = {
      kind: "state.array",
      capacity: slot.capacity,
      committed: serialiseBuffer(slot.committedRing),
      tentative: serialiseBuffer(slot.tentativeRing)
    };
  }
  return Object.freeze(out);
}
function restoreArraySlotSnapshot(snapshot6) {
  if (!isRecord(snapshot6) || snapshot6.kind !== "state.array")
    return null;
  if (!isInteger(snapshot6.capacity) || snapshot6.capacity <= 0)
    return null;
  const { committed, tentative } = snapshot6;
  if (!isBufferSnapshot(committed) || !isBufferSnapshot(tentative))
    return null;
  const committedRing = restoreBuffer(committed, snapshot6.capacity);
  const tentativeRing = restoreBuffer(tentative, snapshot6.capacity);
  if (committedRing === null || tentativeRing === null)
    return null;
  return restoreArrayStateSlot(committedRing, tentativeRing);
}
function restoreArraySlots(ctx, slots) {
  ctx.arraySlots.clear();
  for (const [key, value] of Object.entries(slots)) {
    if (!isArraySlotSnapshotKey(key))
      continue;
    const slot = restoreArraySlotSnapshot(value);
    if (slot !== null) {
      ctx.arraySlots.set(key, slot);
    }
  }
}

// ../runtime/dist/state/objectSeriesSlot.js
function makeObjectSeriesSlotView(buffer) {
  const reads = makeSeriesView(buffer);
  return new Proxy(reads, {
    get(target, prop, receiver) {
      if (prop === "value")
        return buffer.at(0);
      return Reflect.get(target, prop, receiver);
    },
    set(_target, prop, value) {
      if (prop === "value") {
        buffer.replaceHead(value);
        return true;
      }
      return false;
    },
    has(target, prop) {
      if (prop === "value")
        return true;
      return Reflect.has(target, prop);
    }
  });
}
function createObjectSeriesSlot(buffer, init, kind) {
  buffer.append(init);
  return {
    kind,
    buffer,
    view: makeObjectSeriesSlotView(buffer),
    committedHead: init
  };
}
function restoreObjectSeriesSlot(buffer, committedHead, kind) {
  return {
    kind,
    buffer,
    view: makeObjectSeriesSlotView(buffer),
    committedHead
  };
}
function advanceObjectSeriesSlot(slot) {
  slot.buffer.append(slot.buffer.defaultValue);
}
function commitObjectSeriesSlot(slot) {
  slot.committedHead = slot.buffer.at(0);
}

// ../runtime/dist/state/seriesSlot.js
function makeSeriesSlotView(buffer) {
  const reads = makeSeriesView(buffer);
  return new Proxy(reads, {
    get(target, prop, receiver) {
      if (prop === "value")
        return buffer.at(0);
      return Reflect.get(target, prop, receiver);
    },
    set(_target, prop, value) {
      if (prop === "value") {
        buffer.replaceHead(value);
        return true;
      }
      return false;
    },
    has(target, prop) {
      if (prop === "value")
        return true;
      return Reflect.has(target, prop);
    }
  });
}
function createSeriesSlot(buffer, init) {
  buffer.append(init);
  return {
    kind: "state.series",
    buffer,
    view: makeSeriesSlotView(buffer),
    committedHead: init
  };
}
function restoreSeriesSlot(buffer, committedHead) {
  return {
    kind: "state.series",
    buffer,
    view: makeSeriesSlotView(buffer),
    committedHead
  };
}
function advanceSeriesSlot(slot) {
  slot.buffer.append(Number.NaN);
}
function commitSeriesSlot(slot) {
  slot.committedHead = slot.buffer.at(0);
}

// ../runtime/dist/state/lifecycle.js
function resetTentativeStateSlots(ctx) {
  for (const [key, slot] of ctx.stateSlots) {
    if (slot.provisional)
      ctx.stateSlots.delete(key);
    else
      slot.onBarTick();
  }
}
function commitStateSlots(ctx) {
  for (const slot of ctx.stateSlots.values()) {
    slot.onBarClose();
  }
}
function flushStateSlots(ctx) {
  for (const [key, slot] of ctx.stateSlots.entries()) {
    ctx.stateStore.set(key, {
      committed: slot.committed,
      tentative: slot.tentative
    });
  }
}
function serialiseStateSlots(ctx) {
  const out = {};
  for (const [key, slot] of ctx.stateSlots.entries()) {
    out[key] = {
      committed: slot.serialise(slot.committed),
      tentative: slot.serialise(slot.tentative)
    };
  }
  return Object.freeze(out);
}
function restoreStateSlots(ctx, slots) {
  ctx.stateSlots.clear();
  for (const [key, value] of Object.entries(slots)) {
    ctx.stateStore.set(key, value);
  }
}
function advanceSeriesSlots(ctx) {
  for (const slot of ctx.seriesSlots.values()) {
    advanceSeriesSlot(slot);
  }
}
function commitSeriesSlots(ctx) {
  for (const slot of ctx.seriesSlots.values()) {
    commitSeriesSlot(slot);
  }
}
function resetTentativeArraySlots(ctx) {
  for (const slot of ctx.arraySlots.values()) {
    slot.onBarTick();
  }
}
function commitArraySlots(ctx) {
  for (const slot of ctx.arraySlots.values()) {
    slot.onBarClose();
  }
}
function resetTentativeMapSlots(ctx) {
  for (const slot of ctx.mapSlots.values()) {
    slot.onBarTick();
  }
}
function commitMapSlots(ctx) {
  for (const slot of ctx.mapSlots.values()) {
    slot.onBarClose();
  }
}
function advanceObjectSeriesSlots(ctx) {
  for (const slot of ctx.objectSeriesSlots.values()) {
    advanceObjectSeriesSlot(slot);
  }
}
function commitObjectSeriesSlots(ctx) {
  for (const slot of ctx.objectSeriesSlots.values()) {
    commitObjectSeriesSlot(slot);
  }
}

// ../runtime/dist/state/objectSeriesPersistence.js
var OBJECT_SERIES_SLOT_SUFFIX = ":objseries";
var ELEMENT_SPEC = {
  "state.boolSeries": { default: false, isElement: (value) => typeof value === "boolean" },
  "state.stringSeries": { default: "", isElement: (value) => typeof value === "string" }
};
function isObjectSeriesSlotSnapshotKey(key) {
  return key.endsWith(OBJECT_SERIES_SLOT_SUFFIX);
}
function serialiseObjectSeriesSlots(ctx) {
  const out = {};
  for (const [key, slot] of ctx.objectSeriesSlots.entries()) {
    const buffer = slot.buffer.serialiseSnapshotBuffer();
    out[key] = {
      kind: slot.kind,
      buffer: {
        headIndex: buffer.headIndex,
        filled: buffer.filled,
        values: [...buffer.values]
      },
      committedHead: slot.committedHead
    };
  }
  return Object.freeze(out);
}
function restoreObjectSeriesSnapshot(snapshot6, capacity) {
  if (!isRecord(snapshot6))
    return null;
  const kind = snapshot6.kind;
  if (kind !== "state.boolSeries" && kind !== "state.stringSeries")
    return null;
  const spec = ELEMENT_SPEC[kind];
  const bufferSnapshot = snapshot6.buffer;
  if (!isRecord(bufferSnapshot))
    return null;
  if (!isInteger(bufferSnapshot.headIndex) || !isInteger(bufferSnapshot.filled))
    return null;
  const values = bufferSnapshot.values;
  if (!Array.isArray(values) || !values.every(spec.isElement))
    return null;
  if (!spec.isElement(snapshot6.committedHead))
    return null;
  const buffer = new ObjectRingBuffer(capacity, spec.default);
  try {
    buffer.restoreFromSnapshotBuffer({
      headIndex: bufferSnapshot.headIndex,
      filled: bufferSnapshot.filled,
      values
    });
  } catch {
    return null;
  }
  return restoreObjectSeriesSlot(buffer, snapshot6.committedHead, kind);
}
function restoreObjectSeriesSlots(ctx, slots, capacity) {
  ctx.objectSeriesSlots.clear();
  for (const [key, value] of Object.entries(slots)) {
    if (!isObjectSeriesSlotSnapshotKey(key))
      continue;
    const slot = restoreObjectSeriesSnapshot(value, capacity);
    if (slot !== null) {
      ctx.objectSeriesSlots.set(key, slot);
    }
  }
}

// ../runtime/dist/state/mapStore.js
var MapStore = class {
  constructor(capacity) {
    __publicField(this, "capacity");
    __publicField(this, "committedMap");
    __publicField(this, "tentativeMap");
    __publicField(this, "handle");
    this.capacity = capacity;
    this.committedMap = /* @__PURE__ */ new Map();
    this.tentativeMap = /* @__PURE__ */ new Map();
    this.handle = buildMapHandle(this);
  }
  /** Commit the tentative map into the committed map (bar close). */
  onBarClose() {
    this.committedMap = new Map(this.tentativeMap);
  }
  /** Roll the tentative map back to the committed map (head-replacing tick). */
  onBarTick() {
    this.tentativeMap = new Map(this.committedMap);
  }
};
function buildMapHandle(slot) {
  return {
    set(key, value) {
      const store = slot.tentativeMap;
      if (store.has(key)) {
        store.set(key, value);
        return;
      }
      if (store.size >= slot.capacity) {
        const oldest = store.keys().next();
        if (!oldest.done) {
          store.delete(oldest.value);
        }
      }
      if (store.size < slot.capacity) {
        store.set(key, value);
      }
    },
    get(key) {
      return slot.tentativeMap.get(key);
    },
    has(key) {
      return slot.tentativeMap.has(key);
    },
    delete(key) {
      return slot.tentativeMap.delete(key);
    },
    clear() {
      slot.tentativeMap.clear();
    },
    get size() {
      return slot.tentativeMap.size;
    },
    keyAt(index) {
      if (index < 0)
        return void 0;
      let i = 0;
      for (const key of slot.tentativeMap.keys()) {
        if (i === index)
          return key;
        i += 1;
      }
      return void 0;
    }
  };
}
function createMapStore(capacity) {
  return new MapStore(capacity);
}
function restoreMapStore(capacity, committedMap, tentativeMap) {
  const slot = new MapStore(capacity);
  slot.committedMap = new Map(committedMap);
  slot.tentativeMap = new Map(tentativeMap);
  return slot;
}

// ../runtime/dist/state/mapPersistence.js
var MAP_SLOT_SUFFIX = ":map";
function isMapSlotSnapshotKey(key) {
  return key.endsWith(MAP_SLOT_SUFFIX);
}
function serialiseMapEntries(store) {
  const entries = [];
  for (const [key, value] of store) {
    entries.push([key, finiteOrNull(value)]);
  }
  return entries;
}
function serialiseMapSlots(ctx) {
  const out = {};
  for (const [key, slot] of ctx.mapSlots.entries()) {
    out[key] = {
      kind: "state.map",
      capacity: slot.capacity,
      committed: serialiseMapEntries(slot.committedMap),
      tentative: serialiseMapEntries(slot.tentativeMap)
    };
  }
  return Object.freeze(out);
}
function restoreMapEntries(value, capacity) {
  if (!Array.isArray(value) || value.length > capacity)
    return null;
  const map = /* @__PURE__ */ new Map();
  for (const entry of value) {
    if (!Array.isArray(entry) || entry.length !== 2)
      return null;
    const [key, rawValue] = entry;
    if (typeof key !== "string" && typeof key !== "number")
      return null;
    const restored = restoreNumber(rawValue);
    if (restored === null)
      return null;
    map.set(key, restored);
  }
  return map;
}
function restoreMapSnapshot(snapshot6) {
  if (!isRecord(snapshot6) || snapshot6.kind !== "state.map")
    return null;
  if (!isInteger(snapshot6.capacity) || snapshot6.capacity <= 0)
    return null;
  const committedMap = restoreMapEntries(snapshot6.committed, snapshot6.capacity);
  const tentativeMap = restoreMapEntries(snapshot6.tentative, snapshot6.capacity);
  if (committedMap === null || tentativeMap === null)
    return null;
  return restoreMapStore(snapshot6.capacity, committedMap, tentativeMap);
}
function restoreMapSlots(ctx, slots) {
  ctx.mapSlots.clear();
  for (const [key, value] of Object.entries(slots)) {
    if (!isMapSlotSnapshotKey(key))
      continue;
    const slot = restoreMapSnapshot(value);
    if (slot !== null) {
      ctx.mapSlots.set(key, slot);
    }
  }
}

// ../runtime/dist/state/seriesPersistence.js
var SERIES_SLOT_SUFFIX = ":series";
function isSeriesSlotSnapshotKey(key) {
  return key.endsWith(SERIES_SLOT_SUFFIX);
}
function serialiseSeriesSlots(ctx) {
  const out = {};
  for (const [key, slot] of ctx.seriesSlots.entries()) {
    out[key] = {
      kind: "state.series",
      buffer: serialiseBuffer(slot.buffer),
      committedHead: finiteOrNull(slot.committedHead)
    };
  }
  return Object.freeze(out);
}
function restoreSeriesSlotSnapshot(snapshot6, capacity) {
  if (!isRecord(snapshot6) || snapshot6.kind !== "state.series")
    return null;
  const bufferSnapshot = snapshot6.buffer;
  if (!isBufferSnapshot(bufferSnapshot))
    return null;
  const committedHead = restoreNumber(snapshot6.committedHead);
  if (committedHead === null)
    return null;
  const buffer = restoreBuffer(bufferSnapshot, capacity);
  if (buffer === null)
    return null;
  return restoreSeriesSlot(buffer, committedHead);
}
function restoreSeriesSlots(ctx, slots, capacity) {
  ctx.seriesSlots.clear();
  for (const [key, value] of Object.entries(slots)) {
    if (!isSeriesSlotSnapshotKey(key))
      continue;
    const slot = restoreSeriesSlotSnapshot(value, capacity);
    if (slot !== null) {
      ctx.seriesSlots.set(key, slot);
    }
  }
}

// ../runtime/dist/runtimeContext.js
var FLAT_ORDER_POSITION = Object.freeze({
  size: 0,
  avgPrice: null,
  entryBar: null
});
var ACTIVE_RUNTIME_CONTEXT = {
  current: null
};

// ../runtime/dist/state/stateSlot.js
var StateSlot = class {
  constructor(init, tickPersistent, serialisers = {}, provisional = false) {
    __publicField(this, "tickPersistent");
    __publicField(this, "serialisers");
    __publicField(this, "provisional");
    __publicField(this, "committed");
    __publicField(this, "tentative");
    this.tickPersistent = tickPersistent;
    this.serialisers = serialisers;
    this.provisional = provisional;
    this.committed = init;
    this.tentative = init;
  }
  get() {
    return this.tickPersistent ? this.committed : this.tentative;
  }
  set(value) {
    if (this.tickPersistent) {
      this.committed = value;
    } else {
      this.tentative = value;
    }
  }
  onBarClose() {
    if (!this.tickPersistent) {
      this.committed = this.tentative;
    }
  }
  onBarTick() {
    if (!this.tickPersistent) {
      this.tentative = this.committed;
    }
  }
  serialise(value) {
    return this.serialisers.serialiseState?.(value) ?? value;
  }
};
function asMutableSlot(slot) {
  return {
    get value() {
      return slot.get();
    },
    set value(value) {
      slot.set(value);
    }
  };
}

// ../runtime/dist/state/stateNamespace.js
var stateKey = (ctx, slotId) => `${ctx.slotIdPrefix ?? ""}${slotId}:state`;
var seriesKey = (ctx, slotId) => `${ctx.slotIdPrefix ?? ""}${slotId}:series`;
var arrayKey = (ctx, slotId) => `${ctx.slotIdPrefix ?? ""}${slotId}:array`;
var mapKey = (ctx, slotId) => `${ctx.slotIdPrefix ?? ""}${slotId}:map`;
var objectSeriesKey = (ctx, slotId) => `${ctx.slotIdPrefix ?? ""}${slotId}:objseries`;
function getCtx(name) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error(`${name} called outside an active script step`);
  }
  return ctx;
}
function getOrAllocate(name, slotId, init, tickPersistent) {
  const ctx = getCtx(name);
  const key = stateKey(ctx, slotId);
  const existing = ctx.stateSlots.get(key);
  if (existing !== void 0) {
    return asMutableSlot(existing);
  }
  const stored = ctx.stateStore.get(key);
  const slot = new StateSlot(stored?.committed ?? init, tickPersistent, {}, !tickPersistent && !ctx.commits && stored === void 0);
  ctx.stateSlots.set(key, slot);
  return asMutableSlot(slot);
}
function getOrAllocateSeries(slotId, init) {
  const ctx = getCtx("state.series");
  const key = seriesKey(ctx, slotId);
  const existing = ctx.seriesSlots.get(key);
  if (existing !== void 0) {
    return existing.view;
  }
  const slot = createSeriesSlot(new Float64RingBuffer(ctx.stream.ohlcv.close.capacity), init);
  ctx.seriesSlots.set(key, slot);
  return slot.view;
}
function getOrAllocateObjectSeries(slotId, init, kind, defaultValue) {
  const ctx = getCtx(kind);
  const key = objectSeriesKey(ctx, slotId);
  const existing = ctx.objectSeriesSlots.get(key);
  if (existing !== void 0) {
    return existing.view;
  }
  const slot = createObjectSeriesSlot(new ObjectRingBuffer(ctx.stream.ohlcv.close.capacity, defaultValue), init, kind);
  ctx.objectSeriesSlots.set(key, slot);
  return slot.view;
}
function getOrAllocateArray(slotId, capacity) {
  const ctx = getCtx("state.array");
  const key = arrayKey(ctx, slotId);
  const existing = ctx.arraySlots.get(key);
  if (existing !== void 0) {
    return existing.handle;
  }
  const slot = createArrayStateSlot(capacity);
  ctx.arraySlots.set(key, slot);
  return slot.handle;
}
function getOrAllocateMap(slotId, capacity) {
  const ctx = getCtx("state.map");
  const key = mapKey(ctx, slotId);
  const existing = ctx.mapSlots.get(key);
  if (existing !== void 0) {
    return existing.handle;
  }
  const slot = createMapStore(capacity);
  ctx.mapSlots.set(key, slot);
  return slot.handle;
}
function buildStateNamespace() {
  const ns = {
    float: (slotId, init) => getOrAllocate("state.float", slotId, init, false),
    int: (slotId, init) => getOrAllocate("state.int", slotId, init, false),
    bool: (slotId, init) => getOrAllocate("state.bool", slotId, init, false),
    string: (slotId, init) => getOrAllocate("state.string", slotId, init, false),
    series: (slotId, init) => getOrAllocateSeries(slotId, init),
    color: (slotId, init) => getOrAllocate("state.color", slotId, init, false),
    boolSeries: (slotId, init) => getOrAllocateObjectSeries(slotId, init, "state.boolSeries", false),
    stringSeries: (slotId, init) => getOrAllocateObjectSeries(slotId, init, "state.stringSeries", ""),
    array: (slotId, capacity) => getOrAllocateArray(slotId, capacity),
    map: (slotId, capacity) => getOrAllocateMap(slotId, capacity),
    tick: {
      float: (slotId, init) => getOrAllocate("state.tick.float", slotId, init, true),
      int: (slotId, init) => getOrAllocate("state.tick.int", slotId, init, true),
      bool: (slotId, init) => getOrAllocate("state.tick.bool", slotId, init, true),
      string: (slotId, init) => getOrAllocate("state.tick.string", slotId, init, true)
    }
  };
  Object.freeze(ns.tick);
  Object.freeze(ns);
  return ns;
}

// ../runtime/dist/inputs/externalSeriesFeeds.js
function isExternalSeriesFeed(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    return false;
  return "values" in value && Array.isArray(value.values);
}
function createExternalSeriesSlots(descriptors, capacity) {
  const slots = /* @__PURE__ */ new Map();
  for (const descriptor of descriptors) {
    const buffer = new Float64RingBuffer(capacity);
    slots.set(descriptor.inputKey, {
      inputKey: descriptor.inputKey,
      feedName: descriptor.feedName,
      buffer,
      view: makeSeriesView(buffer)
    });
  }
  return slots;
}
function valueAt2(feeds, feedName, index) {
  const feed = feeds[feedName];
  if (feed === void 0)
    return Number.NaN;
  const value = feed.values[index - (feed.offset ?? 0)];
  return typeof value === "number" && Number.isFinite(value) ? value : Number.NaN;
}
function isValidOffset(offset) {
  return offset === void 0 || Number.isSafeInteger(offset) && offset >= 0;
}
function advanceExternalSeriesFeeds(slots, feeds, barIndex) {
  for (const slot of slots.values()) {
    slot.buffer.append(valueAt2(feeds, slot.feedName, barIndex));
  }
}
function replaceExternalSeriesFeedMap(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return Object.freeze({});
  }
  const out = {};
  for (const [key, feed] of Object.entries(value)) {
    if (!isExternalSeriesFeed(feed))
      continue;
    const offset = feed.offset;
    if (!isValidOffset(offset))
      continue;
    const values = feed.values.map((entry) => typeof entry === "number" && Number.isFinite(entry) ? entry : Number.NaN);
    out[key] = Object.freeze(offset === void 0 ? { values: Object.freeze(values) } : { values: Object.freeze(values), offset });
  }
  return Object.freeze(out);
}

// ../runtime/dist/inputs/resolveInputs.js
var SOURCE_FIELDS = /* @__PURE__ */ new Set([
  "open",
  "high",
  "low",
  "close",
  "hl2",
  "hlc3",
  "ohlc4",
  "hlcc4"
]);
function resolveInputs(manifest, overrides, ctx) {
  const out = {};
  for (const [key, descriptor] of Object.entries(manifest.inputs)) {
    if (descriptor.kind === "external-series") {
      if (Object.hasOwn(overrides, key) && overrides[key] !== void 0 && !isExternalSeriesFeed(overrides[key])) {
        pushInputDiagnostic(ctx, key, descriptor.kind, overrides[key]);
      }
      out[key] = ctx.externalSeriesSlots.get(key)?.view;
      continue;
    }
    const fallback2 = descriptor.defaultValue;
    if (!ctx.capabilities.inputs.has(descriptor.kind)) {
      pushUnsupportedInputDiagnostic(ctx, key, descriptor.kind);
      out[key] = fallback2;
      continue;
    }
    if (!Object.hasOwn(overrides, key) || overrides[key] === void 0) {
      out[key] = fallback2;
      continue;
    }
    const override = overrides[key];
    if (matchesDescriptor(descriptor, override)) {
      out[key] = override;
      continue;
    }
    pushInputDiagnostic(ctx, key, descriptor.kind, override);
    out[key] = fallback2;
  }
  return Object.freeze(out);
}
function matchesDescriptor(descriptor, value) {
  switch (descriptor.kind) {
    case "int":
      return typeof value === "number" && Number.isInteger(value);
    case "float":
    case "time":
    case "price":
      return typeof value === "number" && Number.isFinite(value);
    case "bool":
      return typeof value === "boolean";
    case "string":
    case "color":
    case "symbol":
    case "interval":
    case "session":
      return typeof value === "string";
    case "enum":
      return (typeof value === "string" || typeof value === "number") && descriptor.options.includes(value);
    case "source":
      return typeof value === "string" && SOURCE_FIELDS.has(value);
  }
}
function pushInputDiagnostic(ctx, key, expected, value) {
  if (ctx.diagnosedInputKeys.has(key))
    return;
  ctx.diagnosedInputKeys.add(key);
  ctx.emissions.diagnostics.push({
    kind: "diagnostic",
    severity: "warning",
    code: "input-coercion-failed",
    message: `input "${key}" expected ${expected}, got ${describeValue(value)}`,
    slotId: key,
    bar: null
  });
}
function pushUnsupportedInputDiagnostic(ctx, key, kind) {
  if (ctx.diagnosedUnsupportedInputKeys.has(key))
    return;
  ctx.diagnosedUnsupportedInputKeys.add(key);
  ctx.emissions.diagnostics.push({
    kind: "diagnostic",
    severity: "warning",
    code: "unsupported-input-kind",
    message: `Adapter does not support "${kind}" inputs; "${key}" uses its default.`,
    slotId: key,
    // Input resolution is mount-time — there is no bar to attribute it to.
    bar: null
  });
}
function describeValue(value) {
  if (value === null)
    return "null";
  if (typeof value === "number" && Number.isNaN(value))
    return "NaN";
  return typeof value;
}

// ../runtime/dist/request/bucketLtfBarsByMainContainment.js
function bucketLtfBarsByMainContainment(mainBars, ltfBars) {
  if (mainBars.length === 0)
    return [];
  const buckets = Array.from({ length: mainBars.length }, () => []);
  let mainIndex = 0;
  let ltfIndex = 0;
  while (ltfIndex < ltfBars.length && ltfBars[ltfIndex].time < mainBars[0].time) {
    ltfIndex += 1;
  }
  while (ltfIndex < ltfBars.length) {
    const ltf = ltfBars[ltfIndex];
    while (mainIndex + 1 < mainBars.length && mainBars[mainIndex + 1].time <= ltf.time) {
      mainIndex += 1;
    }
    buckets[mainIndex].push(ltf);
    ltfIndex += 1;
  }
  return buckets;
}

// ../runtime/dist/request/bucketLtfBarsCache.js
var CACHE = /* @__PURE__ */ new WeakMap();
function getOrBucket(mainBars, ltfBars) {
  let byLtf = CACHE.get(mainBars);
  if (byLtf === void 0) {
    byLtf = /* @__PURE__ */ new WeakMap();
    CACHE.set(mainBars, byLtf);
  }
  const cached = byLtf.get(ltfBars);
  if (cached !== void 0 && cached.mainLength === mainBars.length && cached.ltfLength === ltfBars.length) {
    return cached.buckets;
  }
  const buckets = bucketLtfBarsByMainContainment(mainBars, ltfBars);
  byLtf.set(ltfBars, { mainLength: mainBars.length, ltfLength: ltfBars.length, buckets });
  return buckets;
}

// ../runtime/dist/request/pushOnce.js
function pushOnce(ctx, code, slotId, interval, kind, message2) {
  const key = `${code}|${slotId}|${interval}|${kind}`;
  if (ctx.diagnosedRequestKeys.has(key))
    return;
  ctx.diagnosedRequestKeys.add(key);
  ctx.emissions.diagnostics.push({
    kind: "diagnostic",
    severity: ctx.securityRoster === void 0 ? "warning" : "error",
    code,
    message: message2,
    slotId,
    bar: ctx.barIndex()
  });
}

// ../runtime/dist/request/streamBars.js
function makeConstantStringSeries(value) {
  const target = {
    get current() {
      return value;
    },
    get length() {
      return 0;
    }
  };
  return new Proxy(Object.freeze(target), {
    get(obj, prop, receiver) {
      if (typeof prop === "string") {
        const n = Number(prop);
        if (Number.isInteger(n) && n >= 0)
          return value;
      }
      return Reflect.get(obj, prop, receiver);
    }
  });
}
function barFromStream(stream, age) {
  const open = stream.ohlcv.open.at(age);
  const high = stream.ohlcv.high.at(age);
  const low = stream.ohlcv.low.at(age);
  const close2 = stream.ohlcv.close.at(age);
  const barTime = stream.ohlcv.time.at(age);
  const rawVwap = stream.ohlcv.vwap.at(age);
  const vwap2 = Number.isFinite(rawVwap) && rawVwap > 0 ? rawVwap : void 0;
  return {
    time: barTime,
    open,
    high,
    low,
    close: close2,
    volume: stream.ohlcv.volume.at(age),
    ...vwap2 === void 0 ? {} : { vwap: vwap2 },
    symbol: stream.bar.symbol,
    interval: stream.bar.interval,
    hl2: (high + low) / 2,
    hlc3: (high + low + close2) / 3,
    ohlc4: (open + high + low + close2) / 4,
    hlcc4: (high + low + close2 + close2) / 4,
    // Anchored at this materialised bar's own `age`: a negative offset
    // reads `time.at(age - offset)` (further back in this stream's
    // history) so a snapshot bar's offsets stay relative to itself.
    point: (offset, price2) => resolveBarPoint(stream.ohlcv.time, stream.bar.interval, barTime, offset - age, price2)
  };
}
function ascendingBarsFor(ctx, stream) {
  const cached = ctx.requestSecurityAscendingBars.get(stream);
  if (cached !== void 0)
    return cached;
  const bars = [];
  for (let age = stream.ohlcv.close.length - 1; age >= 0; age -= 1) {
    bars.push(barFromStream(stream, age));
  }
  ctx.requestSecurityAscendingBars.set(stream, bars);
  return bars;
}

// ../runtime/dist/request/lowerTf.js
var EMPTY_BUCKET = Object.freeze([]);
function fallback(ctx, slotId, interval, code, message2) {
  pushOnce(ctx, code, slotId, interval, "lowerTf", message2);
  return EMPTY_BUCKET;
}
function bucketAt(ctx, slotId, interval, age) {
  if (!ctx.capabilities.multiTimeframe) {
    return fallback(ctx, slotId, interval, "multi-timeframe-not-supported", "Adapter declares multiTimeframe: false; request.lowerTf returns empty buckets");
  }
  const known = ctx.capabilities.intervals.some((descriptor) => descriptor.value === interval);
  if (!known) {
    return fallback(ctx, slotId, interval, "unsupported-interval", `Requested interval "${interval}" is not in Capabilities.intervals`);
  }
  const secondary = ctx.secondaryStreams.get(interval);
  if (secondary === void 0) {
    return fallback(ctx, slotId, interval, "unknown-secondary-stream", `Requested interval "${interval}" has no registered secondary stream`);
  }
  const mainBars = ascendingBarsFor(ctx, ctx.stream);
  const ltfBars = ascendingBarsFor(ctx, secondary);
  const buckets = getOrBucket(mainBars, ltfBars);
  const index = buckets.length - 1 - age;
  return buckets[index] ?? EMPTY_BUCKET;
}
function makeLowerTfSeries(ctx, slotId, interval) {
  const cacheKey = `${slotId}|${interval}`;
  const existing = ctx.requestLowerTfViews.get(cacheKey);
  if (existing !== void 0)
    return existing;
  const target = {
    get current() {
      return bucketAt(ctx, slotId, interval, 0);
    },
    get length() {
      return ctx.stream.ohlcv.close.length;
    }
  };
  const view = new Proxy(Object.freeze(target), {
    get(obj, prop, receiver) {
      if (typeof prop === "string") {
        const n = Number(prop);
        if (Number.isInteger(n) && n >= 0)
          return bucketAt(ctx, slotId, interval, n);
      }
      return Reflect.get(obj, prop, receiver);
    }
  });
  ctx.requestLowerTfViews.set(cacheKey, view);
  return view;
}

// ../runtime/dist/request/alignHtfSeriesToLtf.js
function alignHtfSeriesToLtf(htf, htfSeries, ltf, secondaryIsFinerThanMain2 = false) {
  const out = new Array(ltf.length);
  if (htf.length === 0 || ltf.length === 0) {
    out.fill(Number.NaN);
    return out;
  }
  if (secondaryIsFinerThanMain2) {
    return alignSecondaryFinerThanMain(htf, htfSeries, ltf, out);
  }
  let htfCursor = 0;
  let lastIdx = -1;
  for (let i = 0; i < ltf.length; i += 1) {
    const t = ltf[i].time;
    while (htfCursor < htf.length && htf[htfCursor].time <= t) {
      lastIdx = htfCursor;
      htfCursor += 1;
    }
    out[i] = lastIdx >= 0 ? htfSeries[lastIdx] : Number.NaN;
  }
  return out;
}
function alignSecondaryFinerThanMain(secondary, secondarySeries, main, out) {
  let secCursor = 0;
  let lastIdx = -1;
  for (let i = 0; i < main.length; i += 1) {
    const bound = i + 1 < main.length ? main[i + 1].time : Number.POSITIVE_INFINITY;
    while (secCursor < secondary.length && secondary[secCursor].time < bound) {
      lastIdx = secCursor;
      secCursor += 1;
    }
    out[i] = lastIdx >= 0 ? secondarySeries[lastIdx] : Number.NaN;
  }
  return out;
}

// ../runtime/dist/request/alignHtfSeriesCache.js
var CACHE2 = /* @__PURE__ */ new WeakMap();
function getOrAlign(htfBars, htfSeries, ltfBars, secondaryIsFinerThanMain2 = false) {
  let byLtf = CACHE2.get(htfBars);
  if (byLtf === void 0) {
    byLtf = /* @__PURE__ */ new WeakMap();
    CACHE2.set(htfBars, byLtf);
  }
  let bySeries = byLtf.get(ltfBars);
  if (bySeries === void 0) {
    bySeries = /* @__PURE__ */ new WeakMap();
    byLtf.set(ltfBars, bySeries);
  }
  const cached = bySeries.get(htfSeries);
  if (cached !== void 0 && cached.htfLength === htfBars.length && cached.ltfLength === ltfBars.length && cached.secondaryIsFinerThanMain === secondaryIsFinerThanMain2) {
    return cached.aligned;
  }
  const aligned = alignHtfSeriesToLtf(htfBars, htfSeries, ltfBars, secondaryIsFinerThanMain2);
  bySeries.set(htfSeries, {
    htfLength: htfBars.length,
    ltfLength: ltfBars.length,
    secondaryIsFinerThanMain: secondaryIsFinerThanMain2,
    aligned
  });
  return aligned;
}

// ../runtime/dist/views/barstateView.js
function makeBarStateView(inputs) {
  const { eventKind, barIndex, isLastBar, revises = false } = inputs;
  return Object.freeze({
    isfirst: barIndex === 0,
    islast: isLastBar,
    // Also on the step that closes a bar ticks had opened: `state.*` is back to
    // before the bar there, so what a script does once per new bar has to
    // happen again, or this bar would differ from a replayed one.
    isnew: eventKind !== "tick" || !revises,
    ishistory: eventKind === "history",
    isrealtime: eventKind === "tick" || eventKind === "forming",
    // Every step that commits. A forming close does, on its throwaway copy.
    isconfirmed: eventKind !== "tick"
  });
}

// ../runtime/dist/views/timeframeView.js
function parsePrefix(value) {
  const match = /^(\d+)/.exec(value);
  return match === null ? null : Number(match[1]);
}
var GROUP_SECONDS = Object.freeze({
  second: 1,
  minute: 60,
  hour: 3600,
  daily: 86400,
  weekly: 604800,
  monthly: 2629800,
  quarterly: 7889400,
  yearly: 31557600
});
var INTRADAY_GROUPS = /* @__PURE__ */ new Set(["second", "minute", "hour"]);
var MONTHLY_LONGER = /* @__PURE__ */ new Set(["monthly", "quarterly", "yearly"]);
function makeTimeframeView(interval, descriptor) {
  const group2 = descriptor?.group ?? "";
  const prefix = parsePrefix(interval) ?? Number.NaN;
  const unitSeconds = GROUP_SECONDS[group2] ?? Number.NaN;
  const inSeconds = Number.isFinite(prefix) && Number.isFinite(unitSeconds) ? prefix * unitSeconds : Number.NaN;
  return Object.freeze({
    period: interval,
    isintraday: INTRADAY_GROUPS.has(group2),
    isdaily: group2 === "daily",
    isweekly: group2 === "weekly",
    ismonthly: MONTHLY_LONGER.has(group2),
    inSeconds
  });
}

// ../runtime/dist/views/refreshRuntimeViews.js
function findDescriptor(intervals, interval) {
  return intervals.find((candidate) => candidate.value === interval);
}
function refreshRuntimeViews(state2, eventKind, revises = false) {
  const { runtimeContext } = state2;
  const interval = runtimeContext.stream.bar.interval;
  runtimeContext.views.barstate = makeBarStateView({
    eventKind,
    barIndex: runtimeContext.barIndex(),
    isLastBar: eventKind !== "history",
    revises
  });
  runtimeContext.views.timeframe = makeTimeframeView(interval, findDescriptor(runtimeContext.capabilities.intervals, interval));
}

// ../runtime/dist/views/symInfoView.js
var EMPTY_META = Object.freeze({});
function makeSymInfoView(payload, enabled) {
  return Object.freeze({
    ticker: enabled.has("ticker") ? payload.ticker ?? "" : "",
    type: enabled.has("type") ? payload.type ?? "custom" : "custom",
    mintick: enabled.has("mintick") ? payload.mintick ?? Number.NaN : Number.NaN,
    currency: enabled.has("currency") ? payload.currency ?? "" : "",
    basecurrency: enabled.has("basecurrency") ? payload.basecurrency ?? "" : "",
    exchange: enabled.has("exchange") ? payload.exchange ?? "" : "",
    timezone: enabled.has("timezone") ? payload.timezone ?? "" : "",
    session: enabled.has("session") ? payload.session ?? "" : "",
    meta: enabled.has("meta") ? Object.freeze({ ...payload.meta ?? {} }) : EMPTY_META
  });
}

// ../runtime/dist/views/index.js
function createRuntimeViews(opts = {}) {
  return {
    barstate: makeBarStateView({ eventKind: "history", barIndex: 0, isLastBar: false }),
    syminfo: opts.syminfo ?? makeSymInfoView({}, /* @__PURE__ */ new Set()),
    timeframe: makeTimeframeView("", void 0)
  };
}

// ../runtime/dist/request/securityRoster.js
function resolveFeedSymbol(symbol, chartSymbol, ownSymbols) {
  if (symbol === void 0 || symbol === chartSymbol)
    return void 0;
  return ownSymbols?.has(symbol) === true ? void 0 : symbol;
}
function mountSecurityRoster(roster, chartSymbol, capacity) {
  const ownSymbols = /* @__PURE__ */ new Set([...roster.ownSymbols, ""]);
  const streams = /* @__PURE__ */ new Map();
  const firstTimes = /* @__PURE__ */ new Map();
  for (const feed of roster.feeds) {
    const symbol = resolveFeedSymbol(feed.symbol, chartSymbol, ownSymbols);
    if (symbol === void 0 && feed.interval === "")
      continue;
    const key = feedKey(symbol, feed.interval);
    if (streams.has(key))
      continue;
    const stream = createStreamState({
      interval: feed.barInterval,
      capacity: symbol === void 0 ? capacity : Math.max(capacity, roster.foreignBars ?? capacity),
      symbol: symbol ?? chartSymbol
    });
    streams.set(key, stream);
    if (symbol !== void 0)
      firstTimes.set(stream, Number.NaN);
  }
  return {
    streams,
    mounted: { ownSymbols, runners: /* @__PURE__ */ new Map(), byFeed: /* @__PURE__ */ new Map(), firstTimes }
  };
}
function alignedAge(mainTimes, secondaryTimes, n, finer) {
  if (n >= mainTimes.length)
    return -1;
  const bound = finer && n === 0 ? Number.POSITIVE_INFINITY : mainTimes.at(finer ? n - 1 : n);
  const visible = (age) => {
    const time3 = secondaryTimes.at(age);
    return finer ? time3 < bound : time3 <= bound;
  };
  if (visible(0))
    return 0;
  let low = 1;
  let high = secondaryTimes.length;
  while (low < high) {
    const middle = low + high >> 1;
    if (visible(middle))
      high = middle;
    else
      low = middle + 1;
  }
  return low < secondaryTimes.length ? low : -1;
}

// ../runtime/dist/request/securityExprRunner.js
function makeFoldBar(foldStream, symbol, interval) {
  const { seriesViews } = foldStream;
  return Object.freeze({
    time: seriesViews.time,
    open: seriesViews.open,
    high: seriesViews.high,
    low: seriesViews.low,
    close: seriesViews.close,
    volume: seriesViews.volume,
    hl2: seriesViews.hl2,
    hlc3: seriesViews.hlc3,
    ohlc4: seriesViews.ohlc4,
    hlcc4: seriesViews.hlcc4,
    symbol: makeConstantStringSeries(symbol),
    interval: makeConstantStringSeries(interval)
  });
}
function buildExprContext(parent, slotId, foldStream) {
  return {
    stream: foldStream,
    stateStore: inMemoryStateStore(),
    lastPersistTime: 0,
    capabilities: parent.capabilities,
    // A throwaway bag — the callback may not emit (Task 2 forbids
    // non-`ta` refs), but an isolated queue guards if it somehow does.
    emissions: {
      plots: [],
      drawings: [],
      alerts: [],
      alertConditions: [],
      orders: [],
      logs: [],
      diagnostics: [],
      fromBar: 0,
      toBar: 0
    },
    barIndex: () => foldStream.ohlcv.close.length - 1,
    isTick: false,
    commits: false,
    drawingSlots: /* @__PURE__ */ new Map(),
    openBar: null,
    drawingSubIdCounters: /* @__PURE__ */ new Map(),
    drawingBucketCounters: { lines: 0, labels: 0, boxes: 0, polylines: 0, other: 0 },
    scriptMaxDrawings: null,
    stateSlots: /* @__PURE__ */ new Map(),
    seriesSlots: /* @__PURE__ */ new Map(),
    arraySlots: /* @__PURE__ */ new Map(),
    mapSlots: /* @__PURE__ */ new Map(),
    objectSeriesSlots: /* @__PURE__ */ new Map(),
    chartSymbol: parent.chartSymbol,
    secondaryStreams: parent.secondaryStreams,
    requestSecurityBars: /* @__PURE__ */ new Map(),
    requestSecurityAlignments: /* @__PURE__ */ new Map(),
    requestSecurityAscendingBars: /* @__PURE__ */ new Map(),
    requestLowerTfViews: /* @__PURE__ */ new Map(),
    diagnosedRequestKeys: /* @__PURE__ */ new Set(),
    diagnosedTzKeys: /* @__PURE__ */ new Set(),
    sessionCalendar: parent.sessionCalendar,
    diagnosedOrderSlots: /* @__PURE__ */ new Set(),
    pendingOrders: [],
    orderPosition: FLAT_ORDER_POSITION,
    logBudget: 0,
    logBudgetExceededDiagnosed: false,
    resolvedInputs: parent.resolvedInputs,
    externalSeriesFeeds: parent.externalSeriesFeeds,
    externalSeriesSlots: parent.externalSeriesSlots,
    defaultPane: parent.defaultPane,
    scriptPane: parent.scriptPane,
    plotOverrides: Object.freeze({}),
    diagnosedInputKeys: /* @__PURE__ */ new Set(),
    diagnosedUnsupportedInputKeys: /* @__PURE__ */ new Set(),
    views: createRuntimeViews(),
    slotIdPrefix: `security:${slotId}/`
  };
}
function createSecurityExprRunner(args) {
  const { slotId, symbol, interval, capacity, outputCapacity = capacity, parent } = args;
  const foldStream = createStreamState({ interval, capacity, symbol });
  return {
    slotId,
    interval,
    foldStream,
    foldBar: makeFoldBar(foldStream, symbol, interval),
    ctx: buildExprContext(parent, slotId, foldStream),
    output: new Float64RingBuffer(outputCapacity),
    processedHtfCount: 0
  };
}
function buildSecurityExprRunners(manifest, parent, capacity) {
  const bySlot = /* @__PURE__ */ new Map();
  const byFeed = /* @__PURE__ */ new Map();
  for (const descriptor of manifest.securityExpressions ?? []) {
    const resolved = resolveFeedSymbol(descriptor.symbol, parent.chartSymbol);
    const key = feedKey(resolved, descriptor.interval);
    const runner = createSecurityExprRunner({
      slotId: descriptor.slotId,
      symbol: descriptor.symbol ?? parent.chartSymbol,
      interval: descriptor.interval,
      capacity,
      parent
    });
    bySlot.set(descriptor.slotId, runner);
    const list = byFeed.get(key);
    if (list === void 0) {
      byFeed.set(key, [runner]);
    } else {
      list.push(runner);
    }
  }
  return { bySlot, byFeed };
}
function sampleOutput(result) {
  return typeof result === "number" ? result : result.current;
}
function evaluate(runner, callback, commit) {
  const previous = ACTIVE_RUNTIME_CONTEXT.current;
  ACTIVE_RUNTIME_CONTEXT.current = runner.ctx;
  runner.ctx.commits = commit;
  advanceSeriesSlots(runner.ctx);
  try {
    return sampleOutput(callback(runner.foldBar));
  } finally {
    if (commit)
      commitSeriesSlots(runner.ctx);
    ACTIVE_RUNTIME_CONTEXT.current = previous;
  }
}
function foldBar(runner, bar, commit) {
  if (runner.callback === void 0)
    return;
  const opensBar = runner.foldStream.forming === null;
  writeBar(runner.foldStream, bar, commit, () => [runner.output, runner.ctx.seriesSlots]);
  runner.output.append(sample(runner, runner.callback, bar.time, commit));
  if (opensBar)
    runner.processedHtfCount += 1;
}
function sample(runner, callback, time3, commit) {
  const { failures, output } = runner;
  if (failures === void 0)
    return evaluate(runner, callback, commit);
  failures.delete(time3);
  try {
    return evaluate(runner, callback, commit);
  } catch (error) {
    failures.set(time3, { error });
    if (failures.size > output.capacity) {
      for (const oldest of failures.keys()) {
        failures.delete(oldest);
        break;
      }
    }
    return Number.NaN;
  }
}
function driveSecurityExpressions(parent, streamKey, bar, commit) {
  const runners = parent.securityExprRunnersByFeed?.get(streamKey);
  if (runners === void 0)
    return;
  for (const runner of runners)
    foldBar(runner, bar, commit);
}
function captureAndCatchUp(runner, expr, secondary) {
  if (runner.callback === void 0)
    runner.callback = expr;
  const length = secondary.ohlcv.close.length;
  while (runner.processedHtfCount < length) {
    const age = length - 1 - runner.processedHtfCount;
    const commit = age > 0 || secondary.forming === null;
    foldBar(runner, barFromStream(secondary, age), commit);
  }
}
function ascendingValues(buffer) {
  const values = [];
  for (let age = buffer.length - 1; age >= 0; age -= 1) {
    values.push(buffer.at(age));
  }
  return values;
}

// ../runtime/dist/request/security.js
var NUMERIC_SOURCE_KEYS = Object.freeze([
  "time",
  "open",
  "high",
  "low",
  "close",
  "volume",
  "hl2",
  "hlc3",
  "ohlc4",
  "hlcc4"
]);
function makeSeries(current) {
  return Object.freeze({ current, length: 0 });
}
function makeNanSecurityBar() {
  const nanNumberSeries = makeSeries(Number.NaN);
  const nanStringSeries = makeSeries("");
  return Object.freeze({
    time: nanNumberSeries,
    open: nanNumberSeries,
    high: nanNumberSeries,
    low: nanNumberSeries,
    close: nanNumberSeries,
    volume: nanNumberSeries,
    hl2: nanNumberSeries,
    hlc3: nanNumberSeries,
    ohlc4: nanNumberSeries,
    hlcc4: nanNumberSeries,
    symbol: nanStringSeries,
    interval: nanStringSeries
  });
}
function seriesAscending(stream, sourceKey) {
  const values = [];
  const source = stream.ohlcv[sourceKey];
  for (let age = source.length - 1; age >= 0; age -= 1) {
    values.push(source.at(age));
  }
  return values;
}
function alignmentKey(slotId, feed, sourceKey) {
  return `${slotId}|${feed}|${sourceKey}`;
}
function intervalSecondsForValue(ctx, value) {
  if (value === "")
    return void 0;
  const registered = ctx.capabilities.intervals.find((descriptor2) => descriptor2.value === value);
  const descriptor = registered ?? { value, label: value, group: "" };
  try {
    return intervalToSeconds(descriptor);
  } catch {
    return void 0;
  }
}
function secondaryIsFinerThanMain(ctx, secondaryInterval) {
  const mainSeconds = intervalSecondsForValue(ctx, ctx.stream.bar.interval);
  const secondarySeconds = intervalSecondsForValue(ctx, secondaryInterval);
  if (mainSeconds === void 0 || secondarySeconds === void 0)
    return false;
  return secondarySeconds < mainSeconds;
}
function alignedSeries(ctx, slotId, feed, sourceKey, secondary, finer) {
  const key = alignmentKey(slotId, feed, sourceKey);
  const existing = ctx.requestSecurityAlignments.get(key);
  if (existing !== void 0)
    return existing;
  const htfBars = ascendingBarsFor(ctx, secondary);
  const ltfBars = ascendingBarsFor(ctx, ctx.stream);
  const aligned = getOrAlign(htfBars, seriesAscending(secondary, sourceKey), ltfBars, finer);
  ctx.requestSecurityAlignments.set(key, aligned);
  return aligned;
}
function makeMainAlignedProxy(ctx, read) {
  const target = {
    get current() {
      return read(0);
    },
    get length() {
      return ctx.stream.ohlcv.close.length;
    }
  };
  return new Proxy(Object.freeze(target), {
    get(obj, prop, receiver) {
      if (typeof prop === "string") {
        const n = Number(prop);
        if (Number.isInteger(n) && n >= 0)
          return read(n);
      }
      return Reflect.get(obj, prop, receiver);
    }
  });
}
function makeAlignedSeriesProxy(ctx, produce) {
  return makeMainAlignedProxy(ctx, (n) => {
    const aligned = produce();
    const value = aligned[aligned.length - 1 - n];
    return value === void 0 ? Number.NaN : value;
  });
}
function makeRingSeriesProxy(ctx, slotId, feed, secondary, values, finer) {
  return makeMainAlignedProxy(ctx, (n) => {
    const mainTimes = ctx.stream.ohlcv.time;
    const age = alignedAge(mainTimes, secondary.ohlcv.time, n, finer);
    if (age >= 0)
      return values.at(age);
    const first = ctx.securityRoster?.firstTimes.get(secondary) ?? Number.NaN;
    if (first <= mainTimes.at(n)) {
      const kept = secondary.ohlcv.time.capacity;
      pushOnce(ctx, "lookback-exceeded", slotId, feed, "security", `Feed "${feed}" keeps ${kept} bars, and the one ${n} chart bars back is older`);
    }
    return Number.NaN;
  });
}
function makeAlignedNumberSeries(ctx, slotId, feed, sourceKey, secondary, finer) {
  if (ctx.securityRoster !== void 0) {
    return makeRingSeriesProxy(ctx, slotId, feed, secondary, secondary.ohlcv[sourceKey], finer);
  }
  return makeAlignedSeriesProxy(ctx, () => alignedSeries(ctx, slotId, feed, sourceKey, secondary, finer));
}
function makeLiveSecurityBar(ctx, slotId, feed, secondary) {
  const finer = secondaryIsFinerThanMain(ctx, secondary.interval);
  const numeric = /* @__PURE__ */ new Map();
  for (const key of NUMERIC_SOURCE_KEYS) {
    numeric.set(key, makeAlignedNumberSeries(ctx, slotId, feed, key, secondary, finer));
  }
  return Object.freeze({
    time: numeric.get("time") ?? makeSeries(Number.NaN),
    open: numeric.get("open") ?? makeSeries(Number.NaN),
    high: numeric.get("high") ?? makeSeries(Number.NaN),
    low: numeric.get("low") ?? makeSeries(Number.NaN),
    close: numeric.get("close") ?? makeSeries(Number.NaN),
    volume: numeric.get("volume") ?? makeSeries(Number.NaN),
    hl2: numeric.get("hl2") ?? makeSeries(Number.NaN),
    hlc3: numeric.get("hlc3") ?? makeSeries(Number.NaN),
    ohlc4: numeric.get("ohlc4") ?? makeSeries(Number.NaN),
    hlcc4: numeric.get("hlcc4") ?? makeSeries(Number.NaN),
    symbol: makeConstantStringSeries(secondary.bar.symbol),
    interval: makeConstantStringSeries(secondary.interval)
  });
}
function makeMainPassthroughSecurityBar(ctx) {
  const v = ctx.stream.seriesViews;
  return Object.freeze({
    time: v.time,
    open: v.open,
    high: v.high,
    low: v.low,
    close: v.close,
    volume: v.volume,
    hl2: v.hl2,
    hlc3: v.hlc3,
    ohlc4: v.ohlc4,
    hlcc4: v.hlcc4,
    symbol: makeConstantStringSeries(ctx.stream.bar.symbol),
    interval: makeConstantStringSeries(ctx.stream.bar.interval)
  });
}
var MULTI_SYMBOL_MSG = "Adapter declares multiSymbol: false; request.security for a different symbol returns NaN";
function isKnownInterval(ctx, interval) {
  return interval === "" || ctx.securityRoster !== void 0 || ctx.capabilities.intervals.some((descriptor) => descriptor.value === interval);
}
function noStreamMessage(ctx, feed, interval) {
  return ctx.securityRoster === void 0 ? `Requested interval "${interval}" has no registered secondary stream` : `Requested feed "${feed}" is not one the host supplies: ${[...ctx.secondaryStreams.keys()].join(", ")}`;
}
function fallbackNaN(ctx, cacheKey, slotId, feed, code, message2) {
  pushOnce(ctx, code, slotId, feed, "security", message2);
  const bar = makeNanSecurityBar();
  ctx.requestSecurityBars.set(cacheKey, bar);
  return bar;
}
function makeSecurityBar(ctx, slotId, symbol, interval) {
  const feed = feedKey(symbol, interval);
  const cacheKey = `${slotId}|${feed}`;
  const existing = ctx.requestSecurityBars.get(cacheKey);
  if (existing !== void 0)
    return existing;
  if (symbol === void 0 && interval === "") {
    const bar2 = makeMainPassthroughSecurityBar(ctx);
    ctx.requestSecurityBars.set(cacheKey, bar2);
    return bar2;
  }
  if (symbol !== void 0 && !ctx.capabilities.multiSymbol) {
    return fallbackNaN(ctx, cacheKey, slotId, feed, "multi-symbol-not-supported", MULTI_SYMBOL_MSG);
  }
  if (!ctx.capabilities.multiTimeframe) {
    return fallbackNaN(ctx, cacheKey, slotId, feed, "multi-timeframe-not-supported", "Adapter declares multiTimeframe: false; request.security returns NaN");
  }
  if (!isKnownInterval(ctx, interval)) {
    return fallbackNaN(ctx, cacheKey, slotId, feed, "unsupported-interval", `Requested interval "${interval}" is not in Capabilities.intervals`);
  }
  const secondary = ctx.secondaryStreams.get(feed);
  if (secondary === void 0) {
    return fallbackNaN(ctx, cacheKey, slotId, feed, "unknown-secondary-stream", noStreamMessage(ctx, feed, interval));
  }
  const bar = makeLiveSecurityBar(ctx, slotId, feed, secondary);
  ctx.requestSecurityBars.set(cacheKey, bar);
  return bar;
}
function makeNanNumberSeries() {
  return makeSeries(Number.NaN);
}
function resolveSecondaryOrDiagnose(ctx, slotId, feed, interval, isDifferentSymbol) {
  if (isDifferentSymbol && !ctx.capabilities.multiSymbol) {
    pushOnce(ctx, "multi-symbol-not-supported", slotId, feed, "security", MULTI_SYMBOL_MSG);
    return void 0;
  }
  if (!ctx.capabilities.multiTimeframe) {
    pushOnce(ctx, "multi-timeframe-not-supported", slotId, feed, "security", "Adapter declares multiTimeframe: false; request.security returns NaN");
    return void 0;
  }
  if (!isKnownInterval(ctx, interval)) {
    pushOnce(ctx, "unsupported-interval", slotId, feed, "security", `Requested interval "${interval}" is not in Capabilities.intervals`);
    return void 0;
  }
  const secondary = ctx.secondaryStreams.get(feed);
  if (secondary === void 0) {
    pushOnce(ctx, "unknown-secondary-stream", slotId, feed, "security", noStreamMessage(ctx, feed, interval));
  }
  return secondary;
}
function makeSecurityExprSeries(ctx, runner, feed, isDifferentSymbol) {
  const cacheKey = `${runner.slotId}|${feed}`;
  const cache = ctx.requestSecurityExprSeries;
  const existing = cache?.get(cacheKey);
  if (existing !== void 0)
    return existing;
  const secondary = resolveSecondaryOrDiagnose(ctx, runner.slotId, feed, runner.interval, isDifferentSymbol);
  const finer = secondaryIsFinerThanMain(ctx, runner.interval);
  const series = secondary === void 0 ? makeNanNumberSeries() : makeAlignedSeriesProxy(ctx, () => getOrAlign(ascendingBarsFor(ctx, secondary), ascendingValues(runner.output), ascendingBarsFor(ctx, ctx.stream), finer));
  cache?.set(cacheKey, series);
  return series;
}
function makeRosterExprSeries(ctx, roster, slotId, symbol, interval, expr) {
  const feed = feedKey(symbol, interval);
  const source = feed === "" ? ctx.stream : resolveSecondaryOrDiagnose(ctx, slotId, feed, interval, symbol !== void 0);
  if (source === void 0)
    return makeNanNumberSeries();
  const key = `${ctx.slotIdPrefix ?? ""}${slotId}|${feed}`;
  const finer = secondaryIsFinerThanMain(ctx, source.interval);
  let runner = roster.runners.get(key);
  if (runner === void 0) {
    const mounted = createSecurityExprRunner({
      slotId,
      symbol: source.bar.symbol,
      interval: source === ctx.stream ? source.bar.interval : source.interval,
      capacity: ctx.stream.ohlcv.close.capacity,
      outputCapacity: source.ohlcv.close.capacity,
      parent: ctx
    });
    runner = {
      ...mounted,
      failures: /* @__PURE__ */ new Map(),
      series: makeRingSeriesProxy(ctx, slotId, feed, source, mounted.output, finer)
    };
    roster.runners.set(key, runner);
    roster.byFeed.set(feed, [...roster.byFeed.get(feed) ?? [], runner]);
  }
  captureAndCatchUp(runner, expr, source);
  throwFailure(runner, source.ohlcv.time.at(alignedAge(ctx.stream.ohlcv.time, source.ohlcv.time, 0, finer)), ctx.stream.bar.time);
  return runner.series;
}
function throwFailure(runner, readTime, mainTime) {
  let found;
  for (const [time3, failure] of runner.failures) {
    if (!(time3 <= readTime))
      continue;
    failure.thrownAt ?? (failure.thrownAt = mainTime);
    if (time3 === readTime || failure.thrownAt === mainTime)
      found ?? (found = failure);
  }
  if (found !== void 0)
    throw found.error;
}

// ../runtime/dist/request/requestNamespace.js
function getCtx2(name) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error(`${name} called outside an active script step`);
  }
  return ctx;
}
function security2(slotId, opts, expr) {
  const ctx = getCtx2("request.security");
  const roster = ctx.securityRoster;
  const symbol = resolveFeedSymbol(opts.symbol, ctx.chartSymbol, roster?.ownSymbols);
  if (roster !== void 0 && expr !== void 0) {
    return makeRosterExprSeries(ctx, roster, slotId, symbol, opts.interval, expr);
  }
  const feed = feedKey(symbol, opts.interval);
  const runner = ctx.securityExprRunners?.get(slotId);
  if (runner === void 0) {
    return makeSecurityBar(ctx, slotId, symbol, opts.interval);
  }
  if (expr !== void 0) {
    const secondary = ctx.secondaryStreams.get(feed);
    if (secondary !== void 0)
      captureAndCatchUp(runner, expr, secondary);
  }
  return makeSecurityExprSeries(ctx, runner, feed, symbol !== void 0);
}
function lowerTf2(slotId, opts) {
  const ctx = getCtx2("request.lowerTf");
  return makeLowerTfSeries(ctx, slotId, opts.interval);
}
function buildRequestNamespace() {
  const ns = Object.freeze({ security: security2, lowerTf: lowerTf2 });
  return ns;
}

// ../runtime/dist/dep/DepOutputStore.js
var ENTRY_KEY_SEP = "\0";
function entryKey(producerId, title) {
  return `${producerId}${ENTRY_KEY_SEP}${title}`;
}
function createDepOutputStore(args) {
  const capacity = Math.max(1, args.capacity);
  const entries = /* @__PURE__ */ new Map();
  for (const producer of args.producers) {
    for (const output of producer.outputs) {
      const key = entryKey(producer.producerId, output.title);
      if (entries.has(key))
        continue;
      const buffer = new Float64RingBuffer(capacity);
      entries.set(key, { buffer, view: makeSeriesView(buffer) });
    }
  }
  function lookup(producerId, title) {
    const entry = entries.get(entryKey(producerId, title));
    if (entry === void 0) {
      throw new Error(`dep output "${producerId}.${title}" is not declared`);
    }
    return entry;
  }
  return Object.freeze({
    push(producerId, title, value) {
      lookup(producerId, title).buffer.append(value);
    },
    read(producerId, title) {
      return lookup(producerId, title).view;
    },
    buffers() {
      return [...entries.values()].map((entry) => entry.buffer);
    },
    beginBar() {
    },
    dispose() {
      for (const entry of entries.values()) {
        entry.buffer.reset();
      }
      entries.clear();
    }
  });
}

// ../adapter-kit/dist/capabilities/capabilities.js
var PHASE_5_PLOT_KINDS = Object.freeze([
  "line",
  "step-line",
  "horizontal-line",
  "histogram",
  "area",
  "filled-band",
  "label",
  "marker",
  "shape",
  "character",
  "arrow",
  "candle-override",
  "bar-override",
  "bg-color",
  "bar-color",
  "horizontal-histogram"
]);

// ../adapter-kit/dist/validation/validateEmission.js
var VALID_PLOT_STYLE_KINDS = /* @__PURE__ */ new Set([
  "line",
  "step-line",
  "horizontal-line",
  "histogram",
  "columns",
  "area",
  "filled-band",
  "label",
  "marker",
  "shape",
  "character",
  "arrow",
  "candle-override",
  "bar-override",
  "bg-color",
  "bar-color",
  "horizontal-histogram",
  "candle",
  "ohlc-bar"
]);
var VALID_LINE_STYLES = /* @__PURE__ */ new Set(["solid", "dashed", "dotted"]);
var VALID_MARKER_SHAPES = /* @__PURE__ */ new Set([
  "circle",
  "triangle-up",
  "triangle-down",
  "square",
  "diamond"
]);
var VALID_SHAPE_GLYPHS = /* @__PURE__ */ new Set([
  "circle",
  "triangle-up",
  "triangle-down",
  "square",
  "diamond",
  "cross",
  "xcross",
  "flag"
]);
var VALID_PLOT_LOCATIONS = /* @__PURE__ */ new Set(["above", "below", "absolute"]);
var VALID_ARROW_DIRECTIONS = /* @__PURE__ */ new Set(["up", "down"]);
var VALID_LABEL_POSITIONS = /* @__PURE__ */ new Set(["above", "below", "anchor"]);
var MAX_LABEL_LENGTH = 128;
var VALID_ALERT_SEVERITIES = /* @__PURE__ */ new Set(["info", "warning", "critical"]);
var VALID_LOG_LEVELS = /* @__PURE__ */ new Set(["info", "warn", "error"]);
var VALID_ALERT_CHANNELS = /* @__PURE__ */ new Set([
  "log",
  "toast",
  "webhook",
  "email",
  "sms",
  "push"
]);
var ORDER_ACTION_PRESENCE = {
  buy: true,
  sell: true,
  close: true
};
var VALID_ORDER_ACTIONS = new Set(Object.keys(ORDER_ACTION_PRESENCE));
var VALID_DIAGNOSTIC_SEVERITIES = /* @__PURE__ */ new Set(["info", "warning", "error"]);
var VALID_DRAWING_KINDS = new Set(DRAWING_KINDS);
var VALID_DRAWING_OPS = /* @__PURE__ */ new Set(["create", "update", "remove"]);
var DIAGNOSTIC_CODE_PRESENCE = {
  "unsupported-plot-kind": true,
  "unsupported-drawing-kind": true,
  "unsupported-alert-channel": true,
  "unsupported-pane": true,
  "unsupported-interval": true,
  "unsupported-orders": true,
  "unsupported-input-kind": true,
  "multi-timeframe-not-supported": true,
  "multi-symbol-not-supported": true,
  "unknown-secondary-stream": true,
  "stale-bar-event": true,
  "lookback-exceeded": true,
  "drawing-budget-exceeded": true,
  "dropped-by-policy": true,
  "input-coercion-failed": true,
  "alert-conditions-not-supported": true,
  "unknown-alert-condition": true,
  "alert-rate-limited": true,
  "runtime-cpu-budget-exceeded": true,
  "runtime-memory-budget-exceeded": true,
  "runtime-log-budget-exceeded": true,
  "malformed-log-meta": true,
  "runtime-error-thrown": true,
  "session-info-missing": true,
  "tz-dst-unsupported": true,
  "fixed-range-inverted": true,
  "support-resistance-bar-skipped": true,
  "support-resistance-reset": true,
  "state-snapshot-restored": true,
  "state-snapshot-future-dated": true,
  "state-snapshot-malformed": true,
  "state-snapshot-save-failed": true,
  "malformed-emission": true,
  "dep-error": true,
  "dep-cycle": true,
  "dep-unknown-output": true,
  "dep-invalid-input-override": true,
  "dep-dynamic": true,
  "dep-output-not-titled": true
};
var VALID_DIAGNOSTIC_CODES = new Set(Object.keys(DIAGNOSTIC_CODE_PRESENCE));
function bad(message2, code = "malformed-emission") {
  return { ok: false, code, message: message2 };
}
function isPlainObject(v) {
  if (typeof v !== "object" || v === null)
    return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}
function isFiniteNumber(v) {
  return typeof v === "number" && Number.isFinite(v);
}
function isNonNegativeInteger(v) {
  return typeof v === "number" && Number.isInteger(v) && v >= 0;
}
function isNonEmptyString(v) {
  return typeof v === "string" && v.length > 0;
}
function walkMeta(v, path2) {
  if (v === null)
    return { ok: true };
  const t = typeof v;
  if (t === "boolean" || t === "string")
    return { ok: true };
  if (t === "number") {
    if (!Number.isFinite(v)) {
      return bad(`${path2}: non-finite number`);
    }
    return { ok: true };
  }
  if (t === "undefined")
    return bad(`${path2}: undefined values are forbidden`);
  if (t === "bigint")
    return bad(`${path2}: bigint is forbidden`);
  if (t === "function")
    return bad(`${path2}: function is forbidden`);
  if (t === "symbol")
    return bad(`${path2}: symbol is forbidden`);
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) {
      const r = walkMeta(v[i], `${path2}[${i}]`);
      if (!r.ok)
        return r;
    }
    return { ok: true };
  }
  if (!isPlainObject(v)) {
    return bad(`${path2}: only plain objects are allowed`);
  }
  for (const key of Object.keys(v)) {
    let child;
    try {
      child = Reflect.get(v, key);
    } catch {
      return bad(`${path2}.${key}: getter threw during traversal`);
    }
    const r = walkMeta(child, `${path2}.${key}`);
    if (!r.ok)
      return r;
  }
  return { ok: true };
}
function validateLineLikeStyle(style) {
  const lineWidth = style.lineWidth;
  if (!isFiniteNumber(lineWidth) || lineWidth <= 0) {
    return bad("style.lineWidth: must be a finite positive number");
  }
  const lineStyle = style.lineStyle;
  if (typeof lineStyle !== "string" || !VALID_LINE_STYLES.has(lineStyle)) {
    return bad(`style.lineStyle: '${String(lineStyle)}' is not a valid line style`);
  }
  return { ok: true };
}
function validateAreaStyle(style) {
  const lineCheck = validateLineLikeStyle(style);
  if (!lineCheck.ok)
    return lineCheck;
  const fillAlpha = style.fillAlpha;
  if (!isFiniteNumber(fillAlpha) || fillAlpha < 0 || fillAlpha > 1) {
    return bad("style.fillAlpha: must be a finite number in [0, 1]");
  }
  return { ok: true };
}
function validateHistogramStyle(style) {
  const baseline = style.baseline;
  if (!isFiniteNumber(baseline)) {
    return bad("style.baseline: must be a finite number");
  }
  return { ok: true };
}
function validateColumnsStyle(style) {
  const baseline = validateHistogramStyle(style);
  if (!baseline.ok)
    return baseline;
  const lineWidth = style.lineWidth;
  return !isFiniteNumber(lineWidth) || lineWidth <= 0 ? bad("style.lineWidth: must be a finite positive number") : { ok: true };
}
function validateFilledBandStyle(style) {
  const upper = style.upper;
  if (upper !== null && !isFiniteNumber(upper)) {
    return bad("style.upper: must be a finite number or null");
  }
  const lower = style.lower;
  if (lower !== null && !isFiniteNumber(lower)) {
    return bad("style.lower: must be a finite number or null");
  }
  if (upper === null && lower === null) {
    return bad("style.upper / style.lower: at least one bound must be non-null");
  }
  const alpha = style.alpha;
  if (!isFiniteNumber(alpha) || alpha < 0 || alpha > 1) {
    return bad("style.alpha: must be a finite number in [0, 1]");
  }
  return { ok: true };
}
function validateLabelStyle(style) {
  const text2 = style.text;
  if (typeof text2 !== "string" || text2.length === 0) {
    return bad("style.text: must be a non-empty string");
  }
  if (text2.length > MAX_LABEL_LENGTH) {
    return bad(`style.text: must be at most ${MAX_LABEL_LENGTH} characters`);
  }
  const position2 = style.position;
  if (typeof position2 !== "string" || !VALID_LABEL_POSITIONS.has(position2)) {
    return bad(`style.position: '${String(position2)}' is not a valid label position`);
  }
  return { ok: true };
}
function validateMarkerStyle(style) {
  const shape = style.shape;
  if (typeof shape !== "string" || !VALID_MARKER_SHAPES.has(shape)) {
    return bad(`style.shape: '${String(shape)}' is not a valid marker shape`);
  }
  const size = style.size;
  if (!isFiniteNumber(size) || size <= 0) {
    return bad("style.size: must be a finite positive number");
  }
  return { ok: true };
}
function validateOptionalLocation(style) {
  const location = style.location;
  if (location !== void 0 && (typeof location !== "string" || !VALID_PLOT_LOCATIONS.has(location))) {
    return bad(`style.location: '${String(location)}' is not a valid plot location`);
  }
  return { ok: true };
}
function validatePlotShapeStyle(style) {
  const shape = style.shape;
  if (typeof shape !== "string" || !VALID_SHAPE_GLYPHS.has(shape)) {
    return bad(`style.shape: '${String(shape)}' is not a valid shape glyph`);
  }
  const size = style.size;
  if (!isFiniteNumber(size) || size <= 0) {
    return bad("style.size: must be a finite positive number");
  }
  const location = validateOptionalLocation(style);
  if (!location.ok)
    return location;
  if (style.text !== void 0 && typeof style.text !== "string") {
    return bad("style.text: must be a string");
  }
  return validateOptionalColor(style.textColor, "style.textColor");
}
function validateCharacterStyle(style) {
  const char = style.char;
  if (typeof char !== "string" || char.length === 0) {
    return bad("style.char: must be a non-empty string");
  }
  const size = style.size;
  if (!isFiniteNumber(size) || size <= 0) {
    return bad("style.size: must be a finite positive number");
  }
  return validateOptionalLocation(style);
}
function validateArrowStyle(style) {
  const direction = style.direction;
  if (typeof direction !== "string" || !VALID_ARROW_DIRECTIONS.has(direction)) {
    return bad(`style.direction: '${String(direction)}' is not a valid arrow direction`);
  }
  const size = style.size;
  if (!isFiniteNumber(size) || size <= 0) {
    return bad("style.size: must be a finite positive number");
  }
  return { ok: true };
}
function validateColor(value, path2) {
  if (typeof value !== "string" || value.length === 0) {
    return bad(`${path2}: must be a non-empty string`);
  }
  return { ok: true };
}
function validateCandleOverrideStyle(style) {
  const bull = validateColor(style.bull, "style.bull");
  if (!bull.ok)
    return bull;
  const bear = validateColor(style.bear, "style.bear");
  if (!bear.ok)
    return bear;
  if (style.doji !== void 0) {
    return validateColor(style.doji, "style.doji");
  }
  return { ok: true };
}
function validateSingleColorStyle(style, path2) {
  return validateColor(style.color, path2);
}
function validateOptionalColor(value, path2) {
  if (value === void 0)
    return { ok: true };
  return validateColor(value, path2);
}
var OHLC_QUAD_FIELDS = ["open", "high", "low", "close"];
function validateOhlcQuad(style) {
  let finiteCount = 0;
  let nullCount = 0;
  for (const name of OHLC_QUAD_FIELDS) {
    const value = style[name];
    if (value === null) {
      nullCount += 1;
    } else if (isFiniteNumber(value)) {
      finiteCount += 1;
    } else {
      return bad(`style.${name}: must be a finite number or null`);
    }
  }
  if (nullCount > 0 && finiteCount > 0) {
    return bad("style.{open,high,low,close}: all four must be finite together or all null");
  }
  return { ok: true };
}
function validateCandleStyle(style) {
  const quad = validateOhlcQuad(style);
  if (!quad.ok)
    return quad;
  const bull = validateColor(style.bull, "style.bull");
  if (!bull.ok)
    return bull;
  const bear = validateColor(style.bear, "style.bear");
  if (!bear.ok)
    return bear;
  const doji = validateOptionalColor(style.doji, "style.doji");
  if (!doji.ok)
    return doji;
  const wick = validateOptionalColor(style.wickColor, "style.wickColor");
  if (!wick.ok)
    return wick;
  return validateOptionalColor(style.borderColor, "style.borderColor");
}
function validateOhlcBarStyle(style) {
  const quad = validateOhlcQuad(style);
  if (!quad.ok)
    return quad;
  const color2 = validateColor(style.color, "style.color");
  if (!color2.ok)
    return color2;
  const upColor = validateOptionalColor(style.upColor, "style.upColor");
  if (!upColor.ok)
    return upColor;
  return validateOptionalColor(style.downColor, "style.downColor");
}
function validateBgColorStyle(style) {
  const color2 = validateSingleColorStyle(style, "style.color");
  if (!color2.ok)
    return color2;
  const transp = style.transp;
  if (transp !== void 0 && (!isFiniteNumber(transp) || transp < 0 || transp > 100)) {
    return bad("style.transp: must be a finite number in [0, 100]");
  }
  return { ok: true };
}
function validateHorizontalHistogramStyle(style) {
  const buckets = style.buckets;
  if (!Array.isArray(buckets)) {
    return bad("style.buckets: must be an array");
  }
  for (let i = 0; i < buckets.length; i++) {
    const bucket = buckets[i];
    if (!isPlainObject(bucket)) {
      return bad(`style.buckets[${i}]: must be an object`);
    }
    if (!isFiniteNumber(bucket.price)) {
      return bad(`style.buckets[${i}].price: must be a finite number`);
    }
    if (!isFiniteNumber(bucket.volume) || bucket.volume < 0) {
      return bad(`style.buckets[${i}].volume: must be a finite non-negative number`);
    }
    if (bucket.color !== void 0) {
      const color2 = validateColor(bucket.color, `style.buckets[${i}].color`);
      if (!color2.ok)
        return color2;
    }
  }
  return { ok: true };
}
function validatePlotStyle(style) {
  if (!isPlainObject(style))
    return bad("style: not an object");
  const kind = style.kind;
  if (typeof kind !== "string" || !VALID_PLOT_STYLE_KINDS.has(kind)) {
    return bad(`style.kind: '${String(kind)}' is not a known plot kind`);
  }
  switch (kind) {
    case "line":
    case "step-line":
    case "horizontal-line":
      return validateLineLikeStyle(style);
    case "histogram":
      return validateHistogramStyle(style);
    case "columns":
      return validateColumnsStyle(style);
    case "area":
      return validateAreaStyle(style);
    case "filled-band":
      return validateFilledBandStyle(style);
    case "label":
      return validateLabelStyle(style);
    case "marker":
      return validateMarkerStyle(style);
    case "shape":
      return validatePlotShapeStyle(style);
    case "character":
      return validateCharacterStyle(style);
    case "arrow":
      return validateArrowStyle(style);
    case "candle-override":
      return validateCandleOverrideStyle(style);
    case "candle":
      return validateCandleStyle(style);
    case "ohlc-bar":
      return validateOhlcBarStyle(style);
    case "bar-override":
    case "bar-color":
      return validateSingleColorStyle(style, "style.color");
    case "bg-color":
      return validateBgColorStyle(style);
    case "horizontal-histogram":
      return validateHorizontalHistogramStyle(style);
    /* v8 ignore next 2 -- kind is already gated by VALID_PLOT_STYLE_KINDS */
    default:
      return bad(`style.kind: '${kind}' has no validator`);
  }
}
function validatePlotEmission(e) {
  if (!isNonEmptyString(e.slotId))
    return bad("plot.slotId: must be a non-empty string");
  if (typeof e.title !== "string")
    return bad("plot.title: must be a string");
  const styleResult = validatePlotStyle(e.style);
  if (!styleResult.ok)
    return styleResult;
  if (!isNonNegativeInteger(e.bar)) {
    return bad("plot.bar: must be a non-negative integer");
  }
  if (!isFiniteNumber(e.time))
    return bad("plot.time: must be a finite number");
  const value = e.value;
  if (value !== null && !isFiniteNumber(value)) {
    return bad("plot.value: must be a finite number or null");
  }
  const colorValue = e.colorValue;
  if (colorValue !== void 0 && colorValue !== null) {
    const cv = validateColor(colorValue, "plot.colorValue");
    if (!cv.ok)
      return cv;
  }
  const color2 = e.color;
  if (color2 !== null && typeof color2 !== "string") {
    return bad("plot.color: must be a string or null");
  }
  if (!isPlainObject(e.meta))
    return bad("plot.meta: must be a plain object");
  const metaResult = walkMeta(e.meta, "plot.meta");
  if (!metaResult.ok)
    return metaResult;
  if (typeof e.pane !== "string")
    return bad("plot.pane: must be a string");
  if (e.visible !== void 0 && typeof e.visible !== "boolean") {
    return bad("plot.visible: must be a boolean");
  }
  if (e.xShift !== void 0 && !Number.isInteger(e.xShift)) {
    return bad("plot.xShift: must be an integer");
  }
  if (e.z !== void 0 && !isFiniteNumber(e.z)) {
    return bad("plot.z: must be a finite number");
  }
  return { ok: true };
}
function validateAlertEmission(e) {
  if (!isNonEmptyString(e.slotId))
    return bad("alert.slotId: must be a non-empty string");
  const severity = e.severity;
  if (typeof severity !== "string" || !VALID_ALERT_SEVERITIES.has(severity)) {
    return bad(`alert.severity: '${String(severity)}' is not a valid severity`);
  }
  if (!isNonEmptyString(e.message)) {
    return bad("alert.message: must be a non-empty string");
  }
  if (!isNonNegativeInteger(e.bar)) {
    return bad("alert.bar: must be a non-negative integer");
  }
  if (!isFiniteNumber(e.time))
    return bad("alert.time: must be a finite number");
  if (!isPlainObject(e.meta))
    return bad("alert.meta: must be a plain object");
  const metaResult = walkMeta(e.meta, "alert.meta");
  if (!metaResult.ok)
    return metaResult;
  const channels = e.channels;
  if (!Array.isArray(channels))
    return bad("alert.channels: must be an array");
  for (let i = 0; i < channels.length; i++) {
    const c = channels[i];
    if (typeof c !== "string" || !VALID_ALERT_CHANNELS.has(c)) {
      return bad(`alert.channels[${i}]: '${String(c)}' is not a valid alert channel`);
    }
  }
  if (!isNonEmptyString(e.dedupeKey)) {
    return bad("alert.dedupeKey: must be a non-empty string");
  }
  return { ok: true };
}
function validateAlertConditionEmission(e) {
  if (!isNonEmptyString(e.conditionId)) {
    return bad("alert-condition.conditionId: must be a non-empty string");
  }
  if (typeof e.title !== "string") {
    return bad("alert-condition.title: must be a string");
  }
  if (typeof e.description !== "string") {
    return bad("alert-condition.description: must be a string");
  }
  if (typeof e.defaultMessage !== "string") {
    return bad("alert-condition.defaultMessage: must be a string");
  }
  if (typeof e.fired !== "boolean") {
    return bad("alert-condition.fired: must be a boolean");
  }
  if (!isNonNegativeInteger(e.bar)) {
    return bad("alert-condition.bar: must be a non-negative integer");
  }
  if (!isFiniteNumber(e.time)) {
    return bad("alert-condition.time: must be a finite number");
  }
  return { ok: true };
}
function validateOrderEmission(e) {
  if (!isNonEmptyString(e.slotId))
    return bad("order.slotId: must be a non-empty string");
  const action = e.action;
  if (typeof action !== "string" || !VALID_ORDER_ACTIONS.has(action)) {
    return bad(`order.action: '${String(action)}' is not a valid order action`);
  }
  const qty = e.qty;
  if (qty !== null && (!isFiniteNumber(qty) || qty <= 0)) {
    return bad("order.qty: must be a finite number greater than 0, or null");
  }
  if (typeof e.label !== "string")
    return bad("order.label: must be a string");
  if (!isNonNegativeInteger(e.bar)) {
    return bad("order.bar: must be a non-negative integer");
  }
  if (!isFiniteNumber(e.time))
    return bad("order.time: must be a finite number");
  if (!isPlainObject(e.meta))
    return bad("order.meta: must be a plain object");
  const metaResult = walkMeta(e.meta, "order.meta");
  if (!metaResult.ok)
    return metaResult;
  if (!isNonEmptyString(e.dedupeKey)) {
    return bad("order.dedupeKey: must be a non-empty string");
  }
  return { ok: true };
}
function validateLogEmission(e) {
  const level = e.level;
  if (typeof level !== "string" || !VALID_LOG_LEVELS.has(level)) {
    return bad(`log.level: '${String(level)}' is not a valid log level`);
  }
  if (!isNonEmptyString(e.message)) {
    return bad("log.message: must be a non-empty string");
  }
  const meta = e.meta;
  if (meta !== void 0) {
    if (!isPlainObject(meta))
      return bad("log.meta: must be a plain object");
    const metaResult = walkMeta(meta, "log.meta");
    if (!metaResult.ok)
      return metaResult;
  }
  if (!isNonNegativeInteger(e.bar)) {
    return bad("log.bar: must be a non-negative integer");
  }
  if (!isFiniteNumber(e.time)) {
    return bad("log.time: must be a finite number");
  }
  return { ok: true };
}
function isWorldPoint(v) {
  if (!isPlainObject(v))
    return false;
  return isFiniteNumber(v.time) && isFiniteNumber(v.price);
}
function validateAnchorFixed(v, path2, count) {
  if (!Array.isArray(v) || v.length !== count) {
    return bad(`${path2}: must be a ${count}-element WorldPoint tuple`);
  }
  for (let i = 0; i < count; i++) {
    if (!isWorldPoint(v[i])) {
      return bad(`${path2}[${i}]: not a WorldPoint (need finite time + price)`);
    }
  }
  return { ok: true };
}
function validateAnchorPair(v, path2) {
  return validateAnchorFixed(v, path2, 2);
}
function validateAnchorTriple(v, path2) {
  return validateAnchorFixed(v, path2, 3);
}
function validateAnchorQuad(v, path2) {
  return validateAnchorFixed(v, path2, 4);
}
function validateAnchorQuint(v, path2) {
  return validateAnchorFixed(v, path2, 5);
}
function validateAnchorHept(v, path2) {
  return validateAnchorFixed(v, path2, 7);
}
function validateOptionalLabels(v, path2, expectedCount) {
  if (v === void 0)
    return { ok: true };
  if (!Array.isArray(v) || v.length !== expectedCount) {
    return bad(`${path2}: must be an array of ${expectedCount} strings`);
  }
  for (let i = 0; i < expectedCount; i++) {
    if (typeof v[i] !== "string") {
      return bad(`${path2}[${i}]: must be a string`);
    }
  }
  return { ok: true };
}
function validateAnchorVariable(v, path2, min, max) {
  if (!Array.isArray(v) || v.length < min || v.length > max) {
    return bad(`${path2}: must be an array of ${min}..${max} WorldPoints`);
  }
  for (let i = 0; i < v.length; i++) {
    if (!isWorldPoint(v[i])) {
      return bad(`${path2}[${i}]: not a WorldPoint (need finite time + price)`);
    }
  }
  return { ok: true };
}
function validateLineDrawStyle(s, path2) {
  if (!isPlainObject(s))
    return bad(`${path2}: must be a plain object`);
  if (s.color !== void 0 && typeof s.color !== "string") {
    return bad(`${path2}.color: must be a string`);
  }
  if (s.lineWidth !== void 0 && (!isFiniteNumber(s.lineWidth) || s.lineWidth <= 0)) {
    return bad(`${path2}.lineWidth: must be a finite positive number`);
  }
  if (s.lineStyle !== void 0 && !VALID_LINE_STYLES.has(String(s.lineStyle))) {
    return bad(`${path2}.lineStyle: '${String(s.lineStyle)}' is not a valid line style`);
  }
  if (s.extendLeft !== void 0 && typeof s.extendLeft !== "boolean") {
    return bad(`${path2}.extendLeft: must be a boolean`);
  }
  if (s.extendRight !== void 0 && typeof s.extendRight !== "boolean") {
    return bad(`${path2}.extendRight: must be a boolean`);
  }
  return { ok: true };
}
function validateShapeStyle(s, path2) {
  if (!isPlainObject(s))
    return bad(`${path2}: must be a plain object`);
  if (s.stroke !== void 0 && typeof s.stroke !== "string") {
    return bad(`${path2}.stroke: must be a string`);
  }
  if (s.fill !== void 0 && typeof s.fill !== "string") {
    return bad(`${path2}.fill: must be a string`);
  }
  if (s.lineWidth !== void 0 && (!isFiniteNumber(s.lineWidth) || s.lineWidth <= 0)) {
    return bad(`${path2}.lineWidth: must be a finite positive number`);
  }
  if (s.lineStyle !== void 0 && !VALID_LINE_STYLES.has(String(s.lineStyle))) {
    return bad(`${path2}.lineStyle: '${String(s.lineStyle)}' is not a valid line style`);
  }
  if (s.fillAlpha !== void 0 && (!isFiniteNumber(s.fillAlpha) || s.fillAlpha < 0 || s.fillAlpha > 1)) {
    return bad(`${path2}.fillAlpha: must be a finite number in [0, 1]`);
  }
  return { ok: true };
}
function validateDrawingMeta(state2) {
  if (state2.name !== void 0 && typeof state2.name !== "string") {
    return bad("drawing.state.name: must be a string");
  }
  if (state2.visible !== void 0 && typeof state2.visible !== "boolean") {
    return bad("drawing.state.visible: must be a boolean");
  }
  return { ok: true };
}
function validateLineState(state2) {
  const anchorsCheck = validateAnchorPair(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateHorizontalLineState(state2) {
  if (!isFiniteNumber(state2.price))
    return bad("drawing.state.price: must be a finite number");
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateHorizontalRayState(state2) {
  if (!isWorldPoint(state2.anchor))
    return bad("drawing.state.anchor: not a WorldPoint");
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateVerticalLineState(state2) {
  if (!isFiniteNumber(state2.time))
    return bad("drawing.state.time: must be a finite number");
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateCrossLineState(state2) {
  if (!isWorldPoint(state2.anchor))
    return bad("drawing.state.anchor: not a WorldPoint");
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateTrendAngleState(state2) {
  const anchorsCheck = validateAnchorPair(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateRectangleState(state2) {
  const anchorsCheck = validateAnchorPair(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateShapeStyle(state2.style, "drawing.state.style");
}
function validateRotatedRectangleState(state2) {
  const anchorsCheck = validateAnchorQuad(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateShapeStyle(state2.style, "drawing.state.style");
}
function validateTriangleState(state2) {
  const anchorsCheck = validateAnchorTriple(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateShapeStyle(state2.style, "drawing.state.style");
}
var POLYLINE_MIN_ANCHORS = 3;
var POLYLINE_MAX_ANCHORS = 20;
function validatePolylineState(state2) {
  const anchorsCheck = validateAnchorVariable(state2.anchors, "drawing.state.anchors", POLYLINE_MIN_ANCHORS, POLYLINE_MAX_ANCHORS);
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateCircleState(state2) {
  const anchorsCheck = validateAnchorPair(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateShapeStyle(state2.style, "drawing.state.style");
}
function validateEllipseState(state2) {
  const anchorsCheck = validateAnchorPair(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateShapeStyle(state2.style, "drawing.state.style");
}
function validatePathOpts(s, path2) {
  const lineCheck = validateLineDrawStyle(s, path2);
  if (!lineCheck.ok)
    return lineCheck;
  const obj = s;
  if (obj.closed !== void 0 && typeof obj.closed !== "boolean") {
    return bad(`${path2}.closed: must be a boolean`);
  }
  return { ok: true };
}
var PATH_MIN_ANCHORS = 2;
var PATH_MAX_ANCHORS = 20;
function validatePathState(state2) {
  const anchorsCheck = validateAnchorVariable(state2.anchors, "drawing.state.anchors", PATH_MIN_ANCHORS, PATH_MAX_ANCHORS);
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validatePathOpts(state2.style, "drawing.state.style");
}
function validateFillBetweenStyle(s, path2) {
  const lineCheck = validateLineDrawStyle(s, path2);
  if (!lineCheck.ok)
    return lineCheck;
  const obj = s;
  if (obj.fill !== void 0 && typeof obj.fill !== "string") {
    return bad(`${path2}.fill: must be a string`);
  }
  if (obj.fillAlpha !== void 0 && (!isFiniteNumber(obj.fillAlpha) || obj.fillAlpha < 0 || obj.fillAlpha > 1)) {
    return bad(`${path2}.fillAlpha: must be a finite number in [0, 1]`);
  }
  return { ok: true };
}
var FILL_BETWEEN_MIN_ANCHORS = 2;
var FILL_BETWEEN_MAX_ANCHORS = 1e4;
function validateFillBetweenState(state2) {
  const edgeACheck = validateAnchorVariable(state2.edgeA, "drawing.state.edgeA", FILL_BETWEEN_MIN_ANCHORS, FILL_BETWEEN_MAX_ANCHORS);
  if (!edgeACheck.ok)
    return edgeACheck;
  const edgeBCheck = validateAnchorVariable(state2.edgeB, "drawing.state.edgeB", FILL_BETWEEN_MIN_ANCHORS, FILL_BETWEEN_MAX_ANCHORS);
  if (!edgeBCheck.ok)
    return edgeBCheck;
  return validateFillBetweenStyle(state2.style, "drawing.state.style");
}
var VALID_TEXT_SIZES = /* @__PURE__ */ new Set(["tiny", "small", "normal", "large", "huge"]);
var VALID_TEXT_HALIGN = /* @__PURE__ */ new Set(["left", "center", "right"]);
var VALID_TEXT_VALIGN = /* @__PURE__ */ new Set(["top", "middle", "bottom"]);
var VALID_TABLE_POSITIONS = /* @__PURE__ */ new Set([
  "top-left",
  "top-center",
  "top-right",
  "middle-left",
  "middle-center",
  "middle-right",
  "bottom-left",
  "bottom-center",
  "bottom-right"
]);
function validateTextOpts(s, path2) {
  if (!isPlainObject(s))
    return bad(`${path2}: must be a plain object`);
  if (s.color !== void 0 && typeof s.color !== "string") {
    return bad(`${path2}.color: must be a string`);
  }
  if (s.size !== void 0 && !VALID_TEXT_SIZES.has(String(s.size))) {
    return bad(`${path2}.size: '${String(s.size)}' is not a valid text size`);
  }
  if (s.halign !== void 0 && !VALID_TEXT_HALIGN.has(String(s.halign))) {
    return bad(`${path2}.halign: '${String(s.halign)}' is not a valid halign`);
  }
  if (s.valign !== void 0 && !VALID_TEXT_VALIGN.has(String(s.valign))) {
    return bad(`${path2}.valign: '${String(s.valign)}' is not a valid valign`);
  }
  if (s.bgColor !== void 0 && typeof s.bgColor !== "string") {
    return bad(`${path2}.bgColor: must be a string`);
  }
  return { ok: true };
}
function validateMarkerState(state2) {
  if (!isWorldPoint(state2.anchor))
    return bad("drawing.state.anchor: not a WorldPoint");
  if (state2.text !== void 0 && typeof state2.text !== "string") {
    return bad("drawing.state.text: must be a string");
  }
  if (state2.value !== void 0 && !isFiniteNumber(state2.value)) {
    return bad("drawing.state.value: must be a finite number");
  }
  return validateTextOpts(state2.style, "drawing.state.style");
}
var FREEHAND_MIN_ANCHORS = 2;
var FREEHAND_MAX_ANCHORS = 500;
function validateHighlighterStyle(s, path2) {
  if (!isPlainObject(s))
    return bad(`${path2}: must be a plain object`);
  if (typeof s.color !== "string")
    return bad(`${path2}.color: must be a string`);
  if (!isFiniteNumber(s.alpha) || s.alpha < 0 || s.alpha > 1) {
    return bad(`${path2}.alpha: must be a finite number in [0, 1]`);
  }
  return { ok: true };
}
function validateBrushStyle(s, path2) {
  if (!isPlainObject(s))
    return bad(`${path2}: must be a plain object`);
  if (typeof s.stroke !== "string")
    return bad(`${path2}.stroke: must be a string`);
  if (typeof s.fill !== "string")
    return bad(`${path2}.fill: must be a string`);
  return { ok: true };
}
function validateArcState(state2) {
  const anchorsCheck = validateAnchorTriple(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateCurveState(state2) {
  const anchorsCheck = validateAnchorTriple(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateDoubleCurveState(state2) {
  const anchorsCheck = validateAnchorQuint(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validatePenState(state2) {
  const anchorsCheck = validateAnchorVariable(state2.anchors, "drawing.state.anchors", FREEHAND_MIN_ANCHORS, FREEHAND_MAX_ANCHORS);
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateHighlighterState(state2) {
  const anchorsCheck = validateAnchorVariable(state2.anchors, "drawing.state.anchors", FREEHAND_MIN_ANCHORS, FREEHAND_MAX_ANCHORS);
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateHighlighterStyle(state2.style, "drawing.state.style");
}
function validateBrushState(state2) {
  const anchorsCheck = validateAnchorVariable(state2.anchors, "drawing.state.anchors", FREEHAND_MIN_ANCHORS, FREEHAND_MAX_ANCHORS);
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateBrushStyle(state2.style, "drawing.state.style");
}
var TEXT_BODY_MAX_LENGTH = 256;
function validateArrowOpts(s, path2) {
  const lineCheck = validateLineDrawStyle(s, path2);
  if (!lineCheck.ok)
    return lineCheck;
  const obj = s;
  if (obj.label !== void 0 && typeof obj.label !== "string") {
    return bad(`${path2}.label: must be a string`);
  }
  return { ok: true };
}
function validateArrowMarkerOpts(s, path2) {
  if (!isPlainObject(s))
    return bad(`${path2}: must be a plain object`);
  if (s.color !== void 0 && typeof s.color !== "string") {
    return bad(`${path2}.color: must be a string`);
  }
  if (s.text !== void 0 && typeof s.text !== "string") {
    return bad(`${path2}.text: must be a string`);
  }
  return { ok: true };
}
function validateTextState(state2) {
  if (!isWorldPoint(state2.anchor))
    return bad("drawing.state.anchor: not a WorldPoint");
  const bodyMetaCheck = walkMeta(state2.body, "drawing.state.body");
  if (!bodyMetaCheck.ok)
    return bodyMetaCheck;
  if (typeof state2.body !== "string") {
    return bad("drawing.state.body: must be a string");
  }
  if (state2.body.length === 0) {
    return bad("drawing.state.body: must be a non-empty string");
  }
  if (state2.body.length > TEXT_BODY_MAX_LENGTH) {
    return bad(`drawing.state.body: must be at most ${TEXT_BODY_MAX_LENGTH} characters`);
  }
  return validateTextOpts(state2.style, "drawing.state.style");
}
function validateArrowState(state2) {
  const anchorsCheck = validateAnchorPair(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateArrowOpts(state2.style, "drawing.state.style");
}
function validateArrowMarkerState(state2) {
  if (!isWorldPoint(state2.anchor))
    return bad("drawing.state.anchor: not a WorldPoint");
  return validateArrowMarkerOpts(state2.style, "drawing.state.style");
}
function validateArrowMarkUpState(state2) {
  if (!isWorldPoint(state2.anchor))
    return bad("drawing.state.anchor: not a WorldPoint");
  return validateArrowMarkerOpts(state2.style, "drawing.state.style");
}
function validateArrowMarkDownState(state2) {
  if (!isWorldPoint(state2.anchor))
    return bad("drawing.state.anchor: not a WorldPoint");
  return validateArrowMarkerOpts(state2.style, "drawing.state.style");
}
var VALID_REGRESSION_SOURCES = /* @__PURE__ */ new Set([
  "close",
  "open",
  "high",
  "low",
  "hl2",
  "hlc3",
  "ohlc4",
  "hlcc4"
]);
function validateRegressionTrendOpts(s, path2) {
  if (!isPlainObject(s))
    return bad(`${path2}: must be a plain object`);
  if (s.source !== void 0 && !VALID_REGRESSION_SOURCES.has(String(s.source))) {
    return bad(`${path2}.source: '${String(s.source)}' is not a valid source`);
  }
  if (s.stdevMultiplier !== void 0) {
    if (!isFiniteNumber(s.stdevMultiplier) || s.stdevMultiplier < 0) {
      return bad(`${path2}.stdevMultiplier: must be a non-negative finite number`);
    }
  }
  if (s.showUpperBand !== void 0 && typeof s.showUpperBand !== "boolean") {
    return bad(`${path2}.showUpperBand: must be a boolean`);
  }
  if (s.showLowerBand !== void 0 && typeof s.showLowerBand !== "boolean") {
    return bad(`${path2}.showLowerBand: must be a boolean`);
  }
  if (s.color !== void 0 && typeof s.color !== "string") {
    return bad(`${path2}.color: must be a string`);
  }
  return { ok: true };
}
function validateTrendChannelState(state2) {
  const anchorsCheck = validateAnchorTriple(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateFlatTopBottomState(state2) {
  const anchorsCheck = validateAnchorTriple(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateDisjointChannelState(state2) {
  const anchorsCheck = validateAnchorQuad(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateRegressionTrendState(state2) {
  const anchorsCheck = validateAnchorPair(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  const anchors = state2.anchors;
  if (!(anchors[0].time < anchors[1].time)) {
    return bad("drawing.state.anchors: anchors[0].time must be < anchors[1].time");
  }
  return validateRegressionTrendOpts(state2.style, "drawing.state.style");
}
function validateFibOpts(s, path2) {
  if (!isPlainObject(s))
    return bad(`${path2}: must be a plain object`);
  if (s.levels !== void 0) {
    if (!Array.isArray(s.levels)) {
      return bad(`${path2}.levels: must be an array of finite numbers`);
    }
    if (s.levels.length === 0) {
      return bad(`${path2}.levels: must contain at least one level`);
    }
    for (let i = 0; i < s.levels.length; i++) {
      if (!isFiniteNumber(s.levels[i])) {
        return bad(`${path2}.levels[${i}]: must be a finite number`);
      }
    }
  }
  if (s.showLabels !== void 0 && typeof s.showLabels !== "boolean") {
    return bad(`${path2}.showLabels: must be a boolean`);
  }
  if (s.color !== void 0 && typeof s.color !== "string") {
    return bad(`${path2}.color: must be a string`);
  }
  if (s.extendLeft !== void 0 && typeof s.extendLeft !== "boolean") {
    return bad(`${path2}.extendLeft: must be a boolean`);
  }
  if (s.extendRight !== void 0 && typeof s.extendRight !== "boolean") {
    return bad(`${path2}.extendRight: must be a boolean`);
  }
  return { ok: true };
}
function validateFibRetracementState(state2) {
  const anchorsCheck = validateAnchorPair(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateFibOpts(state2.style, "drawing.state.style");
}
function validateFibTrendExtensionState(state2) {
  const anchorsCheck = validateAnchorTriple(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateFibOpts(state2.style, "drawing.state.style");
}
function validateFibChannelState(state2) {
  const anchorsCheck = validateAnchorTriple(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateFibOpts(state2.style, "drawing.state.style");
}
function validateFibTimeZoneState(state2) {
  const anchorsCheck = validateAnchorPair(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateFibOpts(state2.style, "drawing.state.style");
}
function validateFibWedgeState(state2) {
  const anchorsCheck = validateAnchorTriple(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateFibOpts(state2.style, "drawing.state.style");
}
function validateFibSpeedFanState(state2) {
  const anchorsCheck = validateAnchorPair(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateFibOpts(state2.style, "drawing.state.style");
}
function validateFibSpeedArcsState(state2) {
  const anchorsCheck = validateAnchorPair(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateFibOpts(state2.style, "drawing.state.style");
}
function validateFibSpiralState(state2) {
  const anchorsCheck = validateAnchorPair(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateFibOpts(state2.style, "drawing.state.style");
}
function validateFibCirclesState(state2) {
  const anchorsCheck = validateAnchorPair(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateFibOpts(state2.style, "drawing.state.style");
}
function validateFibTrendTimeState(state2) {
  const anchorsCheck = validateAnchorTriple(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateFibOpts(state2.style, "drawing.state.style");
}
function validateGannBoxState(state2) {
  const anchorsCheck = validateAnchorPair(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateGannSquareFixedState(state2) {
  if (!isWorldPoint(state2.anchor))
    return bad("drawing.state.anchor: not a WorldPoint");
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateGannSquareState(state2) {
  const anchorsCheck = validateAnchorPair(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateGannFanState(state2) {
  const anchorsCheck = validateAnchorPair(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
var PITCHFORK_VARIANTS = /* @__PURE__ */ new Set([
  "standard",
  "schiff",
  "modifiedSchiff",
  "inside"
]);
function validatePitchforkState(state2) {
  const anchorsCheck = validateAnchorTriple(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  if (typeof state2.variant !== "string" || !PITCHFORK_VARIANTS.has(state2.variant)) {
    return bad(`drawing.state.variant: '${String(state2.variant)}' must be 'standard' | 'schiff' | 'modifiedSchiff' | 'inside'`);
  }
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validatePitchfanState(state2) {
  const anchorsCheck = validateAnchorTriple(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateXabcdPatternState(state2) {
  const anchorsCheck = validateAnchorQuint(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateCypherPatternState(state2) {
  const anchorsCheck = validateAnchorQuint(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateHeadAndShouldersState(state2) {
  const anchorsCheck = validateAnchorQuint(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateAbcdPatternState(state2) {
  const anchorsCheck = validateAnchorQuad(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateTrianglePatternState(state2) {
  const anchorsCheck = validateAnchorTriple(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateThreeDrivesPatternState(state2) {
  const anchorsCheck = validateAnchorHept(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateElliottImpulseWaveState(state2) {
  const anchorsCheck = validateAnchorQuint(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  const labelsCheck = validateOptionalLabels(state2.labels, "drawing.state.labels", 5);
  if (!labelsCheck.ok)
    return labelsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateElliottCorrectionWaveState(state2) {
  const anchorsCheck = validateAnchorTriple(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  const labelsCheck = validateOptionalLabels(state2.labels, "drawing.state.labels", 3);
  if (!labelsCheck.ok)
    return labelsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateElliottTriangleWaveState(state2) {
  const anchorsCheck = validateAnchorQuint(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  const labelsCheck = validateOptionalLabels(state2.labels, "drawing.state.labels", 5);
  if (!labelsCheck.ok)
    return labelsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateElliottDoubleComboState(state2) {
  const anchorsCheck = validateAnchorHept(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  const labelsCheck = validateOptionalLabels(state2.labels, "drawing.state.labels", 7);
  if (!labelsCheck.ok)
    return labelsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateElliottTripleComboState(state2) {
  const anchorsCheck = validateAnchorHept(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  const labelsCheck = validateOptionalLabels(state2.labels, "drawing.state.labels", 7);
  if (!labelsCheck.ok)
    return labelsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateCyclicLinesState(state2) {
  const anchorsCheck = validateAnchorPair(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateTimeCyclesState(state2) {
  const anchorsCheck = validateAnchorPair(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
function validateSineLineState(state2) {
  const anchorsCheck = validateAnchorPair(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  return validateLineDrawStyle(state2.style, "drawing.state.style");
}
var MAX_CHILD_HANDLE_IDS = 100;
function validateChildHandleIds(v, path2) {
  if (!Array.isArray(v)) {
    return bad(`${path2}: must be an array of handle id strings`);
  }
  if (v.length > MAX_CHILD_HANDLE_IDS) {
    return bad(`${path2}: must be at most ${MAX_CHILD_HANDLE_IDS} entries`);
  }
  for (let i = 0; i < v.length; i++) {
    if (typeof v[i] !== "string") {
      return bad(`${path2}[${i}]: must be a string`);
    }
  }
  return { ok: true };
}
function validateFrameOpts(s, path2) {
  if (!isPlainObject(s))
    return bad(`${path2}: must be a plain object`);
  if (s.label !== void 0 && typeof s.label !== "string") {
    return bad(`${path2}.label: must be a string`);
  }
  if (s.bgColor !== void 0 && typeof s.bgColor !== "string") {
    return bad(`${path2}.bgColor: must be a string`);
  }
  return { ok: true };
}
function validateGroupState(state2) {
  return validateChildHandleIds(state2.childHandleIds, "drawing.state.childHandleIds");
}
function validateFrameState(state2) {
  const anchorsCheck = validateAnchorPair(state2.anchors, "drawing.state.anchors");
  if (!anchorsCheck.ok)
    return anchorsCheck;
  const childCheck = validateChildHandleIds(state2.childHandleIds, "drawing.state.childHandleIds");
  if (!childCheck.ok)
    return childCheck;
  return validateFrameOpts(state2.style, "drawing.state.style");
}
function validateTableCell(cell, path2) {
  if (!isPlainObject(cell))
    return bad(`${path2}: must be a plain object`);
  if (typeof cell.text !== "string")
    return bad(`${path2}.text: must be a string`);
  if (cell.bgColor !== void 0 && typeof cell.bgColor !== "string") {
    return bad(`${path2}.bgColor: must be a string`);
  }
  if (cell.textColor !== void 0 && typeof cell.textColor !== "string") {
    return bad(`${path2}.textColor: must be a string`);
  }
  if (cell.textHalign !== void 0 && !VALID_TEXT_HALIGN.has(String(cell.textHalign))) {
    return bad(`${path2}.textHalign: '${String(cell.textHalign)}' is not a valid halign`);
  }
  if (cell.textValign !== void 0 && !VALID_TEXT_VALIGN.has(String(cell.textValign))) {
    return bad(`${path2}.textValign: '${String(cell.textValign)}' is not a valid valign`);
  }
  if (cell.textSize !== void 0 && !VALID_TEXT_SIZES.has(String(cell.textSize))) {
    return bad(`${path2}.textSize: '${String(cell.textSize)}' is not a valid text size`);
  }
  return { ok: true };
}
function validateTableState(state2) {
  const position2 = state2.position;
  if (typeof position2 !== "string" || !VALID_TABLE_POSITIONS.has(position2)) {
    return bad(`drawing.state.position: '${String(position2)}' is not a valid table position`);
  }
  const cells = state2.cells;
  if (!Array.isArray(cells) || cells.length === 0) {
    return bad("drawing.state.cells: must be a non-empty 2D array");
  }
  for (let rowIndex = 0; rowIndex < cells.length; rowIndex++) {
    const row = cells[rowIndex];
    if (!Array.isArray(row) || row.length === 0) {
      return bad(`drawing.state.cells[${rowIndex}]: must be a non-empty array`);
    }
    for (let columnIndex = 0; columnIndex < row.length; columnIndex++) {
      const cellCheck = validateTableCell(row[columnIndex], `drawing.state.cells[${rowIndex}][${columnIndex}]`);
      if (!cellCheck.ok)
        return cellCheck;
    }
  }
  const hasBorderColor = state2.borderColor !== void 0;
  const hasBorderWidth = state2.borderWidth !== void 0;
  if (hasBorderColor !== hasBorderWidth) {
    return bad("drawing.state.borderColor/borderWidth: must be provided together");
  }
  if (hasBorderColor) {
    const colorCheck = validateColor(state2.borderColor, "drawing.state.borderColor");
    if (!colorCheck.ok)
      return colorCheck;
    if (!isFiniteNumber(state2.borderWidth) || state2.borderWidth <= 0) {
      return bad("drawing.state.borderWidth: must be a finite positive number");
    }
  }
  if (state2.frame !== void 0) {
    if (!isPlainObject(state2.frame))
      return bad("drawing.state.frame: must be a plain object");
    const colorCheck = validateColor(state2.frame.color, "drawing.state.frame.color");
    if (!colorCheck.ok)
      return colorCheck;
    if (!isFiniteNumber(state2.frame.width) || state2.frame.width <= 0) {
      return bad("drawing.state.frame.width: must be a finite positive number");
    }
  }
  return { ok: true };
}
function validateStateByKind(kind, state2) {
  switch (kind) {
    case "line":
      return validateLineState(state2);
    case "horizontal-line":
      return validateHorizontalLineState(state2);
    case "horizontal-ray":
      return validateHorizontalRayState(state2);
    case "vertical-line":
      return validateVerticalLineState(state2);
    case "cross-line":
      return validateCrossLineState(state2);
    case "trend-angle":
      return validateTrendAngleState(state2);
    case "rectangle":
      return validateRectangleState(state2);
    case "rotated-rectangle":
      return validateRotatedRectangleState(state2);
    case "triangle":
      return validateTriangleState(state2);
    case "polyline":
      return validatePolylineState(state2);
    case "circle":
      return validateCircleState(state2);
    case "ellipse":
      return validateEllipseState(state2);
    case "path":
      return validatePathState(state2);
    case "fill-between":
      return validateFillBetweenState(state2);
    case "marker":
      return validateMarkerState(state2);
    case "arc":
      return validateArcState(state2);
    case "curve":
      return validateCurveState(state2);
    case "double-curve":
      return validateDoubleCurveState(state2);
    case "pen":
      return validatePenState(state2);
    case "highlighter":
      return validateHighlighterState(state2);
    case "brush":
      return validateBrushState(state2);
    case "text":
      return validateTextState(state2);
    case "arrow":
      return validateArrowState(state2);
    case "arrow-marker":
      return validateArrowMarkerState(state2);
    case "arrow-mark-up":
      return validateArrowMarkUpState(state2);
    case "arrow-mark-down":
      return validateArrowMarkDownState(state2);
    case "trend-channel":
      return validateTrendChannelState(state2);
    case "flat-top-bottom":
      return validateFlatTopBottomState(state2);
    case "disjoint-channel":
      return validateDisjointChannelState(state2);
    case "regression-trend":
      return validateRegressionTrendState(state2);
    case "fib-retracement":
      return validateFibRetracementState(state2);
    case "fib-trend-extension":
      return validateFibTrendExtensionState(state2);
    case "fib-channel":
      return validateFibChannelState(state2);
    case "fib-time-zone":
      return validateFibTimeZoneState(state2);
    case "fib-wedge":
      return validateFibWedgeState(state2);
    case "fib-speed-fan":
      return validateFibSpeedFanState(state2);
    case "fib-speed-arcs":
      return validateFibSpeedArcsState(state2);
    case "fib-spiral":
      return validateFibSpiralState(state2);
    case "fib-circles":
      return validateFibCirclesState(state2);
    case "fib-trend-time":
      return validateFibTrendTimeState(state2);
    case "gann-box":
      return validateGannBoxState(state2);
    case "gann-square-fixed":
      return validateGannSquareFixedState(state2);
    case "gann-square":
      return validateGannSquareState(state2);
    case "gann-fan":
      return validateGannFanState(state2);
    case "pitchfork":
      return validatePitchforkState(state2);
    case "pitchfan":
      return validatePitchfanState(state2);
    case "xabcd-pattern":
      return validateXabcdPatternState(state2);
    case "cypher-pattern":
      return validateCypherPatternState(state2);
    case "head-and-shoulders":
      return validateHeadAndShouldersState(state2);
    case "abcd-pattern":
      return validateAbcdPatternState(state2);
    case "triangle-pattern":
      return validateTrianglePatternState(state2);
    case "three-drives-pattern":
      return validateThreeDrivesPatternState(state2);
    case "elliott-impulse-wave":
      return validateElliottImpulseWaveState(state2);
    case "elliott-correction-wave":
      return validateElliottCorrectionWaveState(state2);
    case "elliott-triangle-wave":
      return validateElliottTriangleWaveState(state2);
    case "elliott-double-combo":
      return validateElliottDoubleComboState(state2);
    case "elliott-triple-combo":
      return validateElliottTripleComboState(state2);
    case "cyclic-lines":
      return validateCyclicLinesState(state2);
    case "time-cycles":
      return validateTimeCyclesState(state2);
    case "sine-line":
      return validateSineLineState(state2);
    case "group":
      return validateGroupState(state2);
    case "frame":
      return validateFrameState(state2);
    case "table":
      return validateTableState(state2);
  }
}
function validateDrawingEmission(e) {
  if (!isNonEmptyString(e.handleId)) {
    return bad("drawing.handleId: must be a non-empty string");
  }
  const drawingKind = e.drawingKind;
  if (typeof drawingKind !== "string" || !VALID_DRAWING_KINDS.has(drawingKind)) {
    return {
      ok: false,
      code: "unsupported-drawing-kind",
      message: `drawing.drawingKind: '${String(drawingKind)}' is not a known DrawingKind`
    };
  }
  if (typeof e.op !== "string" || !VALID_DRAWING_OPS.has(e.op)) {
    return bad(`drawing.op: '${String(e.op)}' must be 'create' | 'update' | 'remove'`);
  }
  if (!isNonNegativeInteger(e.bar)) {
    return bad("drawing.bar: must be a non-negative integer");
  }
  if (!isFiniteNumber(e.time)) {
    return bad("drawing.time: must be a finite number");
  }
  if (e.pane !== void 0 && !isNonEmptyString(e.pane)) {
    return bad("drawing.pane: must be a non-empty string when provided");
  }
  const state2 = e.state;
  if (!isPlainObject(state2)) {
    return bad("drawing.state: must be a plain object");
  }
  if (state2.kind !== drawingKind) {
    return bad(`drawing.state.kind: '${String(state2.kind)}' must equal drawing.drawingKind '${drawingKind}'`);
  }
  if (e.z !== void 0 && !isFiniteNumber(e.z)) {
    return bad("drawing.z: must be a finite number");
  }
  const metaCheck = validateDrawingMeta(state2);
  if (!metaCheck.ok)
    return metaCheck;
  return validateStateByKind(drawingKind, state2);
}
function validateDiagnostic(e) {
  const severity = e.severity;
  if (typeof severity !== "string" || !VALID_DIAGNOSTIC_SEVERITIES.has(severity)) {
    return bad(`diagnostic.severity: '${String(severity)}' is not a valid severity`);
  }
  const code = e.code;
  if (typeof code !== "string" || !VALID_DIAGNOSTIC_CODES.has(code)) {
    return bad(`diagnostic.code: '${String(code)}' is not a known DiagnosticCode`);
  }
  if (typeof e.message !== "string")
    return bad("diagnostic.message: must be a string");
  const slotId = e.slotId;
  if (slotId !== null && typeof slotId !== "string") {
    return bad("diagnostic.slotId: must be a string or null");
  }
  const bar = e.bar;
  if (bar !== null && !isNonNegativeInteger(bar)) {
    return bad("diagnostic.bar: must be a non-negative integer or null");
  }
  return { ok: true };
}
function validateEmission(e) {
  if (!isPlainObject(e)) {
    return bad("emission: not a plain object");
  }
  if (!("kind" in e)) {
    return bad("emission: missing 'kind' discriminant");
  }
  const kind = e.kind;
  switch (kind) {
    case "plot":
      return validatePlotEmission(e);
    case "alert":
      return validateAlertEmission(e);
    case "alert-condition":
      return validateAlertConditionEmission(e);
    case "order":
      return validateOrderEmission(e);
    case "log":
      return validateLogEmission(e);
    case "drawing":
      return validateDrawingEmission(e);
    case "diagnostic":
      return validateDiagnostic(e);
    default:
      return bad(`emission.kind: '${String(kind)}' is not a known emission kind`);
  }
}

// ../adapter-kit/dist/geometry/_lib/arrowhead.js
var ARROWHEAD_HALF_ANGLE = Math.PI / 6;

// ../adapter-kit/dist/geometry/kinds/annotations.js
var TWO_PI = Math.PI * 2;

// ../adapter-kit/dist/geometry/kinds/boxes.js
var TWO_PI2 = Math.PI * 2;

// ../adapter-kit/dist/geometry/_lib/fibLevels.js
var FIB_LEVELS = Object.freeze([
  0,
  0.236,
  0.382,
  0.5,
  0.618,
  0.786,
  1,
  1.272,
  // biome-ignore lint/suspicious/noApproximativeNumericConstant: canonical fib ratio, not √2.
  1.414,
  1.618,
  2,
  2.618,
  4.236
]);

// ../adapter-kit/dist/geometry/kinds/fibonacci.js
var TAU = Math.PI * 2;
var PHI = (1 + Math.sqrt(5)) / 2;
var SPIRAL_K = 4 * (Math.sqrt(2) - 1) / 3;

// ../adapter-kit/dist/geometry/_lib/gannLevels.js
var GANN_LEVELS = Object.freeze([0, 0.25, 0.5, 0.75, 1]);
var GANN_FAN_RATIOS = Object.freeze([
  1,
  2,
  3,
  0.5,
  1 / 3,
  4,
  0.25,
  8,
  0.125
]);
var GANN_FAN_LABELS = Object.freeze([
  "1x1",
  "1x2",
  "1x3",
  "2x1",
  "3x1",
  "1x4",
  "4x1",
  "1x8",
  "8x1"
]);

// ../runtime/dist/emit/emissionsQueue.js
function pushPlot(queue, e) {
  const result = validateEmission(e);
  if (!result.ok) {
    pushDiagnostic(queue, {
      kind: "diagnostic",
      severity: "warning",
      code: "malformed-emission",
      message: result.message,
      slotId: e.slotId,
      bar: e.bar
    });
    return;
  }
  for (let i = queue.plots.length - 1; i >= 0; i -= 1) {
    const existing = queue.plots[i];
    if (existing.slotId === e.slotId && existing.bar === e.bar) {
      queue.plots[i] = e;
      return;
    }
  }
  queue.plots.push(e);
}
function pushAlert(queue, e) {
  const result = validateEmission(e);
  if (!result.ok) {
    pushDiagnostic(queue, {
      kind: "diagnostic",
      severity: "warning",
      code: "malformed-emission",
      message: result.message,
      slotId: e.slotId,
      bar: e.bar
    });
    return;
  }
  for (let i = queue.alerts.length - 1; i >= 0; i -= 1) {
    const existing = queue.alerts[i];
    if (existing.slotId === e.slotId && existing.bar === e.bar) {
      queue.alerts[i] = e;
      return;
    }
  }
  queue.alerts.push(e);
}
function pushAlertCondition(queue, e) {
  const result = validateEmission(e);
  if (!result.ok) {
    pushDiagnostic(queue, {
      kind: "diagnostic",
      severity: "warning",
      code: "malformed-emission",
      message: result.message,
      slotId: null,
      bar: e.bar
    });
    return;
  }
  const target = queue.alertConditions ?? [];
  queue.alertConditions = target;
  target.push(e);
}
function pushOrder(queue, e) {
  const result = validateEmission(e);
  if (!result.ok) {
    pushDiagnostic(queue, {
      kind: "diagnostic",
      severity: "warning",
      code: "malformed-emission",
      message: result.message,
      slotId: e.slotId,
      bar: e.bar
    });
    return false;
  }
  queue.orders.push(e);
  return true;
}
function pushLog(queue, e) {
  const result = validateEmission(e);
  if (!result.ok) {
    pushDiagnostic(queue, {
      kind: "diagnostic",
      severity: "warning",
      code: "malformed-emission",
      message: result.message,
      slotId: null,
      bar: e.bar
    });
    return;
  }
  queue.logs.push(e);
}
function pushDiagnostic(queue, d) {
  queue.diagnostics.push(d);
}

// ../runtime/dist/emit/paneResolver.js
var SANITISE_PANE_KEY = /[^a-zA-Z0-9_-]/g;
function resolveScriptPane(manifest) {
  const sanitised = manifest.name.replace(SANITISE_PANE_KEY, "-");
  return `script:${sanitised === "" ? "default" : sanitised}`;
}
function resolveDefaultPane(manifest) {
  return manifest.overlay === false ? resolveScriptPane(manifest) : "overlay";
}
function resolveNamedPane(pane, ctx, slotId) {
  if (ctx.capabilities.subPanes >= 1)
    return pane;
  pushDiagnostic(ctx.emissions, {
    kind: "diagnostic",
    severity: "warning",
    code: "unsupported-pane",
    message: `Adapter declares subPanes: 0; pane "${pane}" folded to overlay.`,
    slotId,
    bar: ctx.barIndex()
  });
  return "overlay";
}
function resolvePane(requested, ctx, slotId) {
  if (requested === "overlay")
    return "overlay";
  if (requested === void 0)
    return ctx.defaultPane;
  if (requested === "new")
    return resolveNamedPane(ctx.scriptPane, ctx, slotId);
  return resolveNamedPane(requested, ctx, slotId);
}

// ../runtime/dist/emit/alertConditionEmission.js
function diagnoseOnce(ctx, code, conditionId, message2) {
  const key = `${code}|${conditionId}`;
  const diagnosed = ctx.diagnosedAlertConditionKeys;
  if (diagnosed?.has(key))
    return;
  diagnosed?.add(key);
  pushDiagnostic(ctx.emissions, {
    kind: "diagnostic",
    severity: "warning",
    code,
    message: message2,
    slotId: null,
    bar: ctx.barIndex()
  });
}
function emitAlertCondition(ctx, conditionId, fired) {
  if (!ctx.capabilities.alertConditions) {
    diagnoseOnce(ctx, "alert-conditions-not-supported", conditionId, "Adapter does not support alert conditions; signal dropped.");
    return;
  }
  const condition = ctx.alertConditions?.get(conditionId);
  if (condition === void 0) {
    diagnoseOnce(ctx, "unknown-alert-condition", conditionId, `Alert condition "${conditionId}" is not declared in the script manifest.`);
    return;
  }
  const emission = {
    kind: "alert-condition",
    conditionId,
    title: condition.title,
    description: condition.description,
    defaultMessage: condition.defaultMessage,
    fired,
    bar: ctx.barIndex(),
    time: ctx.stream.bar.time
  };
  pushAlertCondition(ctx.emissions, emission);
}

// ../runtime/dist/emit/runtimeError.js
var RUNTIME_ERROR_SENTINEL = Symbol("runtime-error-halt");
function makeRuntimeErrorHalt(message2) {
  return Object.freeze({ sentinel: RUNTIME_ERROR_SENTINEL, message: message2 });
}
function isRuntimeErrorHalt(err) {
  return typeof err === "object" && err !== null && "sentinel" in err && err.sentinel === RUNTIME_ERROR_SENTINEL && "message" in err && typeof err.message === "string";
}

// ../runtime/dist/emit/snapshotMeta.js
function snapshotUnknown(value) {
  if (Array.isArray(value)) {
    return Object.freeze(value.map((item) => snapshotUnknown(item)));
  }
  if (typeof value === "object" && value !== null) {
    return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, item]) => [key, snapshotUnknown(item)])));
  }
  return value;
}
function snapshotMeta(meta) {
  return snapshotUnknown(meta);
}

// ../runtime/dist/emit/logEmission.js
var MAX_LOGS_PER_STEP = 1e3;
function isPlainObject2(v) {
  if (typeof v !== "object" || v === null)
    return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}
function isJsonValue(v) {
  if (v === null)
    return true;
  const t = typeof v;
  if (t === "boolean" || t === "string")
    return true;
  if (t === "number")
    return Number.isFinite(v);
  if (Array.isArray(v))
    return v.every(isJsonValue);
  if (!isPlainObject2(v))
    return false;
  for (const key of Object.keys(v)) {
    let child;
    try {
      child = Reflect.get(v, key);
    } catch {
      return false;
    }
    if (!isJsonValue(child))
      return false;
  }
  return true;
}
function diagnoseLogBudget(ctx) {
  if (ctx.logBudgetExceededDiagnosed)
    return;
  ctx.logBudgetExceededDiagnosed = true;
  pushDiagnostic(ctx.emissions, {
    kind: "diagnostic",
    severity: "warning",
    code: "runtime-log-budget-exceeded",
    message: "runtime.log.* emitted more than 1000 messages in one compute step; later logs were dropped.",
    slotId: null,
    bar: ctx.barIndex()
  });
}
function emitLog(ctx, level, message2, meta) {
  if (!ctx.capabilities.logs)
    return;
  if (ctx.logBudget >= MAX_LOGS_PER_STEP) {
    diagnoseLogBudget(ctx);
    return;
  }
  if (meta !== void 0 && !isJsonValue(meta)) {
    pushDiagnostic(ctx.emissions, {
      kind: "diagnostic",
      severity: "warning",
      code: "malformed-log-meta",
      message: "runtime.log.* meta must be JSON-serialisable.",
      slotId: null,
      bar: ctx.barIndex()
    });
    return;
  }
  const emission = {
    kind: "log",
    level,
    message: message2,
    ...meta === void 0 ? {} : { meta: snapshotMeta(meta) },
    bar: ctx.barIndex(),
    time: ctx.stream.bar.time
  };
  ctx.logBudget += 1;
  pushLog(ctx.emissions, emission);
}
function buildRuntimeNamespace(ctx) {
  return Object.freeze({
    log: Object.freeze({
      info: (message2, meta) => emitLog(ctx, "info", message2, meta),
      warn: (message2, meta) => emitLog(ctx, "warn", message2, meta),
      error: (message2, meta) => emitLog(ctx, "error", message2, meta)
    }),
    error: (message2) => {
      throw makeRuntimeErrorHalt(message2);
    }
  });
}

// ../runtime/dist/emit/hash.js
var FNV_OFFSET_BASIS_32 = 2166136261;
var FNV_PRIME_32 = 16777619;
function hashStringStable(s) {
  let h = FNV_OFFSET_BASIS_32;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, FNV_PRIME_32);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

// ../runtime/dist/emit/alert.js
var OUTSIDE_CTX_MESSAGE = "alert called outside an active script step";
function computeDedupeKey(slotId, bar, message2, meta) {
  return `${slotId}::${bar}::${hashStringStable(message2 + JSON.stringify(meta))}`;
}
function alertImpl(ctx, slotId, message2, opts) {
  if (ctx.capabilities.alerts.size === 0) {
    pushDiagnostic(ctx.emissions, {
      kind: "diagnostic",
      severity: "warning",
      code: "unsupported-alert-channel",
      message: "Adapter declares no alert channels; alert dropped.",
      slotId,
      bar: ctx.barIndex()
    });
    return;
  }
  const channels = Array.from(ctx.capabilities.alerts);
  const bar = ctx.barIndex();
  const meta = snapshotMeta(opts.meta ?? {});
  const emission = {
    kind: "alert",
    slotId,
    severity: opts.severity ?? "info",
    message: message2,
    bar,
    time: ctx.stream.bar.time,
    meta,
    channels: Object.freeze(channels.slice()),
    dedupeKey: computeDedupeKey(slotId, bar, message2, meta)
  };
  pushAlert(ctx.emissions, emission);
}
function alert2(arg1, arg2, arg3) {
  if (typeof arg2 !== "string") {
    throw new Error(OUTSIDE_CTX_MESSAGE);
  }
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (!ctx)
    throw new Error(OUTSIDE_CTX_MESSAGE);
  alertImpl(ctx, arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/applyPlotOverride.js
function isLineFamily(kind) {
  return kind === "line" || kind === "step-line" || kind === "horizontal-line" || kind === "area";
}
function applyPlotOverride(emission, override) {
  if (override === void 0)
    return emission;
  let next = emission;
  if (override.visible === false)
    next = { ...next, visible: false };
  if (override.color !== void 0)
    next = { ...next, color: override.color };
  if ((override.lineWidth !== void 0 || override.lineStyle !== void 0) && isLineFamily(next.style.kind)) {
    next = {
      ...next,
      style: {
        ...next.style,
        ...override.lineWidth !== void 0 ? { lineWidth: override.lineWidth } : {},
        ...override.lineStyle !== void 0 ? { lineStyle: override.lineStyle } : {}
      }
    };
  }
  return next;
}

// ../runtime/dist/emit/plot.js
var OUTSIDE_CTX_MESSAGE2 = "plot called outside an active script step";
function isSeriesNumber(v) {
  return typeof v === "object" && v !== null && "current" in v;
}
function isNumberOrSeries(v) {
  return typeof v === "number" || isSeriesNumber(v);
}
function resolveValue(value) {
  const resolved = typeof value === "number" ? value : value.current;
  return Number.isFinite(resolved) ? resolved : null;
}
function buildStyle(opts) {
  const style = opts.style;
  if (style === void 0) {
    return {
      kind: "line",
      lineWidth: opts.lineWidth ?? 1,
      lineStyle: opts.lineStyle ?? "solid"
    };
  }
  switch (style.kind) {
    case "histogram":
      return { kind: "histogram", baseline: style.baseline ?? 0 };
    case "columns":
      return {
        kind: "columns",
        baseline: style.baseline ?? 0,
        lineWidth: opts.lineWidth ?? 1
      };
    case "marker":
      return { kind: "marker", shape: style.shape, size: style.size };
    case "shape":
      return {
        kind: "shape",
        shape: style.shape,
        size: style.size,
        ...style.location === void 0 ? {} : { location: style.location },
        ...style.text === void 0 ? {} : { text: style.text },
        ...style.textColor === void 0 ? {} : { textColor: style.textColor }
      };
    case "character":
      return {
        kind: "character",
        char: style.char,
        size: style.size,
        ...style.location === void 0 ? {} : { location: style.location }
      };
    case "arrow":
      return { kind: "arrow", direction: style.direction, size: style.size };
    case "candle-override":
      return {
        kind: "candle-override",
        bull: style.bull,
        bear: style.bear,
        ...style.doji === void 0 ? {} : { doji: style.doji }
      };
    case "bar-override":
      return { kind: "bar-override", color: style.color };
    case "bg-color":
      return {
        kind: "bg-color",
        color: style.color,
        ...style.transp === void 0 ? {} : { transp: style.transp }
      };
    case "bar-color":
      return { kind: "bar-color", color: style.color };
    case "horizontal-histogram":
      return { kind: "horizontal-histogram", buckets: style.buckets };
    case "area":
      return {
        kind: "area",
        lineWidth: opts.lineWidth ?? 1,
        lineStyle: opts.lineStyle ?? "solid",
        fillAlpha: style.fillAlpha ?? 0.2
      };
    case "line":
    case "step-line":
    case "horizontal-line":
      return {
        kind: style.kind,
        lineWidth: opts.lineWidth ?? 1,
        lineStyle: opts.lineStyle ?? "solid"
      };
  }
}
function emitPlot(ctx, slotId, style, fields) {
  if (!ctx.capabilities.plots.has(style.kind)) {
    pushDiagnostic(ctx.emissions, {
      kind: "diagnostic",
      severity: "warning",
      code: "unsupported-plot-kind",
      message: `Adapter cannot render plot kind "${style.kind}".`,
      slotId,
      bar: ctx.barIndex()
    });
    return;
  }
  const pane = resolvePane(fields.paneOpt, ctx, slotId);
  const emission = {
    kind: "plot",
    slotId,
    title: fields.title,
    style,
    bar: ctx.barIndex(),
    time: ctx.stream.bar.time,
    value: fields.value,
    color: fields.color,
    meta: {},
    pane,
    ...fields.visible === false ? { visible: false } : {},
    ...fields.xShift === 0 ? {} : { xShift: fields.xShift },
    ...fields.z === 0 ? {} : { z: fields.z },
    ...fields.colorValue === void 0 ? {} : { colorValue: fields.colorValue }
  };
  pushPlot(ctx.emissions, applyPlotOverride(emission, ctx.plotOverrides[slotId]));
}
function plotImpl(ctx, slotId, value, opts, dynamicColor) {
  const style = buildStyle(opts);
  const xShift = typeof value === "number" ? 0 : seriesOffsetOf(value);
  emitPlot(ctx, slotId, style, {
    title: opts.title ?? "",
    value: resolveValue(value),
    color: opts.color ?? null,
    paneOpt: opts.pane,
    visible: opts.visible,
    xShift,
    z: opts.z ?? 0,
    colorValue: dynamicColor
  });
}
function plot2(arg1, arg2, arg3) {
  if (typeof arg1 !== "string") {
    throw new Error(OUTSIDE_CTX_MESSAGE2);
  }
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (!ctx)
    throw new Error(OUTSIDE_CTX_MESSAGE2);
  if (!isNumberOrSeries(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE2);
  }
  plotImpl(ctx, arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/barcolor.js
var OUTSIDE_CTX_MESSAGE3 = "barcolor called outside an active script step";
function barColorOpts(color2, opts) {
  return {
    style: { kind: "bar-color", color: color2 },
    ...opts.title === void 0 ? {} : { title: opts.title }
  };
}
function barcolor2(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || typeof arg2 !== "string") {
    throw new Error(OUTSIDE_CTX_MESSAGE3);
  }
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (!ctx)
    throw new Error(OUTSIDE_CTX_MESSAGE3);
  plotImpl(ctx, arg1, Number.NaN, barColorOpts(arg2, arg3 ?? {}), arg2);
}

// ../runtime/dist/emit/bgcolor.js
var OUTSIDE_CTX_MESSAGE4 = "bgcolor called outside an active script step";
function bgColorOpts(color2, opts) {
  return {
    style: {
      kind: "bg-color",
      color: color2,
      ...opts.transp === void 0 ? {} : { transp: opts.transp }
    },
    ...opts.title === void 0 ? {} : { title: opts.title }
  };
}
function bgcolor2(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || typeof arg2 !== "string") {
    throw new Error(OUTSIDE_CTX_MESSAGE4);
  }
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (!ctx)
    throw new Error(OUTSIDE_CTX_MESSAGE4);
  plotImpl(ctx, arg1, Number.NaN, bgColorOpts(arg2, arg3 ?? {}), arg2);
}

// ../runtime/dist/emit/openBar.js
function setDrawingSlot(ctx, slot) {
  const before = ctx.openBar?.slotsBefore;
  if (before !== void 0 && !before.has(slot.handleId)) {
    before.set(slot.handleId, ctx.drawingSlots.get(slot.handleId));
  }
  ctx.drawingSlots.set(slot.handleId, slot);
}
function beginOpenBarStep(ctx, step2) {
  if (!step2.revises) {
    ctx.openBar = step2.commit ? null : { plots: [], drawings: [], slotsBefore: /* @__PURE__ */ new Map() };
    return;
  }
  if (ctx.openBar === null)
    return;
  for (const [handleId, before] of ctx.openBar.slotsBefore) {
    if (before === void 0)
      ctx.drawingSlots.delete(handleId);
    else
      ctx.drawingSlots.set(handleId, before);
  }
}
function emptyStyle(style) {
  switch (style.kind) {
    case "candle":
    case "ohlc-bar":
      return { ...style, open: null, high: null, low: null, close: null };
    case "horizontal-histogram":
      return { ...style, buckets: [] };
    default:
      return style;
  }
}
function missing(before, now, idOf) {
  const same = before.every((entry, i) => i < now.length && idOf(entry) === idOf(now[i]));
  if (same)
    return [];
  const ids = new Set(now.map(idOf));
  return before.filter((entry) => !ids.has(idOf(entry)));
}
function takeBackDrawing(ctx, last) {
  const shown = ctx.shownDrawings?.get(last.handleId);
  if (shown !== void 0) {
    ctx.emissions.drawings.push({ ...shown, op: "update", bar: last.bar, time: last.time });
  } else if (last.op !== "remove") {
    ctx.emissions.drawings.push({ ...last, op: "remove" });
  }
}
function rememberShownDrawings(ctx) {
  if (ctx.emissions.drawings.length === 0)
    return;
  ctx.shownDrawings ?? (ctx.shownDrawings = /* @__PURE__ */ new Map());
  for (const drawing of ctx.emissions.drawings) {
    if (drawing.op === "remove")
      ctx.shownDrawings.delete(drawing.handleId);
    else
      ctx.shownDrawings.set(drawing.handleId, drawing);
  }
}
function settleOpenBarStep(ctx, commit) {
  const { openBar, emissions } = ctx;
  if (openBar !== null) {
    const { plots, drawings } = emissions;
    const lostPlots = missing(openBar.plots, plots, (plot3) => plot3.slotId);
    const lostDrawings = missing(openBar.drawings, drawings, (drawing) => drawing.handleId);
    openBar.plots = lostPlots.length === 0 ? plots : plots.slice();
    openBar.drawings = lostDrawings.length === 0 ? drawings : drawings.slice();
    for (const last of lostPlots) {
      const style = emptyStyle(last.style);
      plots.push({ ...last, style, value: null, colorValue: null });
    }
    for (const last of lostDrawings)
      takeBackDrawing(ctx, last);
  }
  if (!commit)
    return;
  ctx.openBar = null;
  rememberShownDrawings(ctx);
}

// ../runtime/dist/emit/draw/pushDrawing.js
function effectiveBudget(ctx, bucket) {
  const adapterCap = ctx.capabilities.maxDrawingsPerScript[bucket];
  const scriptCap = ctx.scriptMaxDrawings?.[bucket] ?? Number.POSITIVE_INFINITY;
  return Math.min(adapterCap, scriptCap);
}
function pushDrawing(ctx, e) {
  if (!ctx.capabilities.drawings.has(e.drawingKind)) {
    pushDiagnostic(ctx.emissions, {
      kind: "diagnostic",
      severity: "warning",
      code: "unsupported-drawing-kind",
      message: `Adapter cannot render drawing kind "${e.drawingKind}".`,
      slotId: e.handleId,
      bar: e.bar
    });
    return;
  }
  const validation = validateEmission(e);
  if (!validation.ok) {
    pushDiagnostic(ctx.emissions, {
      kind: "diagnostic",
      severity: "warning",
      code: validation.code,
      message: validation.message,
      slotId: e.handleId,
      bar: e.bar
    });
    return;
  }
  const bucket = bucketFor(e.drawingKind);
  if (e.op === "create") {
    const used = ctx.drawingBucketCounters[bucket];
    const cap = effectiveBudget(ctx, bucket);
    if (used >= cap) {
      pushDiagnostic(ctx.emissions, {
        kind: "diagnostic",
        severity: "warning",
        code: "drawing-budget-exceeded",
        message: `Bucket '${bucket}' budget (${cap}) exhausted; drawing dropped.`,
        slotId: e.handleId,
        bar: e.bar
      });
      return;
    }
    ctx.drawingBucketCounters[bucket] = used + 1;
  } else if (e.op === "remove") {
    const used = ctx.drawingBucketCounters[bucket];
    ctx.drawingBucketCounters[bucket] = Math.max(0, used - 1);
  }
  const drawings = ctx.emissions.drawings;
  for (let i = drawings.length - 1; i >= 0; i -= 1) {
    const existing = drawings[i];
    if (existing.handleId === e.handleId && existing.bar === e.bar) {
      drawings[i] = e;
      return;
    }
  }
  drawings.push(e);
}

// ../runtime/dist/emit/draw/handle.js
var OUTSIDE_CTX_MESSAGE5 = "draw called outside an active script step";
function mergeState(prev, patch) {
  return { ...prev, ...patch, kind: prev.kind };
}
function splitZ(state2) {
  if (!("style" in state2) || state2.style === void 0) {
    return { state: state2, z: 0 };
  }
  const style = state2.style;
  if (style.z === void 0) {
    return { state: state2, z: 0 };
  }
  const { z, ...rest } = style;
  return { state: { ...state2, style: rest }, z };
}
function emit(ctx, handleId, kind, op, state2, z) {
  pushDrawing(ctx, {
    kind: "drawing",
    handleId,
    drawingKind: kind,
    op,
    state: state2,
    bar: ctx.barIndex(),
    time: ctx.stream.bar.time,
    // Drawings follow the same script-level pane default as plots and
    // hlines. In particular, `overlay: false` indicators keep converted
    // Pine labels/text inside their oscillator pane instead of leaking
    // onto the main price pane.
    pane: ctx.defaultPane,
    // `z` is presentation-only and top-level (never inside `state`);
    // omit it when `0` so a no-`z` drawing is byte-identical to the
    // pre-feature baseline — mirrors `PlotEmission.xShift` / `.z`.
    ...z === 0 ? {} : { z }
  });
}
function createDrawingHandle(slotId, subId, kind, initialState) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE5);
  const handleId = `${slotId}#${subId}`;
  const existing = ctx.drawingSlots.get(handleId);
  const initial = splitZ(initialState);
  let slot;
  let op;
  if (existing === void 0) {
    slot = { handleId, kind, state: initial.state, z: initial.z, removed: false };
    op = "create";
  } else {
    slot = {
      ...existing,
      state: mergeState(existing.state, initial.state),
      z: initial.z === 0 ? existing.z : initial.z,
      removed: false
    };
    op = "update";
  }
  setDrawingSlot(ctx, slot);
  emit(ctx, handleId, kind, op, slot.state, slot.z);
  const liveSlot = (liveCtx) => {
    const s = liveCtx.drawingSlots.get(handleId);
    if (s !== void 0)
      return s.removed ? null : { slot: s, isNew: false };
    return liveCtx.openBar?.slotsBefore.has(handleId) ? { slot, isNew: true } : null;
  };
  return {
    id: handleId,
    update(patch) {
      const liveCtx = ACTIVE_RUNTIME_CONTEXT.current;
      if (liveCtx === null)
        return;
      const live = liveSlot(liveCtx);
      if (live === null)
        return;
      const { slot: s, isNew } = live;
      const split = splitZ(mergeState(s.state, patch));
      const z = split.z === 0 ? s.z : split.z;
      setDrawingSlot(liveCtx, { ...s, state: split.state, z });
      emit(liveCtx, handleId, kind, isNew ? "create" : "update", split.state, z);
    },
    remove() {
      const liveCtx = ACTIVE_RUNTIME_CONTEXT.current;
      if (liveCtx === null)
        return;
      const live = liveSlot(liveCtx);
      if (live === null)
        return;
      const { slot: s, isNew } = live;
      setDrawingSlot(liveCtx, { ...s, removed: true });
      if (isNew)
        return;
      emit(liveCtx, handleId, kind, "remove", s.state, s.z);
    }
  };
}

// ../runtime/dist/emit/draw/subIdAllocator.js
function nextSubId(ctx, slotId) {
  const counters = ctx.drawingSubIdCounters;
  const current = counters.get(slotId) ?? 0;
  counters.set(slotId, current + 1);
  return current;
}
function resetSubIdCounters(ctx) {
  ctx.drawingSubIdCounters.clear();
}

// ../runtime/dist/emit/draw/annotations/arrow.js
var OUTSIDE_CTX_MESSAGE6 = "draw.arrow called outside an active script step";
function arrowImpl(slotId, a, b, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE6);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "arrow", anchors: [a, b], style: opts };
  return createDrawingHandle(slotId, subId, "arrow", state2);
}
function arrow(arg1, arg2, arg3, arg4) {
  if (typeof arg1 !== "string" || arg2 === void 0 || arg3 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE6);
  }
  return arrowImpl(arg1, arg2, arg3, arg4 ?? {});
}

// ../runtime/dist/emit/draw/annotations/arrowMarkDown.js
var OUTSIDE_CTX_MESSAGE7 = "draw.arrowMarkDown called outside an active script step";
function arrowMarkDownImpl(slotId, anchor, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE7);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "arrow-mark-down", anchor, style: opts };
  return createDrawingHandle(slotId, subId, "arrow-mark-down", state2);
}
function arrowMarkDown(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE7);
  }
  return arrowMarkDownImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/annotations/arrowMarkUp.js
var OUTSIDE_CTX_MESSAGE8 = "draw.arrowMarkUp called outside an active script step";
function arrowMarkUpImpl(slotId, anchor, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE8);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "arrow-mark-up", anchor, style: opts };
  return createDrawingHandle(slotId, subId, "arrow-mark-up", state2);
}
function arrowMarkUp(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE8);
  }
  return arrowMarkUpImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/annotations/arrowMarker.js
var OUTSIDE_CTX_MESSAGE9 = "draw.arrowMarker called outside an active script step";
function arrowMarkerImpl(slotId, anchor, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE9);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "arrow-marker", anchor, style: opts };
  return createDrawingHandle(slotId, subId, "arrow-marker", state2);
}
function arrowMarker(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE9);
  }
  return arrowMarkerImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/annotations/text.js
var OUTSIDE_CTX_MESSAGE10 = "draw.text called outside an active script step";
function textImpl(slotId, anchor, body, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE10);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "text", anchor, body, style: opts };
  return createDrawingHandle(slotId, subId, "text", state2);
}
function text(arg1, arg2, arg3, arg4) {
  if (typeof arg1 !== "string" || arg2 === void 0 || typeof arg2 === "string" || typeof arg3 !== "string") {
    throw new Error(OUTSIDE_CTX_MESSAGE10);
  }
  return textImpl(arg1, arg2, arg3, arg4 ?? {});
}

// ../runtime/dist/emit/draw/boxes/circle.js
var OUTSIDE_CTX_MESSAGE11 = "draw.circle called outside an active script step";
function circleImpl(slotId, centre, radiusAnchor, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE11);
  const subId = nextSubId(ctx, slotId);
  const state2 = {
    kind: "circle",
    anchors: [centre, radiusAnchor],
    style: opts
  };
  return createDrawingHandle(slotId, subId, "circle", state2);
}
function circle(arg1, arg2, arg3, arg4) {
  if (typeof arg1 !== "string" || arg2 === void 0 || arg3 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE11);
  }
  return circleImpl(arg1, arg2, arg3, arg4 ?? {});
}

// ../runtime/dist/emit/draw/boxes/ellipse.js
var OUTSIDE_CTX_MESSAGE12 = "draw.ellipse called outside an active script step";
function ellipseImpl(slotId, a, b, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE12);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "ellipse", anchors: [a, b], style: opts };
  return createDrawingHandle(slotId, subId, "ellipse", state2);
}
function ellipse(arg1, arg2, arg3, arg4) {
  if (typeof arg1 !== "string" || arg2 === void 0 || arg3 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE12);
  }
  return ellipseImpl(arg1, arg2, arg3, arg4 ?? {});
}

// ../runtime/dist/emit/draw/boxes/fillBetween.js
var OUTSIDE_CTX_MESSAGE13 = "draw.fillBetween called outside an active script step";
function fillBetweenImpl(slotId, edgeA, edgeB, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE13);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "fill-between", edgeA, edgeB, style: opts };
  return createDrawingHandle(slotId, subId, "fill-between", state2);
}
function fillBetween(arg1, arg2, arg3, arg4) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2) || arg3 === void 0 || !Array.isArray(arg3)) {
    throw new Error(OUTSIDE_CTX_MESSAGE13);
  }
  return fillBetweenImpl(arg1, arg2, arg3, arg4 ?? {});
}

// ../runtime/dist/emit/draw/boxes/marker.js
var OUTSIDE_CTX_MESSAGE14 = "draw.marker called outside an active script step";
function markerImpl(slotId, anchor, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE14);
  const subId = nextSubId(ctx, slotId);
  const { text: text2, value, ...style } = opts;
  const state2 = {
    kind: "marker",
    anchor,
    ...text2 !== void 0 ? { text: text2 } : {},
    ...value !== void 0 ? { value } : {},
    style
  };
  return createDrawingHandle(slotId, subId, "marker", state2);
}
function marker(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE14);
  }
  return markerImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/boxes/path.js
var OUTSIDE_CTX_MESSAGE15 = "draw.path called outside an active script step";
function pathImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE15);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "path", anchors, style: opts };
  return createDrawingHandle(slotId, subId, "path", state2);
}
function path(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE15);
  }
  return pathImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/boxes/polyline.js
var OUTSIDE_CTX_MESSAGE16 = "draw.polyline called outside an active script step";
function polylineImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE16);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "polyline", anchors, style: opts };
  return createDrawingHandle(slotId, subId, "polyline", state2);
}
function polyline(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE16);
  }
  return polylineImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/boxes/rectangle.js
var OUTSIDE_CTX_MESSAGE17 = "draw.rectangle called outside an active script step";
function rectangleImpl(slotId, a, b, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE17);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "rectangle", anchors: [a, b], style: opts };
  return createDrawingHandle(slotId, subId, "rectangle", state2);
}
function rectangle(arg1, arg2, arg3, arg4) {
  if (typeof arg1 !== "string" || arg2 === void 0 || arg3 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE17);
  }
  return rectangleImpl(arg1, arg2, arg3, arg4 ?? {});
}

// ../runtime/dist/emit/draw/boxes/rotatedRectangle.js
var OUTSIDE_CTX_MESSAGE18 = "draw.rotatedRectangle called outside an active script step";
function rotatedRectangleImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE18);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "rotated-rectangle", anchors, style: opts };
  return createDrawingHandle(slotId, subId, "rotated-rectangle", state2);
}
function rotatedRectangle(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE18);
  }
  return rotatedRectangleImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/boxes/triangle.js
var OUTSIDE_CTX_MESSAGE19 = "draw.triangle called outside an active script step";
function triangleImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE19);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "triangle", anchors, style: opts };
  return createDrawingHandle(slotId, subId, "triangle", state2);
}
function triangle(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE19);
  }
  return triangleImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/channels/disjointChannel.js
var OUTSIDE_CTX_MESSAGE20 = "draw.disjointChannel called outside an active script step";
function disjointChannelImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE20);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "disjoint-channel", anchors, style: opts };
  return createDrawingHandle(slotId, subId, "disjoint-channel", state2);
}
function disjointChannel(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE20);
  }
  return disjointChannelImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/channels/flatTopBottom.js
var OUTSIDE_CTX_MESSAGE21 = "draw.flatTopBottom called outside an active script step";
function flatTopBottomImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE21);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "flat-top-bottom", anchors, style: opts };
  return createDrawingHandle(slotId, subId, "flat-top-bottom", state2);
}
function flatTopBottom(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE21);
  }
  return flatTopBottomImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/channels/regressionTrend.js
var OUTSIDE_CTX_MESSAGE22 = "draw.regressionTrend called outside an active script step";
function regressionTrendImpl(slotId, a, b, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE22);
  const subId = nextSubId(ctx, slotId);
  const state2 = {
    kind: "regression-trend",
    anchors: [a, b],
    style: opts
  };
  return createDrawingHandle(slotId, subId, "regression-trend", state2);
}
function regressionTrend(arg1, arg2, arg3, arg4) {
  if (typeof arg1 !== "string" || arg2 === void 0 || arg3 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE22);
  }
  return regressionTrendImpl(arg1, arg2, arg3, arg4 ?? {});
}

// ../runtime/dist/emit/draw/channels/trendChannel.js
var OUTSIDE_CTX_MESSAGE23 = "draw.trendChannel called outside an active script step";
function trendChannelImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE23);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "trend-channel", anchors, style: opts };
  return createDrawingHandle(slotId, subId, "trend-channel", state2);
}
function trendChannel(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE23);
  }
  return trendChannelImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/containers/frame.js
var OUTSIDE_CTX_MESSAGE24 = "draw.frame called outside an active script step";
function frameImpl(slotId, a, b, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE24);
  const subId = nextSubId(ctx, slotId);
  const state2 = {
    kind: "frame",
    anchors: [a, b],
    childHandleIds: [],
    style: opts
  };
  return createDrawingHandle(slotId, subId, "frame", state2);
}
function frame(arg1, arg2, arg3, arg4) {
  if (typeof arg1 !== "string" || arg2 === void 0 || arg3 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE24);
  }
  return frameImpl(arg1, arg2, arg3, arg4 ?? {});
}

// ../runtime/dist/emit/draw/containers/group.js
var OUTSIDE_CTX_MESSAGE25 = "draw.group called outside an active script step";
function groupImpl(slotId, childHandleIds) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE25);
  const subId = nextSubId(ctx, slotId);
  const state2 = {
    kind: "group",
    childHandleIds
  };
  return createDrawingHandle(slotId, subId, "group", state2);
}
function group(arg1, arg2) {
  if (typeof arg1 !== "string" || arg2 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE25);
  }
  return groupImpl(arg1, arg2);
}

// ../runtime/dist/emit/draw/curves/arc.js
var OUTSIDE_CTX_MESSAGE26 = "draw.arc called outside an active script step";
function arcImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE26);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "arc", anchors, style: opts };
  return createDrawingHandle(slotId, subId, "arc", state2);
}
function arc(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE26);
  }
  return arcImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/curves/brush.js
var OUTSIDE_CTX_MESSAGE27 = "draw.brush called outside an active script step";
function brushImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE27);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "brush", anchors, style: opts };
  return createDrawingHandle(slotId, subId, "brush", state2);
}
function brush(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2) || arg3 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE27);
  }
  return brushImpl(arg1, arg2, arg3);
}

// ../runtime/dist/emit/draw/curves/curve.js
var OUTSIDE_CTX_MESSAGE28 = "draw.curve called outside an active script step";
function curveImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE28);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "curve", anchors, style: opts };
  return createDrawingHandle(slotId, subId, "curve", state2);
}
function curve(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE28);
  }
  return curveImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/curves/doubleCurve.js
var OUTSIDE_CTX_MESSAGE29 = "draw.doubleCurve called outside an active script step";
function doubleCurveImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE29);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "double-curve", anchors, style: opts };
  return createDrawingHandle(slotId, subId, "double-curve", state2);
}
function doubleCurve(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE29);
  }
  return doubleCurveImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/curves/highlighter.js
var OUTSIDE_CTX_MESSAGE30 = "draw.highlighter called outside an active script step";
function highlighterImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE30);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "highlighter", anchors, style: opts };
  return createDrawingHandle(slotId, subId, "highlighter", state2);
}
function highlighter(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2) || arg3 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE30);
  }
  return highlighterImpl(arg1, arg2, arg3);
}

// ../runtime/dist/emit/draw/curves/pen.js
var OUTSIDE_CTX_MESSAGE31 = "draw.pen called outside an active script step";
function penImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE31);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "pen", anchors, style: opts };
  return createDrawingHandle(slotId, subId, "pen", state2);
}
function pen(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE31);
  }
  return penImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/cycles/cyclicLines.js
var OUTSIDE_CTX_MESSAGE32 = "draw.cyclicLines called outside an active script step";
function cyclicLinesImpl(slotId, a, b, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE32);
  const subId = nextSubId(ctx, slotId);
  const state2 = {
    kind: "cyclic-lines",
    anchors: [a, b],
    style: opts
  };
  return createDrawingHandle(slotId, subId, "cyclic-lines", state2);
}
function cyclicLines(arg1, arg2, arg3, arg4) {
  if (typeof arg1 !== "string" || arg2 === void 0 || arg3 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE32);
  }
  return cyclicLinesImpl(arg1, arg2, arg3, arg4 ?? {});
}

// ../runtime/dist/emit/draw/cycles/sineLine.js
var OUTSIDE_CTX_MESSAGE33 = "draw.sineLine called outside an active script step";
function sineLineImpl(slotId, a, b, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE33);
  const subId = nextSubId(ctx, slotId);
  const state2 = {
    kind: "sine-line",
    anchors: [a, b],
    style: opts
  };
  return createDrawingHandle(slotId, subId, "sine-line", state2);
}
function sineLine(arg1, arg2, arg3, arg4) {
  if (typeof arg1 !== "string" || arg2 === void 0 || arg3 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE33);
  }
  return sineLineImpl(arg1, arg2, arg3, arg4 ?? {});
}

// ../runtime/dist/emit/draw/cycles/timeCycles.js
var OUTSIDE_CTX_MESSAGE34 = "draw.timeCycles called outside an active script step";
function timeCyclesImpl(slotId, a, b, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE34);
  const subId = nextSubId(ctx, slotId);
  const state2 = {
    kind: "time-cycles",
    anchors: [a, b],
    style: opts
  };
  return createDrawingHandle(slotId, subId, "time-cycles", state2);
}
function timeCycles(arg1, arg2, arg3, arg4) {
  if (typeof arg1 !== "string" || arg2 === void 0 || arg3 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE34);
  }
  return timeCyclesImpl(arg1, arg2, arg3, arg4 ?? {});
}

// ../runtime/dist/emit/draw/elliott/elliottCorrectionWave.js
var OUTSIDE_CTX_MESSAGE35 = "draw.elliottCorrectionWave called outside an active script step";
function elliottCorrectionWaveImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE35);
  const subId = nextSubId(ctx, slotId);
  const { labels, ...style } = opts;
  const state2 = labels === void 0 ? { kind: "elliott-correction-wave", anchors, style } : { kind: "elliott-correction-wave", anchors, labels, style };
  return createDrawingHandle(slotId, subId, "elliott-correction-wave", state2);
}
function elliottCorrectionWave(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE35);
  }
  return elliottCorrectionWaveImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/elliott/elliottDoubleCombo.js
var OUTSIDE_CTX_MESSAGE36 = "draw.elliottDoubleCombo called outside an active script step";
function elliottDoubleComboImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE36);
  const subId = nextSubId(ctx, slotId);
  const { labels, ...style } = opts;
  const state2 = labels === void 0 ? { kind: "elliott-double-combo", anchors, style } : { kind: "elliott-double-combo", anchors, labels, style };
  return createDrawingHandle(slotId, subId, "elliott-double-combo", state2);
}
function elliottDoubleCombo(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE36);
  }
  return elliottDoubleComboImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/elliott/elliottImpulseWave.js
var OUTSIDE_CTX_MESSAGE37 = "draw.elliottImpulseWave called outside an active script step";
function elliottImpulseWaveImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE37);
  const subId = nextSubId(ctx, slotId);
  const { labels, ...style } = opts;
  const state2 = labels === void 0 ? { kind: "elliott-impulse-wave", anchors, style } : { kind: "elliott-impulse-wave", anchors, labels, style };
  return createDrawingHandle(slotId, subId, "elliott-impulse-wave", state2);
}
function elliottImpulseWave(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE37);
  }
  return elliottImpulseWaveImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/elliott/elliottTriangleWave.js
var OUTSIDE_CTX_MESSAGE38 = "draw.elliottTriangleWave called outside an active script step";
function elliottTriangleWaveImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE38);
  const subId = nextSubId(ctx, slotId);
  const { labels, ...style } = opts;
  const state2 = labels === void 0 ? { kind: "elliott-triangle-wave", anchors, style } : { kind: "elliott-triangle-wave", anchors, labels, style };
  return createDrawingHandle(slotId, subId, "elliott-triangle-wave", state2);
}
function elliottTriangleWave(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE38);
  }
  return elliottTriangleWaveImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/elliott/elliottTripleCombo.js
var OUTSIDE_CTX_MESSAGE39 = "draw.elliottTripleCombo called outside an active script step";
function elliottTripleComboImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE39);
  const subId = nextSubId(ctx, slotId);
  const { labels, ...style } = opts;
  const state2 = labels === void 0 ? { kind: "elliott-triple-combo", anchors, style } : { kind: "elliott-triple-combo", anchors, labels, style };
  return createDrawingHandle(slotId, subId, "elliott-triple-combo", state2);
}
function elliottTripleCombo(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE39);
  }
  return elliottTripleComboImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/fibA/fibChannel.js
var OUTSIDE_CTX_MESSAGE40 = "draw.fibChannel called outside an active script step";
function fibChannelImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE40);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "fib-channel", anchors, style: opts };
  return createDrawingHandle(slotId, subId, "fib-channel", state2);
}
function fibChannel(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE40);
  }
  return fibChannelImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/fibA/fibRetracement.js
var OUTSIDE_CTX_MESSAGE41 = "draw.fibRetracement called outside an active script step";
function fibRetracementImpl(slotId, a, b, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE41);
  const subId = nextSubId(ctx, slotId);
  const state2 = {
    kind: "fib-retracement",
    anchors: [a, b],
    style: opts
  };
  return createDrawingHandle(slotId, subId, "fib-retracement", state2);
}
function fibRetracement(arg1, arg2, arg3, arg4) {
  if (typeof arg1 !== "string" || arg2 === void 0 || arg3 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE41);
  }
  return fibRetracementImpl(arg1, arg2, arg3, arg4 ?? {});
}

// ../runtime/dist/emit/draw/fibA/fibTimeZone.js
var OUTSIDE_CTX_MESSAGE42 = "draw.fibTimeZone called outside an active script step";
function fibTimeZoneImpl(slotId, a, b, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE42);
  const subId = nextSubId(ctx, slotId);
  const state2 = {
    kind: "fib-time-zone",
    anchors: [a, b],
    style: opts
  };
  return createDrawingHandle(slotId, subId, "fib-time-zone", state2);
}
function fibTimeZone(arg1, arg2, arg3, arg4) {
  if (typeof arg1 !== "string" || arg2 === void 0 || arg3 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE42);
  }
  return fibTimeZoneImpl(arg1, arg2, arg3, arg4 ?? {});
}

// ../runtime/dist/emit/draw/fibA/fibTrendExtension.js
var OUTSIDE_CTX_MESSAGE43 = "draw.fibTrendExtension called outside an active script step";
function fibTrendExtensionImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE43);
  const subId = nextSubId(ctx, slotId);
  const state2 = {
    kind: "fib-trend-extension",
    anchors,
    style: opts
  };
  return createDrawingHandle(slotId, subId, "fib-trend-extension", state2);
}
function fibTrendExtension(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE43);
  }
  return fibTrendExtensionImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/fibA/fibWedge.js
var OUTSIDE_CTX_MESSAGE44 = "draw.fibWedge called outside an active script step";
function fibWedgeImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE44);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "fib-wedge", anchors, style: opts };
  return createDrawingHandle(slotId, subId, "fib-wedge", state2);
}
function fibWedge(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE44);
  }
  return fibWedgeImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/fibB/fibCircles.js
var OUTSIDE_CTX_MESSAGE45 = "draw.fibCircles called outside an active script step";
function fibCirclesImpl(slotId, a, b, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE45);
  const subId = nextSubId(ctx, slotId);
  const state2 = {
    kind: "fib-circles",
    anchors: [a, b],
    style: opts
  };
  return createDrawingHandle(slotId, subId, "fib-circles", state2);
}
function fibCircles(arg1, arg2, arg3, arg4) {
  if (typeof arg1 !== "string" || arg2 === void 0 || arg3 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE45);
  }
  return fibCirclesImpl(arg1, arg2, arg3, arg4 ?? {});
}

// ../runtime/dist/emit/draw/fibB/fibSpeedArcs.js
var OUTSIDE_CTX_MESSAGE46 = "draw.fibSpeedArcs called outside an active script step";
function fibSpeedArcsImpl(slotId, a, b, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE46);
  const subId = nextSubId(ctx, slotId);
  const state2 = {
    kind: "fib-speed-arcs",
    anchors: [a, b],
    style: opts
  };
  return createDrawingHandle(slotId, subId, "fib-speed-arcs", state2);
}
function fibSpeedArcs(arg1, arg2, arg3, arg4) {
  if (typeof arg1 !== "string" || arg2 === void 0 || arg3 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE46);
  }
  return fibSpeedArcsImpl(arg1, arg2, arg3, arg4 ?? {});
}

// ../runtime/dist/emit/draw/fibB/fibSpeedFan.js
var OUTSIDE_CTX_MESSAGE47 = "draw.fibSpeedFan called outside an active script step";
function fibSpeedFanImpl(slotId, a, b, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE47);
  const subId = nextSubId(ctx, slotId);
  const state2 = {
    kind: "fib-speed-fan",
    anchors: [a, b],
    style: opts
  };
  return createDrawingHandle(slotId, subId, "fib-speed-fan", state2);
}
function fibSpeedFan(arg1, arg2, arg3, arg4) {
  if (typeof arg1 !== "string" || arg2 === void 0 || arg3 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE47);
  }
  return fibSpeedFanImpl(arg1, arg2, arg3, arg4 ?? {});
}

// ../runtime/dist/emit/draw/fibB/fibSpiral.js
var OUTSIDE_CTX_MESSAGE48 = "draw.fibSpiral called outside an active script step";
function fibSpiralImpl(slotId, a, b, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE48);
  const subId = nextSubId(ctx, slotId);
  const state2 = {
    kind: "fib-spiral",
    anchors: [a, b],
    style: opts
  };
  return createDrawingHandle(slotId, subId, "fib-spiral", state2);
}
function fibSpiral(arg1, arg2, arg3, arg4) {
  if (typeof arg1 !== "string" || arg2 === void 0 || arg3 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE48);
  }
  return fibSpiralImpl(arg1, arg2, arg3, arg4 ?? {});
}

// ../runtime/dist/emit/draw/fibB/fibTrendTime.js
var OUTSIDE_CTX_MESSAGE49 = "draw.fibTrendTime called outside an active script step";
function fibTrendTimeImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE49);
  const subId = nextSubId(ctx, slotId);
  const state2 = {
    kind: "fib-trend-time",
    anchors,
    style: opts
  };
  return createDrawingHandle(slotId, subId, "fib-trend-time", state2);
}
function fibTrendTime(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE49);
  }
  return fibTrendTimeImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/gann/gannBox.js
var OUTSIDE_CTX_MESSAGE50 = "draw.gannBox called outside an active script step";
function gannBoxImpl(slotId, a, b, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE50);
  const subId = nextSubId(ctx, slotId);
  const state2 = {
    kind: "gann-box",
    anchors: [a, b],
    style: opts
  };
  return createDrawingHandle(slotId, subId, "gann-box", state2);
}
function gannBox(arg1, arg2, arg3, arg4) {
  if (typeof arg1 !== "string" || arg2 === void 0 || arg3 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE50);
  }
  return gannBoxImpl(arg1, arg2, arg3, arg4 ?? {});
}

// ../runtime/dist/emit/draw/gann/gannFan.js
var OUTSIDE_CTX_MESSAGE51 = "draw.gannFan called outside an active script step";
function gannFanImpl(slotId, a, b, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE51);
  const subId = nextSubId(ctx, slotId);
  const state2 = {
    kind: "gann-fan",
    anchors: [a, b],
    style: opts
  };
  return createDrawingHandle(slotId, subId, "gann-fan", state2);
}
function gannFan(arg1, arg2, arg3, arg4) {
  if (typeof arg1 !== "string" || arg2 === void 0 || arg3 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE51);
  }
  return gannFanImpl(arg1, arg2, arg3, arg4 ?? {});
}

// ../runtime/dist/emit/draw/gann/gannSquare.js
var OUTSIDE_CTX_MESSAGE52 = "draw.gannSquare called outside an active script step";
function gannSquareImpl(slotId, a, b, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE52);
  const subId = nextSubId(ctx, slotId);
  const state2 = {
    kind: "gann-square",
    anchors: [a, b],
    style: opts
  };
  return createDrawingHandle(slotId, subId, "gann-square", state2);
}
function gannSquare(arg1, arg2, arg3, arg4) {
  if (typeof arg1 !== "string" || arg2 === void 0 || arg3 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE52);
  }
  return gannSquareImpl(arg1, arg2, arg3, arg4 ?? {});
}

// ../runtime/dist/emit/draw/gann/gannSquareFixed.js
var OUTSIDE_CTX_MESSAGE53 = "draw.gannSquareFixed called outside an active script step";
function gannSquareFixedImpl(slotId, anchor, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE53);
  const subId = nextSubId(ctx, slotId);
  const state2 = {
    kind: "gann-square-fixed",
    anchor,
    style: opts
  };
  return createDrawingHandle(slotId, subId, "gann-square-fixed", state2);
}
function gannSquareFixed(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE53);
  }
  return gannSquareFixedImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/lines/crossLine.js
var OUTSIDE_CTX_MESSAGE54 = "draw.crossLine called outside an active script step";
function crossLineImpl(slotId, anchor, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE54);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "cross-line", anchor, style: opts };
  return createDrawingHandle(slotId, subId, "cross-line", state2);
}
function crossLine(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || typeof arg2 !== "object") {
    throw new Error(OUTSIDE_CTX_MESSAGE54);
  }
  return crossLineImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/lines/horizontalLine.js
var OUTSIDE_CTX_MESSAGE55 = "draw.horizontalLine called outside an active script step";
function horizontalLineImpl(slotId, price2, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE55);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "horizontal-line", price: price2, style: opts };
  return createDrawingHandle(slotId, subId, "horizontal-line", state2);
}
function horizontalLine(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || typeof arg2 !== "number") {
    throw new Error(OUTSIDE_CTX_MESSAGE55);
  }
  return horizontalLineImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/lines/horizontalRay.js
var OUTSIDE_CTX_MESSAGE56 = "draw.horizontalRay called outside an active script step";
function horizontalRayImpl(slotId, anchor, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE56);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "horizontal-ray", anchor, style: opts };
  return createDrawingHandle(slotId, subId, "horizontal-ray", state2);
}
function horizontalRay(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || typeof arg2 !== "object") {
    throw new Error(OUTSIDE_CTX_MESSAGE56);
  }
  return horizontalRayImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/lines/line.js
var OUTSIDE_CTX_MESSAGE57 = "draw.line called outside an active script step";
function lineImpl(slotId, a, b, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE57);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "line", anchors: [a, b], style: opts };
  return createDrawingHandle(slotId, subId, "line", state2);
}
function line(arg1, arg2, arg3, arg4) {
  if (typeof arg1 !== "string" || arg2 === void 0 || arg3 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE57);
  }
  return lineImpl(arg1, arg2, arg3, arg4 ?? {});
}

// ../runtime/dist/emit/draw/lines/trendAngle.js
var OUTSIDE_CTX_MESSAGE58 = "draw.trendAngle called outside an active script step";
function trendAngleImpl(slotId, a, b, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE58);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "trend-angle", anchors: [a, b], style: opts };
  return createDrawingHandle(slotId, subId, "trend-angle", state2);
}
function trendAngle(arg1, arg2, arg3, arg4) {
  if (typeof arg1 !== "string" || arg2 === void 0 || arg3 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE58);
  }
  return trendAngleImpl(arg1, arg2, arg3, arg4 ?? {});
}

// ../runtime/dist/emit/draw/lines/verticalLine.js
var OUTSIDE_CTX_MESSAGE59 = "draw.verticalLine called outside an active script step";
function verticalLineImpl(slotId, time3, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE59);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "vertical-line", time: time3, style: opts };
  return createDrawingHandle(slotId, subId, "vertical-line", state2);
}
function verticalLine(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || typeof arg2 !== "number") {
    throw new Error(OUTSIDE_CTX_MESSAGE59);
  }
  return verticalLineImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/patterns/abcdPattern.js
var OUTSIDE_CTX_MESSAGE60 = "draw.abcdPattern called outside an active script step";
function abcdPatternImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE60);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "abcd-pattern", anchors, style: opts };
  return createDrawingHandle(slotId, subId, "abcd-pattern", state2);
}
function abcdPattern(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE60);
  }
  return abcdPatternImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/patterns/cypherPattern.js
var OUTSIDE_CTX_MESSAGE61 = "draw.cypherPattern called outside an active script step";
function cypherPatternImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE61);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "cypher-pattern", anchors, style: opts };
  return createDrawingHandle(slotId, subId, "cypher-pattern", state2);
}
function cypherPattern(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE61);
  }
  return cypherPatternImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/patterns/headAndShoulders.js
var OUTSIDE_CTX_MESSAGE62 = "draw.headAndShoulders called outside an active script step";
function headAndShouldersImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE62);
  const subId = nextSubId(ctx, slotId);
  const state2 = {
    kind: "head-and-shoulders",
    anchors,
    style: opts
  };
  return createDrawingHandle(slotId, subId, "head-and-shoulders", state2);
}
function headAndShoulders(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE62);
  }
  return headAndShouldersImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/patterns/threeDrivesPattern.js
var OUTSIDE_CTX_MESSAGE63 = "draw.threeDrivesPattern called outside an active script step";
function threeDrivesPatternImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE63);
  const subId = nextSubId(ctx, slotId);
  const state2 = {
    kind: "three-drives-pattern",
    anchors,
    style: opts
  };
  return createDrawingHandle(slotId, subId, "three-drives-pattern", state2);
}
function threeDrivesPattern(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE63);
  }
  return threeDrivesPatternImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/patterns/trianglePattern.js
var OUTSIDE_CTX_MESSAGE64 = "draw.trianglePattern called outside an active script step";
function trianglePatternImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE64);
  const subId = nextSubId(ctx, slotId);
  const state2 = {
    kind: "triangle-pattern",
    anchors,
    style: opts
  };
  return createDrawingHandle(slotId, subId, "triangle-pattern", state2);
}
function trianglePattern(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE64);
  }
  return trianglePatternImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/patterns/xabcdPattern.js
var OUTSIDE_CTX_MESSAGE65 = "draw.xabcdPattern called outside an active script step";
function xabcdPatternImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE65);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "xabcd-pattern", anchors, style: opts };
  return createDrawingHandle(slotId, subId, "xabcd-pattern", state2);
}
function xabcdPattern(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE65);
  }
  return xabcdPatternImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/pitchforks/pitchfan.js
var OUTSIDE_CTX_MESSAGE66 = "draw.pitchfan called outside an active script step";
function pitchfanImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE66);
  const subId = nextSubId(ctx, slotId);
  const state2 = { kind: "pitchfan", anchors, style: opts };
  return createDrawingHandle(slotId, subId, "pitchfan", state2);
}
function pitchfan(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE66);
  }
  return pitchfanImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/pitchforks/pitchfork.js
var OUTSIDE_CTX_MESSAGE67 = "draw.pitchfork called outside an active script step";
function pitchforkImpl(slotId, anchors, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE67);
  const subId = nextSubId(ctx, slotId);
  const { variant: variantOpt, ...style } = opts;
  const state2 = {
    kind: "pitchfork",
    anchors,
    variant: variantOpt ?? "standard",
    style
  };
  return createDrawingHandle(slotId, subId, "pitchfork", state2);
}
function pitchfork(arg1, arg2, arg3) {
  if (typeof arg1 !== "string" || arg2 === void 0 || !Array.isArray(arg2)) {
    throw new Error(OUTSIDE_CTX_MESSAGE67);
  }
  return pitchforkImpl(arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/draw/table/table.js
var OUTSIDE_CTX_MESSAGE68 = "draw.table called outside an active script step";
function tableImpl(slotId, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(OUTSIDE_CTX_MESSAGE68);
  const subId = nextSubId(ctx, slotId);
  const state2 = {
    kind: "table",
    position: opts.position,
    cells: opts.cells,
    ...opts.borderColor === void 0 ? {} : { borderColor: opts.borderColor },
    ...opts.borderWidth === void 0 ? {} : { borderWidth: opts.borderWidth },
    ...opts.frame === void 0 ? {} : { frame: opts.frame }
  };
  return createDrawingHandle(slotId, subId, "table", state2);
}
function table2(arg1, arg2) {
  if (typeof arg1 !== "string" || arg2 === void 0) {
    throw new Error(OUTSIDE_CTX_MESSAGE68);
  }
  return tableImpl(arg1, arg2);
}

// ../runtime/dist/emit/draw/namespace.js
var KIND_IMPLS = {
  // Task 5 — Lines/Rays
  line,
  horizontalLine,
  horizontalRay,
  verticalLine,
  crossLine,
  trendAngle,
  // Task 6 — Boxes A
  rectangle,
  rotatedRectangle,
  triangle,
  polyline,
  // Task 7 — Boxes B
  circle,
  ellipse,
  path,
  fillBetween,
  marker,
  // Task 8 — Curves
  arc,
  curve,
  doubleCurve,
  // Task 8 — Freehand
  pen,
  highlighter,
  brush,
  // Task 9 — Annotations
  text,
  arrow,
  arrowMarker,
  arrowMarkUp,
  arrowMarkDown,
  // Task 10 — Channels
  trendChannel,
  flatTopBottom,
  disjointChannel,
  regressionTrend,
  // Task 11 — Fibonacci A
  fibRetracement,
  fibTrendExtension,
  fibChannel,
  fibTimeZone,
  fibWedge,
  // Task 12 — Fibonacci B
  fibSpeedFan,
  fibSpeedArcs,
  fibSpiral,
  fibCircles,
  fibTrendTime,
  // Task 13 — Gann
  gannBox,
  gannSquareFixed,
  gannSquare,
  gannFan,
  // Task 14 — Pitchforks
  pitchfork,
  pitchfan,
  // Task 15 — Harmonic Patterns
  xabcdPattern,
  cypherPattern,
  headAndShoulders,
  abcdPattern,
  trianglePattern,
  threeDrivesPattern,
  // Task 16 — Elliott Waves
  elliottImpulseWave,
  elliottCorrectionWave,
  elliottTriangleWave,
  elliottDoubleCombo,
  elliottTripleCombo,
  // Task 17 — Cycles
  cyclicLines,
  timeCycles,
  sineLine,
  // Task 18 — Containers
  group,
  frame,
  // Phase 5 — Viewport overlays
  table: table2
};
var IMPL_KIND_NAMES = new Set(Object.keys(KIND_IMPLS));
var DRAW_NAMESPACE = new Proxy(KIND_IMPLS, {
  get(target, property) {
    const name = String(property);
    if (IMPL_KIND_NAMES.has(name)) {
      return Reflect.get(target, property);
    }
    return Reflect.get(draw, property);
  }
});

// ../runtime/dist/emit/hline.js
var OUTSIDE_CTX_MESSAGE69 = "hline called outside an active script step";
function hlineImpl(ctx, slotId, price2, opts) {
  const style = {
    kind: "horizontal-line",
    lineWidth: opts.lineWidth ?? 1,
    lineStyle: opts.lineStyle ?? "solid"
  };
  if (!ctx.capabilities.plots.has("horizontal-line")) {
    pushDiagnostic(ctx.emissions, {
      kind: "diagnostic",
      severity: "warning",
      code: "unsupported-plot-kind",
      message: 'Adapter cannot render plot kind "horizontal-line".',
      slotId,
      bar: ctx.barIndex()
    });
    return;
  }
  const pane = resolvePane(opts.pane, ctx, slotId);
  const emission = {
    kind: "plot",
    slotId,
    title: opts.title ?? "",
    style,
    bar: ctx.barIndex(),
    time: ctx.stream.bar.time,
    value: Number.isFinite(price2) ? price2 : null,
    color: opts.color ?? null,
    meta: {},
    pane,
    ...opts.visible === false ? { visible: false } : {}
  };
  pushPlot(ctx.emissions, applyPlotOverride(emission, ctx.plotOverrides[slotId]));
}
function hline2(arg1, arg2, arg3) {
  if (typeof arg1 !== "string") {
    throw new Error(OUTSIDE_CTX_MESSAGE69);
  }
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (!ctx)
    throw new Error(OUTSIDE_CTX_MESSAGE69);
  if (typeof arg2 !== "number") {
    throw new Error(OUTSIDE_CTX_MESSAGE69);
  }
  hlineImpl(ctx, arg1, arg2, arg3 ?? {});
}

// ../runtime/dist/emit/order.js
var outsideCtxMessage = (member) => `order.${member} called outside an active script step`;
function computeDedupeKey2(slotId, bar, action, qty, label, meta) {
  return `${slotId}::${bar}::${hashStringStable(action + String(qty) + label + JSON.stringify(meta))}`;
}
function orderImpl(ctx, slotId, action, opts) {
  if (ctx.capabilities.orders !== true) {
    if (!ctx.diagnosedOrderSlots.has(slotId)) {
      ctx.diagnosedOrderSlots.add(slotId);
      pushDiagnostic(ctx.emissions, {
        kind: "diagnostic",
        severity: "warning",
        code: "unsupported-orders",
        message: "Adapter does not support order emissions.",
        slotId,
        bar: ctx.barIndex()
      });
    }
    return;
  }
  const bar = ctx.barIndex();
  const qty = opts.qty ?? null;
  const label = opts.label ?? "";
  const meta = snapshotMeta(opts.meta ?? {});
  const emission = {
    kind: "order",
    slotId,
    action,
    qty,
    label,
    bar,
    time: ctx.stream.bar.time,
    meta,
    dedupeKey: computeDedupeKey2(slotId, bar, action, qty, label, meta)
  };
  if (!pushOrder(ctx.emissions, emission))
    return;
  ctx.pendingOrders.push({ emission, marker: opts.marker !== false });
}
function emit2(member, arg1, arg2) {
  if (typeof arg1 !== "string") {
    throw new Error(outsideCtxMessage(member));
  }
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(outsideCtxMessage(member));
  orderImpl(ctx, arg1, member, arg2 ?? {});
}
function buy(arg1, arg2) {
  emit2("buy", arg1, arg2);
}
function sell(arg1, arg2) {
  emit2("sell", arg1, arg2);
}
function close(arg1, arg2) {
  emit2("close", arg1, arg2);
}
function position() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error(outsideCtxMessage("position"));
  return ctx.orderPosition;
}
var ORDER_NAMESPACE = Object.freeze({ buy, sell, close, position });

// ../runtime/dist/emit/orderPosition.js
var MARKER_BUY_COLOR = "#26a69a";
var MARKER_SELL_COLOR = "#ef5350";
var MARKER_ARROW_SIZE = 12;
var MARKER_TITLE = "Order";
var ORDER_MARKER_SLOT_SUFFIX = "#marker";
var ORDER_LABEL_SLOT_SUFFIX = "#label";
function freezePosition(size, avgPrice, entryBar) {
  return Object.freeze({ size, avgPrice, entryBar });
}
function applyOrderToPosition(prev, emission, bar, price2) {
  if (emission.action === "close")
    return FLAT_ORDER_POSITION;
  const qty = emission.qty ?? 1;
  const size = prev.size + (emission.action === "buy" ? qty : -qty);
  if (size === 0)
    return FLAT_ORDER_POSITION;
  if (prev.size === 0 || Math.sign(prev.size) !== Math.sign(size)) {
    return freezePosition(size, finiteOrNull(price2), bar);
  }
  const prevUnits = Math.abs(prev.size);
  const addedUnits = Math.abs(size) - prevUnits;
  if (addedUnits <= 0 || prev.avgPrice === null) {
    return freezePosition(size, prev.avgPrice, prev.entryBar);
  }
  const weighted = (prev.avgPrice * prevUnits + price2 * addedUnits) / Math.abs(size);
  return freezePosition(size, finiteOrNull(weighted), prev.entryBar);
}
function emitOrderMarkers(ctx, emission) {
  const isBuy = emission.action === "buy";
  const color2 = isBuy ? MARKER_BUY_COLOR : MARKER_SELL_COLOR;
  const value = resolveValue(Number(isBuy ? ctx.stream.bar.low : ctx.stream.bar.high));
  if (ctx.capabilities.plots.has("arrow")) {
    emitPlot(ctx, `${emission.slotId}${ORDER_MARKER_SLOT_SUFFIX}`, { kind: "arrow", direction: isBuy ? "up" : "down", size: MARKER_ARROW_SIZE }, {
      title: MARKER_TITLE,
      value,
      color: color2,
      paneOpt: "overlay",
      visible: void 0,
      xShift: 0,
      z: 0,
      colorValue: void 0
    });
  }
  if (emission.label !== "" && ctx.capabilities.plots.has("label")) {
    emitPlot(ctx, `${emission.slotId}${ORDER_LABEL_SLOT_SUFFIX}`, { kind: "label", text: emission.label, position: isBuy ? "below" : "above" }, {
      title: MARKER_TITLE,
      value,
      color: color2,
      paneOpt: "overlay",
      visible: void 0,
      xShift: 0,
      z: 0,
      colorValue: void 0
    });
  }
}
function foldConfirmedOrders(ctx) {
  const pending = ctx.pendingOrders;
  if (pending.length === 0)
    return;
  const bar = ctx.barIndex();
  const price2 = Number(ctx.stream.bar.close);
  let position2 = ctx.orderPosition;
  for (const record of pending) {
    position2 = applyOrderToPosition(position2, record.emission, bar, price2);
    if (record.marker)
      emitOrderMarkers(ctx, record.emission);
  }
  ctx.orderPosition = position2;
}

// ../runtime/dist/emit/plotCandle.js
var CANDLE_OUTSIDE_CTX_MESSAGE = "plotcandle called outside an active script step";
var BAR_OUTSIDE_CTX_MESSAGE = "plotbar called outside an active script step";
var DEFAULT_CANDLE_BULL = "#26a69a";
var DEFAULT_CANDLE_BEAR = "#ef5350";
function plotcandleImpl(ctx, slotId, open, high, low, close2, opts) {
  const resolvedClose = resolveValue(close2);
  const style = {
    kind: "candle",
    open: resolveValue(open),
    high: resolveValue(high),
    low: resolveValue(low),
    close: resolvedClose,
    bull: opts.bull ?? DEFAULT_CANDLE_BULL,
    bear: opts.bear ?? DEFAULT_CANDLE_BEAR,
    ...opts.doji === void 0 ? {} : { doji: opts.doji },
    ...opts.wickColor === void 0 ? {} : { wickColor: opts.wickColor },
    ...opts.borderColor === void 0 ? {} : { borderColor: opts.borderColor }
  };
  emitPlot(ctx, slotId, style, {
    title: opts.title ?? "",
    value: resolvedClose,
    color: null,
    paneOpt: opts.pane,
    visible: opts.visible,
    xShift: 0,
    z: opts.z ?? 0,
    colorValue: void 0
  });
}
function plotbarImpl(ctx, slotId, open, high, low, close2, opts) {
  const resolvedOpen = resolveValue(open);
  const resolvedClose = resolveValue(close2);
  const up = resolvedClose === null || resolvedOpen === null || resolvedClose >= resolvedOpen;
  const color2 = up ? opts.upColor ?? opts.color ?? DEFAULT_CANDLE_BULL : opts.downColor ?? opts.color ?? DEFAULT_CANDLE_BEAR;
  const style = {
    kind: "ohlc-bar",
    open: resolvedOpen,
    high: resolveValue(high),
    low: resolveValue(low),
    close: resolvedClose,
    color: color2,
    ...opts.upColor === void 0 ? {} : { upColor: opts.upColor },
    ...opts.downColor === void 0 ? {} : { downColor: opts.downColor }
  };
  emitPlot(ctx, slotId, style, {
    title: opts.title ?? "",
    value: resolvedClose,
    color: null,
    paneOpt: opts.pane,
    visible: opts.visible,
    xShift: 0,
    z: opts.z ?? 0,
    colorValue: void 0
  });
}
function plotcandle2(arg1, arg2, arg3, arg4, arg5, arg6) {
  if (typeof arg1 !== "string" || !isNumberOrSeries(arg5)) {
    throw new Error(CANDLE_OUTSIDE_CTX_MESSAGE);
  }
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (!ctx)
    throw new Error(CANDLE_OUTSIDE_CTX_MESSAGE);
  plotcandleImpl(ctx, arg1, arg2, arg3, arg4, arg5, arg6 ?? {});
}
function plotbar2(arg1, arg2, arg3, arg4, arg5, arg6) {
  if (typeof arg1 !== "string" || !isNumberOrSeries(arg5)) {
    throw new Error(BAR_OUTSIDE_CTX_MESSAGE);
  }
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (!ctx)
    throw new Error(BAR_OUTSIDE_CTX_MESSAGE);
  plotbarImpl(ctx, arg1, arg2, arg3, arg4, arg5, arg6 ?? {});
}

// ../runtime/dist/structures/options.js
var SupportResistanceError = class extends Error {
  constructor(code) {
    super(code);
    __publicField(this, "code");
    this.code = code;
    this.name = "SupportResistanceError";
  }
};
function isPlainRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}
var SETTING_KEYS = [
  "lookback",
  "leftBars",
  "rightBars",
  "atrLength",
  "minTouches",
  "touchSpacing",
  "minSpan",
  "maxZones",
  "correctionBars",
  "minWidthAtr",
  "breakBufferAtr"
];
function sameSupportResistanceOptions(first, second) {
  if (SETTING_KEYS.some((key) => first[key] !== second[key]))
    return false;
  if (first.mode === "atr")
    return second.mode === "atr" && first.toleranceAtr === second.toleranceAtr;
  return second.mode === "percent" && first.tolerancePercent === second.tolerancePercent;
}
function numberIn(value, min, max, integer) {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max && (!integer || Number.isInteger(value));
}
function normalizeSupportResistanceOptions(input2) {
  return readOptions(input2 === void 0 ? {} : input2);
}
function readOptions(input2) {
  if (!isPlainRecord(input2))
    throw new SupportResistanceError("invalid-options");
  const bag = input2;
  const defaults = SUPPORT_RESISTANCE_DEFAULTS;
  const integer = (key, bounds) => {
    const value = bag[key] === void 0 ? defaults[key] : bag[key];
    if (!numberIn(value, bounds[0], bounds[1], true))
      throw new SupportResistanceError("invalid-options");
    return value;
  };
  const scalar = (key, fallback2, min, max) => {
    const value = bag[key] === void 0 ? fallback2 : bag[key];
    if (!numberIn(value, min, max, false))
      throw new SupportResistanceError("invalid-options");
    return value;
  };
  const common = {
    lookback: integer("lookback", SUPPORT_RESISTANCE_LIMITS.lookback),
    leftBars: integer("leftBars", SUPPORT_RESISTANCE_LIMITS.pivot),
    rightBars: integer("rightBars", SUPPORT_RESISTANCE_LIMITS.pivot),
    atrLength: integer("atrLength", SUPPORT_RESISTANCE_LIMITS.atrLength),
    minTouches: integer("minTouches", SUPPORT_RESISTANCE_LIMITS.minTouches),
    touchSpacing: integer("touchSpacing", SUPPORT_RESISTANCE_LIMITS.touchSpacing),
    minSpan: integer("minSpan", SUPPORT_RESISTANCE_LIMITS.minSpan),
    maxZones: integer("maxZones", SUPPORT_RESISTANCE_LIMITS.maxZones),
    correctionBars: integer("correctionBars", SUPPORT_RESISTANCE_LIMITS.correctionBars),
    minWidthAtr: scalar("minWidthAtr", defaults.minWidthAtr, ...SUPPORT_RESISTANCE_LIMITS.minWidthAtr),
    breakBufferAtr: scalar("breakBufferAtr", defaults.breakBufferAtr, ...SUPPORT_RESISTANCE_LIMITS.breakBufferAtr)
  };
  if (common.leftBars + common.rightBars + 1 > common.lookback || common.atrLength > common.lookback || common.minSpan + common.rightBars >= common.lookback || (common.minTouches - 1) * common.touchSpacing + common.rightBars >= common.lookback)
    throw new SupportResistanceError("invalid-options");
  const mode = bag.mode === void 0 ? "atr" : bag.mode;
  const allowed = /* @__PURE__ */ new Set([
    ...Object.keys(common),
    "mode",
    mode === "atr" ? "toleranceAtr" : "tolerancePercent"
  ]);
  if (Object.keys(bag).some((key) => !allowed.has(key)))
    throw new SupportResistanceError("invalid-options");
  if (mode === "atr")
    return Object.freeze({
      ...common,
      mode,
      toleranceAtr: scalar("toleranceAtr", defaults.toleranceAtr, ...SUPPORT_RESISTANCE_LIMITS.toleranceAtr)
    });
  if (mode === "percent")
    return Object.freeze({
      ...common,
      mode,
      tolerancePercent: scalar("tolerancePercent", SUPPORT_RESISTANCE_DEFAULT_TOLERANCE_PERCENT, ...SUPPORT_RESISTANCE_LIMITS.tolerancePercent)
    });
  throw new SupportResistanceError("invalid-options");
}

// ../runtime/dist/ta/lib/causal-kernels.js
function confirmedPivot(at, left, right, side) {
  const center = at(right);
  if (!Number.isFinite(center))
    return Number.NaN;
  for (let age = 0; age <= left + right; age += 1) {
    if (age === right)
      continue;
    const value = at(age);
    if (!Number.isFinite(value))
      return Number.NaN;
    if (disqualifiesPivot(value, center, side, age > right))
      return Number.NaN;
  }
  return center;
}
function disqualifiesPivot(value, center, side, strict) {
  if (side === "high") {
    if (strict)
      return value >= center;
    return value > center;
  }
  if (strict)
    return value <= center;
  return value < center;
}
function scalarTrueRange(high, low, previous) {
  return Number.isFinite(previous) ? Math.max(high - low, Math.abs(high - previous), Math.abs(low - previous)) : high - low;
}
function wilderSeed(sumBefore, sample2, length) {
  return (sumBefore + sample2) / length;
}

// ../runtime/dist/ta/lib/wilderSmoothing.js
function wilderStep(prev, sample2, length) {
  return (prev * (length - 1) + sample2) / length;
}

// ../runtime/dist/structures/transition.js
function emptyState() {
  return {
    index: -1,
    startTime: null,
    generation: 0,
    candidateSerial: 0,
    atr: null,
    seedSum: 0,
    bars: [],
    candidates: [],
    active: [],
    events: []
  };
}
function sameBar(first, second) {
  return first.time === second.time && first.open === second.open && first.high === second.high && first.low === second.low && first.close === second.close;
}
function strengthOf(count, first, last, lookback) {
  return count + Math.min((last.index - first.index) / lookback, 1);
}
function centerOf(evidence) {
  return evidence.reduce((sum2, touch) => sum2 + touch.price / evidence.length, 0);
}
function candidateFor(candidates, price2, side, options) {
  return candidates.filter((candidate) => {
    if (candidate.side !== side)
      return false;
    const center = centerOf(candidate.evidence);
    const tolerance = options.mode === "atr" ? candidate.seedAtr * options.toleranceAtr : Math.abs(center) * options.tolerancePercent / 100;
    return Math.abs(price2 - center) <= tolerance;
  }).sort((first, second) => Math.abs(price2 - centerOf(first.evidence)) - Math.abs(price2 - centerOf(second.evidence)) || first.serial - second.serial)[0];
}
function addTouch(zone, touch, options) {
  if (touch.index - zone.lastTouch.index < options.touchSpacing)
    return zone;
  const touchCount = zone.touchCount + 1;
  return {
    ...zone,
    lastTouch: touch,
    touchCount,
    evidence: [...zone.evidence, touch].slice(-SUPPORT_RESISTANCE_LIMITS.evidence),
    strength: strengthOf(touchCount, zone.firstTouch, touch, options.lookback)
  };
}
function stepAtr(state2, range, count, options) {
  let atr2;
  if (count < options.atrLength)
    atr2 = null;
  else if (count === options.atrLength)
    atr2 = wilderSeed(state2.seedSum, range, options.atrLength);
  else
    atr2 = wilderStep(state2.atr ?? 0, range, options.atrLength);
  const seedSum = count <= options.atrLength ? state2.seedSum + range : state2.seedSum;
  return { atr: atr2, seedSum };
}
function retireBreaksAndExpiry(state2, bar, index, options) {
  const events = [];
  const active = [];
  for (const zone of state2.active) {
    const buffer = zone.formationAtr * options.breakBufferAtr;
    let broken;
    if (zone.side === "support")
      broken = bar.close < zone.lower - buffer;
    else
      broken = bar.close > zone.upper + buffer;
    if (broken)
      events.push({ kind: "break", time: bar.time, index, close: bar.close, zone });
    else if (index - zone.lastTouch.index <= options.lookback)
      active.push(zone);
  }
  const candidates = state2.candidates.map((candidate) => ({
    ...candidate,
    evidence: candidate.evidence.filter((touch) => index - touch.index < options.lookback)
  })).filter((candidate) => candidate.evidence.length > 0);
  return { active, candidates, events };
}
function applyPivotTouches(working, barAt2, index, options) {
  const anchor = barAt2(options.rightBars);
  if (anchor === void 0)
    throw new Error("support-resistance-pivot-history-missing");
  const pending = [];
  for (const pivotSide of ["high", "low"]) {
    const price2 = confirmedPivot((age) => barAt2(age)?.[pivotSide] ?? Number.NaN, options.leftBars, options.rightBars, pivotSide);
    if (!Number.isFinite(price2))
      continue;
    const side = pivotSide === "low" ? "support" : "resistance";
    const touch = { index: index - options.rightBars, time: anchor.time, price: price2 };
    const touched = working.active.find((zone) => price2 >= zone.lower && price2 <= zone.upper);
    if (touched !== void 0) {
      working.active = working.active.map((zone) => zone === touched ? addTouch(zone, touch, options) : zone);
      continue;
    }
    pending.push({ side, touch });
  }
  return pending;
}
function sideAtConfirmation(close2, center, provenance) {
  if (close2 > center)
    return "support";
  if (close2 < center)
    return "resistance";
  return provenance;
}
function evictActiveOverflow(active) {
  if (active.length <= SUPPORT_RESISTANCE_LIMITS.activeZones)
    return active;
  const victim = [...active].sort((firstZone, secondZone) => firstZone.strength - secondZone.strength || firstZone.lastTouch.index - secondZone.lastTouch.index || firstZone.generation - secondZone.generation)[0];
  return active.filter((entry) => entry !== victim);
}
function evictCandidateOverflow(candidates) {
  if (candidates.length <= SUPPORT_RESISTANCE_LIMITS.candidates)
    return candidates;
  candidates.sort((firstCandidate, secondCandidate) => secondCandidate.evidence[secondCandidate.evidence.length - 1].index - firstCandidate.evidence[firstCandidate.evidence.length - 1].index || secondCandidate.serial - firstCandidate.serial);
  return candidates.slice(0, SUPPORT_RESISTANCE_LIMITS.candidates);
}
function acceptCandidate(working, { side, touch }, bar, index, atr2, startTime, options) {
  const price2 = touch.price;
  let candidate = candidateFor(working.candidates, price2, side, options);
  if (candidate === void 0) {
    working.candidateSerial += 1;
    candidate = { serial: working.candidateSerial, side, seedAtr: atr2, evidence: [] };
    working.candidates.push(candidate);
  }
  const last = candidate.evidence.at(-1);
  if (last !== void 0 && touch.index - last.index < options.touchSpacing)
    return;
  const updated = {
    ...candidate,
    evidence: [...candidate.evidence, touch].slice(-SUPPORT_RESISTANCE_LIMITS.evidence)
  };
  working.candidates = working.candidates.map((entry) => entry.serial === updated.serial ? updated : entry);
  const first = updated.evidence[0];
  if (updated.evidence.length < options.minTouches || touch.index - first.index < options.minSpan)
    return;
  const center = centerOf(updated.evidence);
  const minimum = Math.min(...updated.evidence.map((entry) => entry.price));
  const maximum = Math.max(...updated.evidence.map((entry) => entry.price));
  const minimumWidth = options.minWidthAtr * atr2;
  const padding = Math.max(0, minimumWidth - (maximum - minimum)) / 2;
  const lower = Math.max(Number.MIN_VALUE, minimum / 2, minimum - padding);
  const upper = Math.max(maximum + padding, lower + minimumWidth);
  working.candidates = working.candidates.filter((entry) => entry.serial !== updated.serial);
  if (working.active.some((zone) => lower <= zone.upper && upper >= zone.lower))
    return;
  working.generation += 1;
  const generation = working.generation;
  working.active.push({
    id: `sr:${startTime}:${generation}`,
    generation,
    lower,
    upper,
    side: sideAtConfirmation(bar.close, center, side),
    confirmedAt: bar.time,
    confirmedIndex: index,
    formationAtr: atr2,
    firstTouch: first,
    lastTouch: touch,
    touchCount: updated.evidence.length,
    evidence: updated.evidence,
    strength: strengthOf(updated.evidence.length, first, touch, options.lookback)
  });
  working.active = evictActiveOverflow(working.active);
}
function advance(state2, bar, options, ownedBars) {
  const index = state2.index + 1;
  const previous = ownedBars === void 0 ? state2.bars.at(-1) : ownedBars.at(0);
  const range = scalarTrueRange(bar.high, bar.low, previous?.close ?? Number.NaN);
  const { atr: atr2, seedSum } = stepAtr(state2, range, index + 1, options);
  let bars = state2.bars;
  if (ownedBars === void 0) {
    const nextBars = state2.bars.slice(state2.bars.length >= options.lookback ? 1 : 0);
    nextBars.push(bar);
    bars = nextBars;
  } else {
    ownedBars.append(bar);
  }
  const retainedLength = ownedBars?.length ?? bars.length;
  const barAt2 = (age) => ownedBars === void 0 ? bars[bars.length - 1 - age] : ownedBars.at(age);
  const startTime = state2.startTime ?? bar.time;
  const retired = retireBreaksAndExpiry(state2, bar, index, options);
  const working = {
    active: retired.active,
    candidates: retired.candidates,
    generation: state2.generation,
    candidateSerial: state2.candidateSerial
  };
  if (retainedLength >= options.leftBars + options.rightBars + 1) {
    const pending = applyPivotTouches(working, barAt2, index, options);
    if (atr2 !== null && atr2 > 0)
      for (const entry of pending)
        acceptCandidate(working, entry, bar, index, atr2, startTime, options);
  }
  return {
    index,
    startTime,
    generation: working.generation,
    candidateSerial: working.candidateSerial,
    atr: atr2,
    seedSum,
    bars,
    candidates: evictCandidateOverflow(working.candidates),
    active: working.active,
    events: retired.events
  };
}
function distance(zone, close2) {
  if (close2 < zone.lower)
    return zone.lower - close2;
  if (close2 > zone.upper)
    return close2 - zone.upper;
  return 0;
}
function statusOf(state2, options) {
  if (state2.index + 1 < options.lookback)
    return "insufficient-history";
  if (state2.atr === null || state2.atr <= 0)
    return "zero-atr";
  return "ready";
}
function frameOf(state2, options, last = state2.bars.at(-1)) {
  const zones = [...state2.active].sort((first, second) => distance(first, last?.close ?? 0) - distance(second, last?.close ?? 0) || second.strength - first.strength || first.lower - second.lower || first.generation - second.generation).slice(0, options.maxZones);
  return {
    status: statusOf(state2, options),
    time: last?.time ?? null,
    index: state2.index,
    atr: state2.atr,
    zones,
    support: zones.filter((zone) => zone.side === "support"),
    resistance: zones.filter((zone) => zone.side === "resistance"),
    events: state2.events
  };
}

// ../runtime/dist/structures/snapshot.js
function freezePublic(value) {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    for (const child of Object.values(value))
      freezePublic(child);
    Object.freeze(value);
  }
  return value;
}
function malformed() {
  throw new SupportResistanceError("snapshot-malformed");
}
function object(value) {
  return isPlainRecord(value) ? value : malformed();
}
function number(value, min, max, integer = false) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max || integer && !Number.isSafeInteger(value))
    return malformed();
  return value;
}
function array2(value, max) {
  if (!Array.isArray(value))
    return malformed();
  if (value.length > max)
    throw new SupportResistanceError("snapshot-oversized");
  return value;
}
var price = (value) => number(value, Number.MIN_VALUE, SUPPORT_RESISTANCE_LIMITS.maxPrice);
var time2 = (value) => number(value, 0, Number.MAX_SAFE_INTEGER, true);
var cursor = (value) => number(value, 0, SUPPORT_RESISTANCE_LIMITS.maxBars - 1, true);
function readBar(value) {
  const bag = object(value);
  if (typeof bag.closed !== "boolean")
    return malformed();
  const result = {
    time: time2(bag.time),
    open: price(bag.open),
    high: price(bag.high),
    low: price(bag.low),
    close: price(bag.close),
    closed: bag.closed
  };
  if (result.high < Math.max(result.open, result.low, result.close) || result.low > Math.min(result.open, result.close))
    return malformed();
  return result;
}
function touchOf(value) {
  const bag = object(value);
  return { index: cursor(bag.index), time: time2(bag.time), price: price(bag.price) };
}
function evidenceOf(value, options, index, latestTime) {
  const evidence = array2(value, SUPPORT_RESISTANCE_LIMITS.evidence).map(touchOf);
  if (evidence.length === 0)
    return malformed();
  for (let position2 = 0; position2 < evidence.length; position2 += 1) {
    const touch = evidence[position2];
    const previous = evidence[position2 - 1];
    if (touch.index > index - options.rightBars || touch.time > latestTime || previous !== void 0 && (touch.index - previous.index < options.touchSpacing || touch.time <= previous.time))
      return malformed();
  }
  return evidence;
}
function sideOf(value) {
  if (value !== "support" && value !== "resistance")
    return malformed();
  return value;
}
function zoneOf(value, options, stateIndex, latestTime, startTime, generation) {
  const bag = object(value);
  const zoneGeneration = number(bag.generation, 1, generation, true);
  const id = `sr:${startTime}:${zoneGeneration}`;
  if (bag.id !== id)
    return malformed();
  const evidence = evidenceOf(bag.evidence, options, stateIndex, latestTime);
  const firstTouch = touchOf(bag.firstTouch);
  const lastTouch = touchOf(bag.lastTouch);
  const touchCount = number(bag.touchCount, options.minTouches, Math.min(SUPPORT_RESISTANCE_LIMITS.maxBars, stateIndex + 1), true);
  const confirmedIndex = cursor(bag.confirmedIndex);
  const confirmedAt = time2(bag.confirmedAt);
  const lower = price(bag.lower);
  const upper = number(bag.upper, lower, SUPPORT_RESISTANCE_LIMITS.maxPrice * 100);
  const formationAtr = number(bag.formationAtr, Number.MIN_VALUE, SUPPORT_RESISTANCE_LIMITS.maxPrice * 2);
  const strength = number(bag.strength, options.minTouches, SUPPORT_RESISTANCE_LIMITS.maxBars + 1);
  if (confirmedIndex > stateIndex || confirmedIndex < firstTouch.index + options.rightBars || confirmedAt > latestTime || confirmedAt <= firstTouch.time || firstTouch.index > lastTouch.index || firstTouch.time > lastTouch.time || firstTouch.time < (startTime ?? 0) || lastTouch.index !== evidence.at(-1)?.index || lastTouch.time !== evidence.at(-1)?.time || lastTouch.price !== evidence.at(-1)?.price || firstTouch.index > evidence[0].index || touchCount < evidence.length || strength !== strengthOf(touchCount, firstTouch, lastTouch, options.lookback))
    return malformed();
  if (evidence.some((entry) => entry.price < lower || entry.price > upper || entry.time < (startTime ?? 0)) || firstTouch.price < lower || firstTouch.price > upper || touchCount > Math.floor((lastTouch.index - firstTouch.index) / options.touchSpacing) + 1 || evidence.length !== Math.min(touchCount, SUPPORT_RESISTANCE_LIMITS.evidence) || confirmedIndex < firstTouch.index + options.minSpan + options.rightBars)
    return malformed();
  if (touchCount <= SUPPORT_RESISTANCE_LIMITS.evidence && (firstTouch.index !== evidence[0].index || firstTouch.time !== evidence[0].time || firstTouch.price !== evidence[0].price))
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
    strength
  };
}
function stateOf(value, options) {
  const bag = object(value);
  const index = number(bag.index, -1, SUPPORT_RESISTANCE_LIMITS.maxBars - 1, true);
  const startTime = bag.startTime === null ? null : time2(bag.startTime);
  const generation = number(bag.generation, 0, 2 * (index + 1), true);
  const candidateSerial = number(bag.candidateSerial, 0, 2 * (index + 1), true);
  const atr2 = bag.atr === null ? null : number(bag.atr, 0, SUPPORT_RESISTANCE_LIMITS.maxPrice * 2);
  const seedSum = number(bag.seedSum, 0, SUPPORT_RESISTANCE_LIMITS.maxPrice * 2 * options.atrLength);
  const bars = array2(bag.bars, options.lookback).map(readBar);
  if (bars.length !== Math.min(index + 1, options.lookback) || bars.some((bar, position2) => !bar.closed || position2 > 0 && bar.time <= bars[position2 - 1].time) || (index === -1 ? startTime !== null || generation !== 0 || candidateSerial !== 0 || seedSum !== 0 : startTime === null || startTime > bars[0].time) || index + 1 < options.atrLength !== (atr2 === null))
    return malformed();
  if (index + 1 <= options.lookback && index >= 0 && startTime !== bars[0].time)
    return malformed();
  const latestTime = bars.at(-1)?.time ?? 0;
  const candidates = array2(bag.candidates, SUPPORT_RESISTANCE_LIMITS.candidates).map((entry) => {
    const candidate = object(entry);
    const evidence = evidenceOf(candidate.evidence, options, index, latestTime);
    if (evidence.some((anchor) => index - anchor.index >= options.lookback))
      return malformed();
    return {
      serial: number(candidate.serial, 1, candidateSerial, true),
      side: sideOf(candidate.side),
      seedAtr: number(candidate.seedAtr, Number.MIN_VALUE, SUPPORT_RESISTANCE_LIMITS.maxPrice * 2),
      evidence
    };
  });
  const active = array2(bag.active, SUPPORT_RESISTANCE_LIMITS.activeZones).map((entry) => zoneOf(entry, options, index, latestTime, startTime, generation));
  if (new Set(candidates.map((entry) => entry.serial)).size !== candidates.length || new Set(active.map((entry) => entry.id)).size !== active.length || active.some((zone, position2) => index - zone.lastTouch.index > options.lookback || active.slice(position2 + 1).some((other) => zone.lower <= other.upper && zone.upper >= other.lower)))
    return malformed();
  const events = array2(bag.events, SUPPORT_RESISTANCE_LIMITS.activeZones).map((entry) => {
    const event = object(entry);
    if (event.kind !== "break" || event.index !== index || event.time !== latestTime || event.close !== bars.at(-1)?.close)
      return malformed();
    const zone = zoneOf(event.zone, options, index, latestTime, startTime, generation);
    const buffer = zone.formationAtr * options.breakBufferAtr;
    const close2 = price(event.close);
    if (zone.confirmedIndex >= index || (zone.side === "support" ? close2 >= zone.lower - buffer : close2 <= zone.upper + buffer))
      return malformed();
    return { kind: "break", index, time: latestTime, close: close2, zone };
  });
  if ((/* @__PURE__ */ new Set([...active.map((entry) => entry.id), ...events.map((entry) => entry.zone.id)])).size !== active.length + events.length)
    return malformed();
  return {
    index,
    startTime,
    generation,
    candidateSerial,
    atr: atr2,
    seedSum,
    bars,
    candidates,
    active,
    events
  };
}
function preflight(value) {
  let remaining = SUPPORT_RESISTANCE_LIMITS.snapshotNodes;
  const seen = /* @__PURE__ */ new Set();
  function visit(node, depth) {
    remaining -= 1;
    if (remaining < 0 || depth > SUPPORT_RESISTANCE_LIMITS.snapshotDepth)
      throw new SupportResistanceError("snapshot-oversized");
    if (typeof node === "string") {
      if (node.length > SUPPORT_RESISTANCE_LIMITS.snapshotString)
        throw new SupportResistanceError("snapshot-oversized");
      return;
    }
    if (typeof node === "number") {
      if (!Number.isFinite(node))
        malformed();
      return;
    }
    if (node === null || typeof node === "boolean")
      return;
    if (typeof node !== "object" || seen.has(node))
      malformed();
    seen.add(node);
    if (Array.isArray(node)) {
      if (node.length > SUPPORT_RESISTANCE_LIMITS.lookback[1])
        throw new SupportResistanceError("snapshot-oversized");
      if (Object.getPrototypeOf(node) !== Array.prototype)
        malformed();
      for (const key in node) {
        const position2 = Number(key);
        if (!Number.isInteger(position2) || position2 < 0 || position2 >= node.length || String(position2) !== key)
          malformed();
      }
      for (let position2 = 0; position2 < node.length; position2 += 1) {
        const element = Object.getOwnPropertyDescriptor(node, position2);
        if (element === void 0 || !("value" in element))
          malformed();
        visit(element.value, depth + 1);
      }
    } else {
      const bag = object(node);
      let keyCount = 0;
      for (const key in bag) {
        keyCount += 1;
        if (keyCount > SUPPORT_RESISTANCE_LIMITS.snapshotObjectKeys || key.length > SUPPORT_RESISTANCE_LIMITS.snapshotString)
          throw new SupportResistanceError("snapshot-oversized");
        const descriptor = Object.getOwnPropertyDescriptor(bag, key);
        if (descriptor === void 0 || !("value" in descriptor))
          malformed();
        visit(descriptor.value, depth + 1);
      }
    }
    seen.delete(node);
  }
  visit(value, 0);
}
function readSnapshot(value, expected) {
  preflight(value);
  const bag = object(value);
  if (bag.version !== 1)
    throw new SupportResistanceError("snapshot-version");
  let options;
  try {
    options = readOptions(bag.options);
    const optionBag = object(bag.options);
    if (Object.keys(optionBag).length !== Object.keys(options).length)
      throw new SupportResistanceError("snapshot-options");
  } catch (error) {
    if (error instanceof SupportResistanceError)
      throw new SupportResistanceError("snapshot-options");
    throw error;
  }
  if (expected !== void 0 && !sameSupportResistanceOptions(options, expected))
    throw new SupportResistanceError("snapshot-options");
  const checkpoint = stateOf(bag.checkpoint, options);
  const suffix = array2(bag.suffix, options.correctionBars).map(readBar);
  if (checkpoint.index >= 0 && suffix.length !== options.correctionBars)
    return malformed();
  let previousTime = checkpoint.bars.at(-1)?.time ?? -1;
  for (const bar of suffix) {
    if (!bar.closed || bar.time <= previousTime)
      return malformed();
    previousTime = bar.time;
  }
  if (checkpoint.index + suffix.length >= SUPPORT_RESISTANCE_LIMITS.maxBars)
    return malformed();
  return { version: 1, options, checkpoint, suffix };
}

// ../runtime/dist/structures/decisions.js
var SUPPORT_RESISTANCE_DECISIONS = Object.freeze({
  pivot: "strict left, non-strict right; high processed before low",
  assignment: "same side; nearest arithmetic evidence mean within tolerance; oldest serial wins ties",
  tolerance: "candidate seed ATR times toleranceAtr, or abs(candidate mean) times tolerancePercent / 100",
  center: "arithmetic mean of retained independent anchors (latest 64, expired anchors removed)",
  formationAtr: "ATR after the confirming closed bar, not the historical pivot anchor",
  bounds: "evidence min/max, symmetrically padded to minWidthAtr * confirmation ATR; lower clamped to positive evidence minimum / 2 and upper extended to preserve minimum width",
  activeTouches: "confirmed high or low anchors inside frozen bounds, spaced by anchor index; all pre-existing zones evaluated before any activation",
  side: "confirmation close above/below center; at center retain low/support or high/resistance provenance",
  strength: "independent touch count + min((last anchor index - first anchor index) / lookback, 1)",
  candidateExpiry: "drop evidence at or older than lookback bars by anchor index (current index - anchor index >= lookback); drop empty candidates",
  activeExpiry: "current index - last touch anchor index > lookback; break takes precedence",
  evidence: "latest 64 anchors; active first/last/count survive evidence eviction",
  capacity: "128 candidates; 32 active; 1..8 selected; selection never erases active state",
  candidateEviction: "oldest last anchor then oldest serial",
  activeEviction: "lowest strength then oldest last anchor then oldest generation",
  terminal: "all breaks on latest committed bar only (at most 32), including unselected zones",
  order: "pre-existing breaks, expiry, confirmed pivot touches, candidate acceptance, selection",
  overlap: "inclusive intersection with any active zone rejects activation and consumes candidate; no merge",
  selection: "distance from close to band, higher strength, lower bound, older generation; side ranks preserve this order",
  identity: "sr:<cold replay first epoch-ms>:<monotonic generation>; <=1e9 closed bars; restore preserves counters",
  correction: "checkpoint immediately before suffix; replay entire retained suffix; older time reset-required; cold replay is discontinuous"
});

// ../runtime/dist/structures/structures.js
function inputBar(input2) {
  try {
    return readBar(input2);
  } catch (error) {
    if (error instanceof SupportResistanceError)
      return null;
    throw error;
  }
}
function barWindow(bars, capacity) {
  const window = new RingBuffer(capacity);
  for (const incoming of bars)
    window.append(incoming);
  return window;
}
function chronologicalBars(window) {
  const bars = [];
  for (let age = window.length - 1; age >= 0; age -= 1) {
    const retained = window.at(age);
    if (retained === void 0)
      throw new Error("support-resistance-history-missing");
    bars.push(retained);
  }
  return bars;
}
function engineFrom(snapshot6) {
  const options = snapshot6.options;
  const checkpointBars = barWindow(snapshot6.checkpoint.bars, options.lookback);
  let checkpoint = { ...snapshot6.checkpoint, bars: [] };
  let suffix = [...snapshot6.suffix];
  let stateBars = barWindow(snapshot6.checkpoint.bars, options.lookback);
  let state2 = suffix.reduce((current, bar) => advance(current, bar, options, stateBars), checkpoint);
  const currentFrame = () => freezePublic(frameOf(state2, options, stateBars.at(0)));
  return Object.freeze({
    options,
    frame: currentFrame,
    push(input2) {
      const bar = inputBar(input2);
      if (bar === null)
        return { kind: "invalid-input" };
      if (!bar.closed)
        return { kind: "forming" };
      const latest = stateBars.at(0);
      if (latest !== void 0 && bar.time <= latest.time) {
        const retained = suffix.find((entry) => entry.time === bar.time) ?? chronologicalBars(checkpointBars).find((entry) => entry.time === bar.time);
        if (retained !== void 0) {
          if (sameBar(retained, bar))
            return { kind: "duplicate", frame: currentFrame() };
          return {
            kind: suffix.some((entry) => entry.time === bar.time) ? "correction-required" : "reset-required"
          };
        }
        return { kind: "out-of-order" };
      }
      if (state2.index + 1 >= SUPPORT_RESISTANCE_LIMITS.maxBars)
        return { kind: "history-limit" };
      state2 = advance(state2, bar, options, stateBars);
      suffix.push(bar);
      if (suffix.length > options.correctionBars) {
        checkpoint = advance(checkpoint, suffix[0], options, checkpointBars);
        suffix.shift();
      }
      return { kind: "committed", frame: currentFrame() };
    },
    snapshot() {
      return freezePublic({
        version: 1,
        options,
        checkpoint: { ...checkpoint, bars: chronologicalBars(checkpointBars) },
        suffix: [...suffix]
      });
    },
    correct(input2) {
      const bar = inputBar(input2);
      if (bar === null)
        return { kind: "invalid-input" };
      if (!bar.closed)
        return { kind: "forming" };
      const position2 = suffix.findIndex((entry) => entry.time === bar.time);
      if (position2 < 0)
        return {
          kind: bar.time <= (checkpointBars.at(0)?.time ?? -1) ? "reset-required" : "not-found"
        };
      if (sameBar(suffix[position2], bar))
        return { kind: "duplicate" };
      const replacement = suffix.map((entry, index) => index === position2 ? bar : entry);
      const frames = [];
      const replayBars = barWindow(chronologicalBars(checkpointBars), options.lookback);
      let replayed = checkpoint;
      for (const entry of replacement) {
        replayed = advance(replayed, entry, options, replayBars);
        frames.push(freezePublic(frameOf(replayed, options, replayBars.at(0))));
      }
      suffix = replacement;
      state2 = replayed;
      stateBars = replayBars;
      return freezePublic({
        kind: "corrected",
        frames: frames.slice(position2),
        frame: currentFrame()
      });
    }
  });
}
function createSupportResistanceEngine(options) {
  return engineFrom({
    version: 1,
    options: normalizeSupportResistanceOptions(options),
    checkpoint: emptyState(),
    suffix: []
  });
}
function restoreSupportResistanceEngine(snapshot6, options) {
  const expected = options === void 0 ? void 0 : normalizeSupportResistanceOptions(options);
  return engineFrom(readSnapshot(snapshot6, expected));
}

// ../runtime/dist/ta/supportResistanceZones.js
function selectorBuffers(capacity) {
  return {
    lower: new Float64RingBuffer(capacity),
    upper: new Float64RingBuffer(capacity),
    generation: new Float64RingBuffer(capacity),
    active: new Float64RingBuffer(capacity),
    terminal: new Float64RingBuffer(capacity)
  };
}
function selectorView(buffers) {
  return Object.freeze({
    lower: makeSeriesView(buffers.lower),
    upper: makeSeriesView(buffers.upper),
    generation: makeSeriesView(buffers.generation),
    active: makeSeriesView(buffers.active),
    terminal: makeSeriesView(buffers.terminal)
  });
}
function createSupportResistanceSlot(engine, capacity, restoredBuffers) {
  const buffers = /* @__PURE__ */ new Map();
  for (const key of SUPPORT_RESISTANCE_SELECTOR_KEYS)
    buffers.set(key, restoredBuffers?.get(key) ?? selectorBuffers(capacity));
  const views = /* @__PURE__ */ new Map();
  const view = (key) => {
    const cached = views.get(key);
    if (cached !== void 0)
      return cached;
    const channel = buffers.get(key);
    if (channel === void 0)
      throw new Error("zone-selector-missing");
    const created = selectorView(channel);
    views.set(key, created);
    return created;
  };
  const slot = {
    kind: "ta.supportResistanceZones",
    engine,
    buffers,
    assignments: /* @__PURE__ */ new Map(),
    lastTime: null,
    symbol: null,
    interval: null,
    frame: engine.frame(),
    outputs: Object.freeze({
      get support1() {
        return view("support1");
      },
      get support2() {
        return view("support2");
      },
      get support3() {
        return view("support3");
      },
      get support4() {
        return view("support4");
      },
      get support5() {
        return view("support5");
      },
      get support6() {
        return view("support6");
      },
      get support7() {
        return view("support7");
      },
      get support8() {
        return view("support8");
      },
      get resistance1() {
        return view("resistance1");
      },
      get resistance2() {
        return view("resistance2");
      },
      get resistance3() {
        return view("resistance3");
      },
      get resistance4() {
        return view("resistance4");
      },
      get resistance5() {
        return view("resistance5");
      },
      get resistance6() {
        return view("resistance6");
      },
      get resistance7() {
        return view("resistance7");
      },
      get resistance8() {
        return view("resistance8");
      },
      get frame() {
        return slot.frame;
      }
    })
  };
  return slot;
}
function selectSupportResistanceAssignments(frame2, previousActive) {
  const assignments = /* @__PURE__ */ new Map();
  const reserved = /* @__PURE__ */ new Set();
  for (const [key, generation] of previousActive) {
    const broken = frame2.events.find((event) => event.zone.generation === generation);
    if (broken === void 0)
      continue;
    assignments.set(key, { zone: broken.zone, terminal: true });
    reserved.add(broken.zone.id);
  }
  for (const zone of frame2.zones) {
    if (assignments.size >= SUPPORT_RESISTANCE_LIMITS.maxZones[1])
      break;
    if (reserved.has(zone.id))
      continue;
    const key = SUPPORT_RESISTANCE_SELECTOR_KEYS.find((entry) => entry.startsWith(zone.side) && !assignments.has(entry));
    if (key !== void 0)
      assignments.set(key, { zone, terminal: false });
  }
  return assignments;
}
function assignSupportResistanceSelectors(slot, frame2 = slot.engine.frame()) {
  slot.frame = frame2;
  const previousActive = /* @__PURE__ */ new Map();
  for (const [key, previous] of slot.assignments) {
    if (!previous.terminal)
      previousActive.set(key, previous.zone.generation);
  }
  const assignments = selectSupportResistanceAssignments(frame2, previousActive);
  slot.assignments = assignments;
  for (const [key, channel] of slot.buffers) {
    const selected = assignments.get(key);
    const values = {
      lower: selected?.zone.lower ?? Number.NaN,
      upper: selected?.zone.upper ?? Number.NaN,
      generation: selected?.zone.generation ?? Number.NaN,
      active: selected === void 0 ? 0 : Number(!selected.terminal),
      terminal: Number(selected?.terminal ?? false)
    };
    for (const field of SUPPORT_RESISTANCE_SELECTOR_FIELDS)
      channel[field].append(values[field]);
  }
}
function isSupportResistanceSlot(value) {
  return isRecord(value) && value.kind === "ta.supportResistanceZones" && "engine" in value;
}
function diagnoseZoneOutcome(ctx, slotId, code, kind) {
  const key = `${code}|${slotId}|${kind}`;
  if (ctx.diagnosedRequestKeys.has(key))
    return;
  ctx.diagnosedRequestKeys.add(key);
  const message2 = code === "support-resistance-reset" ? `ta.supportResistanceZones received a ${kind} close (changed values at an already committed time); the slot was reset and restarts from this close.` : `ta.supportResistanceZones skipped a ${kind} close; zones and selector histories keep the previous close.`;
  pushDiagnostic(ctx.emissions, {
    kind: "diagnostic",
    severity: "warning",
    code,
    message: message2,
    slotId,
    bar: ctx.barIndex()
  });
}
function freshSlot(ctx, slotId, opts) {
  const slot = createSupportResistanceSlot(createSupportResistanceEngine(opts), ctx.stream.ohlcv.close.capacity);
  ctx.stream.taSlots.set(slotId, slot);
  return slot;
}
function supportResistanceZones(slotId, opts) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null)
    throw new Error("ta.supportResistanceZones called outside an active script step");
  const normalized = normalizeSupportResistanceOptions(opts);
  const existing = ctx.stream.taSlots.get(slotId);
  let slot = isSupportResistanceSlot(existing) ? existing : void 0;
  const bar = ctx.stream.bar;
  if (slot === void 0 || !sameSupportResistanceOptions(slot.engine.options, normalized) || slot.symbol !== null && slot.symbol !== bar.symbol || slot.interval !== null && slot.interval !== bar.interval)
    slot = freshSlot(ctx, slotId, opts);
  slot.symbol = bar.symbol;
  slot.interval = bar.interval;
  if (!ctx.commits)
    return slot.outputs;
  const close2 = {
    time: bar.time,
    open: Number(bar.open),
    high: Number(bar.high),
    low: Number(bar.low),
    close: Number(bar.close),
    closed: true
  };
  let outcome = slot.engine.push(close2);
  if (outcome.kind === "correction-required" || outcome.kind === "reset-required") {
    diagnoseZoneOutcome(ctx, slotId, "support-resistance-reset", outcome.kind);
    slot = freshSlot(ctx, slotId, opts);
    slot.symbol = bar.symbol;
    slot.interval = bar.interval;
    outcome = slot.engine.push(close2);
  }
  if (outcome.kind === "duplicate")
    return slot.outputs;
  if (outcome.kind !== "committed") {
    diagnoseZoneOutcome(ctx, slotId, "support-resistance-bar-skipped", outcome.kind);
    return slot.outputs;
  }
  assignSupportResistanceSelectors(slot, outcome.frame);
  slot.lastTime = bar.time;
  return slot.outputs;
}

// ../runtime/dist/ta/adl.js
function getCtx3() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.adl called outside an active script step");
  }
  return ctx;
}
function initSlot(capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    cumAdl: 0,
    prevClosedCumAdl: 0
  };
}
function mfvAt(close2, high, low, volume) {
  if (!Number.isFinite(close2) || !Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(volume)) {
    return 0;
  }
  const range = high - low;
  if (range === 0)
    return 0;
  const clv = (close2 - low - (high - close2)) / range;
  return clv * volume;
}
function adl(slotId, _opts) {
  const ctx = getCtx3();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot(ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const bar = ctx.stream.bar;
  const close2 = +bar.close;
  const high = +bar.high;
  const low = +bar.low;
  const volume = +bar.volume;
  const mfv = mfvAt(close2, high, low, volume);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(slot.prevClosedCumAdl + mfv);
    return slot.series;
  }
  slot.prevClosedCumAdl = slot.cumAdl;
  slot.cumAdl += mfv;
  slot.outBuffer.append(slot.cumAdl);
  return slot.series;
}

// ../runtime/dist/ta/adr.js
var DEFAULT_LENGTH = 14;
var MS_PER_DAY = 864e5;
function getCtx4() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.adr called outside an active script step");
  }
  return ctx;
}
function initSlot2(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    completedRanges: new Float64RingBuffer(length),
    sumRanges: 0,
    dailyHigh: Number.NaN,
    dailyLow: Number.NaN,
    currentDayKey: Number.NaN
  };
}
function commitDay(slot) {
  if (!Number.isFinite(slot.dailyHigh) || !Number.isFinite(slot.dailyLow))
    return;
  const range = slot.dailyHigh - slot.dailyLow;
  if (slot.completedRanges.length === slot.length) {
    slot.sumRanges -= slot.completedRanges.at(slot.length - 1);
  }
  slot.completedRanges.append(range);
  slot.sumRanges += range;
}
function emit3(slot) {
  if (slot.completedRanges.length < slot.length)
    return Number.NaN;
  return slot.sumRanges / slot.length;
}
function closeStep(slot, high, low, time3) {
  if (!Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(time3)) {
    return emit3(slot);
  }
  const dayKey = Math.floor(time3 / MS_PER_DAY);
  if (Number.isNaN(slot.currentDayKey)) {
    slot.currentDayKey = dayKey;
    slot.dailyHigh = high;
    slot.dailyLow = low;
    return emit3(slot);
  }
  if (dayKey !== slot.currentDayKey) {
    commitDay(slot);
    slot.currentDayKey = dayKey;
    slot.dailyHigh = high;
    slot.dailyLow = low;
    return emit3(slot);
  }
  if (high > slot.dailyHigh)
    slot.dailyHigh = high;
  if (low < slot.dailyLow)
    slot.dailyLow = low;
  return emit3(slot);
}
function adr(slotId, opts) {
  const ctx = getCtx4();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    const length = opts?.length ?? DEFAULT_LENGTH;
    slot = initSlot2(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const bar = ctx.stream.bar;
  const high = +bar.high;
  const low = +bar.low;
  const time3 = bar.time;
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(emit3(slot));
  } else {
    slot.outBuffer.append(closeStep(slot, high, low, time3));
  }
  return slot.series;
}

// ../runtime/dist/ta/lib/directionalState.js
function initDirectionalState(length) {
  return {
    length,
    barCount: 0,
    prevHigh: Number.NaN,
    prevLow: Number.NaN,
    prevClose: Number.NaN,
    prevPrevHigh: Number.NaN,
    prevPrevLow: Number.NaN,
    prevPrevClose: Number.NaN,
    seedPlusDm: 0,
    seedMinusDm: 0,
    seedTr: 0,
    smoothedPlusDm: Number.NaN,
    smoothedMinusDm: Number.NaN,
    smoothedTr: Number.NaN,
    prevClosedSmoothedPlusDm: Number.NaN,
    prevClosedSmoothedMinusDm: Number.NaN,
    prevClosedSmoothedTr: Number.NaN,
    plusDi: Number.NaN,
    minusDi: Number.NaN
  };
}
function trueRange(high, low, prevClose) {
  if (!Number.isFinite(prevClose))
    return high - low;
  return Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose));
}
function rawDirectionalMovement(high, low, prevHigh, prevLow) {
  const upMove = high - prevHigh;
  const downMove = prevLow - low;
  const pDm = upMove > downMove && upMove > 0 ? upMove : 0;
  const mDm = downMove > upMove && downMove > 0 ? downMove : 0;
  return { pDm, mDm };
}
function advanceDirectionalClose(dirState, high, low, close2) {
  const { length } = dirState;
  if (!Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close2)) {
    return { plusDi: dirState.plusDi, minusDi: dirState.minusDi };
  }
  dirState.barCount += 1;
  if (dirState.barCount === 1) {
    dirState.prevPrevHigh = dirState.prevHigh;
    dirState.prevPrevLow = dirState.prevLow;
    dirState.prevPrevClose = dirState.prevClose;
    dirState.prevHigh = high;
    dirState.prevLow = low;
    dirState.prevClose = close2;
    dirState.seedTr += high - low;
    return { plusDi: Number.NaN, minusDi: Number.NaN };
  }
  const tr = trueRange(high, low, dirState.prevClose);
  const { pDm, mDm } = rawDirectionalMovement(high, low, dirState.prevHigh, dirState.prevLow);
  dirState.prevPrevHigh = dirState.prevHigh;
  dirState.prevPrevLow = dirState.prevLow;
  dirState.prevPrevClose = dirState.prevClose;
  dirState.prevHigh = high;
  dirState.prevLow = low;
  dirState.prevClose = close2;
  if (dirState.barCount <= length) {
    dirState.seedPlusDm += pDm;
    dirState.seedMinusDm += mDm;
    dirState.seedTr += tr;
    return { plusDi: Number.NaN, minusDi: Number.NaN };
  }
  if (dirState.barCount === length + 1) {
    dirState.prevClosedSmoothedPlusDm = dirState.seedPlusDm;
    dirState.prevClosedSmoothedMinusDm = dirState.seedMinusDm;
    dirState.prevClosedSmoothedTr = dirState.seedTr;
    dirState.seedPlusDm += pDm;
    dirState.seedMinusDm += mDm;
    dirState.seedTr += tr;
    dirState.smoothedPlusDm = dirState.seedPlusDm;
    dirState.smoothedMinusDm = dirState.seedMinusDm;
    dirState.smoothedTr = dirState.seedTr;
    const tr0 = dirState.smoothedTr;
    const plusDi2 = tr0 === 0 ? 0 : 100 * dirState.smoothedPlusDm / tr0;
    const minusDi2 = tr0 === 0 ? 0 : 100 * dirState.smoothedMinusDm / tr0;
    dirState.plusDi = plusDi2;
    dirState.minusDi = minusDi2;
    return { plusDi: plusDi2, minusDi: minusDi2 };
  }
  dirState.prevClosedSmoothedPlusDm = dirState.smoothedPlusDm;
  dirState.prevClosedSmoothedMinusDm = dirState.smoothedMinusDm;
  dirState.prevClosedSmoothedTr = dirState.smoothedTr;
  dirState.smoothedPlusDm = wilderStep(dirState.smoothedPlusDm, pDm, length);
  dirState.smoothedMinusDm = wilderStep(dirState.smoothedMinusDm, mDm, length);
  dirState.smoothedTr = wilderStep(dirState.smoothedTr, tr, length);
  const tr1 = dirState.smoothedTr;
  const plusDi = tr1 === 0 ? 0 : 100 * dirState.smoothedPlusDm / tr1;
  const minusDi = tr1 === 0 ? 0 : 100 * dirState.smoothedMinusDm / tr1;
  dirState.plusDi = plusDi;
  dirState.minusDi = minusDi;
  return { plusDi, minusDi };
}
function tickDirectional(dirState, high, low, close2) {
  if (dirState.barCount < dirState.length + 1) {
    return { plusDi: Number.NaN, minusDi: Number.NaN };
  }
  if (!Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close2)) {
    return { plusDi: dirState.plusDi, minusDi: dirState.minusDi };
  }
  const tr = trueRange(high, low, dirState.prevPrevClose);
  const { pDm, mDm } = rawDirectionalMovement(high, low, dirState.prevPrevHigh, dirState.prevPrevLow);
  if (dirState.barCount === dirState.length + 1) {
    const seedPlusDm = dirState.prevClosedSmoothedPlusDm + pDm;
    const seedMinusDm = dirState.prevClosedSmoothedMinusDm + mDm;
    const seedTr = dirState.prevClosedSmoothedTr + tr;
    const plusDi2 = (
      /* c8 ignore next */
      seedTr === 0 ? 0 : 100 * seedPlusDm / seedTr
    );
    const minusDi2 = (
      /* c8 ignore next */
      seedTr === 0 ? 0 : 100 * seedMinusDm / seedTr
    );
    return { plusDi: plusDi2, minusDi: minusDi2 };
  }
  const plusDmSm = wilderStep(dirState.prevClosedSmoothedPlusDm, pDm, dirState.length);
  const minusDmSm = wilderStep(dirState.prevClosedSmoothedMinusDm, mDm, dirState.length);
  const trSm = wilderStep(dirState.prevClosedSmoothedTr, tr, dirState.length);
  const plusDi = (
    /* c8 ignore next */
    trSm === 0 ? 0 : 100 * plusDmSm / trSm
  );
  const minusDi = (
    /* c8 ignore next */
    trSm === 0 ? 0 : 100 * minusDmSm / trSm
  );
  return { plusDi, minusDi };
}

// ../runtime/dist/ta/adx.js
var DEFAULT_SMOOTHING = 14;
function getCtx5() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.adx called outside an active script step");
  }
  return ctx;
}
function initSlot3(length, smoothingLength, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    smoothingLength,
    dirState: initDirectionalState(length),
    dxSeed: 0,
    dxSeedCount: 0,
    adx: Number.NaN,
    prevClosedAdx: Number.NaN,
    prevClosedDxSeed: 0,
    prevClosedDxSeedCount: 0,
    shiftedViews: /* @__PURE__ */ new Map()
  };
}
function viewForOffset(slot, offset) {
  if (offset === 0)
    return slot.series;
  let view = slot.shiftedViews.get(offset);
  if (view === void 0) {
    view = makeShiftedSeriesView(slot.outBuffer, offset);
    slot.shiftedViews.set(offset, view);
  }
  return view;
}
function dxFromDi(plusDi, minusDi) {
  const sum2 = plusDi + minusDi;
  if (sum2 === 0)
    return 0;
  return 100 * Math.abs(plusDi - minusDi) / sum2;
}
function closeValue(slot, high, low, close2) {
  if (!Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close2)) {
    return Number.isFinite(slot.adx) ? slot.adx : Number.NaN;
  }
  const { plusDi, minusDi } = advanceDirectionalClose(slot.dirState, high, low, close2);
  if (!Number.isFinite(plusDi) || !Number.isFinite(minusDi)) {
    slot.prevClosedAdx = slot.adx;
    slot.prevClosedDxSeed = slot.dxSeed;
    slot.prevClosedDxSeedCount = slot.dxSeedCount;
    return Number.NaN;
  }
  const dx = dxFromDi(plusDi, minusDi);
  slot.prevClosedAdx = slot.adx;
  slot.prevClosedDxSeed = slot.dxSeed;
  slot.prevClosedDxSeedCount = slot.dxSeedCount;
  if (slot.dxSeedCount < slot.smoothingLength) {
    slot.dxSeed += dx;
    slot.dxSeedCount += 1;
    if (slot.dxSeedCount === slot.smoothingLength) {
      slot.adx = slot.dxSeed / slot.smoothingLength;
      return slot.adx;
    }
    return Number.NaN;
  }
  slot.adx = wilderStep(slot.adx, dx, slot.smoothingLength);
  return slot.adx;
}
function tickValue(slot, high, low, close2) {
  const { plusDi, minusDi } = tickDirectional(slot.dirState, high, low, close2);
  if (!Number.isFinite(plusDi) || !Number.isFinite(minusDi)) {
    return (
      /* c8 ignore next */
      Number.isFinite(slot.adx) ? slot.adx : Number.NaN
    );
  }
  const dx = dxFromDi(plusDi, minusDi);
  if (slot.prevClosedDxSeedCount < slot.smoothingLength) {
    const provisionalCount = slot.prevClosedDxSeedCount + 1;
    if (provisionalCount < slot.smoothingLength)
      return Number.NaN;
    return (slot.prevClosedDxSeed + dx) / slot.smoothingLength;
  }
  return wilderStep(slot.prevClosedAdx, dx, slot.smoothingLength);
}
function adx(slotId, length, opts) {
  const ctx = getCtx5();
  const smoothingLength = opts?.smoothing ?? DEFAULT_SMOOTHING;
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot3(length, smoothingLength, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const bar = ctx.stream.bar;
  const high = +bar.high;
  const low = +bar.low;
  const close2 = +bar.close;
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue(slot, high, low, close2));
  } else {
    slot.outBuffer.append(closeValue(slot, high, low, close2));
  }
  return viewForOffset(slot, opts?.offset ?? 0);
}

// ../runtime/dist/ta/lib/sourceValue.js
function readSourceValue(source) {
  if (typeof source === "number")
    return source;
  return source.current;
}

// ../runtime/dist/ta/alma.js
var DEFAULT_OFFSET = 0.85;
var DEFAULT_SIGMA = 6;
function getCtx6() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.alma called outside an active script step");
  }
  return ctx;
}
function initSlot4(length, offsetCentre, sigma, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  const m = offsetCentre * (length - 1);
  const s = length / sigma;
  const weights = new Float64Array(length);
  let normaliser = 0;
  for (let j = 0; j < length; j += 1) {
    const d = j - m;
    const w = Math.exp(-(d * d) / (2 * s * s));
    weights[j] = w;
    normaliser += w;
  }
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    sourceWindow: new Float64RingBuffer(length),
    weights,
    normaliser,
    shiftedViews: /* @__PURE__ */ new Map()
  };
}
function viewForOffset2(slot, barShift) {
  if (barShift === 0)
    return slot.series;
  let view = slot.shiftedViews.get(barShift);
  if (view === void 0) {
    view = makeShiftedSeriesView(slot.outBuffer, barShift);
    slot.shiftedViews.set(barShift, view);
  }
  return view;
}
function weightedFromWindow(slot, headOverride) {
  let sum2 = 0;
  for (let j = 0; j < slot.length; j += 1) {
    const ageFromHead = slot.length - 1 - j;
    const v = ageFromHead === 0 && headOverride !== void 0 ? headOverride : slot.sourceWindow.at(ageFromHead);
    if (!Number.isFinite(v))
      return Number.NaN;
    sum2 += v * slot.weights[j];
  }
  return sum2 / slot.normaliser;
}
function closeValue2(slot, src) {
  slot.sourceWindow.append(src);
  if (slot.sourceWindow.length < slot.length)
    return Number.NaN;
  return weightedFromWindow(slot);
}
function tickValue2(slot, src) {
  if (slot.sourceWindow.length < slot.length)
    return Number.NaN;
  if (!Number.isFinite(src))
    return Number.NaN;
  return weightedFromWindow(slot, src);
}
function alma(slotId, source, length, opts) {
  const ctx = getCtx6();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot4(length, opts?.offset ?? DEFAULT_OFFSET, opts?.sigma ?? DEFAULT_SIGMA, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue2(slot, src));
  } else {
    slot.outBuffer.append(closeValue2(slot, src));
  }
  return viewForOffset2(slot, opts?.barShift ?? 0);
}

// ../runtime/dist/ta/lib/volume-profile/bucketEdges.js
function buildBucketEdges(priceMin, priceMax, rowsLayout, rowSize, tickSize) {
  if (!Number.isFinite(priceMin) || !Number.isFinite(priceMax) || rowSize <= 0) {
    return new Float64Array([priceMin, priceMin]);
  }
  if (priceMax <= priceMin)
    return new Float64Array([priceMin, priceMin]);
  if (rowsLayout === "ticksPerRow") {
    const bucketWidth = rowSize * tickSize;
    if (bucketWidth <= 0)
      return new Float64Array([priceMin, priceMin]);
    const startEdge = Math.floor(priceMin / bucketWidth) * bucketWidth;
    const endEdge = Math.ceil(priceMax / bucketWidth) * bucketWidth;
    const count2 = Math.max(1, Math.round((endEdge - startEdge) / bucketWidth));
    const edges2 = new Float64Array(count2 + 1);
    for (let i = 0; i <= count2; i += 1)
      edges2[i] = startEdge + i * bucketWidth;
    return edges2;
  }
  const count = Math.max(1, Math.floor(rowSize));
  const width = (priceMax - priceMin) / count;
  const edges = new Float64Array(count + 1);
  for (let i = 0; i <= count; i += 1)
    edges[i] = priceMin + i * width;
  return edges;
}

// ../runtime/dist/ta/lib/volume-profile/bucketizeVolume.js
function bucketizeVolumeDetailed(bars, bucketEdges, volumeSplit) {
  const bucketCount = bucketEdges.length - 1;
  if (bucketCount <= 0)
    return { buckets: [], pocIdx: -1, rows: [], totalVolume: 0 };
  const upPerBucket = new Float64Array(bucketCount);
  const downPerBucket = new Float64Array(bucketCount);
  for (const { open, high, low, close: close2, volume } of bars) {
    addBarVolume(open, high, low, close2, volume, bucketEdges, upPerBucket, downPerBucket);
  }
  return summariseBuckets(bucketEdges, upPerBucket, downPerBucket, volumeSplit);
}
function addBarVolume(open, high, low, close2, volume, bucketEdges, upPerBucket, downPerBucket) {
  if (!(volume > 0 && volume < Number.POSITIVE_INFINITY))
    return;
  const span = high - low;
  if (!(span > 0 && span < Number.POSITIVE_INFINITY))
    return;
  const body = close2 - open;
  if (body - body !== 0)
    return;
  const target = body >= 0 ? upPerBucket : downPerBucket;
  const bucketCount = target.length;
  const first = bucketEdges[0];
  const guess = Math.floor((low - first) / (bucketEdges[bucketCount] - first) * bucketCount);
  let b = guess > 0 ? Math.min(guess, bucketCount - 1) : 0;
  while (b > 0 && bucketEdges[b] > low)
    b -= 1;
  while (b < bucketCount && bucketEdges[b + 1] <= low)
    b += 1;
  for (; b < bucketCount; b += 1) {
    const edgeLow = bucketEdges[b];
    if (edgeLow >= high)
      return;
    const edgeHigh = bucketEdges[b + 1];
    const overlap = (edgeHigh < high ? edgeHigh : high) - (edgeLow > low ? edgeLow : low);
    if (overlap > 0)
      target[b] += volume * overlap / span;
  }
}
function summariseBuckets(bucketEdges, upPerBucket, downPerBucket, volumeSplit) {
  const bucketCount = upPerBucket.length;
  const rows = new Array(bucketCount);
  const buckets = new Array(bucketCount);
  let totalVolume = 0;
  let pocIdx = -1;
  let pocVolume = -1;
  for (let b = 0; b < bucketCount; b += 1) {
    const rawUp = upPerBucket[b];
    const rawDown = downPerBucket[b];
    const split = splitVolume(rawUp, rawDown, volumeSplit);
    const low = bucketEdges[b];
    const high = bucketEdges[b + 1];
    const mid = (low + high) / 2;
    rows[b] = {
      downVolume: split.downVolume,
      high,
      low,
      mid,
      upVolume: split.upVolume,
      volume: split.volume
    };
    buckets[b] = { price: mid, volume: split.volume };
    totalVolume += split.volume;
    if (split.volume > pocVolume) {
      pocVolume = split.volume;
      pocIdx = b;
    }
  }
  return { buckets, pocIdx, rows, totalVolume };
}
function splitVolume(rawUp, rawDown, volumeSplit) {
  switch (volumeSplit) {
    case "total": {
      const volume = rawUp + rawDown;
      return { downVolume: 0, upVolume: volume, volume };
    }
    case "delta": {
      const upVolume = Math.max(0, rawUp - rawDown);
      const downVolume = Math.max(0, rawDown - rawUp);
      return { downVolume, upVolume, volume: upVolume + downVolume };
    }
    case "upDown":
      return { downVolume: rawDown, upVolume: rawUp, volume: rawUp + rawDown };
  }
}

// ../runtime/dist/ta/lib/volume-profile/types.js
var DEFAULT_TICK_SIZE = 0.01;

// ../runtime/dist/ta/lib/volume-profile/valueArea.js
function computeValueArea(rows, valueAreaPct = 70, pocIdx = findPocIndex(rows)) {
  if (rows.length === 0 || pocIdx < 0 || pocIdx >= rows.length) {
    return {
      cumulativeVolume: 0,
      poc: Number.NaN,
      pocIdx,
      vahIdx: pocIdx,
      valHigh: Number.NaN,
      valIdx: pocIdx,
      valLow: Number.NaN
    };
  }
  const totalVolume = rows.reduce((sum2, row) => sum2 + row.volume, 0);
  const targetPct = Math.max(0, Math.min(100, valueAreaPct));
  const target = totalVolume * (targetPct / 100);
  let lowIdx = pocIdx;
  let highIdx = pocIdx;
  let cumulative = rows[pocIdx].volume;
  while (cumulative < target && (lowIdx > 0 || highIdx + 1 < rows.length)) {
    const aboveAvailable = highIdx + 1 < rows.length;
    const belowAvailable = lowIdx - 1 >= 0;
    let aboveSum = 0;
    if (aboveAvailable) {
      aboveSum = rows[highIdx + 1].volume;
      if (highIdx + 2 < rows.length)
        aboveSum += rows[highIdx + 2].volume;
    }
    let belowSum = 0;
    if (belowAvailable) {
      belowSum = rows[lowIdx - 1].volume;
      if (lowIdx - 2 >= 0)
        belowSum += rows[lowIdx - 2].volume;
    }
    if (aboveAvailable && (!belowAvailable || aboveSum >= belowSum)) {
      const takeTwo = highIdx + 2 < rows.length;
      cumulative += rows[highIdx + 1].volume;
      highIdx += 1;
      if (takeTwo && cumulative < target) {
        cumulative += rows[highIdx + 1].volume;
        highIdx += 1;
      }
    } else {
      const takeTwo = lowIdx - 2 >= 0;
      cumulative += rows[lowIdx - 1].volume;
      lowIdx -= 1;
      if (takeTwo && cumulative < target) {
        cumulative += rows[lowIdx - 1].volume;
        lowIdx -= 1;
      }
    }
  }
  return {
    cumulativeVolume: cumulative,
    poc: rows[pocIdx].mid,
    pocIdx,
    vahIdx: highIdx,
    valHigh: rows[highIdx].high,
    valIdx: lowIdx,
    valLow: rows[lowIdx].low
  };
}
function findPocIndex(rows) {
  let pocIdx = -1;
  let pocVolume = -1;
  for (let i = 0; i < rows.length; i += 1) {
    if (rows[i].volume > pocVolume) {
      pocIdx = i;
      pocVolume = rows[i].volume;
    }
  }
  return pocIdx;
}

// ../runtime/dist/ta/lib/volume-profile/developingSeries.js
var WARMUP_BARS = 30;
function computeDevelopingSeries(args) {
  const { laneBars, finerBars, windowFromIdx, windowToIdx, config } = args;
  const laneCount = laneBars.length;
  const developingPoc = new Float64Array(laneCount);
  const developingVahHigh = new Float64Array(laneCount);
  const developingVahLow = new Float64Array(laneCount);
  developingPoc.fill(Number.NaN);
  developingVahHigh.fill(Number.NaN);
  developingVahLow.fill(Number.NaN);
  if (laneCount === 0)
    return { developingPoc, developingVahHigh, developingVahLow };
  const fromIdx = Math.max(0, Math.min(laneCount - 1, windowFromIdx));
  const toIdx = Math.max(fromIdx, Math.min(laneCount - 1, windowToIdx));
  const source = finerBars.length > 0 ? finerBars : laneBars;
  const sourceStart = lowerBoundTime(source, laneBars[fromIdx].time);
  let sourceEnd = sourceStart;
  for (let i = fromIdx; i <= toIdx; i += 1) {
    while (sourceEnd < source.length && source[sourceEnd].time <= laneBars[i].time)
      sourceEnd += 1;
    const slice = source.slice(sourceStart, sourceEnd);
    if (slice.length <= WARMUP_BARS)
      continue;
    const { priceMax, priceMin } = derivePriceRange(slice);
    const edges = buildBucketEdges(priceMin, priceMax, config.rowsLayout ?? "numberOfRows", config.rowSize, config.tickSize ?? DEFAULT_TICK_SIZE);
    const bucketized = bucketizeVolumeDetailed(slice, edges, config.volumeSplit ?? "upDown");
    if (bucketized.totalVolume <= 0)
      continue;
    const valueArea = computeValueArea(bucketized.rows, config.valueAreaPct, bucketized.pocIdx);
    developingPoc[i] = valueArea.poc;
    developingVahHigh[i] = valueArea.valHigh;
    developingVahLow[i] = valueArea.valLow;
  }
  return { developingPoc, developingVahHigh, developingVahLow };
}
function lowerBoundTime(bars, target) {
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const mid = lo + hi >>> 1;
    if (bars[mid].time < target)
      lo = mid + 1;
    else
      hi = mid;
  }
  return lo;
}
function derivePriceRange(bars) {
  let priceMin = Number.POSITIVE_INFINITY;
  let priceMax = Number.NEGATIVE_INFINITY;
  for (const bar of bars) {
    if (!Number.isFinite(bar.low) || !Number.isFinite(bar.high))
      continue;
    if (bar.low < priceMin)
      priceMin = bar.low;
    if (bar.high > priceMax)
      priceMax = bar.high;
  }
  if (priceMin === Number.POSITIVE_INFINITY)
    return { priceMax: 0, priceMin: 0 };
  return { priceMax, priceMin };
}

// ../runtime/dist/ta/lib/volume-profile/tooHeavy.js
var VOLUME_PROFILE_HEAVY_THRESHOLD = 5e4;
var VOLUME_PROFILE_MAX_BUCKETS = 2e3;
function assessVolumeProfileCost(args) {
  if (args.finerCandleCount > VOLUME_PROFILE_HEAVY_THRESHOLD) {
    return { heavy: true, reason: "too-many-finer-bars", recommendedRowSize: null };
  }
  const maxBuckets = args.maxBuckets ?? VOLUME_PROFILE_MAX_BUCKETS;
  const estimate = estimateBucketCount(args);
  if (estimate.kind === "estimated" && estimate.bucketCount > maxBuckets) {
    return {
      heavy: true,
      reason: "too-many-buckets",
      recommendedRowSize: args.rowsLayout === "ticksPerRow" ? Math.ceil((estimate.priceMax - estimate.priceMin) / (maxBuckets * estimate.tickSize)) : Math.max(1, maxBuckets)
    };
  }
  return { heavy: false, reason: null, recommendedRowSize: null };
}
function estimateBucketCount(args) {
  const { priceMax, priceMin, rowSize } = args;
  if (rowSize === void 0 || priceMin === void 0 || priceMax === void 0 || !Number.isFinite(priceMin) || !Number.isFinite(priceMax) || rowSize <= 0 || priceMax <= priceMin) {
    return { bucketCount: 0, kind: "invalid" };
  }
  const tickSize = args.tickSize ?? 0.01;
  if (args.rowsLayout === "ticksPerRow") {
    const width = rowSize * tickSize;
    return width > 0 ? {
      bucketCount: Math.ceil((priceMax - priceMin) / width),
      kind: "estimated",
      priceMax,
      priceMin,
      rowSize,
      tickSize
    } : { bucketCount: 0, kind: "invalid" };
  }
  return {
    bucketCount: Math.floor(rowSize),
    kind: "estimated",
    priceMax,
    priceMin,
    rowSize,
    tickSize
  };
}

// ../runtime/dist/ta/lib/volume-profile/scaffold.js
var DEFAULT_ROW_SIZE = 24;
var DEFAULT_VALUE_AREA_PCT = 0.7;
var HISTOGRAM_SLOT_SUFFIX = "/histogram";
function createVolumeProfileCore(capacity) {
  return {
    buckets: [],
    tally: null,
    pocBuffer: new Float64RingBuffer(capacity),
    valHighBuffer: new Float64RingBuffer(capacity),
    valLowBuffer: new Float64RingBuffer(capacity)
  };
}
function volumeProfileConfigFromOpts(opts) {
  const rowSize = opts.rowSize;
  const valueAreaPct = opts.valueAreaPct ?? DEFAULT_VALUE_AREA_PCT;
  return {
    rowSize: rowSize === void 0 || rowSize <= 0 ? DEFAULT_ROW_SIZE : rowSize,
    valueAreaPct: valueAreaPct <= 1 ? valueAreaPct * 100 : valueAreaPct
  };
}
function degenerateVolumeProfile(bars, bucketColor) {
  let totalVolume = 0;
  let price2 = Number.NaN;
  for (const bar of bars) {
    if (!Number.isFinite(bar.close))
      continue;
    price2 = bar.close;
    if (Number.isFinite(bar.volume) && bar.volume > 0)
      totalVolume += bar.volume;
  }
  return singlePriceSnapshot(price2, totalVolume, bucketColor);
}
function singlePriceSnapshot(price2, totalVolume, bucketColor) {
  if (!Number.isFinite(price2) || totalVolume <= 0)
    return null;
  const bucket = bucketColor === void 0 ? { price: price2, volume: totalVolume } : { price: price2, volume: totalVolume, color: bucketColor };
  return {
    buckets: [bucket],
    poc: price2,
    valHigh: price2,
    valLow: price2
  };
}
function emptyVolumeProfileSnapshot() {
  return {
    buckets: [],
    poc: Number.NaN,
    valHigh: Number.NaN,
    valLow: Number.NaN
  };
}
function resolveVolumeProfileSnapshot(args) {
  const { bars, config, bucketColor } = args;
  const profile = bars.length === 0 ? null : computeProfile({
    config,
    laneBars: bars,
    windowFromIdx: 0,
    windowToIdx: bars.length - 1
  });
  if (profile !== null && profile.buckets.length > 0) {
    return {
      buckets: profile.buckets.map((bucket) => bucketColor === void 0 ? bucket : { ...bucket, color: bucketColor }),
      poc: profile.poc,
      valHigh: profile.valHigh,
      valLow: profile.valLow
    };
  }
  return degenerateVolumeProfile(bars, bucketColor) ?? emptyVolumeProfileSnapshot();
}
function commitVolumeProfileSnapshot(core, isTick, snapshot6) {
  core.buckets = snapshot6.buckets;
  if (isTick) {
    core.pocBuffer.replaceHead(snapshot6.poc);
    core.valHighBuffer.replaceHead(snapshot6.valHigh);
    core.valLowBuffer.replaceHead(snapshot6.valLow);
  } else {
    core.pocBuffer.append(snapshot6.poc);
    core.valHighBuffer.append(snapshot6.valHigh);
    core.valLowBuffer.append(snapshot6.valLow);
  }
}
function emitVolumeProfileHistogram(ctx, slotId, title, value, buckets) {
  if (!ctx.capabilities.plots.has("horizontal-histogram")) {
    const key = `unsupported-plot-kind|${slotId}`;
    if (ctx.diagnosedRequestKeys.has(key))
      return;
    ctx.diagnosedRequestKeys.add(key);
    pushDiagnostic(ctx.emissions, {
      kind: "diagnostic",
      severity: "warning",
      code: "unsupported-plot-kind",
      message: 'Adapter cannot render plot kind "horizontal-histogram".',
      slotId,
      bar: ctx.barIndex()
    });
    return;
  }
  const emission = {
    bar: ctx.barIndex(),
    color: null,
    kind: "plot",
    meta: {},
    pane: "overlay",
    slotId: `${slotId}${HISTOGRAM_SLOT_SUFFIX}`,
    style: { kind: "horizontal-histogram", buckets },
    time: ctx.stream.bar.time,
    title,
    value: Number.isFinite(value) ? value : null
  };
  pushPlot(ctx.emissions, emission);
}

// ../runtime/dist/ta/lib/volume-profile/profileWindow.js
function barAt(ohlcv, lookback) {
  return {
    close: ohlcv.close.at(lookback),
    high: ohlcv.high.at(lookback),
    low: ohlcv.low.at(lookback),
    open: ohlcv.open.at(lookback),
    time: ohlcv.time.at(lookback),
    volume: ohlcv.volume.at(lookback)
  };
}
function collectProfileBars(ohlcv, before, to) {
  const bars = [];
  for (let lookback = 0; lookback < ohlcv.close.length; lookback += 1) {
    const time3 = ohlcv.time.at(lookback);
    if (before(time3))
      break;
    if (time3 <= to)
      bars.push(barAt(ohlcv, lookback));
  }
  return bars.reverse();
}
function windowLength(ohlcv, before) {
  let inside = 0;
  let outside = ohlcv.time.length;
  while (inside < outside) {
    const lookback = inside + outside >>> 1;
    if (before(ohlcv.time.at(lookback)))
      outside = lookback;
    else
      inside = lookback + 1;
  }
  return inside;
}
function addToBase(tally, open, high, low, close2, volume) {
  const span = high - low;
  if (span - span === 0) {
    if (low < tally.baseMin)
      tally.baseMin = low;
    if (high > tally.baseMax)
      tally.baseMax = high;
  }
  if (close2 - close2 === 0) {
    tally.baseClose = close2;
    if (volume > 0 && volume < Number.POSITIVE_INFINITY)
      tally.baseVolume += volume;
  }
  addBarVolume(open, high, low, close2, volume, tally.edges, tally.up, tally.down);
}
function advanceTally(tally, ohlcv, isTick) {
  if (isTick)
    return tally.headTime === ohlcv.time.at(0);
  if (tally.headTime !== ohlcv.time.at(1))
    return false;
  if (tally.count > 0 && tally.lastTime !== ohlcv.time.at(2))
    return false;
  if (tally.count + 2 > ohlcv.close.capacity)
    return false;
  addToBase(tally, ohlcv.open.at(1), ohlcv.high.at(1), ohlcv.low.at(1), ohlcv.close.at(1), ohlcv.volume.at(1));
  tally.count += 1;
  tally.lastTime = tally.headTime;
  tally.headTime = ohlcv.time.at(0);
  return true;
}
function edgesHold(tally, ohlcv) {
  const range = rangeWithHead(tally.baseMin, tally.baseMax, ohlcv.high.at(0), ohlcv.low.at(0));
  return range.priceMin === tally.priceMin && range.priceMax === tally.priceMax;
}
function rangeWithHead(baseMin, baseMax, high, low) {
  if (!Number.isFinite(low) || !Number.isFinite(high)) {
    return { priceMin: baseMin, priceMax: baseMax };
  }
  return { priceMin: Math.min(baseMin, low), priceMax: Math.max(baseMax, high) };
}
function buildTally(ohlcv, length, from, rowSize) {
  if (!(rowSize <= VOLUME_PROFILE_MAX_BUCKETS))
    return null;
  const highs = ohlcv.high.latest(length);
  const lows = ohlcv.low.latest(length);
  const count = length - 1;
  let baseMin = Number.POSITIVE_INFINITY;
  let baseMax = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < count; i += 1) {
    const high = highs[i];
    const low = lows[i];
    const span = high - low;
    if (span - span !== 0)
      continue;
    if (low < baseMin)
      baseMin = low;
    if (high > baseMax)
      baseMax = high;
  }
  const { priceMin, priceMax } = rangeWithHead(baseMin, baseMax, highs[count], lows[count]);
  if (priceMax <= priceMin)
    return null;
  const edges = buildBucketEdges(priceMin, priceMax, "numberOfRows", rowSize, DEFAULT_TICK_SIZE);
  const tally = {
    from,
    rowSize,
    priceMin,
    priceMax,
    edges,
    up: new Float64Array(edges.length - 1),
    down: new Float64Array(edges.length - 1),
    baseMin,
    baseMax,
    baseClose: Number.NaN,
    baseVolume: 0,
    count,
    lastTime: ohlcv.time.at(1),
    headTime: ohlcv.time.at(0)
  };
  const opens = ohlcv.open.latest(length);
  const closes = ohlcv.close.latest(length);
  const volumes = ohlcv.volume.latest(length);
  for (let i = 0; i < count; i += 1) {
    addToBase(tally, opens[i], highs[i], lows[i], closes[i], volumes[i]);
  }
  return tally;
}
function profileOf(tally, ohlcv, valueAreaPct, bucketColor) {
  const close2 = ohlcv.close.at(0);
  const volume = ohlcv.volume.at(0);
  const up = tally.up.slice();
  const down = tally.down.slice();
  addBarVolume(ohlcv.open.at(0), ohlcv.high.at(0), ohlcv.low.at(0), close2, volume, tally.edges, up, down);
  const { buckets, pocIdx, rows, totalVolume } = summariseBuckets(tally.edges, up, down, "upDown");
  if (totalVolume <= 0) {
    const hasClose = Number.isFinite(close2);
    const added = hasClose && Number.isFinite(volume) && volume > 0 ? volume : 0;
    return singlePriceSnapshot(hasClose ? close2 : tally.baseClose, tally.baseVolume + added, bucketColor) ?? emptyVolumeProfileSnapshot();
  }
  const { poc, valHigh, valLow } = computeValueArea(rows, valueAreaPct, pocIdx);
  return {
    buckets: bucketColor === void 0 ? buckets : buckets.map((bucket) => ({ ...bucket, color: bucketColor })),
    poc,
    valHigh,
    valLow
  };
}
function resolveProfileWindow(args) {
  const { core, ohlcv, isTick, from, before, config, bucketColor } = args;
  const current = core.tally;
  const follows = current !== null && current.from === from && current.rowSize === config.rowSize && advanceTally(current, ohlcv, isTick) && edgesHold(current, ohlcv);
  if (!follows)
    core.tally = buildTally(ohlcv, windowLength(ohlcv, before), from, config.rowSize);
  if (core.tally !== null) {
    return profileOf(core.tally, ohlcv, config.valueAreaPct, bucketColor);
  }
  const bars = collectProfileBars(ohlcv, before, ohlcv.time.at(0));
  return resolveVolumeProfileSnapshot({ bars, bucketColor, config });
}

// ../runtime/dist/ta/lib/volume-profile/volumeProfileShared.js
function computeProfile(args) {
  const { laneBars, config } = args;
  const finerBars = args.finerBars ?? [];
  if (laneBars.length === 0)
    return emptyProfile(false, null, null);
  const fromIdx = Math.max(0, Math.min(laneBars.length - 1, args.windowFromIdx));
  const toIdx = Math.max(fromIdx, Math.min(laneBars.length - 1, args.windowToIdx));
  const laneSlice = laneBars.slice(fromIdx, toIdx + 1);
  const finerSlice = sliceBarsByTime(finerBars, laneSlice[0].time, laneSlice[laneSlice.length - 1].time);
  const bucketSource = finerSlice.length > 0 ? finerSlice : laneSlice;
  const range = derivePriceRange(bucketSource);
  const costStatus = assessVolumeProfileCost({
    finerCandleCount: finerSlice.length,
    priceMax: range.priceMax,
    priceMin: range.priceMin,
    rowSize: config.rowSize,
    rowsLayout: config.rowsLayout ?? "numberOfRows",
    tickSize: config.tickSize ?? DEFAULT_TICK_SIZE
  });
  if (costStatus.heavy)
    return emptyProfile(costStatus.heavy, costStatus.reason, costStatus.recommendedRowSize);
  if (range.priceMax <= range.priceMin)
    return emptyProfile(false, null, null);
  const edges = buildBucketEdges(range.priceMin, range.priceMax, config.rowsLayout ?? "numberOfRows", config.rowSize, config.tickSize ?? DEFAULT_TICK_SIZE);
  const bucketized = bucketizeVolumeDetailed(bucketSource, edges, config.volumeSplit ?? "upDown");
  if (bucketized.totalVolume <= 0)
    return emptyProfile(false, null, null);
  const valueArea = computeValueArea(bucketized.rows, config.valueAreaPct, bucketized.pocIdx);
  const valueAreaMask = new Float64Array(bucketized.rows.length);
  const lo = Math.min(valueArea.vahIdx, valueArea.valIdx);
  const hi = Math.max(valueArea.vahIdx, valueArea.valIdx);
  for (let i = 0; i < valueAreaMask.length; i += 1)
    valueAreaMask[i] = i >= lo && i <= hi ? 1 : 0;
  const base = {
    buckets: bucketized.buckets,
    costStatus,
    poc: valueArea.poc,
    rows: bucketized.rows,
    valHigh: valueArea.valHigh,
    valLow: valueArea.valLow,
    valueAreaMask
  };
  if (args.computeDeveloping === true) {
    return {
      ...base,
      developing: computeDevelopingSeries({
        config,
        finerBars,
        laneBars,
        windowFromIdx: fromIdx,
        windowToIdx: toIdx
      })
    };
  }
  return base;
}
function emptyProfile(heavy, reason, recommendedRowSize) {
  return {
    buckets: [],
    costStatus: { heavy, reason, recommendedRowSize },
    poc: Number.NaN,
    rows: [],
    valHigh: Number.NaN,
    valLow: Number.NaN,
    valueAreaMask: new Float64Array(0)
  };
}
function sliceBarsByTime(bars, timeFromMs, timeToMs) {
  if (bars.length === 0)
    return bars;
  const start = lowerBoundTime2(bars, timeFromMs);
  const end = upperBoundTime(bars, timeToMs);
  if (start >= end)
    return [];
  return bars.slice(start, end);
}
function lowerBoundTime2(bars, target) {
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const mid = lo + hi >>> 1;
    if (bars[mid].time < target)
      lo = mid + 1;
    else
      hi = mid;
  }
  return lo;
}
function upperBoundTime(bars, target) {
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const mid = lo + hi >>> 1;
    if (bars[mid].time <= target)
      lo = mid + 1;
    else
      hi = mid;
  }
  return lo;
}

// ../runtime/dist/ta/anchoredVolumeProfile.js
function getCtx7() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.anchoredVolumeProfile called outside an active script step");
  }
  return ctx;
}
function initSlot5(capacity) {
  const core = createVolumeProfileCore(capacity);
  const slot = {
    ...core,
    result: Object.freeze({
      get buckets() {
        return slot.buckets;
      },
      poc: makeSeriesView(core.pocBuffer),
      valHigh: makeSeriesView(core.valHighBuffer),
      valLow: makeSeriesView(core.valLowBuffer)
    }),
    shiftedResults: /* @__PURE__ */ new Map()
  };
  return slot;
}
function resultForOffset(slot, offset) {
  if (offset === 0)
    return slot.result;
  let cached = slot.shiftedResults.get(offset);
  if (cached === void 0) {
    cached = Object.freeze({
      get buckets() {
        return slot.buckets;
      },
      poc: makeShiftedSeriesView(slot.pocBuffer, offset),
      valHigh: makeShiftedSeriesView(slot.valHighBuffer, offset),
      valLow: makeShiftedSeriesView(slot.valLowBuffer, offset)
    });
    slot.shiftedResults.set(offset, cached);
  }
  return cached;
}
function anchoredVolumeProfile(slotId, opts) {
  const ctx = getCtx7();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot5(ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const { anchor } = opts;
  const { ohlcv, bar } = ctx.stream;
  const snapshot6 = bar.time <= anchor ? emptyVolumeProfileSnapshot() : resolveProfileWindow({
    core: slot,
    ohlcv,
    isTick: ctx.isTick,
    from: anchor,
    before: (time3) => time3 < anchor,
    bucketColor: opts.bucketColor,
    config: volumeProfileConfigFromOpts(opts)
  });
  commitVolumeProfileSnapshot(slot, ctx.isTick, snapshot6);
  emitVolumeProfileHistogram(ctx, slotId, "Anchored Volume Profile", snapshot6.poc, snapshot6.buckets);
  return resultForOffset(slot, opts.offset ?? 0);
}

// ../runtime/dist/ta/anchoredVwap.js
function getCtx8() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.anchoredVwap called outside an active script step");
  }
  return ctx;
}
function initSlot6(capacity, anchorTime) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    anchorTime,
    cumPV: 0,
    cumV: 0,
    started: false,
    prevClosedCumPV: 0,
    prevClosedCumV: 0,
    prevClosedStarted: false
  };
}
function readSource(ctx, source) {
  if (source === void 0) {
    const barVwap = ctx.stream.bar.vwap;
    if (typeof barVwap === "number" && Number.isFinite(barVwap) && barVwap > 0) {
      return barVwap;
    }
    return +ctx.stream.bar.hlc3;
  }
  switch (source) {
    case "close":
      return +ctx.stream.bar.close;
    case "hl2":
      return +ctx.stream.bar.hl2;
    case "hlc3":
      return +ctx.stream.bar.hlc3;
    case "ohlc4":
      return +ctx.stream.bar.ohlc4;
    case "hlcc4":
      return +ctx.stream.bar.hlcc4;
  }
}
function fold(inCumPV, inCumV, inStarted, anchorTime, time3, src, volume) {
  if (time3 < anchorTime) {
    return { cumPV: inCumPV, cumV: inCumV, started: inStarted };
  }
  let cumPV = inCumPV;
  let cumV = inCumV;
  if (Number.isFinite(src) && Number.isFinite(volume) && volume > 0) {
    cumPV += src * volume;
    cumV += volume;
  }
  return { cumPV, cumV, started: true };
}
function valueFromCum(started, cumPV, cumV) {
  if (!started || cumV === 0)
    return Number.NaN;
  return cumPV / cumV;
}
function anchoredVwap(slotId, anchorTime, opts) {
  const ctx = getCtx8();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot6(ctx.stream.ohlcv.close.capacity, anchorTime);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSource(ctx, opts?.source);
  const volume = +ctx.stream.bar.volume;
  const time3 = ctx.stream.bar.time;
  if (ctx.isTick) {
    const next2 = fold(slot.prevClosedCumPV, slot.prevClosedCumV, slot.prevClosedStarted, slot.anchorTime, time3, src, volume);
    slot.outBuffer.replaceHead(valueFromCum(next2.started, next2.cumPV, next2.cumV));
    return slot.series;
  }
  slot.prevClosedCumPV = slot.cumPV;
  slot.prevClosedCumV = slot.cumV;
  slot.prevClosedStarted = slot.started;
  const next = fold(slot.cumPV, slot.cumV, slot.started, slot.anchorTime, time3, src, volume);
  slot.cumPV = next.cumPV;
  slot.cumV = next.cumV;
  slot.started = next.started;
  slot.outBuffer.append(valueFromCum(slot.started, slot.cumPV, slot.cumV));
  return slot.series;
}

// ../runtime/dist/ta/sma.js
function getCtx9() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.sma called outside an active script step");
  }
  return ctx;
}
function initSlot7(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    kind: "ta.sma",
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    window: new Float64RingBuffer(length),
    sum: 0,
    shiftedViews: /* @__PURE__ */ new Map()
  };
}
function viewForOffset3(slot, offset) {
  if (offset === 0)
    return slot.series;
  let view = slot.shiftedViews.get(offset);
  if (view === void 0) {
    view = makeShiftedSeriesView(slot.outBuffer, offset);
    slot.shiftedViews.set(offset, view);
  }
  return view;
}
function tickValue3(slot, src) {
  if (!Number.isFinite(src))
    return Number.NaN;
  if (slot.window.length < slot.length)
    return Number.NaN;
  const oldestInHead = slot.window.at(0);
  return (slot.sum - oldestInHead + src) / slot.length;
}
function closeValue3(slot, src) {
  if (!Number.isFinite(src)) {
    if (slot.window.length < slot.length)
      return Number.NaN;
    return slot.sum / slot.length;
  }
  if (slot.window.length < slot.length) {
    slot.window.append(src);
    slot.sum += src;
    if (slot.window.length < slot.length)
      return Number.NaN;
    return slot.sum / slot.length;
  }
  const outgoing = slot.window.at(slot.length - 1);
  slot.window.append(src);
  slot.sum = slot.sum + src - outgoing;
  return slot.sum / slot.length;
}
function sma(slotId, source, length, opts) {
  const ctx = getCtx9();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot7(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue3(slot, src));
  } else {
    slot.outBuffer.append(closeValue3(slot, src));
  }
  return viewForOffset3(slot, opts?.offset ?? 0);
}

// ../runtime/dist/ta/ao.js
var DEFAULT_FAST_LENGTH = 5;
var DEFAULT_SLOW_LENGTH = 34;
function getCtx10() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.ao called outside an active script step");
  }
  return ctx;
}
function initSlot8(capacity, slotId) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    fastSmaSub: `${slotId}/fastSma`,
    slowSmaSub: `${slotId}/slowSma`
  };
}
function combine(fast, slow) {
  if (!Number.isFinite(fast) || !Number.isFinite(slow))
    return Number.NaN;
  return fast - slow;
}
function ao(slotId, opts) {
  const ctx = getCtx10();
  const fastLength = opts?.fastLength ?? DEFAULT_FAST_LENGTH;
  const slowLength = opts?.slowLength ?? DEFAULT_SLOW_LENGTH;
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot8(ctx.stream.ohlcv.close.capacity, slotId);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const hl2 = ctx.stream.bar.hl2;
  const fastSeries = sma(slot.fastSmaSub, hl2, fastLength);
  const slowSeries = sma(slot.slowSmaSub, hl2, slowLength);
  const value = combine(fastSeries.current, slowSeries.current);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(value);
  } else {
    slot.outBuffer.append(value);
  }
  return slot.series;
}

// ../runtime/dist/ta/aroon.js
function getCtx11() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.aroon called outside an active script step");
  }
  return ctx;
}
function initSlot9(length, capacity) {
  const upBuffer = new Float64RingBuffer(capacity);
  const downBuffer = new Float64RingBuffer(capacity);
  return {
    outputs: Object.freeze({
      up: makeSeriesView(upBuffer),
      down: makeSeriesView(downBuffer)
    }),
    upBuffer,
    downBuffer,
    length,
    highWindow: new Float64RingBuffer(length + 1),
    lowWindow: new Float64RingBuffer(length + 1),
    barCount: 0,
    lastHighIndex: 0,
    lastLowIndex: 0
  };
}
function scanHighArgmax(window, headHigh, length) {
  let bestIdx = -1;
  let bestVal = Number.NEGATIVE_INFINITY;
  if (Number.isFinite(headHigh)) {
    bestIdx = 0;
    bestVal = headHigh;
  }
  for (let k = 1; k <= length; k += 1) {
    const v = window.at(k);
    if (Number.isFinite(v) && v > bestVal) {
      bestVal = v;
      bestIdx = k;
    }
  }
  return bestIdx;
}
function scanLowArgmin(window, headLow, length) {
  let bestIdx = -1;
  let bestVal = Number.POSITIVE_INFINITY;
  if (Number.isFinite(headLow)) {
    bestIdx = 0;
    bestVal = headLow;
  }
  for (let k = 1; k <= length; k += 1) {
    const v = window.at(k);
    if (Number.isFinite(v) && v < bestVal) {
      bestVal = v;
      bestIdx = k;
    }
  }
  return bestIdx;
}
function closeStep2(slot, high, low) {
  slot.barCount += 1;
  slot.highWindow.append(high);
  slot.lowWindow.append(low);
  if (slot.barCount <= slot.length) {
    return { up: Number.NaN, down: Number.NaN };
  }
  const barsSinceHigh = scanHighArgmax(slot.highWindow, slot.highWindow.at(0), slot.length);
  const barsSinceLow = scanLowArgmin(slot.lowWindow, slot.lowWindow.at(0), slot.length);
  if (barsSinceHigh === -1 || barsSinceLow === -1) {
    return { up: Number.NaN, down: Number.NaN };
  }
  slot.lastHighIndex = barsSinceHigh;
  slot.lastLowIndex = barsSinceLow;
  const up = 100 * (slot.length - barsSinceHigh) / slot.length;
  const down = 100 * (slot.length - barsSinceLow) / slot.length;
  return { up, down };
}
function tickStep(slot, high, low) {
  if (slot.barCount <= slot.length)
    return { up: Number.NaN, down: Number.NaN };
  const barsSinceHigh = scanHighArgmax(slot.highWindow, high, slot.length);
  const barsSinceLow = scanLowArgmin(slot.lowWindow, low, slot.length);
  if (barsSinceHigh === -1 || barsSinceLow === -1) {
    return { up: Number.NaN, down: Number.NaN };
  }
  const up = 100 * (slot.length - barsSinceHigh) / slot.length;
  const down = 100 * (slot.length - barsSinceLow) / slot.length;
  return { up, down };
}
function aroon(slotId, length, _opts) {
  const ctx = getCtx11();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot9(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const high = +ctx.stream.bar.high;
  const low = +ctx.stream.bar.low;
  if (ctx.isTick) {
    const { up, down } = tickStep(slot, high, low);
    slot.upBuffer.replaceHead(up);
    slot.downBuffer.replaceHead(down);
  } else {
    const { up, down } = closeStep2(slot, high, low);
    slot.upBuffer.append(up);
    slot.downBuffer.append(down);
  }
  return slot.outputs;
}

// ../runtime/dist/ta/aroonOsc.js
function getCtx12() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.aroonOsc called outside an active script step");
  }
  return ctx;
}
function initSlot10(capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer)
  };
}
function aroonOsc(slotId, length, _opts) {
  const ctx = getCtx12();
  const r = aroon(`${slotId}/aroon`, length);
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot10(ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const up = r.up.current;
  const down = r.down.current;
  const value = Number.isFinite(up) && Number.isFinite(down) ? up - down : Number.NaN;
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(value);
  } else {
    slot.outBuffer.append(value);
  }
  return slot.series;
}

// ../runtime/dist/ta/atr.js
function getCtx13() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.atr called outside an active script step");
  }
  return ctx;
}
function initSlot11(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    seedTrSum: 0,
    trCount: 0,
    atr: Number.NaN,
    prevClose: Number.NaN,
    prevPrevClose: Number.NaN,
    prevClosedAtr: Number.NaN,
    shiftedViews: /* @__PURE__ */ new Map()
  };
}
function viewForOffset4(slot, offset) {
  if (offset === 0)
    return slot.series;
  let view = slot.shiftedViews.get(offset);
  if (view === void 0) {
    view = makeShiftedSeriesView(slot.outBuffer, offset);
    slot.shiftedViews.set(offset, view);
  }
  return view;
}
function closeValue4(slot, high, low, close2) {
  if (!Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close2)) {
    if (Number.isFinite(slot.atr))
      return slot.atr;
    return Number.NaN;
  }
  const tr = scalarTrueRange(high, low, slot.prevClose);
  slot.prevPrevClose = slot.prevClose;
  slot.prevClose = close2;
  slot.trCount += 1;
  if (slot.trCount < slot.length) {
    slot.seedTrSum += tr;
    return Number.NaN;
  }
  if (slot.trCount === slot.length) {
    slot.atr = wilderSeed(slot.seedTrSum, tr, slot.length);
    slot.seedTrSum += tr;
    slot.prevClosedAtr = slot.atr;
    return slot.atr;
  }
  slot.prevClosedAtr = slot.atr;
  slot.atr = wilderStep(slot.atr, tr, slot.length);
  return slot.atr;
}
function tickValue4(slot, high, low, close2) {
  if (!Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close2)) {
    return Number.isFinite(slot.atr) ? slot.atr : Number.NaN;
  }
  if (slot.trCount < slot.length)
    return Number.NaN;
  const tr = scalarTrueRange(high, low, slot.prevPrevClose);
  if (slot.trCount === slot.length) {
    return slot.atr;
  }
  return wilderStep(slot.prevClosedAtr, tr, slot.length);
}
function atr(slotId, length, opts) {
  const ctx = getCtx13();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot11(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const bar = ctx.stream.bar;
  const high = +bar.high;
  const low = +bar.low;
  const close2 = +bar.close;
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue4(slot, high, low, close2));
  } else {
    slot.outBuffer.append(closeValue4(slot, high, low, close2));
  }
  return viewForOffset4(slot, opts?.offset ?? 0);
}

// ../runtime/dist/ta/barssince.js
function getCtx14() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.barssince called outside an active script step");
  }
  return ctx;
}
function initSlot12(capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    shiftedSeries: /* @__PURE__ */ new Map(),
    sinceTrue: 0,
    seenTrue: false,
    prevSinceTrue: 0,
    prevSeenTrue: false
  };
}
function closeValue5(slot, fired) {
  slot.prevSinceTrue = slot.sinceTrue;
  slot.prevSeenTrue = slot.seenTrue;
  if (fired) {
    slot.sinceTrue = 0;
    slot.seenTrue = true;
  } else if (slot.seenTrue) {
    slot.sinceTrue += 1;
  }
  return slot.seenTrue ? slot.sinceTrue : Number.NaN;
}
function tickValue5(slot, fired) {
  let sinceTrue = slot.prevSinceTrue;
  let seenTrue = slot.prevSeenTrue;
  if (fired) {
    sinceTrue = 0;
    seenTrue = true;
  } else if (seenTrue) {
    sinceTrue += 1;
  }
  return seenTrue ? sinceTrue : Number.NaN;
}
function barssince(slotId, condition, opts = {}) {
  const ctx = getCtx14();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot12(ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const fired = condition.current === true;
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue5(slot, fired));
  } else {
    slot.outBuffer.append(closeValue5(slot, fired));
  }
  const offset = opts.offset ?? 0;
  if (offset === 0)
    return slot.series;
  const shifted = slot.shiftedSeries.get(offset);
  if (shifted !== void 0)
    return shifted;
  const next = makeShiftedSeriesView(slot.outBuffer, offset);
  slot.shiftedSeries.set(offset, next);
  return next;
}

// ../runtime/dist/ta/stdev.js
function getCtx15() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.stdev called outside an active script step");
  }
  return ctx;
}
function initSlot13(length, capacity, biased) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    biased,
    window: new Float64RingBuffer(length),
    sumX: 0,
    sumX2: 0,
    shiftedViews: /* @__PURE__ */ new Map()
  };
}
function viewForOffset5(slot, offset) {
  if (offset === 0)
    return slot.series;
  let view = slot.shiftedViews.get(offset);
  if (view === void 0) {
    view = makeShiftedSeriesView(slot.outBuffer, offset);
    slot.shiftedViews.set(offset, view);
  }
  return view;
}
function denominator(slot) {
  return slot.biased ? slot.length : slot.length - 1;
}
function stddevFromSums(sumX, sumX2, slot) {
  const denom = denominator(slot);
  if (denom <= 0)
    return Number.NaN;
  const mean = sumX / slot.length;
  const variance = (sumX2 - slot.length * mean * mean) / denom;
  return Math.sqrt(Math.max(0, variance));
}
function closeValue6(slot, src) {
  if (!Number.isFinite(src)) {
    if (slot.window.length < slot.length)
      return Number.NaN;
    return stddevFromSums(slot.sumX, slot.sumX2, slot);
  }
  if (slot.window.length < slot.length) {
    slot.window.append(src);
    slot.sumX += src;
    slot.sumX2 += src * src;
    if (slot.window.length < slot.length)
      return Number.NaN;
    return stddevFromSums(slot.sumX, slot.sumX2, slot);
  }
  const outgoing = slot.window.at(slot.length - 1);
  slot.window.append(src);
  slot.sumX = slot.sumX + src - outgoing;
  slot.sumX2 = slot.sumX2 + src * src - outgoing * outgoing;
  return stddevFromSums(slot.sumX, slot.sumX2, slot);
}
function tickValue6(slot, src) {
  if (!Number.isFinite(src))
    return Number.NaN;
  if (slot.window.length < slot.length)
    return Number.NaN;
  const oldestInHead = slot.window.at(0);
  const sumX = slot.sumX - oldestInHead + src;
  const sumX2 = slot.sumX2 - oldestInHead * oldestInHead + src * src;
  return stddevFromSums(sumX, sumX2, slot);
}
function stdev(slotId, source, length, opts) {
  const ctx = getCtx15();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    const biased = opts?.biased === true;
    slot = initSlot13(length, ctx.stream.ohlcv.close.capacity, biased);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue6(slot, src));
  } else {
    slot.outBuffer.append(closeValue6(slot, src));
  }
  return viewForOffset5(slot, opts?.offset ?? 0);
}

// ../runtime/dist/ta/bb.js
var DEFAULT_MULTIPLIER = 2;
function getCtx16() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.bb called outside an active script step");
  }
  return ctx;
}
function initSlot14(capacity, middle, middleBuf) {
  const upper = new Float64RingBuffer(capacity);
  const lower = new Float64RingBuffer(capacity);
  const upperView = makeSeriesView(upper);
  const lowerView = makeSeriesView(lower);
  return {
    result: Object.freeze({ upper: upperView, middle, lower: lowerView }),
    upper,
    middle,
    lower,
    middleBuf,
    shiftedResults: /* @__PURE__ */ new Map()
  };
}
function resultForOffset2(slot, offset) {
  if (offset === 0)
    return slot.result;
  let cached = slot.shiftedResults.get(offset);
  if (cached === void 0) {
    cached = Object.freeze({
      upper: makeShiftedSeriesView(slot.upper, offset),
      middle: makeShiftedSeriesView(slot.middleBuf, offset),
      lower: makeShiftedSeriesView(slot.lower, offset)
    });
    slot.shiftedResults.set(offset, cached);
  }
  return cached;
}
function bb(slotId, source, length, opts) {
  const ctx = getCtx16();
  const multiplier = opts?.multiplier ?? DEFAULT_MULTIPLIER;
  const src = readSourceValue(source);
  const middleSlotId = `${slotId}/sma`;
  const stdevSlotId = `${slotId}/stdev`;
  const middleSeries = sma(middleSlotId, src, length);
  const sigmaSeries = stdev(stdevSlotId, src, length, { biased: true });
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    const smaSlot = ctx.stream.taSlots.get(middleSlotId);
    slot = initSlot14(ctx.stream.ohlcv.close.capacity, middleSeries, smaSlot.outBuffer);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const mid = middleSeries.current;
  const sigma = sigmaSeries.current;
  let upperValue;
  let lowerValue;
  if (Number.isFinite(mid) && Number.isFinite(sigma)) {
    upperValue = mid + multiplier * sigma;
    lowerValue = mid - multiplier * sigma;
  } else {
    upperValue = Number.NaN;
    lowerValue = Number.NaN;
  }
  if (ctx.isTick) {
    slot.upper.replaceHead(upperValue);
    slot.lower.replaceHead(lowerValue);
  } else {
    slot.upper.append(upperValue);
    slot.lower.append(lowerValue);
  }
  return resultForOffset2(slot, opts?.offset ?? 0);
}

// ../runtime/dist/ta/bbPercentB.js
var DEFAULT_MULTIPLIER2 = 2;
function getCtx17() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.bbPercentB called outside an active script step");
  }
  return ctx;
}
function initSlot15(length, multiplier, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    multiplier,
    bbSub: null
  };
}
function percentBValue(src, upper, lower) {
  if (!Number.isFinite(src) || !Number.isFinite(upper) || !Number.isFinite(lower)) {
    return Number.NaN;
  }
  const denom = upper - lower;
  if (denom === 0)
    return Number.NaN;
  return (src - lower) / denom;
}
function bbPercentB(slotId, source, length, opts) {
  const ctx = getCtx17();
  const multiplier = opts?.multiplier ?? DEFAULT_MULTIPLIER2;
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot15(length, multiplier, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  const bands = bb(`${slotId}/bb`, source, length, { multiplier });
  if (slot.bbSub === null)
    slot.bbSub = bands;
  const value = percentBValue(src, bands.upper.current, bands.lower.current);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(value);
  } else {
    slot.outBuffer.append(value);
  }
  return slot.series;
}

// ../runtime/dist/ta/bbw.js
var DEFAULT_MULTIPLIER3 = 2;
function getCtx18() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.bbw called outside an active script step");
  }
  return ctx;
}
function initSlot16(length, multiplier, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    multiplier,
    bbSub: null
  };
}
function bbwValue(upper, middle, lower) {
  if (!Number.isFinite(upper) || !Number.isFinite(middle) || !Number.isFinite(lower) || middle === 0) {
    return Number.NaN;
  }
  return (upper - lower) / middle;
}
function bbw(slotId, source, length, opts) {
  const ctx = getCtx18();
  const multiplier = opts?.multiplier ?? DEFAULT_MULTIPLIER3;
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot16(length, multiplier, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const bands = bb(`${slotId}/bb`, source, length, { multiplier });
  if (slot.bbSub === null)
    slot.bbSub = bands;
  const value = bbwValue(bands.upper.current, bands.middle.current, bands.lower.current);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(value);
  } else {
    slot.outBuffer.append(value);
  }
  return slot.series;
}

// ../runtime/dist/ta/bop.js
function getCtx19() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.bop called outside an active script step");
  }
  return ctx;
}
function initSlot17(capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return { outBuffer, series: makeSeriesView(outBuffer) };
}
function bopAt(open, high, low, close2) {
  if (!Number.isFinite(open) || !Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close2)) {
    return Number.NaN;
  }
  const range = high - low;
  if (range === 0)
    return 0;
  return (close2 - open) / range;
}
function bop(slotId, _opts) {
  const ctx = getCtx19();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot17(ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const bar = ctx.stream.bar;
  const open = +bar.open;
  const high = +bar.high;
  const low = +bar.low;
  const close2 = +bar.close;
  const value = bopAt(open, high, low, close2);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(value);
  } else {
    slot.outBuffer.append(value);
  }
  return slot.series;
}

// ../runtime/dist/ta/cci.js
var SCALING = 0.015;
function getCtx20() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.cci called outside an active script step");
  }
  return ctx;
}
function initSlot18(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    typicalPriceWindow: new Float64RingBuffer(length),
    sumTp: 0,
    count: 0
  };
}
function cciFromCenter(center, currentTp, meanDev) {
  if (meanDev === 0)
    return Number.NaN;
  return (currentTp - center) / (SCALING * meanDev);
}
function meanAbsDev(window, center, length) {
  let sumAbs = 0;
  for (let i = 0; i < length; i += 1) {
    const v = window.at(i);
    const dev = v - center;
    sumAbs += dev < 0 ? -dev : dev;
  }
  return sumAbs / length;
}
function closeValue7(slot, src) {
  if (!Number.isFinite(src)) {
    if (slot.count < slot.length)
      return Number.NaN;
    const center2 = slot.sumTp / slot.length;
    const currentTp = slot.typicalPriceWindow.at(0);
    if (!Number.isFinite(currentTp))
      return Number.NaN;
    const md2 = meanAbsDev(slot.typicalPriceWindow, center2, slot.length);
    return cciFromCenter(center2, currentTp, md2);
  }
  if (slot.count < slot.length) {
    slot.typicalPriceWindow.append(src);
    slot.sumTp += src;
    slot.count += 1;
    if (slot.count < slot.length)
      return Number.NaN;
    const center2 = slot.sumTp / slot.length;
    const md2 = meanAbsDev(slot.typicalPriceWindow, center2, slot.length);
    return cciFromCenter(center2, src, md2);
  }
  const outgoing = slot.typicalPriceWindow.at(slot.length - 1);
  slot.typicalPriceWindow.append(src);
  slot.sumTp = slot.sumTp + src - outgoing;
  const center = slot.sumTp / slot.length;
  const md = meanAbsDev(slot.typicalPriceWindow, center, slot.length);
  return cciFromCenter(center, src, md);
}
function tickValue7(slot, src) {
  if (slot.count < slot.length)
    return Number.NaN;
  if (!Number.isFinite(src)) {
    const center2 = slot.sumTp / slot.length;
    const currentTp = slot.typicalPriceWindow.at(0);
    if (!Number.isFinite(currentTp))
      return Number.NaN;
    const md2 = meanAbsDev(slot.typicalPriceWindow, center2, slot.length);
    return cciFromCenter(center2, currentTp, md2);
  }
  const headValue = slot.typicalPriceWindow.at(0);
  const adjustedSum = slot.sumTp - headValue + src;
  const center = adjustedSum / slot.length;
  let sumAbs = 0;
  for (let i = 0; i < slot.length; i += 1) {
    const v = i === 0 ? src : slot.typicalPriceWindow.at(i);
    const dev = v - center;
    sumAbs += dev < 0 ? -dev : dev;
  }
  const md = sumAbs / slot.length;
  return cciFromCenter(center, src, md);
}
function cci(slotId, source, length, _opts) {
  const ctx = getCtx20();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot18(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue7(slot, src));
  } else {
    slot.outBuffer.append(closeValue7(slot, src));
  }
  return slot.series;
}

// ../runtime/dist/ta/ema.js
function getCtx21() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.ema called outside an active script step");
  }
  return ctx;
}
function initSlot19(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    kind: "ta.ema",
    outBuffer,
    series: makeSeriesView(outBuffer),
    alpha: Number.isInteger(length) && length > 0 ? 2 / (length + 1) : Number.NaN,
    length,
    closedEma: Number.NaN,
    priorClosedEma: Number.NaN,
    shiftedViews: /* @__PURE__ */ new Map()
  };
}
function viewForOffset6(slot, offset) {
  if (offset === 0)
    return slot.series;
  let view = slot.shiftedViews.get(offset);
  if (view === void 0) {
    view = makeShiftedSeriesView(slot.outBuffer, offset);
    slot.shiftedViews.set(offset, view);
  }
  return view;
}
function nextEma(src, prior, alpha) {
  if (!Number.isFinite(src) || !Number.isFinite(alpha))
    return Number.NaN;
  return Number.isFinite(prior) ? src * alpha + prior * (1 - alpha) : src;
}
function closeValue8(slot, src) {
  slot.priorClosedEma = slot.closedEma;
  const next = nextEma(src, slot.closedEma, slot.alpha);
  if (Number.isFinite(next))
    slot.closedEma = next;
  return next;
}
function tickValue8(slot, src) {
  return nextEma(src, slot.priorClosedEma, slot.alpha);
}
function ema(slotId, source, length, opts) {
  const ctx = getCtx21();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot19(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  const value = ctx.isTick ? tickValue8(slot, src) : closeValue8(slot, src);
  if (ctx.isTick)
    slot.outBuffer.replaceHead(value);
  else
    slot.outBuffer.append(value);
  return viewForOffset6(slot, opts?.offset ?? 0);
}

// ../runtime/dist/ta/chaikinOsc.js
var DEFAULT_FAST = 3;
var DEFAULT_SLOW = 10;
function getCtx22() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.chaikinOsc called outside an active script step");
  }
  return ctx;
}
function initSlot20(capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    shiftedViews: /* @__PURE__ */ new Map()
  };
}
function viewForOffset7(slot, offset) {
  if (offset === 0)
    return slot.series;
  let view = slot.shiftedViews.get(offset);
  if (view === void 0) {
    view = makeShiftedSeriesView(slot.outBuffer, offset);
    slot.shiftedViews.set(offset, view);
  }
  return view;
}
function diff(fast, slow) {
  if (!Number.isFinite(fast) || !Number.isFinite(slow))
    return Number.NaN;
  return fast - slow;
}
function chaikinOsc(slotId, opts) {
  const ctx = getCtx22();
  const fastLength = opts?.fastLength ?? DEFAULT_FAST;
  const slowLength = opts?.slowLength ?? DEFAULT_SLOW;
  const offset = opts?.offset ?? 0;
  const adlSeries = adl(`${slotId}/adl`);
  const fastSeries = ema(`${slotId}/fast`, adlSeries.current, fastLength);
  const slowSeries = ema(`${slotId}/slow`, adlSeries.current, slowLength);
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot20(ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const value = diff(fastSeries.current, slowSeries.current);
  if (ctx.isTick)
    slot.outBuffer.replaceHead(value);
  else
    slot.outBuffer.append(value);
  return viewForOffset7(slot, offset);
}

// ../runtime/dist/ta/highest.js
function getCtx23() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.highest called outside an active script step");
  }
  return ctx;
}
function initSlot21(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    sourceWindow: new Float64RingBuffer(length),
    monoIndices: [],
    monoValues: [],
    barCount: 0,
    closedMaxExcludingHead: Number.NEGATIVE_INFINITY
  };
}
function recomputeMaxExcludingHead(slot) {
  let maxV = Number.NEGATIVE_INFINITY;
  const filled = slot.sourceWindow.length;
  for (let i = 1; i < filled; i += 1) {
    const v = slot.sourceWindow.at(i);
    if (Number.isFinite(v) && v > maxV)
      maxV = v;
  }
  return maxV;
}
function closeValue9(slot, src) {
  slot.barCount += 1;
  const headIndex = slot.barCount - 1;
  slot.sourceWindow.append(src);
  const oldestAllowed = headIndex - slot.length + 1;
  while (slot.monoIndices.length > 0 && slot.monoIndices[0] < oldestAllowed) {
    slot.monoIndices.shift();
    slot.monoValues.shift();
  }
  if (Number.isFinite(src)) {
    while (slot.monoIndices.length > 0 && slot.monoValues[slot.monoValues.length - 1] < src) {
      slot.monoIndices.pop();
      slot.monoValues.pop();
    }
    slot.monoIndices.push(headIndex);
    slot.monoValues.push(src);
  }
  if (slot.barCount < slot.length) {
    slot.closedMaxExcludingHead = Number.NEGATIVE_INFINITY;
    return Number.NaN;
  }
  slot.closedMaxExcludingHead = recomputeMaxExcludingHead(slot);
  if (slot.monoIndices.length === 0) {
    return Number.NaN;
  }
  return slot.monoValues[0];
}
function tickValue9(slot, src) {
  if (slot.barCount < slot.length)
    return Number.NaN;
  if (!Number.isFinite(src)) {
    return slot.closedMaxExcludingHead === Number.NEGATIVE_INFINITY ? Number.NaN : slot.closedMaxExcludingHead;
  }
  if (slot.closedMaxExcludingHead === Number.NEGATIVE_INFINITY) {
    return src;
  }
  return Math.max(slot.closedMaxExcludingHead, src);
}
function highest(slotId, source, length, _opts) {
  const ctx = getCtx23();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot21(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue9(slot, src));
  } else {
    slot.outBuffer.append(closeValue9(slot, src));
  }
  return slot.series;
}

// ../runtime/dist/ta/lowest.js
function getCtx24() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.lowest called outside an active script step");
  }
  return ctx;
}
function initSlot22(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    sourceWindow: new Float64RingBuffer(length),
    monoIndices: [],
    monoValues: [],
    barCount: 0,
    closedMinExcludingHead: Number.POSITIVE_INFINITY
  };
}
function recomputeMinExcludingHead(slot) {
  let minV = Number.POSITIVE_INFINITY;
  const filled = slot.sourceWindow.length;
  for (let i = 1; i < filled; i += 1) {
    const v = slot.sourceWindow.at(i);
    if (Number.isFinite(v) && v < minV)
      minV = v;
  }
  return minV;
}
function closeValue10(slot, src) {
  slot.barCount += 1;
  const headIndex = slot.barCount - 1;
  slot.sourceWindow.append(src);
  const oldestAllowed = headIndex - slot.length + 1;
  while (slot.monoIndices.length > 0 && slot.monoIndices[0] < oldestAllowed) {
    slot.monoIndices.shift();
    slot.monoValues.shift();
  }
  if (Number.isFinite(src)) {
    while (slot.monoIndices.length > 0 && slot.monoValues[slot.monoValues.length - 1] > src) {
      slot.monoIndices.pop();
      slot.monoValues.pop();
    }
    slot.monoIndices.push(headIndex);
    slot.monoValues.push(src);
  }
  if (slot.barCount < slot.length) {
    slot.closedMinExcludingHead = Number.POSITIVE_INFINITY;
    return Number.NaN;
  }
  slot.closedMinExcludingHead = recomputeMinExcludingHead(slot);
  if (slot.monoIndices.length === 0)
    return Number.NaN;
  return slot.monoValues[0];
}
function tickValue10(slot, src) {
  if (slot.barCount < slot.length)
    return Number.NaN;
  if (!Number.isFinite(src)) {
    return slot.closedMinExcludingHead === Number.POSITIVE_INFINITY ? Number.NaN : slot.closedMinExcludingHead;
  }
  if (slot.closedMinExcludingHead === Number.POSITIVE_INFINITY) {
    return src;
  }
  return Math.min(slot.closedMinExcludingHead, src);
}
function lowest(slotId, source, length, _opts) {
  const ctx = getCtx24();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot22(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue10(slot, src));
  } else {
    slot.outBuffer.append(closeValue10(slot, src));
  }
  return slot.series;
}

// ../runtime/dist/ta/chandeKrollStop.js
var DEFAULT_LENGTH2 = 10;
var DEFAULT_MULTIPLIER4 = 1;
var DEFAULT_SMOOTHING2 = 9;
function getCtx25() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.chandeKrollStop called outside an active script step");
  }
  return ctx;
}
function initSlot23(capacity, length, multiplier, smoothingLength) {
  const longBuffer = new Float64RingBuffer(capacity);
  const shortBuffer = new Float64RingBuffer(capacity);
  return {
    outputs: Object.freeze({
      long: makeSeriesView(longBuffer),
      short: makeSeriesView(shortBuffer)
    }),
    longBuffer,
    shortBuffer,
    length,
    multiplier,
    smoothingLength,
    firstHighWindow: new Float64RingBuffer(smoothingLength),
    firstLowWindow: new Float64RingBuffer(smoothingLength),
    barCount: 0
  };
}
function firstPass(hi, lo, atrValue, multiplier) {
  if (!Number.isFinite(hi) || !Number.isFinite(lo) || !Number.isFinite(atrValue)) {
    return { firstHigh: Number.NaN, firstLow: Number.NaN };
  }
  return {
    firstHigh: hi - multiplier * atrValue,
    firstLow: lo + multiplier * atrValue
  };
}
function maxOver(window, headOverride, startExclusiveOfHead, smoothingLength) {
  let best = Number.NEGATIVE_INFINITY;
  if (Number.isFinite(headOverride))
    best = headOverride;
  const startAge = startExclusiveOfHead ? 1 : 0;
  const filled = window.length;
  for (let k = startAge; k < filled && k < smoothingLength; k += 1) {
    const v = window.at(k);
    if (Number.isFinite(v) && v > best)
      best = v;
  }
  return best === Number.NEGATIVE_INFINITY ? Number.NaN : best;
}
function minOver(window, headOverride, startExclusiveOfHead, smoothingLength) {
  let best = Number.POSITIVE_INFINITY;
  if (Number.isFinite(headOverride))
    best = headOverride;
  const startAge = startExclusiveOfHead ? 1 : 0;
  const filled = window.length;
  for (let k = startAge; k < filled && k < smoothingLength; k += 1) {
    const v = window.at(k);
    if (Number.isFinite(v) && v < best)
      best = v;
  }
  return best === Number.POSITIVE_INFINITY ? Number.NaN : best;
}
function chandeKrollStop(slotId, opts) {
  const ctx = getCtx25();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    const length = opts?.length ?? DEFAULT_LENGTH2;
    const multiplier = opts?.multiplier ?? DEFAULT_MULTIPLIER4;
    const smoothingLength = opts?.smoothingLength ?? DEFAULT_SMOOTHING2;
    slot = initSlot23(ctx.stream.ohlcv.close.capacity, length, multiplier, smoothingLength);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const bar = ctx.stream.bar;
  const atrSeries = atr(`${slotId}/atr`, slot.length);
  const highSeries = highest(`${slotId}/highHigh`, bar.high, slot.length);
  const lowSeries = lowest(`${slotId}/lowLow`, bar.low, slot.length);
  const { firstHigh, firstLow } = firstPass(highSeries.current, lowSeries.current, atrSeries.current, slot.multiplier);
  if (ctx.isTick) {
    const long = maxOver(slot.firstHighWindow, firstHigh, true, slot.smoothingLength);
    const short = minOver(slot.firstLowWindow, firstLow, true, slot.smoothingLength);
    const warm = slot.barCount >= slot.smoothingLength;
    slot.longBuffer.replaceHead(warm ? long : Number.NaN);
    slot.shortBuffer.replaceHead(warm ? short : Number.NaN);
  } else {
    slot.firstHighWindow.append(firstHigh);
    slot.firstLowWindow.append(firstLow);
    slot.barCount += 1;
    const warm = slot.barCount >= slot.length + slot.smoothingLength - 1;
    if (!warm) {
      slot.longBuffer.append(Number.NaN);
      slot.shortBuffer.append(Number.NaN);
    } else {
      const long = maxOver(slot.firstHighWindow, Number.NaN, false, slot.smoothingLength);
      const short = minOver(slot.firstLowWindow, Number.NaN, false, slot.smoothingLength);
      slot.longBuffer.append(long);
      slot.shortBuffer.append(short);
    }
  }
  return slot.outputs;
}

// ../runtime/dist/ta/chandelier.js
var DEFAULT_LENGTH3 = 22;
var DEFAULT_MULTIPLIER5 = 3;
function getCtx26() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.chandelier called outside an active script step");
  }
  return ctx;
}
function initSlot24(capacity, length, multiplier) {
  const longBuffer = new Float64RingBuffer(capacity);
  const shortBuffer = new Float64RingBuffer(capacity);
  return {
    outputs: Object.freeze({
      long: makeSeriesView(longBuffer),
      short: makeSeriesView(shortBuffer)
    }),
    longBuffer,
    shortBuffer,
    length,
    multiplier
  };
}
function compute(hi, lo, atrValue, multiplier) {
  if (!Number.isFinite(hi) || !Number.isFinite(lo) || !Number.isFinite(atrValue)) {
    return { long: Number.NaN, short: Number.NaN };
  }
  return {
    long: hi - multiplier * atrValue,
    short: lo + multiplier * atrValue
  };
}
function chandelier(slotId, opts) {
  const ctx = getCtx26();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    const length = opts?.length ?? DEFAULT_LENGTH3;
    const multiplier = opts?.multiplier ?? DEFAULT_MULTIPLIER5;
    slot = initSlot24(ctx.stream.ohlcv.close.capacity, length, multiplier);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const bar = ctx.stream.bar;
  const atrSeries = atr(`${slotId}/atr`, slot.length);
  const highSeries = highest(`${slotId}/highHigh`, bar.high, slot.length);
  const lowSeries = lowest(`${slotId}/lowLow`, bar.low, slot.length);
  const result = compute(highSeries.current, lowSeries.current, atrSeries.current, slot.multiplier);
  if (ctx.isTick) {
    slot.longBuffer.replaceHead(result.long);
    slot.shortBuffer.replaceHead(result.short);
  } else {
    slot.longBuffer.append(result.long);
    slot.shortBuffer.append(result.short);
  }
  return slot.outputs;
}

// ../runtime/dist/ta/change.js
function getCtx27() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.change called outside an active script step");
  }
  return ctx;
}
function initSlot25(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    sourceWindow: new Float64RingBuffer(length + 1)
  };
}
function closeValue11(slot, src) {
  slot.sourceWindow.append(src);
  if (slot.sourceWindow.length <= slot.length)
    return Number.NaN;
  const head = slot.sourceWindow.at(0);
  const old = slot.sourceWindow.at(slot.length);
  if (!Number.isFinite(head) || !Number.isFinite(old))
    return Number.NaN;
  return head - old;
}
function tickValue11(slot, src) {
  if (slot.sourceWindow.length <= slot.length)
    return Number.NaN;
  const old = slot.sourceWindow.at(slot.length);
  if (!Number.isFinite(src) || !Number.isFinite(old))
    return Number.NaN;
  return src - old;
}
function change(slotId, source, opts) {
  const ctx = getCtx27();
  const length = opts?.length ?? 1;
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot25(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue11(slot, src));
  } else {
    slot.outBuffer.append(closeValue11(slot, src));
  }
  return slot.series;
}

// ../runtime/dist/ta/chop.js
function getCtx28() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.chop called outside an active script step");
  }
  return ctx;
}
function initSlot26(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    logN: Math.log10(length),
    trWindow: new Float64RingBuffer(length),
    sumTr: 0,
    prevClose: Number.NaN,
    prevPrevClose: Number.NaN,
    prevClosedSumTr: 0,
    prevClosedHeadTr: Number.NaN,
    prevClosedEvictedTr: Number.NaN,
    barCount: 0
  };
}
function trueRange2(high, low, prevClose) {
  if (!Number.isFinite(prevClose))
    return high - low;
  return Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose));
}
function chopValue(slot, upper, lower) {
  if (slot.barCount < slot.length)
    return Number.NaN;
  if (!Number.isFinite(upper) || !Number.isFinite(lower))
    return Number.NaN;
  const range = upper - lower;
  if (range <= 0)
    return Number.NaN;
  if (!Number.isFinite(slot.sumTr) || slot.sumTr <= 0)
    return Number.NaN;
  const raw = 100 * Math.log10(slot.sumTr / range) / slot.logN;
  if (raw < 0)
    return 0;
  if (raw > 100)
    return 100;
  return raw;
}
function closeValue12(slot, high, low, close2, upper, lower) {
  if (!Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close2)) {
    return Number.NaN;
  }
  const tr = trueRange2(high, low, slot.prevClose);
  slot.prevClosedSumTr = slot.sumTr;
  const evicted = slot.trWindow.length === slot.length ? slot.trWindow.at(slot.length - 1) : Number.NaN;
  slot.prevClosedEvictedTr = evicted;
  if (Number.isFinite(evicted))
    slot.sumTr -= evicted;
  slot.trWindow.append(tr);
  slot.sumTr += tr;
  slot.prevClosedHeadTr = tr;
  slot.prevPrevClose = slot.prevClose;
  slot.prevClose = close2;
  slot.barCount += 1;
  return chopValue(slot, upper, lower);
}
function tickValue12(slot, high, low, close2, upper, lower) {
  if (!Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close2)) {
    return Number.NaN;
  }
  if (slot.barCount === 0)
    return Number.NaN;
  const tr = trueRange2(high, low, slot.prevPrevClose);
  let synthSum = slot.prevClosedSumTr;
  if (Number.isFinite(slot.prevClosedEvictedTr))
    synthSum -= slot.prevClosedEvictedTr;
  synthSum += tr;
  const savedSum = slot.sumTr;
  slot.sumTr = synthSum;
  const value = chopValue(slot, upper, lower);
  slot.sumTr = savedSum;
  return value;
}
function chop(slotId, length, _opts) {
  const ctx = getCtx28();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot26(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const bar = ctx.stream.bar;
  const upperSeries = highest(`${slotId}/highest`, bar.high, length);
  const lowerSeries = lowest(`${slotId}/lowest`, bar.low, length);
  const upper = upperSeries.current;
  const lower = lowerSeries.current;
  const high = +bar.high;
  const low = +bar.low;
  const close2 = +bar.close;
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue12(slot, high, low, close2, upper, lower));
  } else {
    slot.outBuffer.append(closeValue12(slot, high, low, close2, upper, lower));
  }
  return slot.series;
}

// ../runtime/dist/ta/cmf.js
function getCtx29() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.cmf called outside an active script step");
  }
  return ctx;
}
function initSlot27(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    mfvWindow: new Float64RingBuffer(length),
    volWindow: new Float64RingBuffer(length),
    sumMfv: 0,
    sumVol: 0
  };
}
function mfvAt2(close2, high, low, volume) {
  if (!Number.isFinite(close2) || !Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(volume)) {
    return 0;
  }
  const range = high - low;
  if (range === 0)
    return 0;
  const clv = (close2 - low - (high - close2)) / range;
  return clv * volume;
}
function safeVol(volume) {
  return Number.isFinite(volume) ? volume : 0;
}
function emit4(sumMfv, sumVol, ready) {
  if (!ready || sumVol === 0)
    return Number.NaN;
  return sumMfv / sumVol;
}
function cmf(slotId, length, _opts) {
  const ctx = getCtx29();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot27(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const bar = ctx.stream.bar;
  const close2 = +bar.close;
  const high = +bar.high;
  const low = +bar.low;
  const volume = +bar.volume;
  const mfv = mfvAt2(close2, high, low, volume);
  const vol2 = safeVol(volume);
  if (ctx.isTick) {
    if (slot.mfvWindow.length < slot.length) {
      slot.outBuffer.replaceHead(Number.NaN);
      return slot.series;
    }
    const headMfv = slot.mfvWindow.at(0);
    const headVol = slot.volWindow.at(0);
    const hypMfv = slot.sumMfv - headMfv + mfv;
    const hypVol = slot.sumVol - headVol + vol2;
    slot.outBuffer.replaceHead(emit4(hypMfv, hypVol, true));
    return slot.series;
  }
  if (slot.mfvWindow.length === slot.length) {
    slot.sumMfv -= slot.mfvWindow.at(slot.length - 1);
    slot.sumVol -= slot.volWindow.at(slot.length - 1);
  }
  slot.mfvWindow.append(mfv);
  slot.volWindow.append(vol2);
  slot.sumMfv += mfv;
  slot.sumVol += vol2;
  slot.outBuffer.append(emit4(slot.sumMfv, slot.sumVol, slot.mfvWindow.length === slot.length));
  return slot.series;
}

// ../runtime/dist/ta/cmo.js
function getCtx30() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.cmo called outside an active script step");
  }
  return ctx;
}
function initSlot28(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    gainWindow: new Float64RingBuffer(length),
    lossWindow: new Float64RingBuffer(length),
    sumGain: 0,
    sumLoss: 0,
    prevSrc: Number.NaN,
    prevClosedSrc: Number.NaN,
    cmo: Number.NaN,
    closedHeadGain: 0,
    closedHeadLoss: 0
  };
}
function cmoFromSums(sumGain, sumLoss) {
  const denom = sumGain + sumLoss;
  if (denom === 0)
    return Number.NaN;
  const raw = 100 * (sumGain - sumLoss) / denom;
  return Math.min(100, Math.max(-100, raw));
}
function closeValue13(slot, src) {
  if (!Number.isFinite(src)) {
    slot.closedHeadGain = 0;
    slot.closedHeadLoss = 0;
    return slot.cmo;
  }
  if (!Number.isFinite(slot.prevSrc)) {
    slot.prevSrc = src;
    slot.prevClosedSrc = src;
    slot.closedHeadGain = 0;
    slot.closedHeadLoss = 0;
    return Number.NaN;
  }
  const diff2 = src - slot.prevSrc;
  const gain = diff2 > 0 ? diff2 : 0;
  const loss = diff2 < 0 ? -diff2 : 0;
  slot.prevClosedSrc = slot.prevSrc;
  slot.prevSrc = src;
  slot.closedHeadGain = gain;
  slot.closedHeadLoss = loss;
  if (slot.gainWindow.length === slot.length) {
    const oldestGain = slot.gainWindow.at(slot.length - 1);
    const oldestLoss = slot.lossWindow.at(slot.length - 1);
    slot.sumGain -= oldestGain;
    slot.sumLoss -= oldestLoss;
  }
  slot.gainWindow.append(gain);
  slot.lossWindow.append(loss);
  slot.sumGain += gain;
  slot.sumLoss += loss;
  if (slot.gainWindow.length < slot.length) {
    slot.cmo = Number.NaN;
    return Number.NaN;
  }
  slot.cmo = cmoFromSums(slot.sumGain, slot.sumLoss);
  return slot.cmo;
}
function tickValue13(slot, src) {
  if (!Number.isFinite(src) || !Number.isFinite(slot.prevClosedSrc)) {
    return slot.cmo;
  }
  if (slot.gainWindow.length < slot.length)
    return Number.NaN;
  const diff2 = src - slot.prevClosedSrc;
  const gain = diff2 > 0 ? diff2 : 0;
  const loss = diff2 < 0 ? -diff2 : 0;
  const provGain = slot.sumGain - slot.closedHeadGain + gain;
  const provLoss = slot.sumLoss - slot.closedHeadLoss + loss;
  return cmoFromSums(provGain, provLoss);
}
function cmo(slotId, source, length, _opts) {
  const ctx = getCtx30();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot28(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue13(slot, src));
  } else {
    slot.outBuffer.append(closeValue13(slot, src));
  }
  return slot.series;
}

// ../runtime/dist/ta/rsi.js
function getCtx31() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.rsi called outside an active script step");
  }
  return ctx;
}
function initSlot29(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    kind: "ta.rsi",
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    seedGainSum: 0,
    seedLossSum: 0,
    diffCount: 0,
    avgGain: Number.NaN,
    avgLoss: Number.NaN,
    prevSrc: Number.NaN,
    prevClosedSrc: Number.NaN,
    shiftedViews: /* @__PURE__ */ new Map()
  };
}
function viewForOffset8(slot, offset) {
  if (offset === 0)
    return slot.series;
  let view = slot.shiftedViews.get(offset);
  if (view === void 0) {
    view = makeShiftedSeriesView(slot.outBuffer, offset);
    slot.shiftedViews.set(offset, view);
  }
  return view;
}
function rsiFromAvgs(avgGain, avgLoss) {
  if (avgLoss === 0)
    return 100;
  return 100 - 100 / (1 + avgGain / avgLoss);
}
function closeValue14(slot, src) {
  if (!Number.isFinite(src)) {
    if (Number.isFinite(slot.avgGain) && Number.isFinite(slot.avgLoss)) {
      return rsiFromAvgs(slot.avgGain, slot.avgLoss);
    }
    return Number.NaN;
  }
  if (!Number.isFinite(slot.prevSrc)) {
    slot.prevSrc = src;
    slot.prevClosedSrc = src;
    return Number.NaN;
  }
  const diff2 = src - slot.prevSrc;
  const gain = diff2 > 0 ? diff2 : 0;
  const loss = diff2 < 0 ? -diff2 : 0;
  slot.prevClosedSrc = slot.prevSrc;
  slot.prevSrc = src;
  slot.diffCount += 1;
  if (slot.diffCount < slot.length) {
    slot.seedGainSum += gain;
    slot.seedLossSum += loss;
    return Number.NaN;
  }
  if (slot.diffCount === slot.length) {
    slot.seedGainSum += gain;
    slot.seedLossSum += loss;
    slot.avgGain = slot.seedGainSum / slot.length;
    slot.avgLoss = slot.seedLossSum / slot.length;
    return rsiFromAvgs(slot.avgGain, slot.avgLoss);
  }
  slot.avgGain = wilderStep(slot.avgGain, gain, slot.length);
  slot.avgLoss = wilderStep(slot.avgLoss, loss, slot.length);
  return rsiFromAvgs(slot.avgGain, slot.avgLoss);
}
function tickValue14(slot, src) {
  if (!Number.isFinite(src) || !Number.isFinite(slot.prevClosedSrc)) {
    if (Number.isFinite(slot.avgGain) && Number.isFinite(slot.avgLoss)) {
      return rsiFromAvgs(slot.avgGain, slot.avgLoss);
    }
    return Number.NaN;
  }
  if (slot.diffCount < slot.length) {
    const diff3 = src - slot.prevClosedSrc;
    const gain2 = diff3 > 0 ? diff3 : 0;
    const loss2 = diff3 < 0 ? -diff3 : 0;
    const provisionalCount = slot.diffCount + 1;
    if (provisionalCount < slot.length)
      return Number.NaN;
    const provGain2 = (slot.seedGainSum + gain2) / slot.length;
    const provLoss2 = (slot.seedLossSum + loss2) / slot.length;
    return rsiFromAvgs(provGain2, provLoss2);
  }
  const diffClosed = slot.prevSrc - slot.prevClosedSrc;
  const closedGain = diffClosed > 0 ? diffClosed : 0;
  const closedLoss = diffClosed < 0 ? -diffClosed : 0;
  const priorAvgGain = (slot.avgGain * slot.length - closedGain) / (slot.length - 1);
  const priorAvgLoss = (slot.avgLoss * slot.length - closedLoss) / (slot.length - 1);
  const diff2 = src - slot.prevClosedSrc;
  const gain = diff2 > 0 ? diff2 : 0;
  const loss = diff2 < 0 ? -diff2 : 0;
  const provGain = wilderStep(priorAvgGain, gain, slot.length);
  const provLoss = wilderStep(priorAvgLoss, loss, slot.length);
  return rsiFromAvgs(provGain, provLoss);
}
function rsi(slotId, source, length, opts) {
  const ctx = getCtx31();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot29(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue14(slot, src));
  } else {
    slot.outBuffer.append(closeValue14(slot, src));
  }
  return viewForOffset8(slot, opts?.offset ?? 0);
}

// ../runtime/dist/ta/connorsRsi.js
var DEFAULT_RSI_LENGTH = 3;
var DEFAULT_STREAK_LENGTH = 2;
var DEFAULT_ROC_LENGTH = 100;
function getCtx32() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.connorsRsi called outside an active script step");
  }
  return ctx;
}
function initSlot30(rsiLength, streakLength, rocLength, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    rsiLength,
    streakLength,
    rocLength,
    streakSign: 0,
    streakRun: 0,
    prevClosedStreakSign: 0,
    prevClosedStreakRun: 0,
    prevClosedSrc: Number.NaN,
    // rocWindow capacity = rocLength + 1: room for the current
    // bar's ROC at `at(0)` plus the trailing `rocLength` values
    // we percent-rank against.
    rocWindow: new Float64RingBuffer(rocLength + 1),
    barCount: 0,
    shiftedViews: /* @__PURE__ */ new Map()
  };
}
function viewForOffset9(slot, offset) {
  if (offset === 0)
    return slot.series;
  let view = slot.shiftedViews.get(offset);
  if (view === void 0) {
    view = makeShiftedSeriesView(slot.outBuffer, offset);
    slot.shiftedViews.set(offset, view);
  }
  return view;
}
function stepStreak(prevSign, prevRun, diff2) {
  if (!Number.isFinite(diff2) || diff2 === 0) {
    return { sign: 0, run: 0 };
  }
  if (diff2 > 0) {
    return { sign: 1, run: prevSign === 1 ? prevRun + 1 : 1 };
  }
  return { sign: -1, run: prevSign === -1 ? prevRun + 1 : 1 };
}
function streakScalar(sign2, run) {
  if (sign2 === 0)
    return 0;
  return sign2 * run;
}
function pctChange(curr, prev) {
  if (!Number.isFinite(curr) || !Number.isFinite(prev) || prev === 0)
    return Number.NaN;
  return 100 * (curr - prev) / prev;
}
function percentRankHead(slot) {
  const target = slot.rocWindow.at(0);
  if (!Number.isFinite(target))
    return Number.NaN;
  const windowSize = slot.rocWindow.length - 1;
  if (windowSize <= 0)
    return 50;
  const upper = Math.min(windowSize, slot.rocLength);
  let countBelow = 0;
  let validCount = 0;
  for (let j = 1; j <= upper; j += 1) {
    const v = slot.rocWindow.at(j);
    if (!Number.isFinite(v))
      continue;
    validCount += 1;
    if (v < target)
      countBelow += 1;
  }
  return validCount === 0 ? 50 : 100 * countBelow / validCount;
}
function blendCrsi(rsiHead, streakRsiHead, pctRank) {
  let sum2 = 0;
  let count = 0;
  if (Number.isFinite(rsiHead)) {
    sum2 += rsiHead;
    count += 1;
  }
  if (Number.isFinite(streakRsiHead)) {
    sum2 += streakRsiHead;
    count += 1;
  }
  if (Number.isFinite(pctRank)) {
    sum2 += pctRank;
    count += 1;
  }
  return count === 0 ? Number.NaN : sum2 / count;
}
function connorsRsi(slotId, source, opts) {
  const ctx = getCtx32();
  const rsiLength = opts?.rsiLength ?? DEFAULT_RSI_LENGTH;
  const streakLength = opts?.streakLength ?? DEFAULT_STREAK_LENGTH;
  const rocLength = opts?.rocLength ?? DEFAULT_ROC_LENGTH;
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot30(rsiLength, streakLength, rocLength, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  if (ctx.isTick) {
    const diff2 = pctChange(src, slot.prevClosedSrc);
    const { sign: sign2, run } = stepStreak(
      slot.prevClosedStreakSign,
      slot.prevClosedStreakRun,
      /* c8 ignore next */
      Number.isFinite(slot.prevClosedSrc) ? src - slot.prevClosedSrc : Number.NaN
    );
    const roc2 = diff2;
    slot.rocWindow.replaceHead(roc2);
    const rsiHead = rsi(`${slotId}/rsi`, src, rsiLength).current;
    const streakRsiHead = rsi(`${slotId}/streakRsi`, streakScalar(sign2, run), streakLength).current;
    const pr = percentRankHead(slot);
    slot.outBuffer.replaceHead(blendCrsi(rsiHead, streakRsiHead, pr));
  } else {
    const diff2 = Number.isFinite(slot.prevClosedSrc) ? src - slot.prevClosedSrc : Number.NaN;
    const { sign: sign2, run } = stepStreak(slot.streakSign, slot.streakRun, diff2);
    const roc2 = pctChange(src, slot.prevClosedSrc);
    slot.rocWindow.append(roc2);
    const rsiHead = rsi(`${slotId}/rsi`, src, rsiLength).current;
    const streakRsiHead = rsi(`${slotId}/streakRsi`, streakScalar(sign2, run), streakLength).current;
    const pr = percentRankHead(slot);
    slot.outBuffer.append(blendCrsi(rsiHead, streakRsiHead, pr));
    slot.prevClosedStreakSign = slot.streakSign;
    slot.prevClosedStreakRun = slot.streakRun;
    slot.streakSign = sign2;
    slot.streakRun = run;
    slot.prevClosedSrc = src;
    slot.barCount += 1;
  }
  return viewForOffset9(slot, opts?.offset ?? 0);
}

// ../runtime/dist/ta/coppock.js
var DEFAULT_ROC1_LENGTH = 11;
var DEFAULT_ROC2_LENGTH = 14;
var DEFAULT_WMA_LENGTH = 10;
function getCtx33() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.coppock called outside an active script step");
  }
  return ctx;
}
function initSlot31(roc1Length, roc2Length, wmaLength, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  const lookbackCapacity = Math.max(roc1Length, roc2Length) + 1;
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    roc1Length,
    roc2Length,
    wmaLength,
    sourceWindow: new Float64RingBuffer(lookbackCapacity),
    sumWindow: new Float64RingBuffer(wmaLength),
    barCount: 0
  };
}
function pctRoc(current, lookback) {
  if (!Number.isFinite(lookback) || lookback === 0 || !Number.isFinite(current)) {
    return Number.NaN;
  }
  return 100 * (current - lookback) / lookback;
}
function wmaOverSumWindow(slot) {
  if (slot.sumWindow.length < slot.wmaLength)
    return Number.NaN;
  const denom = slot.wmaLength * (slot.wmaLength + 1) / 2;
  let acc = 0;
  for (let i = 0; i < slot.wmaLength; i += 1) {
    const v = slot.sumWindow.at(i);
    if (!Number.isFinite(v))
      return Number.NaN;
    acc += v * (slot.wmaLength - i);
  }
  return acc / denom;
}
function computeRocSum(slot, src) {
  if (slot.sourceWindow.length <= slot.roc1Length)
    return Number.NaN;
  if (slot.sourceWindow.length <= slot.roc2Length)
    return Number.NaN;
  const lookback1 = slot.sourceWindow.at(slot.roc1Length);
  const lookback2 = slot.sourceWindow.at(slot.roc2Length);
  const roc1 = pctRoc(src, lookback1);
  const roc2 = pctRoc(src, lookback2);
  if (!Number.isFinite(roc1) || !Number.isFinite(roc2))
    return Number.NaN;
  return roc1 + roc2;
}
function closeValue15(slot, src) {
  slot.sourceWindow.append(src);
  slot.barCount += 1;
  const sum2 = computeRocSum(slot, src);
  slot.sumWindow.append(sum2);
  return wmaOverSumWindow(slot);
}
function tickValue15(slot, src) {
  if (slot.sourceWindow.length === 0)
    return Number.NaN;
  slot.sourceWindow.replaceHead(src);
  const sum2 = computeRocSum(slot, src);
  slot.sumWindow.replaceHead(sum2);
  return wmaOverSumWindow(slot);
}
function coppock(slotId, source, opts) {
  const ctx = getCtx33();
  const roc1Length = opts?.roc1Length ?? DEFAULT_ROC1_LENGTH;
  const roc2Length = opts?.roc2Length ?? DEFAULT_ROC2_LENGTH;
  const wmaLength = opts?.wmaLength ?? DEFAULT_WMA_LENGTH;
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot31(roc1Length, roc2Length, wmaLength, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue15(slot, src));
  } else {
    slot.outBuffer.append(closeValue15(slot, src));
  }
  return slot.series;
}

// ../runtime/dist/ta/crossover.js
function getCtx34() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.crossover called outside an active script step");
  }
  return ctx;
}
function initSlot32(capacity) {
  const outBuffer = new RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    prevA: Number.NaN,
    prevB: Number.NaN,
    currA: Number.NaN,
    currB: Number.NaN,
    initialised: false,
    shiftedViews: /* @__PURE__ */ new Map()
  };
}
function viewForOffset10(slot, offset) {
  if (offset === 0)
    return slot.series;
  let view = slot.shiftedViews.get(offset);
  if (view === void 0) {
    view = makeShiftedSeriesView(slot.outBuffer, offset);
    slot.shiftedViews.set(offset, view);
  }
  return view;
}
function detect(prevA, prevB, currA, currB) {
  if (!Number.isFinite(prevA) || !Number.isFinite(prevB) || !Number.isFinite(currA) || !Number.isFinite(currB)) {
    return false;
  }
  return currA > currB && prevA <= prevB;
}
function crossover(slotId, a, b, opts) {
  const ctx = getCtx34();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot32(ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const aValue = readSourceValue(a);
  const bValue = readSourceValue(b);
  const offset = opts?.offset ?? 0;
  if (ctx.isTick) {
    const out = detect(slot.prevA, slot.prevB, aValue, bValue);
    slot.outBuffer.replaceHead(out);
    return viewForOffset10(slot, offset);
  }
  if (!slot.initialised) {
    slot.initialised = true;
    slot.prevA = aValue;
    slot.prevB = bValue;
    slot.currA = aValue;
    slot.currB = bValue;
    slot.outBuffer.append(false);
    return viewForOffset10(slot, offset);
  }
  slot.prevA = slot.currA;
  slot.prevB = slot.currB;
  slot.currA = aValue;
  slot.currB = bValue;
  slot.outBuffer.append(detect(slot.prevA, slot.prevB, slot.currA, slot.currB));
  return viewForOffset10(slot, offset);
}

// ../runtime/dist/ta/crossunder.js
function getCtx35() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.crossunder called outside an active script step");
  }
  return ctx;
}
function initSlot33(capacity) {
  const outBuffer = new RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    prevA: Number.NaN,
    prevB: Number.NaN,
    currA: Number.NaN,
    currB: Number.NaN,
    initialised: false,
    shiftedViews: /* @__PURE__ */ new Map()
  };
}
function viewForOffset11(slot, offset) {
  if (offset === 0)
    return slot.series;
  let view = slot.shiftedViews.get(offset);
  if (view === void 0) {
    view = makeShiftedSeriesView(slot.outBuffer, offset);
    slot.shiftedViews.set(offset, view);
  }
  return view;
}
function detect2(prevA, prevB, currA, currB) {
  if (!Number.isFinite(prevA) || !Number.isFinite(prevB) || !Number.isFinite(currA) || !Number.isFinite(currB)) {
    return false;
  }
  return currA < currB && prevA >= prevB;
}
function crossunder(slotId, a, b, opts) {
  const ctx = getCtx35();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot33(ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const aValue = readSourceValue(a);
  const bValue = readSourceValue(b);
  const offset = opts?.offset ?? 0;
  if (ctx.isTick) {
    const out = detect2(slot.prevA, slot.prevB, aValue, bValue);
    slot.outBuffer.replaceHead(out);
    return viewForOffset11(slot, offset);
  }
  if (!slot.initialised) {
    slot.initialised = true;
    slot.prevA = aValue;
    slot.prevB = bValue;
    slot.currA = aValue;
    slot.currB = bValue;
    slot.outBuffer.append(false);
    return viewForOffset11(slot, offset);
  }
  slot.prevA = slot.currA;
  slot.prevB = slot.currB;
  slot.currA = aValue;
  slot.currB = bValue;
  slot.outBuffer.append(detect2(slot.prevA, slot.prevB, slot.currA, slot.currB));
  return viewForOffset11(slot, offset);
}

// ../runtime/dist/ta/cross.js
function getCtx36() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.cross called outside an active script step");
  }
  return ctx;
}
function initSlot34(capacity) {
  const outBuffer = new RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer)
  };
}
function cross(slotId, a, b) {
  const ctx = getCtx36();
  const over = crossover(`${slotId}/over`, a, b);
  const under = crossunder(`${slotId}/under`, a, b);
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot34(ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const out = over.current || under.current;
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(out);
  } else {
    slot.outBuffer.append(out);
  }
  return slot.series;
}

// ../runtime/dist/ta/cum.js
function getCtx37() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.cum called outside an active script step");
  }
  return ctx;
}
function initSlot35(capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    cum: 0,
    prevClosedCum: 0
  };
}
function cum(slotId, source) {
  const ctx = getCtx37();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot35(ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  const contribution2 = Number.isFinite(src) ? src : 0;
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(slot.prevClosedCum + contribution2);
    return slot.series;
  }
  slot.prevClosedCum = slot.cum;
  slot.cum += contribution2;
  slot.outBuffer.append(slot.cum);
  return slot.series;
}

// ../runtime/dist/ta/dema.js
function getCtx38() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.dema called outside an active script step");
  }
  return ctx;
}
function initSlot36(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length
  };
}
function dema(slotId, source, length, _opts) {
  const ctx = getCtx38();
  const src = readSourceValue(source);
  const ema1Series = ema(`${slotId}/ema1`, src, length);
  const e1 = ema1Series.current;
  const ema2Series = ema(`${slotId}/ema2`, e1, length);
  const e2 = ema2Series.current;
  const value = Number.isFinite(e1) && Number.isFinite(e2) ? 2 * e1 - e2 : Number.NaN;
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot36(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  if (ctx.isTick)
    slot.outBuffer.replaceHead(value);
  else
    slot.outBuffer.append(value);
  return slot.series;
}

// ../runtime/dist/ta/dmi.js
function getCtx39() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.dmi called outside an active script step");
  }
  return ctx;
}
function initSlot37(length, capacity) {
  const plusDiBuffer = new Float64RingBuffer(capacity);
  const minusDiBuffer = new Float64RingBuffer(capacity);
  return {
    result: Object.freeze({
      plusDi: makeSeriesView(plusDiBuffer),
      minusDi: makeSeriesView(minusDiBuffer)
    }),
    plusDiBuffer,
    minusDiBuffer,
    dirState: initDirectionalState(length),
    shiftedResults: /* @__PURE__ */ new Map()
  };
}
function resultForOffset3(slot, offset) {
  if (offset === 0)
    return slot.result;
  let cached = slot.shiftedResults.get(offset);
  if (cached === void 0) {
    cached = Object.freeze({
      plusDi: makeShiftedSeriesView(slot.plusDiBuffer, offset),
      minusDi: makeShiftedSeriesView(slot.minusDiBuffer, offset)
    });
    slot.shiftedResults.set(offset, cached);
  }
  return cached;
}
function dmi(slotId, length, opts) {
  const ctx = getCtx39();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot37(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const bar = ctx.stream.bar;
  const high = +bar.high;
  const low = +bar.low;
  const close2 = +bar.close;
  if (ctx.isTick) {
    const { plusDi, minusDi } = tickDirectional(slot.dirState, high, low, close2);
    slot.plusDiBuffer.replaceHead(plusDi);
    slot.minusDiBuffer.replaceHead(minusDi);
  } else {
    const { plusDi, minusDi } = advanceDirectionalClose(slot.dirState, high, low, close2);
    slot.plusDiBuffer.append(plusDi);
    slot.minusDiBuffer.append(minusDi);
  }
  return resultForOffset3(slot, opts?.offset ?? 0);
}

// ../runtime/dist/ta/donchian.js
function getCtx40() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.donchian called outside an active script step");
  }
  return ctx;
}
function initSlot38(length, capacity) {
  return {
    middleBuffer: new Float64RingBuffer(capacity),
    length,
    outputs: null
  };
}
function middleValue(upper, lower) {
  if (!Number.isFinite(upper) || !Number.isFinite(lower))
    return Number.NaN;
  return (upper + lower) / 2;
}
function donchian(slotId, length, _opts) {
  const ctx = getCtx40();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot38(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const upperSeries = highest(`${slotId}/highest`, ctx.stream.bar.high, length);
  const lowerSeries = lowest(`${slotId}/lowest`, ctx.stream.bar.low, length);
  if (slot.outputs === null) {
    slot.outputs = Object.freeze({
      upper: upperSeries,
      middle: makeSeriesView(slot.middleBuffer),
      lower: lowerSeries
    });
  }
  const value = middleValue(upperSeries.current, lowerSeries.current);
  if (ctx.isTick) {
    slot.middleBuffer.replaceHead(value);
  } else {
    slot.middleBuffer.append(value);
  }
  return slot.outputs;
}

// ../runtime/dist/ta/dpo.js
function getCtx41() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.dpo called outside an active script step");
  }
  return ctx;
}
function initSlot39(length, capacity) {
  const displacement = Math.floor(length / 2) + 1;
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    displacement,
    sourceWindow: new Float64RingBuffer(displacement + 1),
    barCount: 0,
    shiftedViews: /* @__PURE__ */ new Map()
  };
}
function viewForOffset12(slot, offset) {
  if (offset === 0)
    return slot.series;
  let view = slot.shiftedViews.get(offset);
  if (view === void 0) {
    view = makeShiftedSeriesView(slot.outBuffer, offset);
    slot.shiftedViews.set(offset, view);
  }
  return view;
}
function computeDpo(slot, smaCurrent) {
  if (slot.sourceWindow.length <= slot.displacement)
    return Number.NaN;
  if (!Number.isFinite(smaCurrent))
    return Number.NaN;
  const shifted = slot.sourceWindow.at(slot.displacement);
  if (!Number.isFinite(shifted))
    return Number.NaN;
  return shifted - smaCurrent;
}
function dpo(slotId, source, length, opts) {
  const ctx = getCtx41();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot39(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  if (ctx.isTick) {
    slot.sourceWindow.replaceHead(src);
    const smaSeries = sma(`${slotId}/sma`, src, length);
    slot.outBuffer.replaceHead(computeDpo(slot, smaSeries.current));
  } else {
    slot.sourceWindow.append(src);
    slot.barCount += 1;
    const smaSeries = sma(`${slotId}/sma`, src, length);
    slot.outBuffer.append(computeDpo(slot, smaSeries.current));
  }
  return viewForOffset12(slot, opts?.offset ?? 0);
}

// ../runtime/dist/ta/smma.js
function getCtx42() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.smma called outside an active script step");
  }
  return ctx;
}
function initSlot40(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    alpha: 1 / length,
    length,
    seedSum: 0,
    seedCount: 0,
    prevSmma: Number.NaN,
    prevClosedSmma: Number.NaN
  };
}
function compute2(slot, src, isTick) {
  if (!Number.isFinite(src)) {
    return isTick ? slot.prevSmma : slot.prevClosedSmma;
  }
  if (slot.seedCount < slot.length) {
    if (isTick) {
      const nextSum = slot.seedSum + src;
      const nextCount = slot.seedCount + 1;
      if (nextCount < slot.length)
        return Number.NaN;
      return nextSum / slot.length;
    }
    slot.seedSum += src;
    slot.seedCount += 1;
    if (slot.seedCount < slot.length) {
      slot.prevClosedSmma = Number.NaN;
      return Number.NaN;
    }
    const seedValue = slot.seedSum / slot.length;
    slot.prevClosedSmma = seedValue;
    slot.prevSmma = seedValue;
    return seedValue;
  }
  const prev = slot.prevClosedSmma;
  const next = src * slot.alpha + prev * (1 - slot.alpha);
  if (!isTick) {
    slot.prevClosedSmma = next;
    slot.prevSmma = next;
  }
  return next;
}
function smma(slotId, source, length, _opts) {
  const ctx = getCtx42();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot40(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const value = compute2(slot, readSourceValue(source), ctx.isTick);
  if (ctx.isTick)
    slot.outBuffer.replaceHead(value);
  else
    slot.outBuffer.append(value);
  return slot.series;
}

// ../runtime/dist/ta/wma.js
function getCtx43() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.wma called outside an active script step");
  }
  return ctx;
}
function initSlot41(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    denom: length * (length + 1) / 2,
    window: new Float64RingBuffer(length)
  };
}
function weightedFromWindow2(slot) {
  let sum2 = 0;
  for (let j = 0; j < slot.length; j += 1) {
    const v = slot.window.at(j);
    if (!Number.isFinite(v))
      return Number.NaN;
    sum2 += v * (slot.length - j);
  }
  return sum2 / slot.denom;
}
function closeValue16(slot, src) {
  slot.window.append(src);
  if (slot.window.length < slot.length)
    return Number.NaN;
  return weightedFromWindow2(slot);
}
function tickValue16(slot, src) {
  if (slot.window.length < slot.length)
    return Number.NaN;
  if (!Number.isFinite(src))
    return Number.NaN;
  let sum2 = src * slot.length;
  for (let j = 1; j < slot.length; j += 1) {
    const v = slot.window.at(j);
    if (!Number.isFinite(v))
      return Number.NaN;
    sum2 += v * (slot.length - j);
  }
  return sum2 / slot.denom;
}
function wma(slotId, source, length, _opts) {
  const ctx = getCtx43();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot41(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue16(slot, src));
  } else {
    slot.outBuffer.append(closeValue16(slot, src));
  }
  return slot.series;
}

// ../runtime/dist/ta/envelope.js
var DEFAULT_LENGTH4 = 20;
var DEFAULT_PERCENT = 10;
var DEFAULT_MA_TYPE = "sma";
function getCtx44() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.envelope called outside an active script step");
  }
  return ctx;
}
function initSlot42(length, percent, maType, capacity) {
  return {
    upperBuffer: new Float64RingBuffer(capacity),
    lowerBuffer: new Float64RingBuffer(capacity),
    length,
    percent,
    maType,
    outputs: null
  };
}
function dispatchMa(maType, subSlotId, source, length) {
  switch (maType) {
    case "sma":
      return sma(subSlotId, source, length);
    case "ema":
      return ema(subSlotId, source, length);
    case "wma":
      return wma(subSlotId, source, length);
    case "smma":
      return smma(subSlotId, source, length);
  }
}
function envelope(slotId, source, opts) {
  const ctx = getCtx44();
  const length = opts?.length ?? DEFAULT_LENGTH4;
  const percent = opts?.percent ?? DEFAULT_PERCENT;
  const maType = opts?.maType ?? DEFAULT_MA_TYPE;
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot42(length, percent, maType, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  const middleSeries = dispatchMa(slot.maType, `${slotId}/${slot.maType}`, src, slot.length);
  if (slot.outputs === null) {
    slot.outputs = Object.freeze({
      upper: makeSeriesView(slot.upperBuffer),
      middle: middleSeries,
      lower: makeSeriesView(slot.lowerBuffer)
    });
  }
  const mid = middleSeries.current;
  const factor = slot.percent / 100;
  let upperValue;
  let lowerValue;
  if (Number.isFinite(mid)) {
    upperValue = mid * (1 + factor);
    lowerValue = mid * (1 - factor);
  } else {
    upperValue = Number.NaN;
    lowerValue = Number.NaN;
  }
  if (ctx.isTick) {
    slot.upperBuffer.replaceHead(upperValue);
    slot.lowerBuffer.replaceHead(lowerValue);
  } else {
    slot.upperBuffer.append(upperValue);
    slot.lowerBuffer.append(lowerValue);
  }
  return slot.outputs;
}

// ../runtime/dist/ta/eom.js
var DIVISOR = 1e4;
function getCtx45() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.eom called outside an active script step");
  }
  return ctx;
}
function initSlot43(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    shiftedViews: /* @__PURE__ */ new Map(),
    length,
    rawEomWindow: new Float64RingBuffer(length),
    sumRawEom: 0,
    nanCount: 0,
    prevMid: Number.NaN,
    prevPrevMid: Number.NaN
  };
}
function viewForOffset13(slot, offset) {
  if (offset === 0)
    return slot.series;
  let view = slot.shiftedViews.get(offset);
  if (view === void 0) {
    view = makeShiftedSeriesView(slot.outBuffer, offset);
    slot.shiftedViews.set(offset, view);
  }
  return view;
}
function safeVol2(volume) {
  return Number.isFinite(volume) ? volume : 0;
}
function rawEomAt(high, low, volume, prevMid) {
  if (!Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(prevMid)) {
    return Number.NaN;
  }
  const range = high - low;
  if (range === 0)
    return Number.NaN;
  const boxRatio = safeVol2(volume) / DIVISOR / range;
  if (boxRatio === 0)
    return Number.NaN;
  const midpointMove = (high + low) / 2 - prevMid;
  return midpointMove / boxRatio;
}
function emit5(slot, ready) {
  if (!ready || slot.nanCount > 0)
    return Number.NaN;
  return slot.sumRawEom / slot.length;
}
function eom(slotId, length, opts) {
  const ctx = getCtx45();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot43(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const offset = opts?.offset ?? 0;
  const bar = ctx.stream.bar;
  const high = +bar.high;
  const low = +bar.low;
  const volume = +bar.volume;
  if (ctx.isTick) {
    if (slot.rawEomWindow.length < slot.length) {
      slot.outBuffer.replaceHead(Number.NaN);
      return viewForOffset13(slot, offset);
    }
    const tickRaw = rawEomAt(high, low, volume, slot.prevPrevMid);
    const headRaw = slot.rawEomWindow.at(0);
    const headWasNaN = !Number.isFinite(headRaw);
    const tickIsNaN = !Number.isFinite(tickRaw);
    const hypNan = slot.nanCount - (headWasNaN ? 1 : 0) + (tickIsNaN ? 1 : 0);
    if (hypNan > 0) {
      slot.outBuffer.replaceHead(Number.NaN);
      return viewForOffset13(slot, offset);
    }
    const hypSum = slot.sumRawEom - (headWasNaN ? 0 : headRaw) + tickRaw;
    slot.outBuffer.replaceHead(hypSum / slot.length);
    return viewForOffset13(slot, offset);
  }
  slot.prevPrevMid = slot.prevMid;
  const raw = rawEomAt(high, low, volume, slot.prevMid);
  const midpoint2 = Number.isFinite(high) && Number.isFinite(low) ? (high + low) / 2 : slot.prevMid;
  if (slot.rawEomWindow.length === slot.length) {
    const oldest = slot.rawEomWindow.at(slot.length - 1);
    if (Number.isFinite(oldest))
      slot.sumRawEom -= oldest;
    else
      slot.nanCount -= 1;
  }
  slot.rawEomWindow.append(raw);
  if (Number.isFinite(raw))
    slot.sumRawEom += raw;
  else
    slot.nanCount += 1;
  slot.prevMid = midpoint2;
  const ready = slot.rawEomWindow.length === slot.length;
  slot.outBuffer.append(emit5(slot, ready));
  return viewForOffset13(slot, offset);
}

// ../runtime/dist/ta/lib/monotonic.js
function monotonic(window, length, dir) {
  if (length < 1 || window.length < length + 1)
    return false;
  const start = window.length - length - 1;
  for (let i = start; i < window.length - 1; i += 1) {
    const a = window[i];
    const b = window[i + 1];
    if (!Number.isFinite(a) || !Number.isFinite(b))
      return false;
    const delta = b - a;
    if (dir === 1 ? delta <= 0 : delta >= 0)
      return false;
  }
  return true;
}

// ../runtime/dist/ta/falling.js
function getCtx46() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.falling called outside an active script step");
  }
  return ctx;
}
function initSlot44(length, capacity) {
  const outBuffer = new RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    sourceWindow: new Float64RingBuffer(length + 1),
    scratch: new Float64Array(length + 1)
  };
}
function monotonicOverWindow(slot, head) {
  const n = slot.length;
  for (let k = 0; k < n; k += 1) {
    slot.scratch[k] = slot.sourceWindow.at(n - k);
  }
  slot.scratch[n] = head;
  return monotonic(slot.scratch, n, -1);
}
function closeValue17(slot, src) {
  slot.sourceWindow.append(src);
  if (slot.sourceWindow.length <= slot.length)
    return false;
  return monotonicOverWindow(slot, src);
}
function tickValue17(slot, src) {
  if (slot.sourceWindow.length <= slot.length)
    return false;
  return monotonicOverWindow(slot, src);
}
function falling(slotId, source, length) {
  const ctx = getCtx46();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot44(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue17(slot, src));
  } else {
    slot.outBuffer.append(closeValue17(slot, src));
  }
  return slot.series;
}

// ../runtime/dist/ta/fisher.js
function getCtx47() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.fisher called outside an active script step");
  }
  return ctx;
}
function initSlot45(length, capacity) {
  const fisherBuf = new Float64RingBuffer(capacity);
  const triggerBuf = new Float64RingBuffer(capacity);
  return {
    result: null,
    fisherBuf,
    triggerBuf,
    fisherSeries: makeSeriesView(fisherBuf),
    triggerSeries: makeSeriesView(triggerBuf),
    length,
    prevX: 0,
    prevFisher: 0,
    prevClosedX: 0,
    prevClosedFisher: 0,
    barCount: 0
  };
}
function computeStep(normalised, baseX, baseFisher) {
  const x = 0.66 * normalised + 0.67 * baseX;
  if (Math.abs(x) >= 1) {
    return {
      fisherValue: Number.NaN,
      triggerValue: baseFisher,
      nextX: baseX,
      nextFisher: baseFisher
    };
  }
  const fisherValue = 0.5 * Math.log((1 + x) / (1 - x)) + 0.5 * baseFisher;
  return { fisherValue, triggerValue: baseFisher, nextX: x, nextFisher: fisherValue };
}
function fisher(slotId, length, _opts) {
  const ctx = getCtx47();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot45(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const mid = ctx.stream.bar.hl2;
  const hhSeries = highest(`${slotId}/midHigh`, mid, length);
  const llSeries = lowest(`${slotId}/midLow`, mid, length);
  const hh = hhSeries.current;
  const ll = llSeries.current;
  const midValue = +mid;
  let normalised;
  if (!Number.isFinite(midValue) || !Number.isFinite(hh) || !Number.isFinite(ll)) {
    normalised = Number.NaN;
  } else if (hh === ll) {
    normalised = 0;
  } else {
    normalised = (midValue - ll) / (hh - ll) - 0.5;
  }
  if (ctx.isTick) {
    const step2 = Number.isFinite(normalised) ? computeStep(normalised, slot.prevClosedX, slot.prevClosedFisher) : {
      fisherValue: Number.NaN,
      triggerValue: slot.prevClosedFisher,
      nextX: slot.prevClosedX,
      nextFisher: slot.prevClosedFisher
    };
    const triggerOut = (
      /* c8 ignore next */
      slot.barCount === 0 ? Number.NaN : step2.triggerValue
    );
    slot.fisherBuf.replaceHead(step2.fisherValue);
    slot.triggerBuf.replaceHead(triggerOut);
  } else {
    slot.prevClosedX = slot.prevX;
    slot.prevClosedFisher = slot.prevFisher;
    const step2 = Number.isFinite(normalised) ? computeStep(normalised, slot.prevX, slot.prevFisher) : {
      fisherValue: Number.NaN,
      triggerValue: slot.prevFisher,
      nextX: slot.prevX,
      nextFisher: slot.prevFisher
    };
    const triggerOut = slot.barCount === 0 ? Number.NaN : step2.triggerValue;
    slot.fisherBuf.append(step2.fisherValue);
    slot.triggerBuf.append(triggerOut);
    slot.prevX = step2.nextX;
    slot.prevFisher = step2.nextFisher;
    slot.barCount += 1;
  }
  if (slot.result === null) {
    slot.result = Object.freeze({
      fisher: slot.fisherSeries,
      trigger: slot.triggerSeries
    });
  }
  return slot.result;
}

// ../runtime/dist/ta/fixed-range/slot.js
var FIXED_RANGE_SLOT_KIND = "ta.fixedRangeVolumeProfile";
function createFixedRangeSlot(core) {
  const slot = {
    ...core,
    kind: FIXED_RANGE_SLOT_KIND,
    finished: null,
    restored: false,
    result: Object.freeze({
      get buckets() {
        return slot.buckets;
      },
      poc: makeSeriesView(core.pocBuffer),
      valHigh: makeSeriesView(core.valHighBuffer),
      valLow: makeSeriesView(core.valLowBuffer)
    }),
    shiftedResults: /* @__PURE__ */ new Map()
  };
  return slot;
}

// ../runtime/dist/ta/fixedRangeVolumeProfile.js
function getCtx48() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.fixedRangeVolumeProfile called outside an active script step");
  }
  return ctx;
}
function resultForOffset4(slot, offset) {
  if (offset === 0)
    return slot.result;
  let cached = slot.shiftedResults.get(offset);
  if (cached === void 0) {
    cached = Object.freeze({
      get buckets() {
        return slot.buckets;
      },
      poc: makeShiftedSeriesView(slot.pocBuffer, offset),
      valHigh: makeShiftedSeriesView(slot.valHighBuffer, offset),
      valLow: makeShiftedSeriesView(slot.valLowBuffer, offset)
    });
    slot.shiftedResults.set(offset, cached);
  }
  return cached;
}
function isMadeFor(finished, { from, to }, { rowSize, valueAreaPct }) {
  return finished !== null && finished.from === from && finished.to === to && finished.rowSize === rowSize && finished.valueAreaPct === valueAreaPct;
}
function diagnoseInvertedRange(ctx, slotId) {
  const key = `fixed-range-inverted|${slotId}`;
  if (ctx.diagnosedRequestKeys.has(key))
    return;
  ctx.diagnosedRequestKeys.add(key);
  pushDiagnostic(ctx.emissions, {
    kind: "diagnostic",
    severity: "warning",
    code: "fixed-range-inverted",
    message: "ta.fixedRangeVolumeProfile requires opts.from <= opts.to.",
    slotId,
    bar: ctx.barIndex()
  });
}
function fixedRangeVolumeProfile(slotId, opts) {
  const ctx = getCtx48();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = createFixedRangeSlot(createVolumeProfileCore(ctx.stream.ohlcv.close.capacity));
    ctx.stream.taSlots.set(slotId, slot);
  }
  const { from, to, bucketColor } = opts;
  const config = volumeProfileConfigFromOpts(opts);
  if (slot.restored) {
    slot.restored = false;
    if (!isMadeFor(slot.finished, opts, config))
      slot.finished = null;
  }
  let snapshot6 = emptyVolumeProfileSnapshot();
  if (from > to) {
    diagnoseInvertedRange(ctx, slotId);
    slot.finished = null;
  } else if (ctx.stream.bar.time < from) {
    slot.finished = null;
  } else if (ctx.stream.bar.time > to && slot.finished !== null) {
    snapshot6 = slot.finished.profile;
  } else {
    const { ohlcv, bar } = ctx.stream;
    const before = (time3) => time3 < from;
    snapshot6 = bar.time <= to ? resolveProfileWindow({
      core: slot,
      ohlcv,
      isTick: ctx.isTick,
      from,
      before,
      bucketColor,
      config
    }) : resolveVolumeProfileSnapshot({
      bars: collectProfileBars(ohlcv, before, to),
      bucketColor,
      config
    });
    if (bar.time >= to) {
      const { rowSize, valueAreaPct } = config;
      slot.finished = { from, to, rowSize, valueAreaPct, profile: snapshot6 };
    }
  }
  commitVolumeProfileSnapshot(slot, ctx.isTick, snapshot6);
  emitVolumeProfileHistogram(ctx, slotId, "Fixed Range Volume Profile", snapshot6.poc, snapshot6.buckets);
  return resultForOffset4(slot, opts.offset ?? 0);
}

// ../runtime/dist/ta/highestbars.js
function getCtx49() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.highestbars called outside an active script step");
  }
  return ctx;
}
function initSlot46(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    sourceWindow: new Float64RingBuffer(length),
    barCount: 0
  };
}
function offsetToMax(slot, headValue) {
  const filled = slot.sourceWindow.length;
  let bestValue = Number.NEGATIVE_INFINITY;
  let bestOffset = Number.NaN;
  for (let i = 0; i < filled; i += 1) {
    const v = i === 0 && headValue !== void 0 ? headValue : slot.sourceWindow.at(i);
    if (Number.isFinite(v) && v > bestValue) {
      bestValue = v;
      bestOffset = i === 0 ? 0 : -i;
    }
  }
  return bestOffset;
}
function closeValue18(slot, src) {
  slot.barCount += 1;
  slot.sourceWindow.append(src);
  if (slot.barCount < slot.length)
    return Number.NaN;
  return offsetToMax(slot, void 0);
}
function tickValue18(slot, src) {
  if (slot.barCount < slot.length)
    return Number.NaN;
  return offsetToMax(slot, src);
}
function highestbars(slotId, source, length, _opts) {
  const ctx = getCtx49();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot46(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue18(slot, src));
  } else {
    slot.outBuffer.append(closeValue18(slot, src));
  }
  return slot.series;
}

// ../runtime/dist/ta/historicalVolatility.js
var DEFAULT_ANNUALISATION_FACTOR = 365;
function getCtx50() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.historicalVolatility called outside an active script step");
  }
  return ctx;
}
function initSlot47(length, annualisationFactor, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    annualisationFactor,
    logReturnsWindow: new Float64RingBuffer(length),
    sumX: 0,
    sumX2: 0,
    prevSrc: Number.NaN,
    shiftedViews: /* @__PURE__ */ new Map()
  };
}
function viewForOffset14(slot, offset) {
  if (offset === 0)
    return slot.series;
  let view = slot.shiftedViews.get(offset);
  if (view === void 0) {
    view = makeShiftedSeriesView(slot.outBuffer, offset);
    slot.shiftedViews.set(offset, view);
  }
  return view;
}
function logReturn(prev, cur) {
  if (!Number.isFinite(prev) || !Number.isFinite(cur) || prev <= 0 || cur <= 0) {
    return Number.NaN;
  }
  return Math.log(cur / prev);
}
function windowStdDev(window, sumX, sumX2) {
  const n = window.length;
  if (n <= 0)
    return Number.NaN;
  const mean = sumX / n;
  const variance = sumX2 / n - mean * mean;
  return Math.sqrt(Math.max(0, variance));
}
function recomputeSums(slot) {
  let sumX = 0;
  let sumX2 = 0;
  let anyNaN = false;
  for (let i = 0; i < slot.logReturnsWindow.length; i += 1) {
    const v = slot.logReturnsWindow.at(slot.logReturnsWindow.length - 1 - i);
    if (!Number.isFinite(v)) {
      anyNaN = true;
      break;
    }
    sumX += v;
    sumX2 += v * v;
  }
  if (anyNaN) {
    slot.sumX = Number.NaN;
    slot.sumX2 = Number.NaN;
  } else {
    slot.sumX = sumX;
    slot.sumX2 = sumX2;
  }
}
function closeValue19(slot, src) {
  const lr = logReturn(slot.prevSrc, src);
  if (slot.logReturnsWindow.length < slot.logReturnsWindow.capacity) {
    slot.logReturnsWindow.append(lr);
    if (Number.isFinite(lr)) {
      slot.sumX += lr;
      slot.sumX2 += lr * lr;
    } else {
      slot.sumX = Number.NaN;
      slot.sumX2 = Number.NaN;
    }
    slot.prevSrc = src;
    return Number.NaN;
  }
  const outgoing = slot.logReturnsWindow.at(slot.logReturnsWindow.length - 1);
  slot.logReturnsWindow.append(lr);
  if (!Number.isFinite(lr)) {
    slot.sumX = Number.NaN;
    slot.sumX2 = Number.NaN;
  } else if (!Number.isFinite(slot.sumX) || /* c8 ignore next */
  !Number.isFinite(outgoing)) {
    recomputeSums(slot);
  } else {
    slot.sumX = slot.sumX - outgoing + lr;
    slot.sumX2 = slot.sumX2 - outgoing * outgoing + lr * lr;
  }
  slot.prevSrc = src;
  if (!Number.isFinite(slot.sumX))
    return Number.NaN;
  const sd = windowStdDev(slot.logReturnsWindow, slot.sumX, slot.sumX2);
  return sd * Math.sqrt(slot.annualisationFactor) * 100;
}
function tickValue19(slot, src) {
  if (slot.logReturnsWindow.length < slot.logReturnsWindow.capacity)
    return Number.NaN;
  const lr = logReturn(slot.prevSrc, src);
  if (!Number.isFinite(lr) || !Number.isFinite(slot.sumX))
    return Number.NaN;
  const oldestInHead = slot.logReturnsWindow.at(0);
  if (!Number.isFinite(oldestInHead))
    return Number.NaN;
  const sumX = slot.sumX - oldestInHead + lr;
  const sumX2 = slot.sumX2 - oldestInHead * oldestInHead + lr * lr;
  const n = slot.logReturnsWindow.length;
  const mean = sumX / n;
  const variance = sumX2 / n - mean * mean;
  return Math.sqrt(Math.max(0, variance)) * Math.sqrt(slot.annualisationFactor) * 100;
}
function historicalVolatility(slotId, source, length, opts) {
  const ctx = getCtx50();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    const annualisationFactor = opts?.annualisationFactor ?? DEFAULT_ANNUALISATION_FACTOR;
    slot = initSlot47(length, annualisationFactor, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue19(slot, src));
  } else {
    slot.outBuffer.append(closeValue19(slot, src));
  }
  return viewForOffset14(slot, opts?.offset ?? 0);
}

// ../runtime/dist/ta/hma.js
function getCtx51() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.hma called outside an active script step");
  }
  return ctx;
}
function hma(slotId, source, length, _opts) {
  const ctx = getCtx51();
  const halfLen = Math.max(1, Math.floor(length / 2));
  const sqrtLen = Math.max(1, Math.round(Math.sqrt(length)));
  const src = readSourceValue(source);
  const halfSeries = wma(`${slotId}/half`, src, halfLen);
  const fullSeries = wma(`${slotId}/full`, src, length);
  const ha = halfSeries.current;
  const fa = fullSeries.current;
  const diff2 = Number.isFinite(ha) && Number.isFinite(fa) ? 2 * ha - fa : Number.NaN;
  const finalSeries = wma(`${slotId}/final`, diff2, sqrtLen);
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = { series: finalSeries };
    ctx.stream.taSlots.set(slotId, slot);
  }
  return slot.series;
}

// ../runtime/dist/ta/ichimoku.js
var DEFAULT_CONVERSION_LENGTH = 9;
var DEFAULT_BASE_LENGTH = 26;
var DEFAULT_LEADING_SPAN_B_LENGTH = 52;
var DEFAULT_DISPLACEMENT = 26;
function getCtx52() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.ichimoku called outside an active script step");
  }
  return ctx;
}
function midpoint(hi, lo) {
  if (!Number.isFinite(hi) || !Number.isFinite(lo))
    return Number.NaN;
  return (hi + lo) / 2;
}
function spanAverage(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b))
    return Number.NaN;
  return (a + b) / 2;
}
function delayedValue(delay, displacement) {
  if (delay.length <= displacement)
    return Number.NaN;
  return delay.at(displacement);
}
function initSlot48(capacity, conversionLength, baseLength, leadingSpanBLength, displacement) {
  const tenkanBuffer = new Float64RingBuffer(capacity);
  const kijunBuffer = new Float64RingBuffer(capacity);
  const senkouABuffer = new Float64RingBuffer(capacity);
  const senkouBBuffer = new Float64RingBuffer(capacity);
  const chikouBuffer = new Float64RingBuffer(capacity);
  const delayCap = displacement + 1;
  return {
    outputs: Object.freeze({
      tenkan: makeSeriesView(tenkanBuffer),
      kijun: makeSeriesView(kijunBuffer),
      senkouA: makeSeriesView(senkouABuffer),
      senkouB: makeSeriesView(senkouBBuffer),
      chikou: makeSeriesView(chikouBuffer)
    }),
    tenkanBuffer,
    kijunBuffer,
    senkouABuffer,
    senkouBBuffer,
    chikouBuffer,
    conversionLength,
    baseLength,
    leadingSpanBLength,
    displacement,
    senkouADelay: new Float64RingBuffer(delayCap),
    senkouBDelay: new Float64RingBuffer(delayCap),
    closeDelay: new Float64RingBuffer(delayCap),
    shiftedResults: /* @__PURE__ */ new Map()
  };
}
function resultForOffset5(slot, offset) {
  if (offset === 0)
    return slot.outputs;
  let cached = slot.shiftedResults.get(offset);
  if (cached === void 0) {
    cached = Object.freeze({
      tenkan: makeShiftedSeriesView(slot.tenkanBuffer, offset),
      kijun: makeShiftedSeriesView(slot.kijunBuffer, offset),
      senkouA: makeShiftedSeriesView(slot.senkouABuffer, offset),
      senkouB: makeShiftedSeriesView(slot.senkouBBuffer, offset),
      chikou: makeShiftedSeriesView(slot.chikouBuffer, offset)
    });
    slot.shiftedResults.set(offset, cached);
  }
  return cached;
}
function ichimoku(slotId, opts) {
  const ctx = getCtx52();
  const conversionLength = opts?.conversionLength ?? DEFAULT_CONVERSION_LENGTH;
  const baseLength = opts?.baseLength ?? DEFAULT_BASE_LENGTH;
  const leadingSpanBLength = opts?.leadingSpanBLength ?? DEFAULT_LEADING_SPAN_B_LENGTH;
  const displacement = opts?.displacement ?? DEFAULT_DISPLACEMENT;
  const offset = opts?.offset ?? 0;
  const bar = ctx.stream.bar;
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot48(ctx.stream.ohlcv.close.capacity, conversionLength, baseLength, leadingSpanBLength, displacement);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const tenkanHi = highest(`${slotId}/tenkanHigh`, bar.high, conversionLength).current;
  const tenkanLo = lowest(`${slotId}/tenkanLow`, bar.low, conversionLength).current;
  const kijunHi = highest(`${slotId}/kijunHigh`, bar.high, baseLength).current;
  const kijunLo = lowest(`${slotId}/kijunLow`, bar.low, baseLength).current;
  const senkouBHi = highest(`${slotId}/senkouBHigh`, bar.high, leadingSpanBLength).current;
  const senkouBLo = lowest(`${slotId}/senkouBLow`, bar.low, leadingSpanBLength).current;
  const tenkan = midpoint(tenkanHi, tenkanLo);
  const kijun = midpoint(kijunHi, kijunLo);
  const senkouBRaw = midpoint(senkouBHi, senkouBLo);
  const senkouARaw = spanAverage(tenkan, kijun);
  if (ctx.isTick) {
    slot.senkouADelay.replaceHead(senkouARaw);
    slot.senkouBDelay.replaceHead(senkouBRaw);
    slot.closeDelay.replaceHead(bar.close);
    slot.tenkanBuffer.replaceHead(tenkan);
    slot.kijunBuffer.replaceHead(kijun);
    slot.senkouABuffer.replaceHead(delayedValue(slot.senkouADelay, displacement));
    slot.senkouBBuffer.replaceHead(delayedValue(slot.senkouBDelay, displacement));
    slot.chikouBuffer.replaceHead(delayedValue(slot.closeDelay, displacement));
  } else {
    slot.senkouADelay.append(senkouARaw);
    slot.senkouBDelay.append(senkouBRaw);
    slot.closeDelay.append(bar.close);
    slot.tenkanBuffer.append(tenkan);
    slot.kijunBuffer.append(kijun);
    slot.senkouABuffer.append(delayedValue(slot.senkouADelay, displacement));
    slot.senkouBBuffer.append(delayedValue(slot.senkouBDelay, displacement));
    slot.chikouBuffer.append(delayedValue(slot.closeDelay, displacement));
  }
  return resultForOffset5(slot, offset);
}

// ../runtime/dist/ta/kama.js
var DEFAULT_LENGTH5 = 10;
var DEFAULT_FAST2 = 2;
var DEFAULT_SLOW2 = 30;
function getCtx53() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.kama called outside an active script step");
  }
  return ctx;
}
function initSlot49(length, fastLength, slowLength, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    fastAlpha: 2 / (fastLength + 1),
    slowAlpha: 2 / (slowLength + 1),
    sourceWindow: new Float64RingBuffer(length + 1),
    prevKama: Number.NaN,
    prevClosedKama: Number.NaN
  };
}
function computeKama(slot, headSrc, prev) {
  if (slot.sourceWindow.length < slot.length + 1)
    return Number.NaN;
  if (!Number.isFinite(headSrc))
    return prev;
  const oldest = slot.sourceWindow.at(slot.length);
  if (!Number.isFinite(oldest))
    return prev;
  const change2 = Math.abs(headSrc - oldest);
  let volatility = 0;
  {
    const next = headSrc;
    const prior = slot.sourceWindow.at(1);
    if (!Number.isFinite(prior))
      return prev;
    volatility += Math.abs(next - prior);
  }
  for (let j = 1; j < slot.length; j += 1) {
    const next = slot.sourceWindow.at(j);
    const prior = slot.sourceWindow.at(j + 1);
    if (!Number.isFinite(next) || !Number.isFinite(prior))
      return prev;
    volatility += Math.abs(next - prior);
  }
  const er = volatility > 0 ? change2 / volatility : 0;
  const sc = (er * (slot.fastAlpha - slot.slowAlpha) + slot.slowAlpha) ** 2;
  if (!Number.isFinite(prev))
    return headSrc;
  return prev + sc * (headSrc - prev);
}
function kama(slotId, source, opts) {
  const ctx = getCtx53();
  const length = opts?.length ?? DEFAULT_LENGTH5;
  const fastLength = opts?.fastLength ?? DEFAULT_FAST2;
  const slowLength = opts?.slowLength ?? DEFAULT_SLOW2;
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot49(length, fastLength, slowLength, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  if (ctx.isTick) {
    const value = computeKama(slot, src, slot.prevClosedKama);
    slot.prevKama = Number.isFinite(value) ? value : slot.prevClosedKama;
    slot.outBuffer.replaceHead(value);
  } else {
    slot.sourceWindow.append(src);
    const value = computeKama(slot, src, slot.prevClosedKama);
    slot.prevClosedKama = Number.isFinite(value) ? value : slot.prevClosedKama;
    slot.prevKama = slot.prevClosedKama;
    slot.outBuffer.append(value);
  }
  return slot.series;
}

// ../runtime/dist/ta/keltner.js
var DEFAULT_LENGTH6 = 20;
var DEFAULT_MULTIPLIER6 = 2;
var DEFAULT_MA_TYPE2 = "ema";
function getCtx54() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.keltner called outside an active script step");
  }
  return ctx;
}
function initSlot50(length, multiplier, maType, capacity) {
  return {
    upperBuffer: new Float64RingBuffer(capacity),
    lowerBuffer: new Float64RingBuffer(capacity),
    length,
    multiplier,
    maType,
    outputs: null
  };
}
function dispatchMa2(maType, subSlotId, source, length) {
  switch (maType) {
    case "sma":
      return sma(subSlotId, source, length);
    case "ema":
      return ema(subSlotId, source, length);
    case "wma":
      return wma(subSlotId, source, length);
    case "smma":
      return smma(subSlotId, source, length);
  }
}
function keltner(slotId, opts) {
  const ctx = getCtx54();
  const length = opts?.length ?? DEFAULT_LENGTH6;
  const multiplier = opts?.multiplier ?? DEFAULT_MULTIPLIER6;
  const maType = opts?.maType ?? DEFAULT_MA_TYPE2;
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot50(length, multiplier, maType, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const close2 = ctx.stream.bar.close;
  const middleSeries = dispatchMa2(slot.maType, `${slotId}/${slot.maType}`, close2, slot.length);
  const atrSeries = atr(`${slotId}/atr`, slot.length);
  if (slot.outputs === null) {
    slot.outputs = Object.freeze({
      upper: makeSeriesView(slot.upperBuffer),
      middle: middleSeries,
      lower: makeSeriesView(slot.lowerBuffer)
    });
  }
  const mid = middleSeries.current;
  const atrValue = atrSeries.current;
  let upperValue;
  let lowerValue;
  if (Number.isFinite(mid) && Number.isFinite(atrValue)) {
    upperValue = mid + slot.multiplier * atrValue;
    lowerValue = mid - slot.multiplier * atrValue;
  } else {
    upperValue = Number.NaN;
    lowerValue = Number.NaN;
  }
  if (ctx.isTick) {
    slot.upperBuffer.replaceHead(upperValue);
    slot.lowerBuffer.replaceHead(lowerValue);
  } else {
    slot.upperBuffer.append(upperValue);
    slot.lowerBuffer.append(lowerValue);
  }
  return slot.outputs;
}

// ../runtime/dist/ta/klinger.js
var DEFAULT_FAST_LENGTH2 = 34;
var DEFAULT_SLOW_LENGTH2 = 55;
var DEFAULT_SIGNAL_LENGTH = 13;
function getCtx55() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.klinger called outside an active script step");
  }
  return ctx;
}
function initSlot51(capacity) {
  const klingerBuf = new Float64RingBuffer(capacity);
  return {
    result: null,
    klingerBuf,
    klingerSeries: makeSeriesView(klingerBuf),
    prevHlc: Number.NaN,
    prevTrend: 0,
    prevCm: 0,
    prevDm: 0,
    prevClosedHlc: Number.NaN,
    prevClosedTrend: 0,
    prevClosedCm: 0,
    prevClosedDm: 0,
    barCount: 0
  };
}
function computeVf(high, low, close2, volume, baseHlc, baseTrend, baseCm, baseDm) {
  if (!Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close2)) {
    return { vf: 0, hlc: baseHlc, trend: baseTrend, cm: baseCm, dm: baseDm };
  }
  const hlc = high + low + close2;
  const dm = high - low;
  let trend;
  if (!Number.isFinite(baseHlc)) {
    return { vf: 0, hlc, trend: 0, cm: 0, dm };
  }
  if (hlc > baseHlc)
    trend = 1;
  else if (hlc < baseHlc)
    trend = -1;
  else
    trend = baseTrend;
  const cm = trend === baseTrend ? baseCm + dm : baseDm + dm;
  const volumeFinite = Number.isFinite(volume) ? volume : 0;
  let vf = 0;
  if (cm !== 0 && Number.isFinite(cm)) {
    vf = volumeFinite * Math.abs(2 * (dm / cm - 1)) * trend * 100;
    if (!Number.isFinite(vf))
      vf = 0;
  }
  return { vf, hlc, trend, cm, dm };
}
function klinger(slotId, opts) {
  const ctx = getCtx55();
  const fastLength = opts?.fastLength ?? DEFAULT_FAST_LENGTH2;
  const slowLength = opts?.slowLength ?? DEFAULT_SLOW_LENGTH2;
  const signalLength = opts?.signalLength ?? DEFAULT_SIGNAL_LENGTH;
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot51(ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const bar = ctx.stream.bar;
  const high = +bar.high;
  const low = +bar.low;
  const close2 = +bar.close;
  const volume = +bar.volume;
  let vf;
  if (ctx.isTick) {
    const step2 = computeVf(high, low, close2, volume, slot.prevClosedHlc, slot.prevClosedTrend, slot.prevClosedCm, slot.prevClosedDm);
    vf = step2.vf;
  } else {
    slot.prevClosedHlc = slot.prevHlc;
    slot.prevClosedTrend = slot.prevTrend;
    slot.prevClosedCm = slot.prevCm;
    slot.prevClosedDm = slot.prevDm;
    const step2 = computeVf(high, low, close2, volume, slot.prevHlc, slot.prevTrend, slot.prevCm, slot.prevDm);
    vf = step2.vf;
    slot.prevHlc = step2.hlc;
    slot.prevTrend = step2.trend;
    slot.prevCm = step2.cm;
    slot.prevDm = step2.dm;
    slot.barCount += 1;
  }
  const fastSeries = ema(`${slotId}/fastEma`, vf, fastLength);
  const slowSeries = ema(`${slotId}/slowEma`, vf, slowLength);
  const fa = fastSeries.current;
  const sa = slowSeries.current;
  const klingerValue = Number.isFinite(fa) && Number.isFinite(sa) ? fa - sa : Number.NaN;
  if (ctx.isTick)
    slot.klingerBuf.replaceHead(klingerValue);
  else
    slot.klingerBuf.append(klingerValue);
  const signalSeries = ema(`${slotId}/signalEma`, klingerValue, signalLength);
  if (slot.result === null) {
    slot.result = Object.freeze({
      klinger: slot.klingerSeries,
      signal: signalSeries
    });
  }
  return slot.result;
}

// ../runtime/dist/ta/kst.js
var DEFAULT_ROC1_LENGTH2 = 10;
var DEFAULT_ROC2_LENGTH2 = 15;
var DEFAULT_ROC3_LENGTH = 20;
var DEFAULT_ROC4_LENGTH = 30;
var DEFAULT_ROC1_SMOOTH = 10;
var DEFAULT_ROC2_SMOOTH = 10;
var DEFAULT_ROC3_SMOOTH = 10;
var DEFAULT_ROC4_SMOOTH = 15;
var DEFAULT_SIGNAL_LENGTH2 = 9;
function getCtx56() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.kst called outside an active script step");
  }
  return ctx;
}
function pctRoc2(current, lookback) {
  if (!Number.isFinite(lookback) || lookback === 0 || !Number.isFinite(current)) {
    return Number.NaN;
  }
  return 100 * (current - lookback) / lookback;
}
function rocFromWindow(window, src, length) {
  if (window.length <= length)
    return Number.NaN;
  return pctRoc2(src, window.at(length));
}
function kst(slotId, source, opts) {
  const ctx = getCtx56();
  const roc1Length = opts?.roc1Length ?? DEFAULT_ROC1_LENGTH2;
  const roc2Length = opts?.roc2Length ?? DEFAULT_ROC2_LENGTH2;
  const roc3Length = opts?.roc3Length ?? DEFAULT_ROC3_LENGTH;
  const roc4Length = opts?.roc4Length ?? DEFAULT_ROC4_LENGTH;
  const roc1Smooth = opts?.roc1Smooth ?? DEFAULT_ROC1_SMOOTH;
  const roc2Smooth = opts?.roc2Smooth ?? DEFAULT_ROC2_SMOOTH;
  const roc3Smooth = opts?.roc3Smooth ?? DEFAULT_ROC3_SMOOTH;
  const roc4Smooth = opts?.roc4Smooth ?? DEFAULT_ROC4_SMOOTH;
  const signalLength = opts?.signalLength ?? DEFAULT_SIGNAL_LENGTH2;
  const src = readSourceValue(source);
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    const capacity = ctx.stream.ohlcv.close.capacity;
    const kstBuf = new Float64RingBuffer(capacity);
    const lookbackCap = Math.max(roc1Length, roc2Length, roc3Length, roc4Length) + 1;
    slot = {
      result: null,
      kstBuf,
      kstSeries: makeSeriesView(kstBuf),
      roc1Length,
      roc2Length,
      roc3Length,
      roc4Length,
      sourceWindow: new Float64RingBuffer(lookbackCap)
    };
    ctx.stream.taSlots.set(slotId, slot);
  }
  if (ctx.isTick) {
    slot.sourceWindow.replaceHead(src);
  } else {
    slot.sourceWindow.append(src);
  }
  const roc1 = rocFromWindow(slot.sourceWindow, src, slot.roc1Length);
  const roc2 = rocFromWindow(slot.sourceWindow, src, slot.roc2Length);
  const roc3 = rocFromWindow(slot.sourceWindow, src, slot.roc3Length);
  const roc4 = rocFromWindow(slot.sourceWindow, src, slot.roc4Length);
  const r1Series = sma(`${slotId}/r1Sma`, roc1, roc1Smooth);
  const r2Series = sma(`${slotId}/r2Sma`, roc2, roc2Smooth);
  const r3Series = sma(`${slotId}/r3Sma`, roc3, roc3Smooth);
  const r4Series = sma(`${slotId}/r4Sma`, roc4, roc4Smooth);
  const r1 = r1Series.current;
  const r2 = r2Series.current;
  const r3 = r3Series.current;
  const r4 = r4Series.current;
  const kstValue = Number.isFinite(r1) && Number.isFinite(r2) && Number.isFinite(r3) && Number.isFinite(r4) ? r1 + 2 * r2 + 3 * r3 + 4 * r4 : Number.NaN;
  if (ctx.isTick) {
    slot.kstBuf.replaceHead(kstValue);
  } else {
    slot.kstBuf.append(kstValue);
  }
  const signalSeries = sma(`${slotId}/signalSma`, kstValue, signalLength);
  if (slot.result === null) {
    slot.result = Object.freeze({
      kst: slot.kstSeries,
      signal: signalSeries
    });
  }
  return slot.result;
}

// ../runtime/dist/ta/lowestbars.js
function getCtx57() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.lowestbars called outside an active script step");
  }
  return ctx;
}
function initSlot52(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    sourceWindow: new Float64RingBuffer(length),
    barCount: 0
  };
}
function offsetToMin(slot, headValue) {
  const filled = slot.sourceWindow.length;
  let bestValue = Number.POSITIVE_INFINITY;
  let bestOffset = Number.NaN;
  for (let i = 0; i < filled; i += 1) {
    const v = i === 0 && headValue !== void 0 ? headValue : slot.sourceWindow.at(i);
    if (Number.isFinite(v) && v < bestValue) {
      bestValue = v;
      bestOffset = i === 0 ? 0 : -i;
    }
  }
  return bestOffset;
}
function closeValue20(slot, src) {
  slot.barCount += 1;
  slot.sourceWindow.append(src);
  if (slot.barCount < slot.length)
    return Number.NaN;
  return offsetToMin(slot, void 0);
}
function tickValue20(slot, src) {
  if (slot.barCount < slot.length)
    return Number.NaN;
  return offsetToMin(slot, src);
}
function lowestbars(slotId, source, length, _opts) {
  const ctx = getCtx57();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot52(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue20(slot, src));
  } else {
    slot.outBuffer.append(closeValue20(slot, src));
  }
  return slot.series;
}

// ../runtime/dist/ta/lsma.js
function getCtx58() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.lsma called outside an active script step");
  }
  return ctx;
}
function initSlot53(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  const xMean = (length - 1) / 2;
  let sumXX = 0;
  for (let j = 0; j < length; j += 1) {
    const dev = j - xMean;
    sumXX += dev * dev;
  }
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    xMean,
    sumXX,
    sourceWindow: new Float64RingBuffer(length)
  };
}
function lsmaFromWindow(slot, headOverride) {
  let sumY = 0;
  for (let j = 0; j < slot.length; j += 1) {
    const ageFromHead = slot.length - 1 - j;
    const v = ageFromHead === 0 && headOverride !== void 0 ? headOverride : slot.sourceWindow.at(ageFromHead);
    if (!Number.isFinite(v))
      return Number.NaN;
    sumY += v;
  }
  const yMean = sumY / slot.length;
  let num = 0;
  for (let j = 0; j < slot.length; j += 1) {
    const ageFromHead = slot.length - 1 - j;
    const v = ageFromHead === 0 && headOverride !== void 0 ? headOverride : slot.sourceWindow.at(ageFromHead);
    num += (j - slot.xMean) * (v - yMean);
  }
  const slope = num / slot.sumXX;
  const intercept = yMean - slope * slot.xMean;
  return intercept + slope * (slot.length - 1);
}
function closeValue21(slot, src) {
  slot.sourceWindow.append(src);
  if (slot.sourceWindow.length < slot.length)
    return Number.NaN;
  return lsmaFromWindow(slot);
}
function tickValue21(slot, src) {
  if (slot.sourceWindow.length < slot.length)
    return Number.NaN;
  if (!Number.isFinite(src))
    return Number.NaN;
  return lsmaFromWindow(slot, src);
}
function lsma(slotId, source, length, _opts) {
  const ctx = getCtx58();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot53(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue21(slot, src));
  } else {
    slot.outBuffer.append(closeValue21(slot, src));
  }
  return slot.series;
}

// ../runtime/dist/ta/maRibbon.js
var DEFAULT_LENGTHS = Object.freeze([10, 20, 30, 40, 50]);
var DEFAULT_MA_TYPE3 = "sma";
function getCtx59() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.maRibbon called outside an active script step");
  }
  return ctx;
}
function dispatchMa3(maType, subSlotId, source, length) {
  switch (maType) {
    case "sma":
      return sma(subSlotId, source, length);
    case "ema":
      return ema(subSlotId, source, length);
    case "wma":
      return wma(subSlotId, source, length);
    case "smma":
      return smma(subSlotId, source, length);
  }
}
function maRibbon(slotId, source, opts) {
  const ctx = getCtx59();
  const lengths = opts?.lengths ?? DEFAULT_LENGTHS;
  const maType = opts?.maType ?? DEFAULT_MA_TYPE3;
  const src = readSourceValue(source);
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    const outputs = {};
    for (const length of lengths) {
      const subSlotId = `${slotId}/ma_${length}`;
      outputs[`ma_${length}`] = dispatchMa3(maType, subSlotId, src, length);
    }
    slot = {
      outputs: Object.freeze(outputs),
      lengths,
      maType
    };
    ctx.stream.taSlots.set(slotId, slot);
    return slot.outputs;
  }
  for (const length of slot.lengths) {
    const subSlotId = `${slotId}/ma_${length}`;
    dispatchMa3(slot.maType, subSlotId, src, length);
  }
  return slot.outputs;
}

// ../runtime/dist/ta/macd.js
var DEFAULT_FAST3 = 12;
var DEFAULT_SLOW3 = 26;
var DEFAULT_SIGNAL = 9;
function getCtx60() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.macd called outside an active script step");
  }
  return ctx;
}
function initSlot54(capacity, signalSeries, signalBuf) {
  const macdBuf = new Float64RingBuffer(capacity);
  const histBuf = new Float64RingBuffer(capacity);
  return {
    result: Object.freeze({
      macd: makeSeriesView(macdBuf),
      signal: signalSeries,
      hist: makeSeriesView(histBuf)
    }),
    macdBuf,
    histBuf,
    signalBuf,
    shiftedResults: /* @__PURE__ */ new Map()
  };
}
function resultForOffset6(slot, offset) {
  if (offset === 0)
    return slot.result;
  let cached = slot.shiftedResults.get(offset);
  if (cached === void 0) {
    cached = Object.freeze({
      macd: makeShiftedSeriesView(slot.macdBuf, offset),
      signal: makeShiftedSeriesView(slot.signalBuf, offset),
      hist: makeShiftedSeriesView(slot.histBuf, offset)
    });
    slot.shiftedResults.set(offset, cached);
  }
  return cached;
}
function macd(slotId, source, opts) {
  const ctx = getCtx60();
  const fastLength = opts?.fastLength ?? DEFAULT_FAST3;
  const slowLength = opts?.slowLength ?? DEFAULT_SLOW3;
  const signalLength = opts?.signalLength ?? DEFAULT_SIGNAL;
  const offset = opts?.offset ?? 0;
  const signalSlotId = `${slotId}/signal`;
  const src = readSourceValue(source);
  const fastSeries = ema(`${slotId}/fast`, src, fastLength);
  const slowSeries = ema(`${slotId}/slow`, src, slowLength);
  const fa = fastSeries.current;
  const sa = slowSeries.current;
  const macdValue = Number.isFinite(fa) && Number.isFinite(sa) ? fa - sa : Number.NaN;
  const signalSeries = ema(signalSlotId, macdValue, signalLength);
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    const emaSlot = ctx.stream.taSlots.get(signalSlotId);
    slot = initSlot54(ctx.stream.ohlcv.close.capacity, signalSeries, emaSlot.outBuffer);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const sig = signalSeries.current;
  const histValue = Number.isFinite(macdValue) && Number.isFinite(sig) ? macdValue - sig : Number.NaN;
  if (ctx.isTick) {
    slot.macdBuf.replaceHead(macdValue);
    slot.histBuf.replaceHead(histValue);
  } else {
    slot.macdBuf.append(macdValue);
    slot.histBuf.append(histValue);
  }
  return resultForOffset6(slot, offset);
}

// ../runtime/dist/ta/massIndex.js
var DEFAULT_EMA_LENGTH = 9;
var DEFAULT_SUM_LENGTH = 25;
function getCtx61() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.massIndex called outside an active script step");
  }
  return ctx;
}
function initSlot55(emaLength, sumLength, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    emaLength,
    sumLength,
    ratioWindow: new Float64RingBuffer(sumLength),
    sumRatio: 0,
    shiftedViews: /* @__PURE__ */ new Map()
  };
}
function viewForOffset15(slot, offset) {
  if (offset === 0)
    return slot.series;
  let view = slot.shiftedViews.get(offset);
  if (view === void 0) {
    view = makeShiftedSeriesView(slot.outBuffer, offset);
    slot.shiftedViews.set(offset, view);
  }
  return view;
}
function ratioValue(e1, e2) {
  if (!Number.isFinite(e1) || !Number.isFinite(e2) || e2 === 0)
    return Number.NaN;
  return e1 / e2;
}
function recomputeSum(slot) {
  let sum2 = 0;
  let anyNaN = false;
  for (let i = 0; i < slot.ratioWindow.length; i += 1) {
    const v = slot.ratioWindow.at(i);
    if (!Number.isFinite(v)) {
      anyNaN = true;
      break;
    }
    sum2 += v;
  }
  slot.sumRatio = anyNaN ? Number.NaN : sum2;
}
function closeValue22(slot, ratio) {
  if (slot.ratioWindow.length < slot.ratioWindow.capacity) {
    slot.ratioWindow.append(ratio);
    if (Number.isFinite(ratio)) {
      slot.sumRatio += ratio;
    } else {
      slot.sumRatio = Number.NaN;
    }
    if (slot.ratioWindow.length < slot.ratioWindow.capacity)
      return Number.NaN;
    return slot.sumRatio;
  }
  const outgoing = slot.ratioWindow.at(slot.ratioWindow.length - 1);
  slot.ratioWindow.append(ratio);
  if (Number.isFinite(outgoing) && Number.isFinite(ratio) && Number.isFinite(slot.sumRatio)) {
    slot.sumRatio = slot.sumRatio - outgoing + ratio;
  } else {
    recomputeSum(slot);
  }
  return slot.sumRatio;
}
function tickValue22(slot, ratio) {
  if (slot.ratioWindow.length < slot.ratioWindow.capacity)
    return Number.NaN;
  const oldestInHead = slot.ratioWindow.at(0);
  return slot.sumRatio - oldestInHead + ratio;
}
function massIndex(slotId, opts) {
  const ctx = getCtx61();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    const emaLength = opts?.emaLength ?? DEFAULT_EMA_LENGTH;
    const sumLength = opts?.sumLength ?? DEFAULT_SUM_LENGTH;
    slot = initSlot55(emaLength, sumLength, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const range = ctx.stream.bar.high - ctx.stream.bar.low;
  const ema1Series = ema(`${slotId}/ema1`, range, slot.emaLength);
  const e1 = ema1Series.current;
  const ema2Series = ema(`${slotId}/ema2`, e1, slot.emaLength);
  const e2 = ema2Series.current;
  const ratio = ratioValue(e1, e2);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue22(slot, ratio));
  } else {
    slot.outBuffer.append(closeValue22(slot, ratio));
  }
  return viewForOffset15(slot, opts?.offset ?? 0);
}

// ../runtime/dist/ta/mcginley.js
function getCtx62() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.mcginley called outside an active script step");
  }
  return ctx;
}
function initSlot56(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    prevMc: Number.NaN,
    prevClosedMc: Number.NaN,
    seedCount: 0
  };
}
function step(src, prev, length) {
  if (prev === 0)
    return Number.NaN;
  const ratio = src / prev;
  const denom = length * ratio * ratio * ratio * ratio;
  return prev + (src - prev) / denom;
}
function compute3(slot, src, isTick) {
  if (!Number.isFinite(src)) {
    return isTick ? slot.prevMc : slot.prevClosedMc;
  }
  if (slot.seedCount < slot.length - 1) {
    if (isTick)
      return Number.NaN;
    slot.seedCount += 1;
    slot.prevClosedMc = Number.NaN;
    slot.prevMc = Number.NaN;
    return Number.NaN;
  }
  if (!Number.isFinite(slot.prevClosedMc)) {
    if (isTick)
      return src;
    slot.seedCount += 1;
    slot.prevClosedMc = src;
    slot.prevMc = src;
    return src;
  }
  const prev = slot.prevClosedMc;
  const next = step(src, prev, slot.length);
  if (!isTick) {
    slot.prevClosedMc = next;
    slot.prevMc = next;
  }
  return next;
}
function mcginley(slotId, source, length, _opts) {
  const ctx = getCtx62();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot56(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const value = compute3(slot, readSourceValue(source), ctx.isTick);
  if (ctx.isTick)
    slot.outBuffer.replaceHead(value);
  else
    slot.outBuffer.append(value);
  return slot.series;
}

// ../runtime/dist/ta/median.js
function getCtx63() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.median called outside an active script step");
  }
  return ctx;
}
function initSlot57(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    window: new Float64RingBuffer(length),
    sortedBuffer: new Float64Array(length)
  };
}
function medianOfWindow(slot, headOverride) {
  const buf = slot.sortedBuffer;
  let k = 0;
  const filled = slot.window.length;
  for (let i = 0; i < filled; i += 1) {
    const v = i === 0 ? headOverride : slot.window.at(i);
    if (Number.isFinite(v)) {
      buf[k] = v;
      k += 1;
    }
  }
  if (k === 0)
    return Number.NaN;
  const view = buf.subarray(0, k);
  view.sort();
  if (k % 2 === 1)
    return view[k - 1 >> 1];
  return (view[(k >> 1) - 1] + view[k >> 1]) / 2;
}
function closeValue23(slot, src) {
  slot.window.append(src);
  if (slot.window.length < slot.length)
    return Number.NaN;
  return medianOfWindow(slot, slot.window.at(0));
}
function tickValue23(slot, src) {
  if (slot.window.length < slot.length)
    return Number.NaN;
  return medianOfWindow(slot, src);
}
function median(slotId, source, length, _opts) {
  const ctx = getCtx63();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot57(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue23(slot, src));
  } else {
    slot.outBuffer.append(closeValue23(slot, src));
  }
  return slot.series;
}

// ../runtime/dist/ta/mfi.js
function getCtx64() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.mfi called outside an active script step");
  }
  return ctx;
}
function initSlot58(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    shiftedViews: /* @__PURE__ */ new Map(),
    length,
    posMfWindow: new Float64RingBuffer(length),
    negMfWindow: new Float64RingBuffer(length),
    sumPosMf: 0,
    sumNegMf: 0,
    prevTp: Number.NaN
  };
}
function viewForOffset16(slot, offset) {
  if (offset === 0)
    return slot.series;
  let view = slot.shiftedViews.get(offset);
  if (view === void 0) {
    view = makeShiftedSeriesView(slot.outBuffer, offset);
    slot.shiftedViews.set(offset, view);
  }
  return view;
}
function bucketMf(tp, prevTp, volume) {
  if (!Number.isFinite(tp) || !Number.isFinite(volume)) {
    return { posMf: 0, negMf: 0 };
  }
  if (!Number.isFinite(prevTp) || tp === prevTp) {
    return { posMf: 0, negMf: 0 };
  }
  const mf = tp * volume;
  if (tp > prevTp)
    return { posMf: mf, negMf: 0 };
  return { posMf: 0, negMf: mf };
}
function emitMfi(sumPos, sumNeg, ready) {
  if (!ready)
    return Number.NaN;
  const total = sumPos + sumNeg;
  if (total === 0)
    return Number.NaN;
  return 100 * sumPos / total;
}
function mfi(slotId, length, opts) {
  const ctx = getCtx64();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot58(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const offset = opts?.offset ?? 0;
  const bar = ctx.stream.bar;
  const high = +bar.high;
  const low = +bar.low;
  const close2 = +bar.close;
  const volume = +bar.volume;
  const tp = (high + low + close2) / 3;
  const { posMf, negMf } = bucketMf(tp, slot.prevTp, volume);
  const hasComparison = Number.isFinite(slot.prevTp);
  if (ctx.isTick) {
    const ready = slot.posMfWindow.length === slot.length;
    if (!ready || !hasComparison) {
      slot.outBuffer.replaceHead(Number.NaN);
      return viewForOffset16(slot, offset);
    }
    const headPos = slot.posMfWindow.at(0);
    const headNeg = slot.negMfWindow.at(0);
    const hypPos = slot.sumPosMf - headPos + posMf;
    const hypNeg = slot.sumNegMf - headNeg + negMf;
    slot.outBuffer.replaceHead(emitMfi(hypPos, hypNeg, true));
    return viewForOffset16(slot, offset);
  }
  if (hasComparison) {
    if (slot.posMfWindow.length === slot.length) {
      slot.sumPosMf -= slot.posMfWindow.at(slot.length - 1);
      slot.sumNegMf -= slot.negMfWindow.at(slot.length - 1);
    }
    slot.posMfWindow.append(posMf);
    slot.negMfWindow.append(negMf);
    slot.sumPosMf += posMf;
    slot.sumNegMf += negMf;
  }
  if (Number.isFinite(tp))
    slot.prevTp = tp;
  slot.outBuffer.append(emitMfi(slot.sumPosMf, slot.sumNegMf, slot.posMfWindow.length === slot.length));
  return viewForOffset16(slot, offset);
}

// ../runtime/dist/ta/momentum.js
function getCtx65() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.momentum called outside an active script step");
  }
  return ctx;
}
function momentum(slotId, source, length, _opts) {
  const ctx = getCtx65();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = { series: null };
    ctx.stream.taSlots.set(slotId, slot);
  }
  const sub = change(`${slotId}/change`, source, { length });
  if (slot.series === null)
    slot.series = sub;
  return slot.series;
}

// ../runtime/dist/ta/netVolume.js
function getCtx66() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.netVolume called outside an active script step");
  }
  return ctx;
}
function initSlot59(capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    shiftedViews: /* @__PURE__ */ new Map(),
    cumNetVol: 0,
    prevClose: Number.NaN,
    prevClosedCumNetVol: 0,
    prevClosedPrevClose: Number.NaN
  };
}
function viewForOffset17(slot, offset) {
  if (offset === 0)
    return slot.series;
  let view = slot.shiftedViews.get(offset);
  if (view === void 0) {
    view = makeShiftedSeriesView(slot.outBuffer, offset);
    slot.shiftedViews.set(offset, view);
  }
  return view;
}
function signOfDelta(delta) {
  if (delta > 0)
    return 1;
  if (delta < 0)
    return -1;
  return 0;
}
function fold2(inCum, inPrevClose, close2, volume) {
  if (!Number.isFinite(close2)) {
    return { cum: inCum, prevClose: inPrevClose };
  }
  if (!Number.isFinite(inPrevClose)) {
    return { cum: inCum, prevClose: close2 };
  }
  if (!Number.isFinite(volume)) {
    return { cum: inCum, prevClose: close2 };
  }
  const direction = signOfDelta(close2 - inPrevClose);
  return { cum: inCum + direction * volume, prevClose: close2 };
}
function netVolume(slotId, opts) {
  const ctx = getCtx66();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot59(ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const offset = opts?.offset ?? 0;
  const bar = ctx.stream.bar;
  const close2 = +bar.close;
  const volume = +bar.volume;
  if (ctx.isTick) {
    const next2 = fold2(slot.prevClosedCumNetVol, slot.prevClosedPrevClose, close2, volume);
    slot.outBuffer.replaceHead(next2.cum);
    return viewForOffset17(slot, offset);
  }
  slot.prevClosedCumNetVol = slot.cumNetVol;
  slot.prevClosedPrevClose = slot.prevClose;
  const next = fold2(slot.cumNetVol, slot.prevClose, close2, volume);
  slot.cumNetVol = next.cum;
  slot.prevClose = next.prevClose;
  slot.outBuffer.append(slot.cumNetVol);
  return viewForOffset17(slot, offset);
}

// ../runtime/dist/ta/nvi.js
var SEED_VALUE = 1e3;
function getCtx67() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.nvi called outside an active script step");
  }
  return ctx;
}
function initSlot60(capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    shiftedViews: /* @__PURE__ */ new Map(),
    value: SEED_VALUE,
    prevClose: Number.NaN,
    prevVolume: Number.NaN,
    prevClosedValue: SEED_VALUE,
    prevClosedPrevClose: Number.NaN,
    prevClosedPrevVolume: Number.NaN
  };
}
function viewForOffset18(slot, offset) {
  if (offset === 0)
    return slot.series;
  let view = slot.shiftedViews.get(offset);
  if (view === void 0) {
    view = makeShiftedSeriesView(slot.outBuffer, offset);
    slot.shiftedViews.set(offset, view);
  }
  return view;
}
function safeVol3(volume) {
  return Number.isFinite(volume) ? volume : 0;
}
function fold3(inValue, inPrevClose, inPrevVolume, close2, volume) {
  if (!Number.isFinite(close2)) {
    return { value: inValue, prevClose: inPrevClose, prevVolume: inPrevVolume };
  }
  const v = safeVol3(volume);
  if (!Number.isFinite(inPrevClose)) {
    return { value: inValue, prevClose: close2, prevVolume: v };
  }
  const pv = safeVol3(inPrevVolume);
  const shouldUpdate = v < pv;
  if (!shouldUpdate || inPrevClose === 0) {
    return { value: inValue, prevClose: close2, prevVolume: v };
  }
  const next = inValue * (1 + (close2 - inPrevClose) / inPrevClose);
  return { value: next, prevClose: close2, prevVolume: v };
}
function nvi(slotId, opts) {
  const ctx = getCtx67();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot60(ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const offset = opts?.offset ?? 0;
  const bar = ctx.stream.bar;
  const close2 = +bar.close;
  const volume = +bar.volume;
  if (ctx.isTick) {
    const next2 = fold3(slot.prevClosedValue, slot.prevClosedPrevClose, slot.prevClosedPrevVolume, close2, volume);
    slot.outBuffer.replaceHead(next2.value);
    return viewForOffset18(slot, offset);
  }
  slot.prevClosedValue = slot.value;
  slot.prevClosedPrevClose = slot.prevClose;
  slot.prevClosedPrevVolume = slot.prevVolume;
  const next = fold3(slot.value, slot.prevClose, slot.prevVolume, close2, volume);
  slot.value = next.value;
  slot.prevClose = next.prevClose;
  slot.prevVolume = next.prevVolume;
  slot.outBuffer.append(slot.value);
  return viewForOffset18(slot, offset);
}

// ../runtime/dist/ta/nz.js
function nz2(value, replacement) {
  if (Number.isNaN(value))
    return replacement ?? 0;
  return value;
}

// ../runtime/dist/ta/obv.js
function getCtx68() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.obv called outside an active script step");
  }
  return ctx;
}
function initSlot61(capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    cumObv: 0,
    prevClose: Number.NaN,
    prevClosedCumObv: 0,
    prevClosedPrevClose: Number.NaN
  };
}
function signOfDelta2(delta) {
  if (delta > 0)
    return 1;
  if (delta < 0)
    return -1;
  return 0;
}
function fold4(inCumObv, inPrevClose, close2, volume) {
  if (!Number.isFinite(close2)) {
    return { cumObv: inCumObv, prevClose: inPrevClose };
  }
  if (!Number.isFinite(inPrevClose)) {
    return { cumObv: inCumObv, prevClose: close2 };
  }
  if (!Number.isFinite(volume)) {
    return { cumObv: inCumObv, prevClose: close2 };
  }
  const direction = signOfDelta2(close2 - inPrevClose);
  return { cumObv: inCumObv + direction * volume, prevClose: close2 };
}
function obv(slotId, _opts) {
  const ctx = getCtx68();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot61(ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const bar = ctx.stream.bar;
  const close2 = +bar.close;
  const volume = +bar.volume;
  if (ctx.isTick) {
    const next2 = fold4(slot.prevClosedCumObv, slot.prevClosedPrevClose, close2, volume);
    slot.outBuffer.replaceHead(next2.cumObv);
    return slot.series;
  }
  slot.prevClosedCumObv = slot.cumObv;
  slot.prevClosedPrevClose = slot.prevClose;
  const next = fold4(slot.cumObv, slot.prevClose, close2, volume);
  slot.cumObv = next.cumObv;
  slot.prevClose = next.prevClose;
  slot.outBuffer.append(slot.cumObv);
  return slot.series;
}

// ../runtime/dist/ta/pivotsHighLow.js
var DEFAULT_LEFT = 4;
var DEFAULT_RIGHT = 4;
var MAX_TRACKED_PIVOTS = 64;
function resolveLength(side, shared, fallback2) {
  return side ?? shared ?? fallback2;
}
function getCtx69() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.pivotsHighLow called outside an active script step");
  }
  return ctx;
}
function initSlot62(capacity, highLeftLength, highRightLength, lowLeftLength, lowRightLength, breakRule) {
  const highBuffer = new Float64RingBuffer(capacity);
  const lowBuffer = new Float64RingBuffer(capacity);
  const lastHighBuffer = new Float64RingBuffer(capacity);
  const lastLowBuffer = new Float64RingBuffer(capacity);
  const nearestUnbrokenHighBuffer = new Float64RingBuffer(capacity);
  const nearestUnbrokenLowBuffer = new Float64RingBuffer(capacity);
  const unbrokenHighBreakBuffer = new RingBuffer(capacity);
  const unbrokenLowBreakBuffer = new RingBuffer(capacity);
  const highWindowSize = highLeftLength + highRightLength + 1;
  const lowWindowSize = lowLeftLength + lowRightLength + 1;
  return {
    outputs: Object.freeze({
      high: makeSeriesView(highBuffer),
      low: makeSeriesView(lowBuffer),
      lastHigh: makeSeriesView(lastHighBuffer),
      lastLow: makeSeriesView(lastLowBuffer),
      nearestUnbrokenHigh: makeSeriesView(nearestUnbrokenHighBuffer),
      nearestUnbrokenLow: makeSeriesView(nearestUnbrokenLowBuffer),
      unbrokenHighBreak: makeSeriesView(unbrokenHighBreakBuffer),
      unbrokenLowBreak: makeSeriesView(unbrokenLowBreakBuffer)
    }),
    highBuffer,
    lowBuffer,
    lastHighBuffer,
    lastLowBuffer,
    nearestUnbrokenHighBuffer,
    nearestUnbrokenLowBuffer,
    unbrokenHighBreakBuffer,
    unbrokenLowBreakBuffer,
    highLeftLength,
    highRightLength,
    lowLeftLength,
    lowRightLength,
    breakRule,
    highWindow: new Float64RingBuffer(highWindowSize),
    lowWindow: new Float64RingBuffer(lowWindowSize),
    barCount: 0,
    lastConfirmedHigh: Number.NaN,
    lastConfirmedLow: Number.NaN,
    unbrokenHighs: [],
    unbrokenLows: [],
    prevClosedLastHigh: Number.NaN,
    prevClosedLastLow: Number.NaN,
    prevClosedUnbrokenHighs: [],
    prevClosedUnbrokenLows: []
  };
}
function evaluateUnbrokenBreaks(levels, probe, side) {
  if (levels.length === 0 || !Number.isFinite(probe)) {
    return { remaining: levels.slice(), broken: false };
  }
  const remaining = [];
  let broken = false;
  for (let i = 0; i < levels.length; i += 1) {
    const level = levels[i];
    const isBroken = side === "high" ? probe > level : probe < level;
    if (isBroken) {
      broken = true;
    } else {
      remaining.push(level);
    }
  }
  return { remaining, broken };
}
function pushBounded(levels, value) {
  levels.push(value);
  if (levels.length > MAX_TRACKED_PIVOTS) {
    levels.shift();
  }
}
function findNearestUnbrokenHigh(levels, close2) {
  if (levels.length === 0 || !Number.isFinite(close2))
    return Number.NaN;
  let bestAbove = Number.POSITIVE_INFINITY;
  let lowest2 = Number.POSITIVE_INFINITY;
  for (let i = 0; i < levels.length; i += 1) {
    const level = levels[i];
    if (level < lowest2)
      lowest2 = level;
    if (level >= close2 && level < bestAbove)
      bestAbove = level;
  }
  return bestAbove !== Number.POSITIVE_INFINITY ? bestAbove : lowest2;
}
function findNearestUnbrokenLow(levels, close2) {
  if (levels.length === 0 || !Number.isFinite(close2))
    return Number.NaN;
  let bestBelow = Number.NEGATIVE_INFINITY;
  let highest2 = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < levels.length; i += 1) {
    const level = levels[i];
    if (level > highest2)
      highest2 = level;
    if (level <= close2 && level > bestBelow)
      bestBelow = level;
  }
  return bestBelow !== Number.NEGATIVE_INFINITY ? bestBelow : highest2;
}
function scanUpPivot(highWindow, headHigh, leftLength, rightLength) {
  return confirmedPivot((age) => age === 0 && rightLength !== 0 ? headHigh : highWindow.at(age), leftLength, rightLength, "high");
}
function scanDownPivot(lowWindow, headLow, leftLength, rightLength) {
  return confirmedPivot((age) => age === 0 && rightLength !== 0 ? headLow : lowWindow.at(age), leftLength, rightLength, "low");
}
function pivotsHighLow(slotId, opts) {
  const ctx = getCtx69();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    const highLeftLength = resolveLength(opts?.highLeftLength, opts?.leftLength, DEFAULT_LEFT);
    const highRightLength = resolveLength(opts?.highRightLength, opts?.rightLength, DEFAULT_RIGHT);
    const lowLeftLength = resolveLength(opts?.lowLeftLength, opts?.leftLength, DEFAULT_LEFT);
    const lowRightLength = resolveLength(opts?.lowRightLength, opts?.rightLength, DEFAULT_RIGHT);
    const breakRule = opts?.breakRule === "close" ? "close" : "wick";
    slot = initSlot62(ctx.stream.ohlcv.close.capacity, highLeftLength, highRightLength, lowLeftLength, lowRightLength, breakRule);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const bar = ctx.stream.bar;
  const high = +bar.high;
  const low = +bar.low;
  const close2 = +bar.close;
  const breakHigh = slot.breakRule === "close" ? close2 : high;
  const breakLow = slot.breakRule === "close" ? close2 : low;
  const highWindowSize = slot.highLeftLength + slot.highRightLength + 1;
  const lowWindowSize = slot.lowLeftLength + slot.lowRightLength + 1;
  if (ctx.isTick) {
    const highBreak = evaluateUnbrokenBreaks(slot.prevClosedUnbrokenHighs, breakHigh, "high");
    const lowBreak = evaluateUnbrokenBreaks(slot.prevClosedUnbrokenLows, breakLow, "low");
    const confirmedHigh = slot.barCount < highWindowSize ? Number.NaN : scanUpPivot(slot.highWindow, high, slot.highLeftLength, slot.highRightLength);
    const confirmedLow = slot.barCount < lowWindowSize ? Number.NaN : scanDownPivot(slot.lowWindow, low, slot.lowLeftLength, slot.lowRightLength);
    const lastHigh = Number.isFinite(confirmedHigh) ? confirmedHigh : slot.prevClosedLastHigh;
    const lastLow = Number.isFinite(confirmedLow) ? confirmedLow : slot.prevClosedLastLow;
    if (Number.isFinite(confirmedHigh)) {
      pushBounded(highBreak.remaining, confirmedHigh);
    }
    if (Number.isFinite(confirmedLow)) {
      pushBounded(lowBreak.remaining, confirmedLow);
    }
    slot.highBuffer.replaceHead(confirmedHigh);
    slot.lowBuffer.replaceHead(confirmedLow);
    slot.lastHighBuffer.replaceHead(lastHigh);
    slot.lastLowBuffer.replaceHead(lastLow);
    slot.nearestUnbrokenHighBuffer.replaceHead(findNearestUnbrokenHigh(highBreak.remaining, close2));
    slot.nearestUnbrokenLowBuffer.replaceHead(findNearestUnbrokenLow(lowBreak.remaining, close2));
    slot.unbrokenHighBreakBuffer.replaceHead(highBreak.broken);
    slot.unbrokenLowBreakBuffer.replaceHead(lowBreak.broken);
  } else {
    slot.prevClosedLastHigh = slot.lastConfirmedHigh;
    slot.prevClosedLastLow = slot.lastConfirmedLow;
    slot.prevClosedUnbrokenHighs = slot.unbrokenHighs;
    slot.prevClosedUnbrokenLows = slot.unbrokenLows;
    slot.highWindow.append(high);
    slot.lowWindow.append(low);
    slot.barCount += 1;
    const highBreak = evaluateUnbrokenBreaks(slot.unbrokenHighs, breakHigh, "high");
    const lowBreak = evaluateUnbrokenBreaks(slot.unbrokenLows, breakLow, "low");
    slot.unbrokenHighs = highBreak.remaining;
    slot.unbrokenLows = lowBreak.remaining;
    const confirmedHigh = slot.barCount < highWindowSize ? Number.NaN : scanUpPivot(slot.highWindow, slot.highWindow.at(0), slot.highLeftLength, slot.highRightLength);
    const confirmedLow = slot.barCount < lowWindowSize ? Number.NaN : scanDownPivot(slot.lowWindow, slot.lowWindow.at(0), slot.lowLeftLength, slot.lowRightLength);
    if (Number.isFinite(confirmedHigh)) {
      slot.lastConfirmedHigh = confirmedHigh;
      pushBounded(slot.unbrokenHighs, confirmedHigh);
    }
    if (Number.isFinite(confirmedLow)) {
      slot.lastConfirmedLow = confirmedLow;
      pushBounded(slot.unbrokenLows, confirmedLow);
    }
    slot.highBuffer.append(confirmedHigh);
    slot.lowBuffer.append(confirmedLow);
    slot.lastHighBuffer.append(slot.lastConfirmedHigh);
    slot.lastLowBuffer.append(slot.lastConfirmedLow);
    slot.nearestUnbrokenHighBuffer.append(findNearestUnbrokenHigh(slot.unbrokenHighs, close2));
    slot.nearestUnbrokenLowBuffer.append(findNearestUnbrokenLow(slot.unbrokenLows, close2));
    slot.unbrokenHighBreakBuffer.append(highBreak.broken);
    slot.unbrokenLowBreakBuffer.append(lowBreak.broken);
  }
  return slot.outputs;
}

// ../runtime/dist/ta/pivotsStandard.js
var DEFAULT_SYSTEM = "classic";
var MS_PER_DAY2 = 864e5;
var NAN = Number.NaN;
function getCtx70() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.pivotsStandard called outside an active script step");
  }
  return ctx;
}
function makeNaNLevels() {
  return { pp: NAN, r1: NAN, s1: NAN, r2: NAN, s2: NAN, r3: NAN, s3: NAN };
}
function classic(h, l, c) {
  const p = (h + l + c) / 3;
  const range = h - l;
  return {
    pp: p,
    r1: 2 * p - l,
    s1: 2 * p - h,
    r2: p + range,
    s2: p - range,
    r3: p + 2 * range,
    s3: p - 2 * range
  };
}
function fibonacci(h, l, c) {
  const p = (h + l + c) / 3;
  const range = h - l;
  return {
    pp: p,
    r1: p + 0.382 * range,
    s1: p - 0.382 * range,
    r2: p + 0.618 * range,
    s2: p - 0.618 * range,
    r3: p + range,
    s3: p - range
  };
}
function camarilla(h, l, c) {
  const p = (h + l + c) / 3;
  const range = h - l;
  return {
    pp: p,
    r1: c + 1.1 * range / 12,
    s1: c - 1.1 * range / 12,
    r2: c + 1.1 * range / 6,
    s2: c - 1.1 * range / 6,
    r3: c + 1.1 * range / 4,
    s3: c - 1.1 * range / 4
  };
}
function woodie(h, l, c) {
  const p = (h + l + 2 * c) / 4;
  const range = h - l;
  return {
    pp: p,
    r1: 2 * p - l,
    s1: 2 * p - h,
    r2: p + range,
    s2: p - range,
    r3: h + 2 * (p - l),
    s3: l - 2 * (h - p)
  };
}
var FORMULA_DISPATCH = Object.freeze({
  classic,
  fibonacci,
  camarilla,
  woodie
});
function computeLevels(slot) {
  return computeLevelsFrom(slot.prevDayHigh, slot.prevDayLow, slot.prevDayClose, slot.system);
}
function computeLevelsFrom(prevHigh, prevLow, prevClose, system) {
  if (!Number.isFinite(prevHigh) || !Number.isFinite(prevLow) || !Number.isFinite(prevClose)) {
    return makeNaNLevels();
  }
  return FORMULA_DISPATCH[system](prevHigh, prevLow, prevClose);
}
function initSlot63(capacity, system) {
  const ppBuffer = new Float64RingBuffer(capacity);
  const r1Buffer = new Float64RingBuffer(capacity);
  const s1Buffer = new Float64RingBuffer(capacity);
  const r2Buffer = new Float64RingBuffer(capacity);
  const s2Buffer = new Float64RingBuffer(capacity);
  const r3Buffer = new Float64RingBuffer(capacity);
  const s3Buffer = new Float64RingBuffer(capacity);
  return {
    outputs: Object.freeze({
      pp: makeSeriesView(ppBuffer),
      r1: makeSeriesView(r1Buffer),
      s1: makeSeriesView(s1Buffer),
      r2: makeSeriesView(r2Buffer),
      s2: makeSeriesView(s2Buffer),
      r3: makeSeriesView(r3Buffer),
      s3: makeSeriesView(s3Buffer)
    }),
    ppBuffer,
    r1Buffer,
    s1Buffer,
    r2Buffer,
    s2Buffer,
    r3Buffer,
    s3Buffer,
    system,
    barCount: 0,
    currentDayKey: 0,
    currentDayHigh: NAN,
    currentDayLow: NAN,
    currentDayClose: NAN,
    prevDayHigh: NAN,
    prevDayLow: NAN,
    prevDayClose: NAN,
    prevClosedBarCount: 0,
    prevClosedCurrentDayKey: 0,
    prevClosedCurrentDayHigh: NAN,
    prevClosedCurrentDayLow: NAN,
    prevClosedCurrentDayClose: NAN,
    prevClosedPrevDayHigh: NAN,
    prevClosedPrevDayLow: NAN,
    prevClosedPrevDayClose: NAN
  };
}
function snapshot(slot) {
  slot.prevClosedBarCount = slot.barCount;
  slot.prevClosedCurrentDayKey = slot.currentDayKey;
  slot.prevClosedCurrentDayHigh = slot.currentDayHigh;
  slot.prevClosedCurrentDayLow = slot.currentDayLow;
  slot.prevClosedCurrentDayClose = slot.currentDayClose;
  slot.prevClosedPrevDayHigh = slot.prevDayHigh;
  slot.prevClosedPrevDayLow = slot.prevDayLow;
  slot.prevClosedPrevDayClose = slot.prevDayClose;
}
function safeMax(acc, x) {
  if (!Number.isFinite(x))
    return acc;
  if (!Number.isFinite(acc))
    return x;
  return x > acc ? x : acc;
}
function safeMin(acc, x) {
  if (!Number.isFinite(x))
    return acc;
  if (!Number.isFinite(acc))
    return x;
  return x < acc ? x : acc;
}
function emitLevels(slot, levels, isTick) {
  if (isTick) {
    slot.ppBuffer.replaceHead(levels.pp);
    slot.r1Buffer.replaceHead(levels.r1);
    slot.s1Buffer.replaceHead(levels.s1);
    slot.r2Buffer.replaceHead(levels.r2);
    slot.s2Buffer.replaceHead(levels.s2);
    slot.r3Buffer.replaceHead(levels.r3);
    slot.s3Buffer.replaceHead(levels.s3);
  } else {
    slot.ppBuffer.append(levels.pp);
    slot.r1Buffer.append(levels.r1);
    slot.s1Buffer.append(levels.s1);
    slot.r2Buffer.append(levels.r2);
    slot.s2Buffer.append(levels.s2);
    slot.r3Buffer.append(levels.r3);
    slot.s3Buffer.append(levels.s3);
  }
}
function closeStep3(slot, time3, high, low, close2) {
  const dayKey = Math.floor(time3 / MS_PER_DAY2);
  snapshot(slot);
  if (slot.barCount === 0) {
    slot.barCount = 1;
    slot.currentDayKey = dayKey;
    slot.currentDayHigh = high;
    slot.currentDayLow = low;
    slot.currentDayClose = close2;
    return makeNaNLevels();
  }
  if (dayKey !== slot.currentDayKey) {
    slot.prevDayHigh = slot.currentDayHigh;
    slot.prevDayLow = slot.currentDayLow;
    slot.prevDayClose = slot.currentDayClose;
    slot.currentDayKey = dayKey;
    slot.currentDayHigh = high;
    slot.currentDayLow = low;
    slot.currentDayClose = close2;
  } else {
    slot.currentDayHigh = safeMax(slot.currentDayHigh, high);
    slot.currentDayLow = safeMin(slot.currentDayLow, low);
    if (Number.isFinite(close2))
      slot.currentDayClose = close2;
  }
  slot.barCount += 1;
  return computeLevels(slot);
}
function tickStep2(slot, time3, _high, _low, _close) {
  if (slot.prevClosedBarCount === 0) {
    return makeNaNLevels();
  }
  const dayKey = Math.floor(time3 / MS_PER_DAY2);
  const snapKey = slot.prevClosedCurrentDayKey;
  const snapPrevHigh = slot.prevClosedPrevDayHigh;
  const snapPrevLow = slot.prevClosedPrevDayLow;
  const snapPrevClose = slot.prevClosedPrevDayClose;
  if (dayKey !== snapKey) {
    return computeLevelsFrom(slot.prevClosedCurrentDayHigh, slot.prevClosedCurrentDayLow, slot.prevClosedCurrentDayClose, slot.system);
  }
  return computeLevelsFrom(snapPrevHigh, snapPrevLow, snapPrevClose, slot.system);
}
function pivotsStandard(slotId, opts) {
  const ctx = getCtx70();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    const system = opts?.system ?? DEFAULT_SYSTEM;
    slot = initSlot63(ctx.stream.ohlcv.close.capacity, system);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const bar = ctx.stream.bar;
  const high = +bar.high;
  const low = +bar.low;
  const close2 = +bar.close;
  if (ctx.isTick) {
    const levels = tickStep2(slot, bar.time, high, low, close2);
    emitLevels(slot, levels, true);
  } else {
    const levels = closeStep3(slot, bar.time, high, low, close2);
    emitLevels(slot, levels, false);
  }
  return slot.outputs;
}

// ../runtime/dist/ta/pmo.js
var DEFAULT_FIRST = 35;
var DEFAULT_SECOND = 20;
var DEFAULT_SIGNAL2 = 10;
function makeSwenlinState(length) {
  return {
    alpha: 2 / length,
    length,
    seedSum: 0,
    seedCount: 0,
    prevClosedEma: Number.NaN
  };
}
function swenlinClose(state2, src) {
  if (!Number.isFinite(src)) {
    return state2.prevClosedEma;
  }
  if (state2.seedCount < state2.length) {
    state2.seedSum += src;
    state2.seedCount += 1;
    if (state2.seedCount < state2.length) {
      state2.prevClosedEma = Number.NaN;
      return Number.NaN;
    }
    const seedValue = state2.seedSum / state2.length;
    state2.prevClosedEma = seedValue;
    return seedValue;
  }
  const prev = state2.prevClosedEma;
  const next = src * state2.alpha + prev * (1 - state2.alpha);
  state2.prevClosedEma = next;
  return next;
}
function swenlinTick(state2, src) {
  if (!Number.isFinite(src))
    return state2.prevClosedEma;
  if (state2.seedCount < state2.length) {
    const nextSum = state2.seedSum + src;
    const nextCount = state2.seedCount + 1;
    if (nextCount < state2.length)
      return Number.NaN;
    return nextSum / state2.length;
  }
  return src * state2.alpha + state2.prevClosedEma * (1 - state2.alpha);
}
function getCtx71() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.pmo called outside an active script step");
  }
  return ctx;
}
function resultForOffset7(slot, offset) {
  if (offset === 0)
    return slot.result;
  let cached = slot.shiftedResults.get(offset);
  if (cached === void 0) {
    cached = Object.freeze({
      pmo: makeShiftedSeriesView(slot.pmoBuf, offset),
      signal: makeShiftedSeriesView(slot.signalBuf, offset)
    });
    slot.shiftedResults.set(offset, cached);
  }
  return cached;
}
function computeRoc1(src, prevSrc) {
  if (!Number.isFinite(src) || !Number.isFinite(prevSrc) || prevSrc === 0) {
    return Number.NaN;
  }
  return (src / prevSrc - 1) * 1e3;
}
function pmo(slotId, source, opts) {
  const ctx = getCtx71();
  const firstSmoothing = opts?.firstSmoothing ?? DEFAULT_FIRST;
  const secondSmoothing = opts?.secondSmoothing ?? DEFAULT_SECOND;
  const signalLength = opts?.signalLength ?? DEFAULT_SIGNAL2;
  const offset = opts?.offset ?? 0;
  const signalSlotId = `${slotId}/signal`;
  const isTick = ctx.isTick;
  const src = readSourceValue(source);
  let slot = ctx.stream.taSlots.get(slotId);
  const prevForRoc = isTick ? (
    /* c8 ignore next */
    slot?.prevClosedSrc ?? Number.NaN
  ) : slot?.prevSrc ?? Number.NaN;
  const roc1 = computeRoc1(src, prevForRoc);
  if (slot === void 0) {
    const pmoBuf = new Float64RingBuffer(ctx.stream.ohlcv.close.capacity);
    const stage1 = makeSwenlinState(firstSmoothing);
    const stage2 = makeSwenlinState(secondSmoothing);
    const stage1Value2 = swenlinClose(stage1, roc1);
    const scaled2 = Number.isFinite(stage1Value2) ? stage1Value2 * 10 : Number.NaN;
    const stage2Value = swenlinClose(stage2, scaled2);
    pmoBuf.append(stage2Value);
    const signalSeries = ema(signalSlotId, stage2Value, signalLength);
    const emaSlot = ctx.stream.taSlots.get(signalSlotId);
    slot = {
      result: Object.freeze({
        pmo: makeSeriesView(pmoBuf),
        signal: signalSeries
      }),
      pmoBuf,
      signalBuf: emaSlot.outBuffer,
      shiftedResults: /* @__PURE__ */ new Map(),
      stage1,
      stage2,
      prevSrc: src,
      prevClosedSrc: Number.NaN
    };
    ctx.stream.taSlots.set(slotId, slot);
    return resultForOffset7(slot, offset);
  }
  const stage1Value = isTick ? swenlinTick(slot.stage1, roc1) : swenlinClose(slot.stage1, roc1);
  const scaled = Number.isFinite(stage1Value) ? stage1Value * 10 : Number.NaN;
  const pmoValue = isTick ? swenlinTick(slot.stage2, scaled) : swenlinClose(slot.stage2, scaled);
  void ema(signalSlotId, pmoValue, signalLength);
  if (isTick) {
    slot.pmoBuf.replaceHead(pmoValue);
  } else {
    slot.pmoBuf.append(pmoValue);
    slot.prevClosedSrc = slot.prevSrc;
    slot.prevSrc = src;
  }
  return resultForOffset7(slot, offset);
}

// ../runtime/dist/ta/ppo.js
var DEFAULT_FAST4 = 12;
var DEFAULT_SLOW4 = 26;
var DEFAULT_SIGNAL3 = 9;
function getCtx72() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.ppo called outside an active script step");
  }
  return ctx;
}
function initSlot64(capacity, signalSeries, signalBuf) {
  const ppoBuf = new Float64RingBuffer(capacity);
  const histBuf = new Float64RingBuffer(capacity);
  return {
    result: Object.freeze({
      ppo: makeSeriesView(ppoBuf),
      signal: signalSeries,
      hist: makeSeriesView(histBuf)
    }),
    ppoBuf,
    histBuf,
    signalBuf,
    shiftedResults: /* @__PURE__ */ new Map()
  };
}
function resultForOffset8(slot, offset) {
  if (offset === 0)
    return slot.result;
  let cached = slot.shiftedResults.get(offset);
  if (cached === void 0) {
    cached = Object.freeze({
      ppo: makeShiftedSeriesView(slot.ppoBuf, offset),
      signal: makeShiftedSeriesView(slot.signalBuf, offset),
      hist: makeShiftedSeriesView(slot.histBuf, offset)
    });
    slot.shiftedResults.set(offset, cached);
  }
  return cached;
}
function ppoValue(fast, slow) {
  if (!Number.isFinite(fast) || !Number.isFinite(slow) || slow === 0)
    return Number.NaN;
  return 100 * (fast - slow) / slow;
}
function ppo(slotId, source, opts) {
  const ctx = getCtx72();
  const fastLength = opts?.fastLength ?? DEFAULT_FAST4;
  const slowLength = opts?.slowLength ?? DEFAULT_SLOW4;
  const signalLength = opts?.signalLength ?? DEFAULT_SIGNAL3;
  const offset = opts?.offset ?? 0;
  const signalSlotId = `${slotId}/signal`;
  const src = readSourceValue(source);
  const fastSeries = ema(`${slotId}/fast`, src, fastLength);
  const slowSeries = ema(`${slotId}/slow`, src, slowLength);
  const pv = ppoValue(fastSeries.current, slowSeries.current);
  const signalSeries = ema(signalSlotId, pv, signalLength);
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    const emaSlot = ctx.stream.taSlots.get(signalSlotId);
    slot = initSlot64(ctx.stream.ohlcv.close.capacity, signalSeries, emaSlot.outBuffer);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const sig = signalSeries.current;
  const histValue = Number.isFinite(pv) && Number.isFinite(sig) ? pv - sig : Number.NaN;
  if (ctx.isTick) {
    slot.ppoBuf.replaceHead(pv);
    slot.histBuf.replaceHead(histValue);
  } else {
    slot.ppoBuf.append(pv);
    slot.histBuf.append(histValue);
  }
  return resultForOffset8(slot, offset);
}

// ../runtime/dist/ta/psar.js
var DEFAULT_ACC_START = 0.02;
var DEFAULT_ACC_STEP = 0.02;
var DEFAULT_ACC_MAX = 0.2;
var TREND_UP = 1;
var TREND_DOWN = -1;
function getCtx73() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.psar called outside an active script step");
  }
  return ctx;
}
function initSlot65(capacity, accStart, accStep, accMax) {
  const sarBuffer = new Float64RingBuffer(capacity);
  const directionBuffer = new Float64RingBuffer(capacity);
  return {
    outputs: Object.freeze({
      sar: makeSeriesView(sarBuffer),
      direction: makeSeriesView(directionBuffer)
    }),
    sarBuffer,
    directionBuffer,
    accStart,
    accStep,
    accMax,
    barCount: 0,
    trend: TREND_UP,
    ep: Number.NaN,
    af: accStart,
    sar: Number.NaN,
    prevHigh: Number.NaN,
    prevLow: Number.NaN,
    priorHigh: Number.NaN,
    priorLow: Number.NaN,
    prevClose: Number.NaN,
    prevClosedTrend: TREND_UP,
    prevClosedEp: Number.NaN,
    prevClosedAf: accStart,
    prevClosedSar: Number.NaN,
    prevClosedPrevHigh: Number.NaN,
    prevClosedPrevLow: Number.NaN,
    prevClosedPriorHigh: Number.NaN,
    prevClosedPriorLow: Number.NaN,
    prevClosedPrevClose: Number.NaN,
    prevClosedBarCount: 0
  };
}
function snapshot2(slot) {
  slot.prevClosedTrend = slot.trend;
  slot.prevClosedEp = slot.ep;
  slot.prevClosedAf = slot.af;
  slot.prevClosedSar = slot.sar;
  slot.prevClosedPrevHigh = slot.prevHigh;
  slot.prevClosedPrevLow = slot.prevLow;
  slot.prevClosedPriorHigh = slot.priorHigh;
  slot.prevClosedPriorLow = slot.priorLow;
  slot.prevClosedPrevClose = slot.prevClose;
  slot.prevClosedBarCount = slot.barCount;
}
function recurrenceStep(prevTrend, prevEp, prevAf, prevSar, prevHigh, prevLow, priorHigh, priorLow, high, low, accStart, accStep, accMax) {
  let candidateSar = prevSar + prevAf * (prevEp - prevSar);
  if (prevTrend === TREND_UP) {
    const lowerBound = Math.min(prevLow, priorLow);
    if (candidateSar > lowerBound)
      candidateSar = lowerBound;
    if (low <= candidateSar) {
      return { trend: TREND_DOWN, ep: low, af: accStart, sar: prevEp };
    }
    let ep2 = prevEp;
    let af2 = prevAf;
    if (high > prevEp) {
      ep2 = high;
      af2 = Math.min(prevAf + accStep, accMax);
    }
    return { trend: TREND_UP, ep: ep2, af: af2, sar: candidateSar };
  }
  const upperBound = Math.max(prevHigh, priorHigh);
  if (candidateSar < upperBound)
    candidateSar = upperBound;
  if (high >= candidateSar) {
    return { trend: TREND_UP, ep: high, af: accStart, sar: prevEp };
  }
  let ep = prevEp;
  let af = prevAf;
  if (low < prevEp) {
    ep = low;
    af = Math.min(prevAf + accStep, accMax);
  }
  return { trend: TREND_DOWN, ep, af, sar: candidateSar };
}
function closeStep4(slot, high, low, close2) {
  if (!Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close2)) {
    return { sar: Number.NaN, direction: Number.NaN };
  }
  snapshot2(slot);
  slot.barCount += 1;
  if (slot.prevClosedBarCount === 0) {
    slot.trend = TREND_UP;
    slot.sar = low;
    slot.ep = high;
    slot.af = slot.accStart;
    slot.prevHigh = high;
    slot.prevLow = low;
    slot.priorHigh = high;
    slot.priorLow = low;
    slot.prevClose = close2;
    return { sar: low, direction: TREND_UP };
  }
  if (slot.prevClosedBarCount === 1) {
    const direction = close2 >= slot.prevClose ? TREND_UP : TREND_DOWN;
    slot.trend = direction;
    if (direction === TREND_UP) {
      slot.ep = high;
      slot.sar = slot.prevLow;
    } else {
      slot.ep = low;
      slot.sar = slot.prevHigh;
    }
    slot.af = slot.accStart;
    const step3 = recurrenceStep(slot.trend, slot.ep, slot.af, slot.sar, slot.prevHigh, slot.prevLow, slot.prevHigh, slot.prevLow, high, low, slot.accStart, slot.accStep, slot.accMax);
    slot.trend = step3.trend;
    slot.ep = step3.ep;
    slot.af = step3.af;
    slot.sar = step3.sar;
    slot.priorHigh = slot.prevHigh;
    slot.priorLow = slot.prevLow;
    slot.prevHigh = high;
    slot.prevLow = low;
    slot.prevClose = close2;
    return { sar: step3.sar, direction: step3.trend };
  }
  const step2 = recurrenceStep(slot.trend, slot.ep, slot.af, slot.sar, slot.prevHigh, slot.prevLow, slot.priorHigh, slot.priorLow, high, low, slot.accStart, slot.accStep, slot.accMax);
  slot.trend = step2.trend;
  slot.ep = step2.ep;
  slot.af = step2.af;
  slot.sar = step2.sar;
  slot.priorHigh = slot.prevHigh;
  slot.priorLow = slot.prevLow;
  slot.prevHigh = high;
  slot.prevLow = low;
  slot.prevClose = close2;
  return { sar: step2.sar, direction: step2.trend };
}
function tickStep3(slot, high, low, close2) {
  if (!Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close2)) {
    return { sar: Number.NaN, direction: Number.NaN };
  }
  const seedBarCount = slot.prevClosedBarCount;
  if (seedBarCount === 0) {
    return { sar: low, direction: TREND_UP };
  }
  if (seedBarCount === 1) {
    const direction = close2 >= slot.prevClosedPrevClose ? TREND_UP : TREND_DOWN;
    let ep;
    let sar;
    if (direction === TREND_UP) {
      ep = high;
      sar = slot.prevClosedPrevLow;
    } else {
      ep = low;
      sar = slot.prevClosedPrevHigh;
    }
    const af = slot.accStart;
    const step3 = recurrenceStep(direction, ep, af, sar, slot.prevClosedPrevHigh, slot.prevClosedPrevLow, slot.prevClosedPrevHigh, slot.prevClosedPrevLow, high, low, slot.accStart, slot.accStep, slot.accMax);
    return { sar: step3.sar, direction: step3.trend };
  }
  const step2 = recurrenceStep(slot.prevClosedTrend, slot.prevClosedEp, slot.prevClosedAf, slot.prevClosedSar, slot.prevClosedPrevHigh, slot.prevClosedPrevLow, slot.prevClosedPriorHigh, slot.prevClosedPriorLow, high, low, slot.accStart, slot.accStep, slot.accMax);
  return { sar: step2.sar, direction: step2.trend };
}
function psar(slotId, opts) {
  const ctx = getCtx73();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    const accStart = opts?.accelerationStart ?? DEFAULT_ACC_START;
    const accStep = opts?.accelerationStep ?? DEFAULT_ACC_STEP;
    const accMax = opts?.accelerationMax ?? DEFAULT_ACC_MAX;
    slot = initSlot65(ctx.stream.ohlcv.close.capacity, accStart, accStep, accMax);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const high = +ctx.stream.bar.high;
  const low = +ctx.stream.bar.low;
  const close2 = +ctx.stream.bar.close;
  if (ctx.isTick) {
    const { sar, direction } = tickStep3(slot, high, low, close2);
    slot.sarBuffer.replaceHead(sar);
    slot.directionBuffer.replaceHead(direction);
  } else {
    const { sar, direction } = closeStep4(slot, high, low, close2);
    slot.sarBuffer.append(sar);
    slot.directionBuffer.append(direction);
  }
  return slot.outputs;
}

// ../runtime/dist/ta/pvi.js
var SEED_VALUE2 = 1e3;
function getCtx74() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.pvi called outside an active script step");
  }
  return ctx;
}
function initSlot66(capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    shiftedViews: /* @__PURE__ */ new Map(),
    value: SEED_VALUE2,
    prevClose: Number.NaN,
    prevVolume: Number.NaN,
    prevClosedValue: SEED_VALUE2,
    prevClosedPrevClose: Number.NaN,
    prevClosedPrevVolume: Number.NaN
  };
}
function viewForOffset19(slot, offset) {
  if (offset === 0)
    return slot.series;
  let view = slot.shiftedViews.get(offset);
  if (view === void 0) {
    view = makeShiftedSeriesView(slot.outBuffer, offset);
    slot.shiftedViews.set(offset, view);
  }
  return view;
}
function safeVol4(volume) {
  return Number.isFinite(volume) ? volume : 0;
}
function fold5(inValue, inPrevClose, inPrevVolume, close2, volume) {
  if (!Number.isFinite(close2)) {
    return { value: inValue, prevClose: inPrevClose, prevVolume: inPrevVolume };
  }
  const v = safeVol4(volume);
  if (!Number.isFinite(inPrevClose)) {
    return { value: inValue, prevClose: close2, prevVolume: v };
  }
  const pv = safeVol4(inPrevVolume);
  const shouldUpdate = v > pv;
  if (!shouldUpdate || inPrevClose === 0) {
    return { value: inValue, prevClose: close2, prevVolume: v };
  }
  const next = inValue * (1 + (close2 - inPrevClose) / inPrevClose);
  return { value: next, prevClose: close2, prevVolume: v };
}
function pvi(slotId, opts) {
  const ctx = getCtx74();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot66(ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const offset = opts?.offset ?? 0;
  const bar = ctx.stream.bar;
  const close2 = +bar.close;
  const volume = +bar.volume;
  if (ctx.isTick) {
    const next2 = fold5(slot.prevClosedValue, slot.prevClosedPrevClose, slot.prevClosedPrevVolume, close2, volume);
    slot.outBuffer.replaceHead(next2.value);
    return viewForOffset19(slot, offset);
  }
  slot.prevClosedValue = slot.value;
  slot.prevClosedPrevClose = slot.prevClose;
  slot.prevClosedPrevVolume = slot.prevVolume;
  const next = fold5(slot.value, slot.prevClose, slot.prevVolume, close2, volume);
  slot.value = next.value;
  slot.prevClose = next.prevClose;
  slot.prevVolume = next.prevVolume;
  slot.outBuffer.append(slot.value);
  return viewForOffset19(slot, offset);
}

// ../runtime/dist/ta/pvo.js
var DEFAULT_FAST5 = 12;
var DEFAULT_SLOW5 = 26;
var DEFAULT_SIGNAL4 = 9;
function getCtx75() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.pvo called outside an active script step");
  }
  return ctx;
}
function initSlot67(capacity, signalSeries, signalBuf) {
  const pvoBuf = new Float64RingBuffer(capacity);
  const histBuf = new Float64RingBuffer(capacity);
  return {
    result: Object.freeze({
      pvo: makeSeriesView(pvoBuf),
      signal: signalSeries,
      hist: makeSeriesView(histBuf)
    }),
    pvoBuf,
    histBuf,
    signalBuf,
    shiftedResults: /* @__PURE__ */ new Map()
  };
}
function resultForOffset9(slot, offset) {
  if (offset === 0)
    return slot.result;
  let cached = slot.shiftedResults.get(offset);
  if (cached === void 0) {
    cached = Object.freeze({
      pvo: makeShiftedSeriesView(slot.pvoBuf, offset),
      signal: makeShiftedSeriesView(slot.signalBuf, offset),
      hist: makeShiftedSeriesView(slot.histBuf, offset)
    });
    slot.shiftedResults.set(offset, cached);
  }
  return cached;
}
function pvoValue(fast, slow) {
  if (!Number.isFinite(fast) || !Number.isFinite(slow) || slow === 0)
    return Number.NaN;
  return 100 * (fast - slow) / slow;
}
function pvo(slotId, opts) {
  const ctx = getCtx75();
  const fastLength = opts?.fastLength ?? DEFAULT_FAST5;
  const slowLength = opts?.slowLength ?? DEFAULT_SLOW5;
  const signalLength = opts?.signalLength ?? DEFAULT_SIGNAL4;
  const offset = opts?.offset ?? 0;
  const signalSlotId = `${slotId}/signal`;
  const volume = ctx.stream.bar.volume;
  const fastSeries = ema(`${slotId}/fast`, volume, fastLength);
  const slowSeries = ema(`${slotId}/slow`, volume, slowLength);
  const pv = pvoValue(fastSeries.current, slowSeries.current);
  const signalSeries = ema(signalSlotId, pv, signalLength);
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    const emaSlot = ctx.stream.taSlots.get(signalSlotId);
    slot = initSlot67(ctx.stream.ohlcv.close.capacity, signalSeries, emaSlot.outBuffer);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const sig = signalSeries.current;
  const histValue = Number.isFinite(pv) && Number.isFinite(sig) ? pv - sig : Number.NaN;
  if (ctx.isTick) {
    slot.pvoBuf.replaceHead(pv);
    slot.histBuf.replaceHead(histValue);
  } else {
    slot.pvoBuf.append(pv);
    slot.histBuf.append(histValue);
  }
  return resultForOffset9(slot, offset);
}

// ../runtime/dist/ta/pvt.js
function getCtx76() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.pvt called outside an active script step");
  }
  return ctx;
}
function initSlot68(capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    shiftedViews: /* @__PURE__ */ new Map(),
    cumPvt: 0,
    prevClose: Number.NaN,
    prevClosedCumPvt: 0,
    prevClosedPrevClose: Number.NaN
  };
}
function viewForOffset20(slot, offset) {
  if (offset === 0)
    return slot.series;
  let view = slot.shiftedViews.get(offset);
  if (view === void 0) {
    view = makeShiftedSeriesView(slot.outBuffer, offset);
    slot.shiftedViews.set(offset, view);
  }
  return view;
}
function contribution(prevClose, close2, volume) {
  if (prevClose === 0)
    return Number.NaN;
  const v = Number.isFinite(volume) ? volume : 0;
  return v * (close2 - prevClose) / prevClose;
}
function fold6(inCum, inPrevClose, close2, volume) {
  if (!Number.isFinite(close2)) {
    return { cum: inCum, prevClose: inPrevClose, emit: inCum };
  }
  if (!Number.isFinite(inPrevClose)) {
    return { cum: inCum, prevClose: close2, emit: inCum };
  }
  const c = contribution(inPrevClose, close2, volume);
  if (Number.isNaN(c)) {
    return { cum: inCum, prevClose: close2, emit: Number.NaN };
  }
  const next = inCum + c;
  return { cum: next, prevClose: close2, emit: next };
}
function pvt(slotId, opts) {
  const ctx = getCtx76();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot68(ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const offset = opts?.offset ?? 0;
  const bar = ctx.stream.bar;
  const close2 = +bar.close;
  const volume = +bar.volume;
  if (ctx.isTick) {
    const next2 = fold6(slot.prevClosedCumPvt, slot.prevClosedPrevClose, close2, volume);
    slot.outBuffer.replaceHead(next2.emit);
    return viewForOffset20(slot, offset);
  }
  slot.prevClosedCumPvt = slot.cumPvt;
  slot.prevClosedPrevClose = slot.prevClose;
  const next = fold6(slot.cumPvt, slot.prevClose, close2, volume);
  slot.cumPvt = next.cum;
  slot.prevClose = next.prevClose;
  slot.outBuffer.append(next.emit);
  return viewForOffset20(slot, offset);
}

// ../runtime/dist/ta/rising.js
function getCtx77() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.rising called outside an active script step");
  }
  return ctx;
}
function initSlot69(length, capacity) {
  const outBuffer = new RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    sourceWindow: new Float64RingBuffer(length + 1),
    scratch: new Float64Array(length + 1)
  };
}
function monotonicOverWindow2(slot, head) {
  const n = slot.length;
  for (let k = 0; k < n; k += 1) {
    slot.scratch[k] = slot.sourceWindow.at(n - k);
  }
  slot.scratch[n] = head;
  return monotonic(slot.scratch, n, 1);
}
function closeValue24(slot, src) {
  slot.sourceWindow.append(src);
  if (slot.sourceWindow.length <= slot.length)
    return false;
  return monotonicOverWindow2(slot, src);
}
function tickValue24(slot, src) {
  if (slot.sourceWindow.length <= slot.length)
    return false;
  return monotonicOverWindow2(slot, src);
}
function rising(slotId, source, length) {
  const ctx = getCtx77();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot69(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue24(slot, src));
  } else {
    slot.outBuffer.append(closeValue24(slot, src));
  }
  return slot.series;
}

// ../runtime/dist/ta/roc.js
function getCtx78() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.roc called outside an active script step");
  }
  return ctx;
}
function initSlot70(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    sourceWindow: new Float64RingBuffer(length + 1)
  };
}
function rocValue(head, old) {
  if (!Number.isFinite(head) || !Number.isFinite(old) || old === 0)
    return Number.NaN;
  return 100 * (head - old) / old;
}
function closeValue25(slot, src) {
  slot.sourceWindow.append(src);
  if (slot.sourceWindow.length <= slot.length)
    return Number.NaN;
  const head = slot.sourceWindow.at(0);
  const old = slot.sourceWindow.at(slot.length);
  return rocValue(head, old);
}
function tickValue25(slot, src) {
  if (slot.sourceWindow.length <= slot.length)
    return Number.NaN;
  const old = slot.sourceWindow.at(slot.length);
  return rocValue(src, old);
}
function roc(slotId, source, length, _opts) {
  const ctx = getCtx78();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot70(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue25(slot, src));
  } else {
    slot.outBuffer.append(closeValue25(slot, src));
  }
  return slot.series;
}

// ../runtime/dist/ta/rvgi.js
var DEFAULT_LENGTH7 = 10;
function getCtx79() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.rvgi called outside an active script step");
  }
  return ctx;
}
function initSlot71(length, capacity) {
  const rvgiBuf = new Float64RingBuffer(capacity);
  const signalBuf = new Float64RingBuffer(capacity);
  return {
    result: null,
    rvgiBuf,
    signalBuf,
    rvgiSeries: makeSeriesView(rvgiBuf),
    signalSeries: makeSeriesView(signalBuf),
    length,
    coWindow: new Float64RingBuffer(4),
    hlWindow: new Float64RingBuffer(4),
    rvgiWindow: new Float64RingBuffer(4)
  };
}
function weighted4(ring) {
  if (ring.length < 4)
    return Number.NaN;
  const v0 = ring.at(0);
  const v1 = ring.at(1);
  const v2 = ring.at(2);
  const v3 = ring.at(3);
  if (!Number.isFinite(v0) || !Number.isFinite(v1) || !Number.isFinite(v2) || !Number.isFinite(v3)) {
    return Number.NaN;
  }
  return (v0 + 2 * v1 + 2 * v2 + v3) / 6;
}
function rvgi(slotId, opts) {
  const ctx = getCtx79();
  const length = opts?.length ?? DEFAULT_LENGTH7;
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot71(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const bar = ctx.stream.bar;
  const open = +bar.open;
  const high = +bar.high;
  const low = +bar.low;
  const close2 = +bar.close;
  const co = Number.isFinite(close2) && Number.isFinite(open) ? close2 - open : Number.NaN;
  const hl = Number.isFinite(high) && Number.isFinite(low) ? high - low : Number.NaN;
  if (ctx.isTick) {
    slot.coWindow.replaceHead(co);
    slot.hlWindow.replaceHead(hl);
  } else {
    slot.coWindow.append(co);
    slot.hlWindow.append(hl);
  }
  const numerator = weighted4(slot.coWindow);
  const denominator2 = weighted4(slot.hlWindow);
  const numSeries = sma(`${slotId}/numSma`, numerator, length);
  const denSeries = sma(`${slotId}/denSma`, denominator2, length);
  const numSma = numSeries.current;
  const denSma = denSeries.current;
  let rvgiValue;
  if (!Number.isFinite(numSma) || !Number.isFinite(denSma) || denSma === 0) {
    rvgiValue = Number.NaN;
  } else {
    rvgiValue = numSma / denSma;
  }
  if (ctx.isTick) {
    slot.rvgiWindow.replaceHead(rvgiValue);
    slot.rvgiBuf.replaceHead(rvgiValue);
  } else {
    slot.rvgiWindow.append(rvgiValue);
    slot.rvgiBuf.append(rvgiValue);
  }
  const signalValue = weighted4(slot.rvgiWindow);
  if (ctx.isTick)
    slot.signalBuf.replaceHead(signalValue);
  else
    slot.signalBuf.append(signalValue);
  if (slot.result === null) {
    slot.result = Object.freeze({
      rvgi: slot.rvgiSeries,
      signal: slot.signalSeries
    });
  }
  return slot.result;
}

// ../runtime/dist/ta/rvi.js
function getCtx80() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.rvi called outside an active script step");
  }
  return ctx;
}
function initSlot72(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    sigmaWindow: new Float64RingBuffer(length),
    sumX: 0,
    sumX2: 0,
    prevSrc: Number.NaN,
    shiftedViews: /* @__PURE__ */ new Map()
  };
}
function viewForOffset21(slot, offset) {
  if (offset === 0)
    return slot.series;
  let view = slot.shiftedViews.get(offset);
  if (view === void 0) {
    view = makeShiftedSeriesView(slot.outBuffer, offset);
    slot.shiftedViews.set(offset, view);
  }
  return view;
}
function windowStdDev2(n, sumX, sumX2) {
  const mean = sumX / n;
  const variance = sumX2 / n - mean * mean;
  return Math.sqrt(Math.max(0, variance));
}
function appendToSigmaWindow(slot, src) {
  if (slot.sigmaWindow.length < slot.sigmaWindow.capacity) {
    slot.sigmaWindow.append(src);
    if (Number.isFinite(src)) {
      slot.sumX += src;
      slot.sumX2 += src * src;
    } else {
      slot.sumX = Number.NaN;
      slot.sumX2 = Number.NaN;
    }
    if (slot.sigmaWindow.length < slot.sigmaWindow.capacity)
      return Number.NaN;
    if (!Number.isFinite(slot.sumX))
      return Number.NaN;
    return windowStdDev2(slot.sigmaWindow.length, slot.sumX, slot.sumX2);
  }
  const outgoing = slot.sigmaWindow.at(slot.sigmaWindow.length - 1);
  slot.sigmaWindow.append(src);
  if (!Number.isFinite(src)) {
    slot.sumX = Number.NaN;
    slot.sumX2 = Number.NaN;
    return Number.NaN;
  }
  if (!Number.isFinite(slot.sumX) || !Number.isFinite(outgoing)) {
    let sumX = 0;
    let sumX2 = 0;
    for (let i = 0; i < slot.sigmaWindow.length; i += 1) {
      const v = slot.sigmaWindow.at(i);
      if (!Number.isFinite(v)) {
        slot.sumX = Number.NaN;
        slot.sumX2 = Number.NaN;
        return Number.NaN;
      }
      sumX += v;
      sumX2 += v * v;
    }
    slot.sumX = sumX;
    slot.sumX2 = sumX2;
  } else {
    slot.sumX = slot.sumX - outgoing + src;
    slot.sumX2 = slot.sumX2 - outgoing * outgoing + src * src;
  }
  return windowStdDev2(slot.sigmaWindow.length, slot.sumX, slot.sumX2);
}
function tickSigma(slot, src) {
  if (slot.sigmaWindow.length < slot.sigmaWindow.capacity)
    return Number.NaN;
  if (!Number.isFinite(src))
    return Number.NaN;
  const oldestInHead = slot.sigmaWindow.at(0);
  const sumX = slot.sumX - oldestInHead + src;
  const sumX2 = slot.sumX2 - oldestInHead * oldestInHead + src * src;
  return windowStdDev2(slot.sigmaWindow.length, sumX, sumX2);
}
function classify(sigma, diff2) {
  if (!Number.isFinite(sigma) || !Number.isFinite(diff2)) {
    return { up: Number.NaN, down: Number.NaN };
  }
  return {
    up: diff2 > 0 ? sigma : 0,
    down: diff2 < 0 ? sigma : 0
  };
}
function rviValue(upEma, downEma) {
  if (!Number.isFinite(upEma) || !Number.isFinite(downEma))
    return Number.NaN;
  const total = upEma + downEma;
  if (total === 0)
    return Number.NaN;
  return 100 * upEma / total;
}
function rvi(slotId, source, length, opts) {
  const ctx = getCtx80();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot72(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  if (ctx.isTick) {
    const sigma = tickSigma(slot, src);
    const diff2 = src - slot.prevSrc;
    const { up, down } = classify(sigma, diff2);
    const upSeries = ema(`${slotId}/upEma`, up, slot.length);
    const downSeries = ema(`${slotId}/downEma`, down, slot.length);
    const value = Number.isFinite(src) ? rviValue(upSeries.current, downSeries.current) : Number.NaN;
    slot.outBuffer.replaceHead(value);
  } else {
    const sigma = appendToSigmaWindow(slot, src);
    const diff2 = src - slot.prevSrc;
    const { up, down } = classify(sigma, diff2);
    const upSeries = ema(`${slotId}/upEma`, up, slot.length);
    const downSeries = ema(`${slotId}/downEma`, down, slot.length);
    const value = Number.isFinite(src) ? rviValue(upSeries.current, downSeries.current) : Number.NaN;
    slot.outBuffer.append(value);
    slot.prevSrc = src;
  }
  return viewForOffset21(slot, opts?.offset ?? 0);
}

// ../runtime/dist/time-accessors/civil.js
var DAY_MS = 864e5;
function floorDiv(a, b) {
  return Math.floor(a / b);
}
function mod(a, b) {
  return a - floorDiv(a, b) * b;
}
function civilFromDays(z) {
  const shifted = z + 719468;
  const era = floorDiv(shifted >= 0 ? shifted : shifted - 146096, 146097);
  const doe = shifted - era * 146097;
  const yoe = floorDiv(doe - floorDiv(doe, 1460) + floorDiv(doe, 36524) - floorDiv(doe, 146096), 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + floorDiv(yoe, 4) - floorDiv(yoe, 100));
  const mp = floorDiv(5 * doy + 2, 153);
  const d = doy - floorDiv(153 * mp + 2, 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return { y: m <= 2 ? y + 1 : y, m, d };
}
function daysFromCivil(y, m, d) {
  const yy = m <= 2 ? y - 1 : y;
  const era = floorDiv(yy >= 0 ? yy : yy - 399, 400);
  const yoe = yy - era * 400;
  const doy = floorDiv(153 * (m > 2 ? m - 3 : m + 9) + 2, 5) + d - 1;
  const doe = yoe * 365 + floorDiv(yoe, 4) - floorDiv(yoe, 100) + doy;
  return era * 146097 + doe - 719468;
}
function splitEpoch(ms, offsetMin) {
  const local = Math.floor(ms) + offsetMin * 6e4;
  const z = floorDiv(local, DAY_MS);
  const secondsOfDay = floorDiv(mod(local, DAY_MS), 1e3);
  const { y, m, d } = civilFromDays(z);
  return {
    y,
    m,
    d,
    hh: floorDiv(secondsOfDay, 3600),
    mm: floorDiv(mod(secondsOfDay, 3600), 60),
    ss: mod(secondsOfDay, 60),
    dow: mod(z + 4, 7)
  };
}

// ../runtime/dist/time-accessors/sessionWindow.js
var SESSION_WINDOW = /^(\d{1,2})(?::?(\d{2}))?\s*-\s*(\d{1,2})(?::?(\d{2}))?$/;
function parseSessionWindowMinutes(spec) {
  const match = SESSION_WINDOW.exec(spec.trim());
  if (match === null)
    return null;
  const startHour = Number(match[1]);
  const startMinute = match[2] === void 0 ? 0 : Number(match[2]);
  const endHour = Number(match[3]);
  const endMinute = match[4] === void 0 ? 0 : Number(match[4]);
  if (startHour < 0 || startHour > 23 || startMinute < 0 || startMinute > 59)
    return null;
  if (endHour < 0 || endHour > 23 || endMinute < 0 || endMinute > 59)
    return null;
  return {
    startMinutes: startHour * 60 + startMinute,
    endMinutes: endHour * 60 + endMinute
  };
}

// ../runtime/dist/time-accessors/tzDiagnostic.js
function buildTzDstReporter(ctx) {
  return (tz) => {
    const key = `tz-dst-unsupported|${tz}`;
    if (ctx.diagnosedTzKeys.has(key))
      return;
    ctx.diagnosedTzKeys.add(key);
    pushDiagnostic(ctx.emissions, {
      kind: "diagnostic",
      severity: "warning",
      code: "tz-dst-unsupported",
      message: `Timezone \`${tz}\` is not in this build's timezone table; calendar fields used UTC.`,
      slotId: null,
      bar: ctx.barIndex()
    });
  };
}

// ../runtime/dist/time-accessors/tzTable.generated.js
var TZ_GAPS = "3k3o 5m6c 5m9o 5tyc 25to 92mc 3o9o 7k6c 5eho 4yxo 69ic 6hac 4r5o 43to 7cec 3w1o 3k5c 3k70 3k8o 3k20 8839c 5u1o 4jac 4yit0 43qc 6wxo 3gec 7t5o 38mc 7s1o 7zto 3o6c 7k9o 30uc 3vyc 7cho 75to 4i6c 821o 3e6c 74po 19rx0 4kg1o 2wec 4bic 4n09o 2dic 6p5o 2ot0 61to 4r2c 6hdo 69lo 4yuc 5eec 56mc 38po 7ryc 74mc j0ec 2t5o 8fac 6p2c 4jdo 6zrkc 8o6c 50dkc 2ryc 8hlo v1to 16bdo kmbc 4bk0 6ww0 4jc0 6p40 6hc0 4r40 4yw0 23xc0 5m80 5u00 5eg0 b8g0 cbc0 1yb40 5u3c 29rdo 37oho 3ip5o 37oec 5md0 1c9oo 4mmc 3o80 7cg0 3w00 7k80 3ip40 29rc0 2w89o 5mbc 1nh0o 71c0 48bc 5fk0 5sw0 5ua0 5kqo 5pic 5jyc 5meo 12jqc 4aho 6xyc 4blo 6wuc 61qc 56po 1o26c 1xyc c81o 58w0 5nc0 4jfc 4kg0 6o00 4s80 6g80 3isb0 5nac 5ndo b8ho 3gg0 25qc 14eec 3bsi sy9o 545q0 3r9mo 5flwc 1buyo 1695o 2u6c a3p3o 1rqho 4pyc 53do 666c 29kao 5hqc 3ypto 24mc 1pdmo r7tc 1ev0o 1jixo 1ao0 151s0 74o0 6sho 4nqc 6f5o 4tac 4lic 6mxo 5zlo 5qpo 5gmc 5rto 58uc 6f90 5eco 5plo 5xac 5b5o 5wbc 5w6c 5c9o 5oec 5k1o 67do 6jic 4oxo 6rac 4h5o kluo 43s0 1iivc 69k0 56o0 61s0 3pac 4q1o 6kmc 95yc 23lo 8ric 2i1o 4kho 6g4o 36ec xdo nac 14u1o 1amc 12xo 1q6c 2osho";
var TZ_TABLES = {
  "AMERICA/NEW_YORK": "-8c -6o|01|00010203020102010405060702030803020102010201020102030803020102010201090a090b0c0b0c0b090a090a090b0c0b0c0b090a090a090a090b0c0b0c0b090a090a090b0c0b0c0b0d0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0d0e0f0e",
  "AMERICA/CHICAGO": "-a0 -8c|01|0g010203020102010405060702030803020102010201020102030803020102010201090a090b0c0b0c0b090a090a090b0c0b0c0b090a090a090a090b0c0b0c0b090a090a090b0c0b0c0b0d0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0d0e0f0e",
  "AMERICA/DENVER": "-bo -a0|01|0h010203020102010405060702030803020102010201020102030803020102010201090a090b0c0b0c0b090a090a090b0c0b0c0b090a090a090a090b0c0b0c0b090a090a090b0c0b0c0b0d0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0d0e0f0e",
  "AMERICA/LOS_ANGELES": "-dc -bo|01|0i010203020102010405060702030803020102010201020102030803020102010201090a090b0c0b0c0b090a090a090b0c0b0c0b090a090a090a090b0c0b0c0b090a090a090b0c0b0c0b0d0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0d0e0f0e",
  "AMERICA/TORONTO": "-8c -6o|01|00010203020102010201020102030803020102010201020102030803020102010201090a090b0c0b0c0b090a090a090b0c0b0c0b090a090a090a090b0c0b0c0b090a090a090b0c0b0c0b0d0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0d0e0f0e",
  "AMERICA/VANCOUVER": "-dc -bo|01|0i010203020102010201020102030803020102010201020102030803020102010201090a090b0c0b0c0b090a090a090b0c0b0c0b090a090a090a090b0c0b0c0b090a090a090b0c0b0c0b0d0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f",
  "AMERICA/HALIFAX": "-6o -50|01|0j010203020102010201020102030803020102010201020102030803020102010201090a090b0c0b0c0b090a090a090b0c0b0c0b090a090a090a090b0c0b0c0b090a090a090b0c0b0c0b0d0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0f0e0d0e0f0e0f0e0f0e0f0e0d0e0f0e",
  "AMERICA/MEXICO_CITY": "-a0 -8c|01|0k0a090a090a090b0c0b0l0m0l0a090a090b0c0b0c0b0c0b090a090a090b0c0b0c0b090a090a090a090b0c0b0c0b090a090a090b0c0b",
  "AMERICA/SAO_PAULO": "-50 -3c|01|0n0o0p0q0r0s0t0s0u0v0t0v0w0q0u0x0u0y0z0y0z0v0z0o10110p0o0p0m0p0o0z0y0u0s0w0v12130z0y0u0q140y0w0v0w0y0z0y0z0o0z0v0w0v0w0y0z0y0z0y0z0y0u0s",
  "AMERICA/ARGENTINA/BUENOS_AIRES": "-50 -3c|01|150x16170p18140o140o1418191a1b0m",
  "AMERICA/SANTIAGO": "-50 -6o|01|1c1d1e1f1e1b0m1g1h1b0m1b1e1f1e1f1e1b0m1b0m1b1e1f1e1f1e1f1e1b0m1b0m1b01021e1f1e1b0m0l1i1b1e1f1e1f1e1f1e1b0m1b1j1d1e1d030l1e1b0m1b0m1b0m1b1e1f1e1f1e1b0m1b1j1d1e1f1i0l0b1k1l0f0e0d1m0d1n1o1p1o1p1o0e0c0b0c0b0c0b090a0c1q0c0b0c0b0c0b0c0b0c1q1r1q0c0b0c0b0c0b0c0b0c1q1r1q0c0b0c0b0c0b0c1q1r1q0c0b0c0b0c0b0c0b0c1q1r1q0c0b0c0b0c0b0c",
  "AMERICA/BOGOTA": "-8c -6o|01|1s1t",
  "AMERICA/LIMA": "-8c -6o|01|1u1v1w1v1x1v1y1v",
  "EUROPE/LONDON": "1o 0|01|1z2021202120212021222322232221202120211e24252425242523252425242524252425232223252425242524252425242624252425242523222322232524252425232223222322232524252425232223222325242524252425232223222325242524252322232223252425242524252322232223252425242523222322232223252425242523222322232524252425242523222322232524252425232223",
  "EUROPE/LISBON": "1o 0 3c|0101010101010101010101010101010102020201|2728280l282828292a01282828282828292828022828282828282828292828282b28282828282c252425242523222322232524252425232223222322232524252425232223222325242524252425232223222325242524252322232223252425242524252322232223252425242523222322232223252425242523222322232524252425242523222322232524252425232223",
  "EUROPE/PARIS": "1o 3c|01|2d012e2a29282828292a2828282828282829282828282828282828282829282828282828282828282924252425242523222322232524252425232223222322232524252425232223222325242524252425232223222325242524252322232223252425242524252322232223252425242523222322232223252425242523222322232524252425242523222322232524252425232223",
  "EUROPE/BRUSSELS": "1o 3c|01|2f2a29282828292a2828282828282829282828282828282828282829282828282828282828282924252425242523222322232524252425232223222322232524252425232223222325242524252425232223222325242524252322232223252425242524252322232223252425242523222322232223252425242523222322232524252425242523222322232524252425232223",
  "EUROPE/BERLIN": "1o 3c|01|2g2a2828282828282829282828282828282828282829282828282828282828282924252425242523222322232524252425232223222322232524252425232223222325242524252425232223222325242524252322232223252425242524252322232223252425242523222322232223252425242523222322232524252425242523222322232524252425232223",
  "EUROPE/ZURICH": "1o 3c|01|2h28282828282829282828282828282828282829282828282828282828282924252425242523222322232524252425232223222322232524252425232223222325242524252425232223222325242524252322232223252425242524252322232223252425242523222322232223252425242523222322232524252425242523222322232524252425232223",
  "EUROPE/VIENNA": "1o 3c|01|2i1i2j28282828282829282828282828282828282829282828282828282828282924252425242523222322232524252425232223222322232524252425232223222325242524252425232223222325242524252322232223252425242524252322232223252425242523222322232223252425242523222322232524252425242523222322232524252425232223",
  "EUROPE/MADRID": "1o 3c|01|2k0803081i0203082e282828292a2828282828282829282828282828282828282829282828282828282828282924252425242523222322232524252425232223222322232524252425232223222325242524252425232223222325242524252322232223252425242524252322232223252425242523222322232223252425242523222322232524252425242523222322232524252425232223",
  "EUROPE/ROME": "1o 3c|01|2l2m2n2o2p2o2p2m2n2o2p2m2p2m2n2o2p2o2n2o2e2a2828282828282829282828282828282828282829282828282828282828282924252425242523222322232524252425232223222322232524252425232223222325242524252425232223222325242524252322232223252425242524252322232223252425242523222322232223252425242523222322232524252425242523222322232524252425232223",
  "EUROPE/HELSINKI": "3c 50|01|2q28282802282829282828282828282828282829282828282828282828282924252425242523222322232524252425232223222322232524252425232223222325242524252425232223222325242524252322232223252425242524252322232223252425242523222322232223252425242523222322232524252425242523222322232524252425232223",
  "EUROPE/WARSAW": "1o 3c|01|2r2a29282828292a2828282828282829282828282828022828282829282828282828282828282924252425242523222322232524252425232223222322232524252425232223222325242524252425232223222325242524252322232223252425242524252322232223252425242523222322232223252425242523222322232524252425242523222322232524252425232223",
  "EUROPE/PRAGUE": "1o 3c|01|2s28292a2828282828282829282828282828282828282829282828282828282828282924252425242523222322232524252425232223222322232524252425232223222325242524252425232223222325242524252322232223252425242524252322232223252425242523222322232223252425242523222322232524252425242523222322232524252425232223",
  "EUROPE/BUDAPEST": "1o 3c|01|2i2a2828282828282t29282828282828282828282829282828282828282828282924252425242523222322232524252425232223222322232524252425232223222325242524252425232223222325242524252322232223252425242524252322232223252425242523222322232223252425242523222322232524252425242523222322232524252425232223",
  "EUROPE/ATHENS": "3c 50|01|2u2v2w282a2x2y082z3031323328282828282829282828282828282828282829282828282828282828282924252425242523222322232524252425232223222322232524252425232223222325242524252425232223222325242524252322232223252425242524252322232223252425242523222322232223252425242523222322232524252425242523222322232524252425232223",
  "EUROPE/ISTANBUL": "3c 50 6o|010101010101210|34251r1q353637380c393a3b3c3d3e263f2828282828282828292828282828282a292828292425242524252322232223252425242523222322233g232524252425233h3i222325243j3k252120",
  "EUROPE/MOSCOW": "50 6o 3c|010101010101010101010201|3l3m023m023m3n2t2828282828282828282828293o3p3q28282828282828292425242524252322232223252425242523222322232223252425242523223r",
  "ASIA/TOKYO": "f0|0|",
  "ASIA/HONG_KONG": "dc f0|01|3s010201020302010405020102013t1h",
  "ASIA/SHANGHAI": "dc f0|01|3u0o1f1e1b0m1b1e1f1e1f1e",
  "ASIA/SINGAPORE": "ci dc|01|3v",
  "ASIA/SEOUL": "f0 go|01|3w252425",
  "ASIA/TAIPEI": "dc f0|01|3x3m023m3y3z",
  "ASIA/KOLKATA": "96|0|",
  "ASIA/KARACHI": "8c a0|01|400141424344",
  "ASIA/BANGKOK": "bo|0|",
  "ASIA/MANILA": "dc f0|01|45464748",
  "ASIA/HO_CHI_MINH": "dc bo|01|49",
  "ASIA/DUBAI": "6o|0|",
  "ASIA/RIYADH": "50|0|",
  "ASIA/QATAR": "6o 50|01|4a",
  "ASIA/JERUSALEM": "3c 50|01|4b0x0l0o4c4d4e3p4f180u0q4g4h1f0m0z0y1g1e1f1h1f1h4i4j4i4k4l4j4m314n4o4p4q4r1e0p4s4t1j4n4u4v034p1j4w4x4y4z504q4m4x4y4z504q514z504o4p525352535253545554555453525352535455545554535253525352535455545554535253525354555455545554535253525354555455545352535253525354555455545352535253545554",
  "AUSTRALIA/SYDNEY": "go ic|01|562m2p2o2n2o2n2o2n572n2o2n2o2n2o2n2o2n2o2n26242o2n2o2n2o2n20232221222120212o2n2o2n2o2n572n2o2n2o2n2524252425242523222524232524252425232223252422232628282828282828282928282828282828282828282928282828282828282828292828282828282828282829282828282828282828282829282828282828282828292828282828282828282828292828282828282828",
  "PACIFIC/AUCKLAND": "k0 lo|01|583p2p572n2o2n2o2n2o2n2o2n2o2n572n2o2n2o2n2o2n2o2n2o2n572n2o232659265926595a5b5a5b5a5b5a59265926595a5b5a5b5a59265926595a5b5a5b5a5b5a5b292a292a292a292a2928292a292a292a292a292a2928292a292a292a292a292a5b2a292a292a292a292a2928292a292a292a292a292a2928292a292a292a292a2928292a292a292a292a292a2928292a292a292a292a",
  "AFRICA/JOHANNESBURG": "3c|0|",
  "AFRICA/CAIRO": "3c 50|01|5c5d525d5e5d525d525d525d5e5d525d525d525d5e5d525d5f5g5h5i5e5d525d525d525d5e5d1q5j525d525d5e5d525d525d5k1e1f1e1f1e1f1e1b1e1f1e1f1e1f1e1f1e1b1e1f1e1f0m1b0o140y0z0v0t5l5m5n5o5p5q5r5s01020308030803020102010201020308030201020102010201020308030201020102010203080308030201020102010203080302010201"
};
var TZ_ALIASES = {
  "EUROPE/DUBLIN": "EUROPE/LONDON",
  "EUROPE/AMSTERDAM": "EUROPE/BRUSSELS",
  "EUROPE/STOCKHOLM": "EUROPE/BERLIN",
  "EUROPE/OSLO": "EUROPE/BERLIN",
  "EUROPE/COPENHAGEN": "EUROPE/BERLIN",
  "ASIA/JAKARTA": "ASIA/BANGKOK",
  "ASIA/KUALA_LUMPUR": "ASIA/SINGAPORE",
  "US/EASTERN": "AMERICA/NEW_YORK",
  "US/CENTRAL": "AMERICA/CHICAGO",
  "US/MOUNTAIN": "AMERICA/DENVER",
  "US/PACIFIC": "AMERICA/LOS_ANGELES",
  "ASIA/CALCUTTA": "ASIA/KOLKATA"
};

// ../runtime/dist/time-accessors/tzOffset.js
var UTC_ALIASES = /* @__PURE__ */ new Set(["", "UTC", "ETC/UTC", "GMT", "Z"]);
var UTC = { offsetMin: 0, dstUnsupported: false };
var DST_UNSUPPORTED = { offsetMin: 0, dstUnsupported: true };
var SIGNED_OFFSET = /^([+-])(\d{1,2})(?::?(\d{2}))?$/;
var UTC_PREFIXED = /^(?:UTC|GMT)([+-]\d{1,2}(?::?\d{2})?)$/;
var ETC_GMT = /^ETC\/GMT([+-])(\d{1,2})$/;
function parseSignedOffset(value) {
  const match = SIGNED_OFFSET.exec(value);
  if (match === null)
    return null;
  const hours = Number(match[2]);
  const minutes = match[3] === void 0 ? 0 : Number(match[3]);
  if (hours > 23 || minutes > 59)
    return null;
  const magnitude = hours * 60 + minutes;
  return match[1] === "-" ? -magnitude : magnitude;
}
function resolveOffsetMinutes(tz) {
  const normalized = tz.trim().toUpperCase();
  if (UTC_ALIASES.has(normalized))
    return UTC;
  const signed = parseSignedOffset(normalized);
  if (signed !== null)
    return { offsetMin: signed, dstUnsupported: false };
  const utcPrefixed = UTC_PREFIXED.exec(normalized);
  if (utcPrefixed !== null) {
    const minutes = parseSignedOffset(utcPrefixed[1]);
    if (minutes !== null)
      return { offsetMin: minutes, dstUnsupported: false };
  }
  const etcGmt = ETC_GMT.exec(normalized);
  if (etcGmt !== null) {
    const hours = Number(etcGmt[2]);
    if (hours <= 23) {
      const magnitude = hours * 60;
      return { offsetMin: etcGmt[1] === "-" ? magnitude : -magnitude, dstUnsupported: false };
    }
  }
  return DST_UNSUPPORTED;
}
var MINUTE_MS = 6e4;
var decodedTables = /* @__PURE__ */ new Map();
function decodeTable(encoded) {
  const [offsetPart, states, gapPart] = encoded.split("|");
  const distinct = offsetPart.split(" ").map((offset) => Number.parseInt(offset, 36));
  const gaps = TZ_GAPS.split(" ");
  const count = gapPart.length / 2;
  const utcMs = new Float64Array(count);
  const localMs = new Float64Array(count);
  const offsets = new Int16Array(count + 1);
  offsets[0] = distinct[0];
  let atMin = 0;
  for (let i = 0; i < count; i += 1) {
    const period = i + 1;
    offsets[period] = period < states.length ? distinct[Number.parseInt(states[period], 36)] : offsets[period - 2];
    atMin += Number.parseInt(gaps[Number.parseInt(gapPart.slice(2 * i, 2 * i + 2), 36)], 36);
    utcMs[i] = atMin * MINUTE_MS;
    localMs[i] = (atMin + Math.max(offsets[i], offsets[period])) * MINUTE_MS;
  }
  return { utcMs, localMs, offsets };
}
function findTable(tz) {
  const name = tz.trim().toUpperCase();
  const zone = TZ_ALIASES[name] ?? name;
  const known = decodedTables.get(zone);
  if (known !== void 0)
    return known;
  const encoded = TZ_TABLES[zone];
  if (encoded === void 0)
    return void 0;
  const table3 = decodeTable(encoded);
  decodedTables.set(zone, table3);
  return table3;
}
function countReached(instants, ms) {
  let low = 0;
  let high = instants.length;
  while (low < high) {
    const middle = low + high >>> 1;
    if (instants[middle] <= ms)
      low = middle + 1;
    else
      high = middle;
  }
  return low;
}
function offsetMinutesAt(tz, utcMs) {
  const table3 = findTable(tz);
  if (table3 === void 0)
    return resolveOffsetMinutes(tz);
  return {
    offsetMin: table3.offsets[countReached(table3.utcMs, utcMs)],
    dstUnsupported: false
  };
}
function localToUtcMs(tz, localMs) {
  const table3 = findTable(tz);
  const { offsetMin, dstUnsupported } = table3 === void 0 ? resolveOffsetMinutes(tz) : {
    offsetMin: table3.offsets[countReached(table3.localMs, localMs)],
    dstUnsupported: false
  };
  const utcMs = Number.isFinite(localMs) ? localMs - offsetMin * MINUTE_MS : Number.NaN;
  return { utcMs, dstUnsupported };
}

// ../runtime/dist/time-accessors/timeAccessors.js
function resolveTz(tz, getDefaultTz) {
  if (tz !== void 0 && tz !== "")
    return tz;
  const fallback2 = getDefaultTz();
  return fallback2 === "" ? "UTC" : fallback2;
}
function isInt(value) {
  return Number.isInteger(value);
}
function createTimeNamespace(getDefaultTz, getIntervalMs, getNow, onDstUnsupported, getBarCloseTime = () => void 0) {
  function offsetFor(tz, t) {
    const resolved = resolveTz(tz, getDefaultTz);
    const { offsetMin, dstUnsupported } = offsetMinutesAt(resolved, t);
    if (dstUnsupported)
      onDstUnsupported(resolved);
    return offsetMin;
  }
  function field(t, tz, key) {
    const offsetMin = offsetFor(tz, t);
    if (!Number.isFinite(t))
      return Number.NaN;
    return splitEpoch(t, offsetMin)[key];
  }
  return Object.freeze({
    year: (t, tz) => field(t, tz, "y"),
    month: (t, tz) => field(t, tz, "m"),
    dayofmonth: (t, tz) => field(t, tz, "d"),
    hour: (t, tz) => field(t, tz, "hh"),
    minute: (t, tz) => field(t, tz, "mm"),
    second: (t, tz) => field(t, tz, "ss"),
    dayofweek: (t, tz) => {
      const offsetMin = offsetFor(tz, t);
      if (!Number.isFinite(t))
        return Number.NaN;
      return splitEpoch(t, offsetMin).dow + 1;
    },
    timestamp: (year, month, day, hour, minute, second, tz) => {
      const hh = hour ?? 0;
      const mm = minute ?? 0;
      const ss = second ?? 0;
      const valid = isInt(year) && isInt(month) && isInt(day) && isInt(hh) && isInt(mm) && isInt(ss) && month >= 1 && month <= 12 && day >= 1 && day <= 31 && hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59 && ss >= 0 && ss <= 59;
      const localMs = valid ? daysFromCivil(year, month, day) * 864e5 + (hh * 3600 + mm * 60 + ss) * 1e3 : Number.NaN;
      const resolved = resolveTz(tz, getDefaultTz);
      const { utcMs, dstUnsupported } = localToUtcMs(resolved, localMs);
      if (dstUnsupported)
        onDstUnsupported(resolved);
      return utcMs;
    },
    now: () => getNow(),
    timeClose: (t, tz) => {
      offsetFor(tz, t);
      if (!Number.isFinite(t))
        return Number.NaN;
      const hostClose = getBarCloseTime(t);
      return hostClose === void 0 ? t + getIntervalMs() : hostClose;
    }
  });
}
function buildTimeNamespace(ctx, getNow) {
  return createTimeNamespace(
    () => ctx.views.syminfo.timezone,
    () => ctx.views.timeframe.inSeconds * 1e3,
    getNow,
    buildTzDstReporter(ctx),
    // "Does `t` identify the current bar?" is decided HERE, the one place
    // that can see both the live bar start and the host's close fact. Any
    // other `t` — a lookback timestamp, a fabricated one — gets `undefined`
    // and therefore the interval fallback.
    (t) => t === ctx.stream.bar.time ? ctx.stream.bar.closeTime : void 0
  );
}

// ../runtime/dist/time-accessors/sessionAccessors.js
function dayKeyOf(y, m, d) {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
function createSessionNamespace(getDefaultTz, onDstUnsupported, calendar) {
  return Object.freeze({
    isOpen(t, spec, tz) {
      if (!Number.isFinite(t))
        return false;
      const parsed = parseSessionWindowMinutes(spec);
      if (parsed === null)
        return false;
      const resolved = resolveTz(tz, getDefaultTz);
      const { offsetMin, dstUnsupported } = offsetMinutesAt(resolved, t);
      if (dstUnsupported)
        onDstUnsupported(resolved);
      const { y, m, d, hh, mm } = splitEpoch(t, offsetMin);
      const minuteOfDay = hh * 60 + mm;
      const { startMinutes, endMinutes } = parsed;
      const inWindow = endMinutes <= startMinutes ? (
        // Midnight-wrap window: [start, 1440) ∪ [0, end).
        minuteOfDay >= startMinutes || minuteOfDay < endMinutes
      ) : minuteOfDay >= startMinutes && minuteOfDay < endMinutes;
      if (calendar === void 0)
        return inWindow;
      const entry = calendar.lookup(dayKeyOf(y, m, d));
      if (entry === null)
        return inWindow;
      if (entry.kind === "closed")
        return false;
      return inWindow && minuteOfDay < entry.closeMinutes;
    }
  });
}
function buildSessionNamespace(ctx) {
  return createSessionNamespace(() => ctx.views.syminfo.timezone, buildTzDstReporter(ctx), ctx.sessionCalendar);
}

// ../runtime/dist/ta/sessionVolumeProfile.js
var DAY_MS2 = 864e5;
var MINUTE_MS2 = 6e4;
function getCtx81() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.sessionVolumeProfile called outside an active script step");
  }
  return ctx;
}
function initSlot73(capacity) {
  const core = createVolumeProfileCore(capacity);
  const slot = {
    ...core,
    result: Object.freeze({
      get buckets() {
        return slot.buckets;
      },
      poc: makeSeriesView(core.pocBuffer),
      valHigh: makeSeriesView(core.valHighBuffer),
      valLow: makeSeriesView(core.valLowBuffer)
    }),
    shiftedResults: /* @__PURE__ */ new Map()
  };
  return slot;
}
function resultForOffset10(slot, offset) {
  if (offset === 0)
    return slot.result;
  let cached = slot.shiftedResults.get(offset);
  if (cached === void 0) {
    cached = Object.freeze({
      get buckets() {
        return slot.buckets;
      },
      poc: makeShiftedSeriesView(slot.pocBuffer, offset),
      valHigh: makeShiftedSeriesView(slot.valHighBuffer, offset),
      valLow: makeShiftedSeriesView(slot.valLowBuffer, offset)
    });
    slot.shiftedResults.set(offset, cached);
  }
  return cached;
}
function utcDayStart(time3) {
  return Math.floor(time3 / DAY_MS2) * DAY_MS2;
}
function sessionBoundaryFromDescriptor(time3, session2, tz) {
  const parsed = parseSessionWindowMinutes(session2);
  if (parsed === null)
    return null;
  const startOn = (localDay2) => localToUtcMs(tz, localDay2 * DAY_MS2 + parsed.startMinutes * MINUTE_MS2).utcMs;
  let localDay = floorDiv(time3 + offsetMinutesAt(tz, time3).offsetMin * MINUTE_MS2, DAY_MS2);
  let boundary = startOn(localDay);
  while (boundary > time3) {
    localDay -= 1;
    boundary = startOn(localDay);
  }
  return boundary;
}
function diagnoseMissingSession(ctx, slotId) {
  const key = `session-info-missing|${slotId}`;
  if (ctx.diagnosedRequestKeys.has(key))
    return;
  ctx.diagnosedRequestKeys.add(key);
  pushDiagnostic(ctx.emissions, {
    kind: "diagnostic",
    severity: "warning",
    code: "session-info-missing",
    message: "Adapter did not provide syminfo.session; ta.sessionVolumeProfile used UTC-day boundaries.",
    slotId,
    bar: ctx.barIndex()
  });
}
function resolveSessionStart(ctx, slotId, opts) {
  if (opts?.sessionStart !== void 0)
    return opts.sessionStart;
  const session2 = ctx.views.syminfo.session;
  if (!ctx.capabilities.symInfoFields.has("session") || session2 === "") {
    diagnoseMissingSession(ctx, slotId);
    return utcDayStart(ctx.stream.bar.time);
  }
  const { timezone } = ctx.views.syminfo;
  const boundary = sessionBoundaryFromDescriptor(ctx.stream.bar.time, session2, timezone);
  if (boundary === null) {
    diagnoseMissingSession(ctx, slotId);
    return utcDayStart(ctx.stream.bar.time);
  }
  if (offsetMinutesAt(timezone, ctx.stream.bar.time).dstUnsupported) {
    buildTzDstReporter(ctx)(timezone);
  }
  return boundary;
}
function sessionVolumeProfile(slotId, opts) {
  const ctx = getCtx81();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot73(ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const sessionStart = resolveSessionStart(ctx, slotId, opts);
  const { ohlcv, bar } = ctx.stream;
  const snapshot6 = bar.time <= sessionStart ? emptyVolumeProfileSnapshot() : resolveProfileWindow({
    core: slot,
    ohlcv,
    isTick: ctx.isTick,
    from: sessionStart,
    before: (time3) => time3 <= sessionStart,
    bucketColor: opts?.bucketColor,
    config: volumeProfileConfigFromOpts(opts ?? {})
  });
  commitVolumeProfileSnapshot(slot, ctx.isTick, snapshot6);
  emitVolumeProfileHistogram(ctx, slotId, "Session Volume Profile", snapshot6.poc, snapshot6.buckets);
  return resultForOffset10(slot, opts?.offset ?? 0);
}

// ../runtime/dist/ta/smi.js
var DEFAULT_K_LENGTH = 10;
var DEFAULT_FIRST2 = 3;
var DEFAULT_SECOND2 = 5;
var DEFAULT_D_LENGTH = 3;
function getCtx82() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.smi called outside an active script step");
  }
  return ctx;
}
function resultForOffset11(slot, offset) {
  if (offset === 0)
    return slot.result;
  let cached = slot.shiftedResults.get(offset);
  if (cached === void 0) {
    cached = Object.freeze({
      smi: makeShiftedSeriesView(slot.smiBuf, offset),
      signal: makeShiftedSeriesView(slot.signalBuf, offset)
    });
    slot.shiftedResults.set(offset, cached);
  }
  return cached;
}
function smiValue(numSmoothed, denSmoothed) {
  if (!Number.isFinite(numSmoothed) || !Number.isFinite(denSmoothed) || denSmoothed === 0) {
    return Number.NaN;
  }
  return 100 * numSmoothed / denSmoothed;
}
function smi(slotId, opts) {
  const ctx = getCtx82();
  const kLength = opts?.kLength ?? DEFAULT_K_LENGTH;
  const firstSmoothing = opts?.firstSmoothing ?? DEFAULT_FIRST2;
  const secondSmoothing = opts?.secondSmoothing ?? DEFAULT_SECOND2;
  const dLength = opts?.dLength ?? DEFAULT_D_LENGTH;
  const offset = opts?.offset ?? 0;
  const isTick = ctx.isTick;
  const bar = ctx.stream.bar;
  const hh = highest(`${slotId}/hh`, bar.high, kLength).current;
  const ll = lowest(`${slotId}/ll`, bar.low, kLength).current;
  let num;
  let den;
  if (!Number.isFinite(hh) || !Number.isFinite(ll)) {
    num = Number.NaN;
    den = Number.NaN;
  } else {
    const cm = (hh + ll) / 2;
    num = bar.close - cm;
    den = (hh - ll) / 2;
  }
  const numFirst = ema(`${slotId}/nFirst`, num, firstSmoothing).current;
  const numSmoothed = ema(`${slotId}/nSecond`, numFirst, secondSmoothing).current;
  const denFirst = ema(`${slotId}/dFirst`, den, firstSmoothing).current;
  const denSmoothed = ema(`${slotId}/dSecond`, denFirst, secondSmoothing).current;
  const smiOut = smiValue(numSmoothed, denSmoothed);
  const signalSlotId = `${slotId}/signal`;
  const signalSeries = ema(signalSlotId, smiOut, dLength);
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    const smiBuf = new Float64RingBuffer(ctx.stream.ohlcv.close.capacity);
    const emaSlot = ctx.stream.taSlots.get(signalSlotId);
    slot = {
      result: Object.freeze({
        smi: makeSeriesView(smiBuf),
        signal: signalSeries
      }),
      smiBuf,
      signalBuf: emaSlot.outBuffer,
      shiftedResults: /* @__PURE__ */ new Map()
    };
    ctx.stream.taSlots.set(slotId, slot);
  }
  if (isTick) {
    slot.smiBuf.replaceHead(smiOut);
  } else {
    slot.smiBuf.append(smiOut);
  }
  return resultForOffset11(slot, offset);
}

// ../runtime/dist/ta/stoch.js
var DEFAULT_K_LENGTH2 = 14;
var DEFAULT_K_SMOOTHING = 3;
var DEFAULT_D_LENGTH2 = 3;
function getCtx83() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.stoch called outside an active script step");
  }
  return ctx;
}
function stoch(slotId, opts) {
  const ctx = getCtx83();
  const kLength = opts?.kLength ?? DEFAULT_K_LENGTH2;
  const kSmoothing = opts?.kSmoothing ?? DEFAULT_K_SMOOTHING;
  const dLength = opts?.dLength ?? DEFAULT_D_LENGTH2;
  const bar = ctx.stream.bar;
  const hhSeries = highest(`${slotId}/hh`, bar.high, kLength);
  const llSeries = lowest(`${slotId}/ll`, bar.low, kLength);
  const hh = hhSeries.current;
  const ll = llSeries.current;
  let kRaw;
  if (!Number.isFinite(hh) || !Number.isFinite(ll)) {
    kRaw = Number.NaN;
  } else if (hh === ll) {
    kRaw = Number.NaN;
  } else {
    kRaw = 100 * (bar.close - ll) / (hh - ll);
  }
  const kSeries = sma(`${slotId}/kSmooth`, kRaw, kSmoothing);
  const dSeries = sma(`${slotId}/d`, kSeries.current, dLength);
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = {
      result: Object.freeze({ k: kSeries, d: dSeries })
    };
    ctx.stream.taSlots.set(slotId, slot);
  }
  return slot.result;
}

// ../runtime/dist/ta/stochRsi.js
var DEFAULT_RSI_LENGTH2 = 14;
var DEFAULT_STOCH_LENGTH = 14;
var DEFAULT_K_SMOOTHING2 = 3;
var DEFAULT_D_SMOOTHING = 3;
function getCtx84() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.stochRsi called outside an active script step");
  }
  return ctx;
}
function stochRsi(slotId, source, opts) {
  const ctx = getCtx84();
  const rsiLength = opts?.rsiLength ?? DEFAULT_RSI_LENGTH2;
  const stochLength = opts?.stochLength ?? DEFAULT_STOCH_LENGTH;
  const kSmoothing = opts?.kSmoothing ?? DEFAULT_K_SMOOTHING2;
  const dSmoothing = opts?.dSmoothing ?? DEFAULT_D_SMOOTHING;
  const src = readSourceValue(source);
  const rsiSeries = rsi(`${slotId}/rsi`, src, rsiLength);
  const rsiCurrent = rsiSeries.current;
  const hhSeries = highest(`${slotId}/hh`, rsiCurrent, stochLength);
  const llSeries = lowest(`${slotId}/ll`, rsiCurrent, stochLength);
  const hh = hhSeries.current;
  const ll = llSeries.current;
  let kRaw;
  if (!Number.isFinite(hh) || !Number.isFinite(ll) || !Number.isFinite(rsiCurrent)) {
    kRaw = Number.NaN;
  } else if (hh === ll) {
    kRaw = Number.NaN;
  } else {
    kRaw = 100 * (rsiCurrent - ll) / (hh - ll);
  }
  const kSeries = sma(`${slotId}/kSmooth`, kRaw, kSmoothing);
  const dSeries = sma(`${slotId}/d`, kSeries.current, dSmoothing);
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = {
      result: Object.freeze({ k: kSeries, d: dSeries })
    };
    ctx.stream.taSlots.set(slotId, slot);
  }
  return slot.result;
}

// ../runtime/dist/ta/supertrend.js
var DEFAULT_LENGTH8 = 10;
var DEFAULT_MULTIPLIER7 = 3;
var TREND_UP2 = 1;
var TREND_DOWN2 = -1;
function getCtx85() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.supertrend called outside an active script step");
  }
  return ctx;
}
function initSlot74(capacity, length, multiplier) {
  const lineBuffer = new Float64RingBuffer(capacity);
  const directionBuffer = new Float64RingBuffer(capacity);
  const bullBuffer = new Float64RingBuffer(capacity);
  const bearBuffer = new Float64RingBuffer(capacity);
  return {
    outputs: Object.freeze({
      line: makeSeriesView(lineBuffer),
      direction: makeSeriesView(directionBuffer),
      bull: makeSeriesView(bullBuffer),
      bear: makeSeriesView(bearBuffer)
    }),
    lineBuffer,
    directionBuffer,
    bullBuffer,
    bearBuffer,
    length,
    multiplier,
    warmBarCount: 0,
    prevFinalUpper: Number.NaN,
    prevFinalLower: Number.NaN,
    prevDirection: TREND_UP2,
    prevClose: Number.NaN,
    prevClosedFinalUpper: Number.NaN,
    prevClosedFinalLower: Number.NaN,
    prevClosedDirection: TREND_UP2,
    prevClosedPrevClose: Number.NaN,
    prevClosedWarmBarCount: 0
  };
}
function snapshot3(slot) {
  slot.prevClosedFinalUpper = slot.prevFinalUpper;
  slot.prevClosedFinalLower = slot.prevFinalLower;
  slot.prevClosedDirection = slot.prevDirection;
  slot.prevClosedPrevClose = slot.prevClose;
  slot.prevClosedWarmBarCount = slot.warmBarCount;
}
function recurrenceStep2(mid, atrValue, close2, multiplier, prevFinalUpper, prevFinalLower, prevDirection, prevClose) {
  const basicUpper = mid + multiplier * atrValue;
  const basicLower = mid - multiplier * atrValue;
  const finalUpper = basicUpper < prevFinalUpper || prevClose > prevFinalUpper ? basicUpper : prevFinalUpper;
  const finalLower = basicLower > prevFinalLower || prevClose < prevFinalLower ? basicLower : prevFinalLower;
  let direction = prevDirection;
  if (close2 > prevFinalUpper) {
    direction = TREND_UP2;
  } else if (close2 < prevFinalLower) {
    direction = TREND_DOWN2;
  }
  const line2 = direction === TREND_UP2 ? finalLower : finalUpper;
  return { finalUpper, finalLower, direction, line: line2 };
}
function closeStep5(slot, mid, atrValue, close2) {
  if (!Number.isFinite(mid) || !Number.isFinite(atrValue) || !Number.isFinite(close2)) {
    return { line: Number.NaN, direction: Number.NaN };
  }
  snapshot3(slot);
  slot.warmBarCount += 1;
  if (slot.prevClosedWarmBarCount === 0) {
    const basicUpper = mid + slot.multiplier * atrValue;
    const basicLower = mid - slot.multiplier * atrValue;
    slot.prevFinalUpper = basicUpper;
    slot.prevFinalLower = basicLower;
    slot.prevDirection = TREND_UP2;
    slot.prevClose = close2;
    return { line: basicLower, direction: TREND_UP2 };
  }
  const step2 = recurrenceStep2(mid, atrValue, close2, slot.multiplier, slot.prevFinalUpper, slot.prevFinalLower, slot.prevDirection, slot.prevClose);
  slot.prevFinalUpper = step2.finalUpper;
  slot.prevFinalLower = step2.finalLower;
  slot.prevDirection = step2.direction;
  slot.prevClose = close2;
  return { line: step2.line, direction: step2.direction };
}
function tickStep4(slot, mid, atrValue, close2) {
  if (!Number.isFinite(mid) || !Number.isFinite(atrValue) || !Number.isFinite(close2)) {
    return { line: Number.NaN, direction: Number.NaN };
  }
  if (slot.prevClosedWarmBarCount === 0) {
    const basicLower = mid - slot.multiplier * atrValue;
    return { line: basicLower, direction: TREND_UP2 };
  }
  const step2 = recurrenceStep2(mid, atrValue, close2, slot.multiplier, slot.prevClosedFinalUpper, slot.prevClosedFinalLower, slot.prevClosedDirection, slot.prevClosedPrevClose);
  return { line: step2.line, direction: step2.direction };
}
function supertrend(slotId, opts) {
  const ctx = getCtx85();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    const length = opts?.length ?? DEFAULT_LENGTH8;
    const multiplier = opts?.multiplier ?? DEFAULT_MULTIPLIER7;
    slot = initSlot74(ctx.stream.ohlcv.close.capacity, length, multiplier);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const atrSeries = atr(`${slotId}/atr`, slot.length);
  const mid = +ctx.stream.bar.hl2;
  const atrValue = atrSeries.current;
  const close2 = +ctx.stream.bar.close;
  if (ctx.isTick) {
    const { line: line2, direction } = tickStep4(slot, mid, atrValue, close2);
    slot.lineBuffer.replaceHead(line2);
    slot.directionBuffer.replaceHead(direction);
    slot.bullBuffer.replaceHead(direction === TREND_UP2 ? line2 : Number.NaN);
    slot.bearBuffer.replaceHead(direction === TREND_DOWN2 ? line2 : Number.NaN);
  } else {
    const { line: line2, direction } = closeStep5(slot, mid, atrValue, close2);
    slot.lineBuffer.append(line2);
    slot.directionBuffer.append(direction);
    slot.bullBuffer.append(direction === TREND_UP2 ? line2 : Number.NaN);
    slot.bearBuffer.append(direction === TREND_DOWN2 ? line2 : Number.NaN);
  }
  return slot.outputs;
}

// ../runtime/dist/ta/tema.js
function getCtx86() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.tema called outside an active script step");
  }
  return ctx;
}
function initSlot75(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length
  };
}
function tema(slotId, source, length, _opts) {
  const ctx = getCtx86();
  const src = readSourceValue(source);
  const e1 = ema(`${slotId}/ema1`, src, length).current;
  const e2 = ema(`${slotId}/ema2`, e1, length).current;
  const e3 = ema(`${slotId}/ema3`, e2, length).current;
  const value = Number.isFinite(e1) && Number.isFinite(e2) && Number.isFinite(e3) ? 3 * e1 - 3 * e2 + e3 : Number.NaN;
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot75(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  if (ctx.isTick)
    slot.outBuffer.replaceHead(value);
  else
    slot.outBuffer.append(value);
  return slot.series;
}

// ../runtime/dist/ta/trendStrengthIndex.js
function getCtx87() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.trendStrengthIndex called outside an active script step");
  }
  return ctx;
}
function initSlot76(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    sourceWindow: new Float64RingBuffer(length),
    barCount: 0,
    nanCount: 0,
    evictedSource: Number.NaN,
    prevClosedNanCount: 0,
    shiftedViews: /* @__PURE__ */ new Map()
  };
}
function viewForOffset22(slot, offset) {
  if (offset === 0)
    return slot.series;
  let view = slot.shiftedViews.get(offset);
  if (view === void 0) {
    view = makeShiftedSeriesView(slot.outBuffer, offset);
    slot.shiftedViews.set(offset, view);
  }
  return view;
}
function pearsonHead(window, length, headSource) {
  let sumX = 0;
  let sumY = 0;
  for (let k = 0; k < length; k += 1) {
    const x = k === length - 1 ? headSource : window.at(length - 1 - k);
    if (!Number.isFinite(x))
      return Number.NaN;
    sumX += x;
    sumY += k;
  }
  const meanX = sumX / length;
  const meanY = sumY / length;
  let sumXY = 0;
  let sumXX = 0;
  let sumYY = 0;
  for (let k = 0; k < length; k += 1) {
    const x = k === length - 1 ? headSource : window.at(length - 1 - k);
    const dX = x - meanX;
    const dY = k - meanY;
    sumXY += dX * dY;
    sumXX += dX * dX;
    sumYY += dY * dY;
  }
  if (sumXX === 0 || sumYY === 0)
    return Number.NaN;
  const r = sumXY / Math.sqrt(sumXX * sumYY);
  if (r < -1)
    return -1;
  if (r > 1)
    return 1;
  return r;
}
function closeStep6(slot, src) {
  slot.prevClosedNanCount = slot.nanCount;
  if (slot.sourceWindow.length >= slot.length) {
    slot.evictedSource = slot.sourceWindow.at(slot.length - 1);
    if (Number.isNaN(slot.evictedSource))
      slot.nanCount -= 1;
  } else {
    slot.evictedSource = Number.NaN;
  }
  slot.sourceWindow.append(src);
  if (!Number.isFinite(src))
    slot.nanCount += 1;
  slot.barCount += 1;
  if (slot.barCount < slot.length)
    return Number.NaN;
  if (slot.nanCount > 0)
    return Number.NaN;
  return pearsonHead(slot.sourceWindow, slot.length, src);
}
function tickStep5(slot, src) {
  if (slot.barCount < slot.length)
    return Number.NaN;
  let nanCount = slot.prevClosedNanCount;
  if (Number.isNaN(slot.evictedSource))
    nanCount -= 1;
  if (!Number.isFinite(src))
    nanCount += 1;
  if (nanCount > 0)
    return Number.NaN;
  return pearsonHead(slot.sourceWindow, slot.length, src);
}
function trendStrengthIndex(slotId, source, length, opts) {
  const ctx = getCtx87();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot76(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickStep5(slot, src));
  } else {
    slot.outBuffer.append(closeStep6(slot, src));
  }
  return viewForOffset22(slot, opts?.offset ?? 0);
}

// ../runtime/dist/ta/trix.js
var DEFAULT_SIGNAL5 = 9;
function getCtx88() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.trix called outside an active script step");
  }
  return ctx;
}
function initSlot77(capacity, signalSeries) {
  const trixBuffer = new Float64RingBuffer(capacity);
  return {
    result: Object.freeze({
      trix: makeSeriesView(trixBuffer),
      signal: signalSeries
    }),
    trixBuffer,
    prevClosedEma3: Number.NaN,
    prevPrevClosedEma3: Number.NaN,
    shiftedResults: /* @__PURE__ */ new Map()
  };
}
function resultForOffset12(slot, offset, signalBuf) {
  if (offset === 0)
    return slot.result;
  let cached = slot.shiftedResults.get(offset);
  if (cached === void 0) {
    cached = Object.freeze({
      trix: makeShiftedSeriesView(slot.trixBuffer, offset),
      signal: makeShiftedSeriesView(signalBuf, offset)
    });
    slot.shiftedResults.set(offset, cached);
  }
  return cached;
}
function trix(slotId, source, length, opts) {
  const ctx = getCtx88();
  const signalLength = opts?.signalLength ?? DEFAULT_SIGNAL5;
  const offset = opts?.offset ?? 0;
  const src = readSourceValue(source);
  const e1 = ema(`${slotId}/ema1`, src, length).current;
  const e2 = ema(`${slotId}/ema2`, e1, length).current;
  const e3 = ema(`${slotId}/ema3`, e2, length).current;
  let slot = ctx.stream.taSlots.get(slotId);
  let prevE3;
  if (slot === void 0)
    prevE3 = Number.NaN;
  else if (ctx.isTick)
    prevE3 = slot.prevPrevClosedEma3;
  else
    prevE3 = slot.prevClosedEma3;
  const trixValue = Number.isFinite(e3) && Number.isFinite(prevE3) && prevE3 !== 0 ? 100 * (e3 - prevE3) / prevE3 : Number.NaN;
  const signalSeries = ema(`${slotId}/signal`, trixValue, signalLength);
  if (slot === void 0) {
    slot = initSlot77(ctx.stream.ohlcv.close.capacity, signalSeries);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const signalSubSlot = ctx.stream.taSlots.get(`${slotId}/signal`);
  if (ctx.isTick) {
    slot.trixBuffer.replaceHead(trixValue);
  } else {
    slot.trixBuffer.append(trixValue);
    slot.prevPrevClosedEma3 = slot.prevClosedEma3;
    if (Number.isFinite(e3)) {
      slot.prevClosedEma3 = e3;
    }
  }
  return resultForOffset12(slot, offset, signalSubSlot.outBuffer);
}

// ../runtime/dist/ta/tsi.js
var DEFAULT_FIRST3 = 25;
var DEFAULT_SECOND3 = 13;
var DEFAULT_SIGNAL6 = 13;
function getCtx89() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.tsi called outside an active script step");
  }
  return ctx;
}
function resultForOffset13(slot, offset) {
  if (offset === 0)
    return slot.result;
  let cached = slot.shiftedResults.get(offset);
  if (cached === void 0) {
    cached = Object.freeze({
      tsi: makeShiftedSeriesView(slot.tsiBuf, offset),
      signal: makeShiftedSeriesView(slot.signalBuf, offset)
    });
    slot.shiftedResults.set(offset, cached);
  }
  return cached;
}
function tsiValue(num, den) {
  if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0)
    return Number.NaN;
  return 100 * num / den;
}
function tsi(slotId, source, opts) {
  const ctx = getCtx89();
  const firstSmoothing = opts?.firstSmoothing ?? DEFAULT_FIRST3;
  const secondSmoothing = opts?.secondSmoothing ?? DEFAULT_SECOND3;
  const signalLength = opts?.signalLength ?? DEFAULT_SIGNAL6;
  const offset = opts?.offset ?? 0;
  const signalSlotId = `${slotId}/signal`;
  const isTick = ctx.isTick;
  const src = readSourceValue(source);
  let slot = ctx.stream.taSlots.get(slotId);
  const prevForDiff = isTick ? (
    /* c8 ignore next */
    slot?.prevClosedSrc ?? Number.NaN
  ) : slot?.prevSrc ?? Number.NaN;
  const mom = Number.isFinite(src) && Number.isFinite(prevForDiff) ? src - prevForDiff : Number.NaN;
  const absMom = Number.isFinite(mom) ? Math.abs(mom) : Number.NaN;
  const momEma1 = ema(`${slotId}/momEma1`, mom, firstSmoothing).current;
  const momEma2 = ema(`${slotId}/momEma2`, momEma1, secondSmoothing).current;
  const absEma1 = ema(`${slotId}/absMomEma1`, absMom, firstSmoothing).current;
  const absEma2 = ema(`${slotId}/absMomEma2`, absEma1, secondSmoothing).current;
  const tsiOut = tsiValue(momEma2, absEma2);
  const signalSeries = ema(signalSlotId, tsiOut, signalLength);
  if (slot === void 0) {
    const tsiBuf = new Float64RingBuffer(ctx.stream.ohlcv.close.capacity);
    const emaSlot = ctx.stream.taSlots.get(signalSlotId);
    slot = {
      result: Object.freeze({
        tsi: makeSeriesView(tsiBuf),
        signal: signalSeries
      }),
      tsiBuf,
      signalBuf: emaSlot.outBuffer,
      shiftedResults: /* @__PURE__ */ new Map(),
      prevSrc: src,
      prevClosedSrc: Number.NaN
    };
    ctx.stream.taSlots.set(slotId, slot);
    slot.tsiBuf.append(tsiOut);
    return resultForOffset13(slot, offset);
  }
  if (isTick) {
    slot.tsiBuf.replaceHead(tsiOut);
  } else {
    slot.tsiBuf.append(tsiOut);
    slot.prevClosedSrc = slot.prevSrc;
    slot.prevSrc = src;
  }
  return resultForOffset13(slot, offset);
}

// ../runtime/dist/ta/ulcerIndex.js
function getCtx90() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.ulcerIndex called outside an active script step");
  }
  return ctx;
}
function initSlot78(slotId, length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    highestSub: `${slotId}/highest`,
    drawdownSqWindow: new Float64RingBuffer(length),
    sumDrawdownSq: 0
  };
}
function drawdownSquared(src, maxSrc) {
  if (!Number.isFinite(src) || !Number.isFinite(maxSrc) || maxSrc === 0) {
    return Number.NaN;
  }
  const dd = 100 * (src - maxSrc) / maxSrc;
  return dd * dd;
}
function closeValue26(slot, src, maxSrc) {
  const ddSq = drawdownSquared(src, maxSrc);
  if (!Number.isFinite(ddSq)) {
    return Number.NaN;
  }
  if (slot.drawdownSqWindow.length === slot.length) {
    slot.sumDrawdownSq -= slot.drawdownSqWindow.at(slot.length - 1);
  }
  slot.drawdownSqWindow.append(ddSq);
  slot.sumDrawdownSq += ddSq;
  return Math.sqrt(slot.sumDrawdownSq / slot.drawdownSqWindow.length);
}
function tickValue26(slot, src, maxSrc) {
  if (slot.drawdownSqWindow.length === 0)
    return Number.NaN;
  const ddSq = drawdownSquared(src, maxSrc);
  if (!Number.isFinite(ddSq))
    return Number.NaN;
  const headSq = slot.drawdownSqWindow.at(0);
  const hypSum = slot.sumDrawdownSq - headSq + ddSq;
  return Math.sqrt(hypSum / slot.drawdownSqWindow.length);
}
function ulcerIndex(slotId, source, length, _opts) {
  const ctx = getCtx90();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot78(slotId, length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  const maxSeries = highest(slot.highestSub, source, length);
  const maxSrc = maxSeries.current;
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue26(slot, src, maxSrc));
  } else {
    slot.outBuffer.append(closeValue26(slot, src, maxSrc));
  }
  return slot.series;
}

// ../runtime/dist/ta/ultimateOsc.js
var DEFAULT_SHORT_LENGTH = 7;
var DEFAULT_MEDIUM_LENGTH = 14;
var DEFAULT_LONG_LENGTH = 28;
function getCtx91() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.ultimateOsc called outside an active script step");
  }
  return ctx;
}
function initSlot79(shortLength, mediumLength, longLength, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    shortLength,
    mediumLength,
    longLength,
    bpShort: new Float64RingBuffer(shortLength),
    bpMedium: new Float64RingBuffer(mediumLength),
    bpLong: new Float64RingBuffer(longLength),
    trShort: new Float64RingBuffer(shortLength),
    trMedium: new Float64RingBuffer(mediumLength),
    trLong: new Float64RingBuffer(longLength),
    sumBpShort: 0,
    sumBpMedium: 0,
    sumBpLong: 0,
    sumTrShort: 0,
    sumTrMedium: 0,
    sumTrLong: 0,
    barCount: 0,
    prevClose: Number.NaN,
    prevPrevClose: Number.NaN,
    headBpShort: 0,
    headBpMedium: 0,
    headBpLong: 0,
    headTrShort: 0,
    headTrMedium: 0,
    headTrLong: 0
  };
}
function computeBpTr(high, low, close2, prevClose) {
  if (!Number.isFinite(prevClose))
    return [0, 0];
  const trueLow = Math.min(low, prevClose);
  const trueHigh = Math.max(high, prevClose);
  return [close2 - trueLow, trueHigh - trueLow];
}
function pushToWindow(ring, sum2, incoming, capacity) {
  let outgoing = 0;
  if (ring.length >= capacity) {
    outgoing = ring.at(capacity - 1);
  }
  ring.append(incoming);
  return { newSum: sum2 + incoming - outgoing, outgoing };
}
function uoFromSums(sumBpShort, sumTrShort, sumBpMedium, sumTrMedium, sumBpLong, sumTrLong) {
  if (sumTrShort === 0 || sumTrMedium === 0 || sumTrLong === 0)
    return Number.NaN;
  const avgShort = sumBpShort / sumTrShort;
  const avgMedium = sumBpMedium / sumTrMedium;
  const avgLong = sumBpLong / sumTrLong;
  return 100 * (4 * avgShort + 2 * avgMedium + avgLong) / 7;
}
function closeValue27(slot, high, low, close2) {
  if (!Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close2)) {
    if (slot.barCount < slot.longLength)
      return Number.NaN;
    return uoFromSums(slot.sumBpShort, slot.sumTrShort, slot.sumBpMedium, slot.sumTrMedium, slot.sumBpLong, slot.sumTrLong);
  }
  const [bp, tr] = computeBpTr(high, low, close2, slot.prevClose);
  const short = pushToWindow(slot.bpShort, slot.sumBpShort, bp, slot.shortLength);
  slot.sumBpShort = short.newSum;
  const medium = pushToWindow(slot.bpMedium, slot.sumBpMedium, bp, slot.mediumLength);
  slot.sumBpMedium = medium.newSum;
  const long = pushToWindow(slot.bpLong, slot.sumBpLong, bp, slot.longLength);
  slot.sumBpLong = long.newSum;
  const trShort = pushToWindow(slot.trShort, slot.sumTrShort, tr, slot.shortLength);
  slot.sumTrShort = trShort.newSum;
  const trMedium = pushToWindow(slot.trMedium, slot.sumTrMedium, tr, slot.mediumLength);
  slot.sumTrMedium = trMedium.newSum;
  const trLong = pushToWindow(slot.trLong, slot.sumTrLong, tr, slot.longLength);
  slot.sumTrLong = trLong.newSum;
  slot.prevPrevClose = slot.prevClose;
  slot.prevClose = close2;
  slot.barCount += 1;
  slot.headBpShort = bp;
  slot.headBpMedium = bp;
  slot.headBpLong = bp;
  slot.headTrShort = tr;
  slot.headTrMedium = tr;
  slot.headTrLong = tr;
  if (slot.barCount < slot.longLength)
    return Number.NaN;
  return uoFromSums(slot.sumBpShort, slot.sumTrShort, slot.sumBpMedium, slot.sumTrMedium, slot.sumBpLong, slot.sumTrLong);
}
function tickValue27(slot, high, low, close2) {
  if (slot.barCount < slot.longLength)
    return Number.NaN;
  if (!Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close2)) {
    return uoFromSums(slot.sumBpShort, slot.sumTrShort, slot.sumBpMedium, slot.sumTrMedium, slot.sumBpLong, slot.sumTrLong);
  }
  const [tickBp, tickTr] = computeBpTr(high, low, close2, slot.prevPrevClose);
  return uoFromSums(slot.sumBpShort - slot.headBpShort + tickBp, slot.sumTrShort - slot.headTrShort + tickTr, slot.sumBpMedium - slot.headBpMedium + tickBp, slot.sumTrMedium - slot.headTrMedium + tickTr, slot.sumBpLong - slot.headBpLong + tickBp, slot.sumTrLong - slot.headTrLong + tickTr);
}
function ultimateOsc(slotId, opts) {
  const ctx = getCtx91();
  const shortLength = opts?.shortLength ?? DEFAULT_SHORT_LENGTH;
  const mediumLength = opts?.mediumLength ?? DEFAULT_MEDIUM_LENGTH;
  const longLength = opts?.longLength ?? DEFAULT_LONG_LENGTH;
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot79(shortLength, mediumLength, longLength, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const bar = ctx.stream.bar;
  const high = +bar.high;
  const low = +bar.low;
  const close2 = +bar.close;
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue27(slot, high, low, close2));
  } else {
    slot.outBuffer.append(closeValue27(slot, high, low, close2));
  }
  return slot.series;
}

// ../runtime/dist/ta/valuewhen.js
function getCtx92() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.valuewhen called outside an active script step");
  }
  return ctx;
}
function readBoolean(condition) {
  return condition.current;
}
function initSlot80(occurrence, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  const ringCapacity = occurrence + 1;
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    shiftedSeries: /* @__PURE__ */ new Map(),
    occurrence,
    capacity: ringCapacity,
    ring: [],
    matchCount: 0,
    prevRing: [],
    prevMatchCount: 0
  };
}
function emitFromState(occurrence, ring, matchCount) {
  if (matchCount < occurrence + 1)
    return Number.NaN;
  return ring[0];
}
function closeValue28(slot, src, fired) {
  slot.prevRing = slot.ring.slice();
  slot.prevMatchCount = slot.matchCount;
  if (fired) {
    slot.ring.push(src);
    if (slot.ring.length > slot.capacity)
      slot.ring.shift();
    slot.matchCount += 1;
  }
  return emitFromState(slot.occurrence, slot.ring, slot.matchCount);
}
function tickValue28(slot, src, fired) {
  const ring = slot.prevRing.slice();
  let count = slot.prevMatchCount;
  if (fired) {
    ring.push(src);
    if (ring.length > slot.capacity)
      ring.shift();
    count += 1;
  }
  return emitFromState(slot.occurrence, ring, count);
}
function valuewhen(slotId, condition, source, occurrence = 0, opts = {}) {
  const ctx = getCtx92();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot80(occurrence, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const fired = readBoolean(condition);
  const src = readSourceValue(source);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue28(slot, src, fired));
  } else {
    slot.outBuffer.append(closeValue28(slot, src, fired));
  }
  const offset = opts.offset ?? 0;
  if (offset === 0)
    return slot.series;
  const shifted = slot.shiftedSeries.get(offset);
  if (shifted !== void 0)
    return shifted;
  const next = makeShiftedSeriesView(slot.outBuffer, offset);
  slot.shiftedSeries.set(offset, next);
  return next;
}

// ../runtime/dist/ta/visibleRangeVolumeProfile.js
function getCtx93() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.visibleRangeVolumeProfile called outside an active script step");
  }
  return ctx;
}
function initSlot81(capacity) {
  const core = createVolumeProfileCore(capacity);
  const slot = {
    ...core,
    result: Object.freeze({
      get buckets() {
        return slot.buckets;
      },
      poc: makeSeriesView(core.pocBuffer),
      valHigh: makeSeriesView(core.valHighBuffer),
      valLow: makeSeriesView(core.valLowBuffer)
    }),
    shiftedResults: /* @__PURE__ */ new Map()
  };
  return slot;
}
function resultForOffset14(slot, offset) {
  if (offset === 0)
    return slot.result;
  let cached = slot.shiftedResults.get(offset);
  if (cached === void 0) {
    cached = Object.freeze({
      get buckets() {
        return slot.buckets;
      },
      poc: makeShiftedSeriesView(slot.pocBuffer, offset),
      valHigh: makeShiftedSeriesView(slot.valHighBuffer, offset),
      valLow: makeShiftedSeriesView(slot.valLowBuffer, offset)
    });
    slot.shiftedResults.set(offset, cached);
  }
  return cached;
}
function visibleRangeVolumeProfile(slotId, opts) {
  const ctx = getCtx93();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot81(ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const { fromTime, toTime } = ctx.stream.bar.viewport;
  const snapshot6 = resolveVolumeProfileSnapshot({
    bars: collectProfileBars(ctx.stream.ohlcv, (time3) => time3 < fromTime, toTime),
    bucketColor: opts?.bucketColor,
    config: volumeProfileConfigFromOpts(opts ?? {})
  });
  commitVolumeProfileSnapshot(slot, ctx.isTick, snapshot6);
  emitVolumeProfileHistogram(ctx, slotId, "Visible Range Volume Profile", snapshot6.poc, snapshot6.buckets);
  return resultForOffset14(slot, opts?.offset ?? 0);
}

// ../runtime/dist/ta/vol.js
function getCtx94() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.vol called outside an active script step");
  }
  return ctx;
}
function initSlot82(capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return { outBuffer, series: makeSeriesView(outBuffer) };
}
function vol(slotId, _opts) {
  const ctx = getCtx94();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot82(ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const value = ctx.stream.bar.volume;
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(value);
  } else {
    slot.outBuffer.append(value);
  }
  return slot.series;
}

// ../runtime/dist/ta/volatilityStop.js
var DEFAULT_LENGTH9 = 20;
var DEFAULT_MULTIPLIER8 = 2;
var TREND_UP3 = 1;
var TREND_DOWN3 = -1;
var TREND_UNKNOWN = 0;
function getCtx95() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.volatilityStop called outside an active script step");
  }
  return ctx;
}
function initSlot83(capacity, length, multiplier) {
  const valueBuffer = new Float64RingBuffer(capacity);
  const directionBuffer = new Float64RingBuffer(capacity);
  return {
    outputs: Object.freeze({
      value: makeSeriesView(valueBuffer),
      direction: makeSeriesView(directionBuffer)
    }),
    valueBuffer,
    directionBuffer,
    length,
    multiplier,
    warmBarCount: 0,
    direction: TREND_UNKNOWN,
    prevStop: Number.NaN,
    prevSrc: Number.NaN,
    prevClosedWarmBarCount: 0,
    prevClosedDirection: TREND_UNKNOWN,
    prevClosedPrevStop: Number.NaN,
    prevClosedPrevSrc: Number.NaN
  };
}
function snapshot4(slot) {
  slot.prevClosedWarmBarCount = slot.warmBarCount;
  slot.prevClosedDirection = slot.direction;
  slot.prevClosedPrevStop = slot.prevStop;
  slot.prevClosedPrevSrc = slot.prevSrc;
}
function recurrenceStep3(src, atrValue, multiplier, prevDirection, prevStop, prevSrc) {
  if (prevDirection === TREND_UNKNOWN) {
    const newDirection = src >= prevSrc ? TREND_UP3 : TREND_DOWN3;
    const stop = newDirection === TREND_UP3 ? src - multiplier * atrValue : src + multiplier * atrValue;
    return {
      value: stop,
      direction: newDirection,
      nextDirection: newDirection,
      nextStop: stop
    };
  }
  if (prevDirection === TREND_UP3) {
    let next2 = src - multiplier * atrValue;
    if (next2 < prevStop)
      next2 = prevStop;
    if (src < next2) {
      next2 = src + multiplier * atrValue;
      return {
        value: next2,
        direction: TREND_DOWN3,
        nextDirection: TREND_DOWN3,
        nextStop: next2
      };
    }
    return { value: next2, direction: TREND_UP3, nextDirection: TREND_UP3, nextStop: next2 };
  }
  let next = src + multiplier * atrValue;
  if (next > prevStop)
    next = prevStop;
  if (src > next) {
    next = src - multiplier * atrValue;
    return {
      value: next,
      direction: TREND_UP3,
      nextDirection: TREND_UP3,
      nextStop: next
    };
  }
  return { value: next, direction: TREND_DOWN3, nextDirection: TREND_DOWN3, nextStop: next };
}
function closeStep7(slot, src, atrValue) {
  if (!Number.isFinite(src) || !Number.isFinite(atrValue)) {
    return { value: Number.NaN, direction: Number.NaN };
  }
  snapshot4(slot);
  if (slot.warmBarCount === 0) {
    slot.warmBarCount = 1;
    slot.prevSrc = src;
    slot.direction = TREND_UNKNOWN;
    slot.prevStop = Number.NaN;
    return { value: Number.NaN, direction: Number.NaN };
  }
  const step2 = recurrenceStep3(src, atrValue, slot.multiplier, slot.direction, slot.prevStop, slot.prevSrc);
  slot.warmBarCount += 1;
  slot.direction = step2.nextDirection;
  slot.prevStop = step2.nextStop;
  slot.prevSrc = src;
  return { value: step2.value, direction: step2.direction };
}
function tickStep6(slot, src, atrValue) {
  if (!Number.isFinite(src) || !Number.isFinite(atrValue)) {
    return { value: Number.NaN, direction: Number.NaN };
  }
  if (slot.prevClosedWarmBarCount === 0) {
    return { value: Number.NaN, direction: Number.NaN };
  }
  const step2 = recurrenceStep3(src, atrValue, slot.multiplier, slot.prevClosedDirection, slot.prevClosedPrevStop, slot.prevClosedPrevSrc);
  return { value: step2.value, direction: step2.direction };
}
function volatilityStop(slotId, opts) {
  const ctx = getCtx95();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    const length = opts?.length ?? DEFAULT_LENGTH9;
    const multiplier = opts?.multiplier ?? DEFAULT_MULTIPLIER8;
    slot = initSlot83(ctx.stream.ohlcv.close.capacity, length, multiplier);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const atrSeries = atr(`${slotId}/atr`, slot.length);
  const src = +ctx.stream.bar.close;
  const atrValue = atrSeries.current;
  if (ctx.isTick) {
    const { value, direction } = tickStep6(slot, src, atrValue);
    slot.valueBuffer.replaceHead(value);
    slot.directionBuffer.replaceHead(direction);
  } else {
    const { value, direction } = closeStep7(slot, src, atrValue);
    slot.valueBuffer.append(value);
    slot.directionBuffer.append(direction);
  }
  return slot.outputs;
}

// ../runtime/dist/ta/vortex.js
function getCtx96() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.vortex called outside an active script step");
  }
  return ctx;
}
function trueRange3(high, low, prevClose) {
  if (!Number.isFinite(prevClose))
    return high - low;
  return Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose));
}
function initSlot84(length, capacity) {
  const plusBuffer = new Float64RingBuffer(capacity);
  const minusBuffer = new Float64RingBuffer(capacity);
  return {
    result: Object.freeze({
      plus: makeSeriesView(plusBuffer),
      minus: makeSeriesView(minusBuffer)
    }),
    plusBuffer,
    minusBuffer,
    length,
    vmPlusWindow: new Float64RingBuffer(length),
    vmMinusWindow: new Float64RingBuffer(length),
    trWindow: new Float64RingBuffer(length),
    runningPlus: 0,
    runningMinus: 0,
    runningTr: 0,
    prevHigh: Number.NaN,
    prevLow: Number.NaN,
    prevClose: Number.NaN,
    prevPrevHigh: Number.NaN,
    prevPrevLow: Number.NaN,
    prevPrevClose: Number.NaN,
    prevClosedRunningPlus: 0,
    prevClosedRunningMinus: 0,
    prevClosedRunningTr: 0,
    evictedPlus: 0,
    evictedMinus: 0,
    evictedTr: 0,
    barCount: 0,
    shiftedResults: /* @__PURE__ */ new Map()
  };
}
function resultForOffset15(slot, offset) {
  if (offset === 0)
    return slot.result;
  let cached = slot.shiftedResults.get(offset);
  if (cached === void 0) {
    cached = Object.freeze({
      plus: makeShiftedSeriesView(slot.plusBuffer, offset),
      minus: makeShiftedSeriesView(slot.minusBuffer, offset)
    });
    slot.shiftedResults.set(offset, cached);
  }
  return cached;
}
function divide(num, den) {
  if (den === 0 || !Number.isFinite(den) || !Number.isFinite(num))
    return Number.NaN;
  return num / den;
}
function closeStep8(slot, high, low, close2) {
  if (!Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close2)) {
    return { plus: Number.NaN, minus: Number.NaN };
  }
  slot.barCount += 1;
  slot.prevClosedRunningPlus = slot.runningPlus;
  slot.prevClosedRunningMinus = slot.runningMinus;
  slot.prevClosedRunningTr = slot.runningTr;
  const tr = trueRange3(high, low, slot.prevClose);
  const vmPlus = Number.isFinite(slot.prevLow) ? Math.abs(high - slot.prevLow) : 0;
  const vmMinus = Number.isFinite(slot.prevHigh) ? Math.abs(low - slot.prevHigh) : 0;
  slot.prevPrevHigh = slot.prevHigh;
  slot.prevPrevLow = slot.prevLow;
  slot.prevPrevClose = slot.prevClose;
  slot.prevHigh = high;
  slot.prevLow = low;
  slot.prevClose = close2;
  if (slot.vmPlusWindow.length >= slot.length) {
    slot.evictedPlus = slot.vmPlusWindow.at(slot.length - 1);
    slot.evictedMinus = slot.vmMinusWindow.at(slot.length - 1);
    slot.evictedTr = slot.trWindow.at(slot.length - 1);
    slot.runningPlus -= slot.evictedPlus;
    slot.runningMinus -= slot.evictedMinus;
    slot.runningTr -= slot.evictedTr;
  } else {
    slot.evictedPlus = 0;
    slot.evictedMinus = 0;
    slot.evictedTr = 0;
  }
  slot.vmPlusWindow.append(vmPlus);
  slot.vmMinusWindow.append(vmMinus);
  slot.trWindow.append(tr);
  slot.runningPlus += vmPlus;
  slot.runningMinus += vmMinus;
  slot.runningTr += tr;
  if (slot.barCount <= slot.length) {
    return { plus: Number.NaN, minus: Number.NaN };
  }
  return {
    plus: divide(slot.runningPlus, slot.runningTr),
    minus: divide(slot.runningMinus, slot.runningTr)
  };
}
function tickStep7(slot, high, low, close2) {
  if (slot.barCount <= slot.length)
    return { plus: Number.NaN, minus: Number.NaN };
  if (!Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close2)) {
    return { plus: Number.NaN, minus: Number.NaN };
  }
  const tr = trueRange3(high, low, slot.prevPrevClose);
  const vmPlus = Number.isFinite(slot.prevPrevLow) ? Math.abs(high - slot.prevPrevLow) : 0;
  const vmMinus = Number.isFinite(slot.prevPrevHigh) ? Math.abs(low - slot.prevPrevHigh) : 0;
  const runningPlus = slot.prevClosedRunningPlus - slot.evictedPlus + vmPlus;
  const runningMinus = slot.prevClosedRunningMinus - slot.evictedMinus + vmMinus;
  const runningTr = slot.prevClosedRunningTr - slot.evictedTr + tr;
  return {
    plus: divide(runningPlus, runningTr),
    minus: divide(runningMinus, runningTr)
  };
}
function vortex(slotId, length, opts) {
  const ctx = getCtx96();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot84(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const bar = ctx.stream.bar;
  const high = +bar.high;
  const low = +bar.low;
  const close2 = +bar.close;
  if (ctx.isTick) {
    const { plus, minus } = tickStep7(slot, high, low, close2);
    slot.plusBuffer.replaceHead(plus);
    slot.minusBuffer.replaceHead(minus);
  } else {
    const { plus, minus } = closeStep8(slot, high, low, close2);
    slot.plusBuffer.append(plus);
    slot.minusBuffer.append(minus);
  }
  return resultForOffset15(slot, opts?.offset ?? 0);
}

// ../runtime/dist/ta/vwap.js
var MS_PER_DAY3 = 864e5;
function getCtx97() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.vwap called outside an active script step");
  }
  return ctx;
}
function initSlot85(capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    cumPV: 0,
    cumV: 0,
    currentDayKey: Number.NaN,
    prevClosedCumPV: 0,
    prevClosedCumV: 0,
    prevClosedDayKey: Number.NaN
  };
}
function readSource2(ctx, source) {
  if (source === void 0) {
    const barVwap = ctx.stream.bar.vwap;
    if (typeof barVwap === "number" && Number.isFinite(barVwap) && barVwap > 0) {
      return barVwap;
    }
    return +ctx.stream.bar.hlc3;
  }
  switch (source) {
    case "close":
      return +ctx.stream.bar.close;
    case "hl2":
      return +ctx.stream.bar.hl2;
    case "hlc3":
      return +ctx.stream.bar.hlc3;
    case "ohlc4":
      return +ctx.stream.bar.ohlc4;
    case "hlcc4":
      return +ctx.stream.bar.hlcc4;
  }
}
function dayKeyOf2(time3) {
  return Math.floor(time3 / MS_PER_DAY3);
}
function fold7(inCumPV, inCumV, inDayKey, dayKey, src, volume) {
  let cumPV = inCumPV;
  let cumV = inCumV;
  if (inDayKey !== dayKey) {
    cumPV = 0;
    cumV = 0;
  }
  if (Number.isFinite(src) && Number.isFinite(volume) && volume > 0) {
    cumPV += src * volume;
    cumV += volume;
  }
  return { cumPV, cumV, dayKey };
}
function valueFromCum2(cumPV, cumV) {
  if (cumV === 0)
    return Number.NaN;
  return cumPV / cumV;
}
function vwap(slotId, opts) {
  const ctx = getCtx97();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot85(ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSource2(ctx, opts?.source);
  const volume = +ctx.stream.bar.volume;
  const dayKey = dayKeyOf2(ctx.stream.bar.time);
  if (ctx.isTick) {
    const next2 = fold7(slot.prevClosedCumPV, slot.prevClosedCumV, slot.prevClosedDayKey, dayKey, src, volume);
    slot.outBuffer.replaceHead(valueFromCum2(next2.cumPV, next2.cumV));
    return slot.series;
  }
  slot.prevClosedCumPV = slot.cumPV;
  slot.prevClosedCumV = slot.cumV;
  slot.prevClosedDayKey = slot.currentDayKey;
  const next = fold7(slot.cumPV, slot.cumV, slot.currentDayKey, dayKey, src, volume);
  slot.cumPV = next.cumPV;
  slot.cumV = next.cumV;
  slot.currentDayKey = next.dayKey;
  slot.outBuffer.append(valueFromCum2(slot.cumPV, slot.cumV));
  return slot.series;
}

// ../runtime/dist/ta/vwma.js
function getCtx98() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.vwma called outside an active script step");
  }
  return ctx;
}
function initSlot86(length, capacity) {
  const outBuffer = new Float64RingBuffer(capacity);
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    length,
    sourceWindow: new Float64RingBuffer(length),
    volumeWindow: new Float64RingBuffer(length)
  };
}
function weightedFromWindows(slot) {
  let pvSum = 0;
  let volSum = 0;
  for (let j = 0; j < slot.length; j += 1) {
    const value = slot.sourceWindow.at(j);
    if (!Number.isFinite(value))
      return Number.NaN;
    const rawVol = slot.volumeWindow.at(j);
    const v = Number.isFinite(rawVol) ? rawVol : 0;
    pvSum += value * v;
    volSum += v;
  }
  return volSum > 0 ? pvSum / volSum : Number.NaN;
}
function closeValue29(slot, src, vol2) {
  slot.sourceWindow.append(src);
  slot.volumeWindow.append(vol2);
  if (slot.sourceWindow.length < slot.length)
    return Number.NaN;
  return weightedFromWindows(slot);
}
function tickValue29(slot, src, vol2) {
  if (slot.sourceWindow.length < slot.length)
    return Number.NaN;
  if (!Number.isFinite(src))
    return Number.NaN;
  const headVol = Number.isFinite(vol2) ? vol2 : 0;
  let pvSum = src * headVol;
  let volSum = headVol;
  for (let j = 1; j < slot.length; j += 1) {
    const value = slot.sourceWindow.at(j);
    if (!Number.isFinite(value))
      return Number.NaN;
    const rawVol = slot.volumeWindow.at(j);
    const v = Number.isFinite(rawVol) ? rawVol : 0;
    pvSum += value * v;
    volSum += v;
  }
  return volSum > 0 ? pvSum / volSum : Number.NaN;
}
function vwma(slotId, source, length, _opts) {
  const ctx = getCtx98();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    slot = initSlot86(length, ctx.stream.ohlcv.close.capacity);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const src = readSourceValue(source);
  const vol2 = +ctx.stream.bar.volume;
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(tickValue29(slot, src, vol2));
  } else {
    slot.outBuffer.append(closeValue29(slot, src, vol2));
  }
  return slot.series;
}

// ../runtime/dist/ta/williamsFractal.js
var DEFAULT_LENGTH10 = 2;
function getCtx99() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.williamsFractal called outside an active script step");
  }
  return ctx;
}
function initSlot87(capacity, length) {
  const upBuffer = new Float64RingBuffer(capacity);
  const downBuffer = new Float64RingBuffer(capacity);
  const lastUpBuffer = new Float64RingBuffer(capacity);
  const lastDownBuffer = new Float64RingBuffer(capacity);
  const windowSize = 2 * length + 1;
  return {
    outputs: Object.freeze({
      up: makeSeriesView(upBuffer),
      down: makeSeriesView(downBuffer),
      lastUp: makeSeriesView(lastUpBuffer),
      lastDown: makeSeriesView(lastDownBuffer)
    }),
    upBuffer,
    downBuffer,
    lastUpBuffer,
    lastDownBuffer,
    length,
    highWindow: new Float64RingBuffer(windowSize),
    lowWindow: new Float64RingBuffer(windowSize),
    barCount: 0,
    lastConfirmedUp: Number.NaN,
    lastConfirmedDown: Number.NaN,
    prevClosedLastUp: Number.NaN,
    prevClosedLastDown: Number.NaN
  };
}
function scanUpFractal(highWindow, headHigh, length) {
  const centreHigh = highWindow.at(length);
  if (!Number.isFinite(centreHigh))
    return Number.NaN;
  const windowSize = 2 * length + 1;
  for (let k = 0; k < windowSize; k += 1) {
    if (k === length)
      continue;
    const v = k === 0 ? headHigh : highWindow.at(k);
    if (!Number.isFinite(v))
      return Number.NaN;
    if (v >= centreHigh)
      return Number.NaN;
  }
  return centreHigh;
}
function scanDownFractal(lowWindow, headLow, length) {
  const centreLow = lowWindow.at(length);
  if (!Number.isFinite(centreLow))
    return Number.NaN;
  const windowSize = 2 * length + 1;
  for (let k = 0; k < windowSize; k += 1) {
    if (k === length)
      continue;
    const v = k === 0 ? headLow : lowWindow.at(k);
    if (!Number.isFinite(v))
      return Number.NaN;
    if (v <= centreLow)
      return Number.NaN;
  }
  return centreLow;
}
function williamsFractal(slotId, opts) {
  const ctx = getCtx99();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    const length = opts?.length ?? DEFAULT_LENGTH10;
    slot = initSlot87(ctx.stream.ohlcv.close.capacity, length);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const bar = ctx.stream.bar;
  const high = +bar.high;
  const low = +bar.low;
  const windowSize = 2 * slot.length + 1;
  if (ctx.isTick) {
    const upVal = slot.barCount < windowSize ? Number.NaN : scanUpFractal(slot.highWindow, high, slot.length);
    const downVal = slot.barCount < windowSize ? Number.NaN : scanDownFractal(slot.lowWindow, low, slot.length);
    slot.upBuffer.replaceHead(upVal);
    slot.downBuffer.replaceHead(downVal);
    slot.lastUpBuffer.replaceHead(Number.isFinite(upVal) ? upVal : slot.prevClosedLastUp);
    slot.lastDownBuffer.replaceHead(Number.isFinite(downVal) ? downVal : slot.prevClosedLastDown);
  } else {
    slot.prevClosedLastUp = slot.lastConfirmedUp;
    slot.prevClosedLastDown = slot.lastConfirmedDown;
    slot.highWindow.append(high);
    slot.lowWindow.append(low);
    slot.barCount += 1;
    const upVal = slot.barCount < windowSize ? Number.NaN : scanUpFractal(slot.highWindow, slot.highWindow.at(0), slot.length);
    const downVal = slot.barCount < windowSize ? Number.NaN : scanDownFractal(slot.lowWindow, slot.lowWindow.at(0), slot.length);
    if (Number.isFinite(upVal)) {
      slot.lastConfirmedUp = upVal;
    }
    if (Number.isFinite(downVal)) {
      slot.lastConfirmedDown = downVal;
    }
    slot.upBuffer.append(upVal);
    slot.downBuffer.append(downVal);
    slot.lastUpBuffer.append(slot.lastConfirmedUp);
    slot.lastDownBuffer.append(slot.lastConfirmedDown);
  }
  return slot.outputs;
}

// ../runtime/dist/ta/williamsR.js
function getCtx100() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.williamsR called outside an active script step");
  }
  return ctx;
}
function williamsRValue(hh, ll, close2) {
  if (!Number.isFinite(hh) || !Number.isFinite(ll) || !Number.isFinite(close2)) {
    return Number.NaN;
  }
  const denom = hh - ll;
  if (denom === 0)
    return Number.NaN;
  return -100 * (hh - close2) / denom;
}
function williamsR(slotId, length, _opts) {
  const ctx = getCtx100();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    const outBuffer = new Float64RingBuffer(ctx.stream.ohlcv.close.capacity);
    slot = { outBuffer, series: makeSeriesView(outBuffer) };
    ctx.stream.taSlots.set(slotId, slot);
  }
  const bar = ctx.stream.bar;
  const hh = highest(`${slotId}/hh`, bar.high, length).current;
  const ll = lowest(`${slotId}/ll`, bar.low, length).current;
  const value = williamsRValue(hh, ll, +bar.close);
  if (ctx.isTick) {
    slot.outBuffer.replaceHead(value);
  } else {
    slot.outBuffer.append(value);
  }
  return slot.series;
}

// ../runtime/dist/ta/zigZag.js
var DEFAULT_DEVIATION = 5;
var DEFAULT_DEPTH = 10;
var TREND_UP4 = 1;
var TREND_DOWN4 = -1;
var TREND_UNKNOWN2 = 0;
function getCtx101() {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error("ta.zigZag called outside an active script step");
  }
  return ctx;
}
function initSlot88(capacity, deviation, depth) {
  const valueBuffer = new Float64RingBuffer(capacity);
  const directionBuffer = new Float64RingBuffer(capacity);
  return {
    outputs: Object.freeze({
      value: makeSeriesView(valueBuffer),
      direction: makeSeriesView(directionBuffer)
    }),
    valueBuffer,
    directionBuffer,
    deviation,
    depth,
    barCount: 0,
    direction: TREND_UNKNOWN2,
    lastPivotPrice: Number.NaN,
    lastPivotIndex: -1,
    peakSinceLastPivot: Number.NaN,
    peakIndex: -1,
    prevClosedBarCount: 0,
    prevClosedDirection: TREND_UNKNOWN2,
    prevClosedLastPivotPrice: Number.NaN,
    prevClosedLastPivotIndex: -1,
    prevClosedPeakSinceLastPivot: Number.NaN,
    prevClosedPeakIndex: -1
  };
}
function snapshot5(slot) {
  slot.prevClosedBarCount = slot.barCount;
  slot.prevClosedDirection = slot.direction;
  slot.prevClosedLastPivotPrice = slot.lastPivotPrice;
  slot.prevClosedLastPivotIndex = slot.lastPivotIndex;
  slot.prevClosedPeakSinceLastPivot = slot.peakSinceLastPivot;
  slot.prevClosedPeakIndex = slot.peakIndex;
}
function recurrenceStep4(close2, barIndex, deviation, depth, prevDirection, prevLastPivotPrice, prevLastPivotIndex, prevPeakSinceLastPivot, prevPeakIndex) {
  const pctChangeVsPivot = (close2 - prevLastPivotPrice) / prevLastPivotPrice * 100;
  const barsSincePivot = barIndex - prevLastPivotIndex;
  if (prevDirection === TREND_UNKNOWN2) {
    if (Math.abs(pctChangeVsPivot) >= deviation && barsSincePivot >= depth && prevLastPivotPrice !== 0) {
      const newDirection = pctChangeVsPivot > 0 ? TREND_UP4 : TREND_DOWN4;
      return {
        value: close2,
        direction: newDirection,
        nextDirection: newDirection,
        nextLastPivotPrice: close2,
        nextLastPivotIndex: barIndex,
        nextPeakSinceLastPivot: close2,
        nextPeakIndex: barIndex
      };
    }
    return {
      value: Number.NaN,
      direction: Number.NaN,
      nextDirection: TREND_UNKNOWN2,
      nextLastPivotPrice: prevLastPivotPrice,
      nextLastPivotIndex: prevLastPivotIndex,
      nextPeakSinceLastPivot: prevPeakSinceLastPivot,
      nextPeakIndex: prevPeakIndex
    };
  }
  if (prevDirection === TREND_UP4) {
    if (close2 > prevPeakSinceLastPivot) {
      return {
        value: prevLastPivotPrice,
        direction: TREND_UP4,
        nextDirection: TREND_UP4,
        nextLastPivotPrice: prevLastPivotPrice,
        nextLastPivotIndex: prevLastPivotIndex,
        nextPeakSinceLastPivot: close2,
        nextPeakIndex: barIndex
      };
    }
    const pctDropFromPeak = (prevPeakSinceLastPivot - close2) / prevPeakSinceLastPivot * 100;
    const barsSincePeak = barIndex - prevPeakIndex;
    if (pctDropFromPeak >= deviation && barsSincePeak >= depth) {
      return {
        value: prevPeakSinceLastPivot,
        direction: TREND_DOWN4,
        nextDirection: TREND_DOWN4,
        nextLastPivotPrice: prevPeakSinceLastPivot,
        nextLastPivotIndex: prevPeakIndex,
        nextPeakSinceLastPivot: close2,
        nextPeakIndex: barIndex
      };
    }
    return {
      value: prevLastPivotPrice,
      direction: TREND_UP4,
      nextDirection: TREND_UP4,
      nextLastPivotPrice: prevLastPivotPrice,
      nextLastPivotIndex: prevLastPivotIndex,
      nextPeakSinceLastPivot: prevPeakSinceLastPivot,
      nextPeakIndex: prevPeakIndex
    };
  }
  if (close2 < prevPeakSinceLastPivot) {
    return {
      value: prevLastPivotPrice,
      direction: TREND_DOWN4,
      nextDirection: TREND_DOWN4,
      nextLastPivotPrice: prevLastPivotPrice,
      nextLastPivotIndex: prevLastPivotIndex,
      nextPeakSinceLastPivot: close2,
      nextPeakIndex: barIndex
    };
  }
  const pctRiseFromTrough = prevPeakSinceLastPivot !== 0 ? (close2 - prevPeakSinceLastPivot) / prevPeakSinceLastPivot * 100 : 0;
  const barsSinceTrough = barIndex - prevPeakIndex;
  if (pctRiseFromTrough >= deviation && barsSinceTrough >= depth) {
    return {
      value: prevPeakSinceLastPivot,
      direction: TREND_UP4,
      nextDirection: TREND_UP4,
      nextLastPivotPrice: prevPeakSinceLastPivot,
      nextLastPivotIndex: prevPeakIndex,
      nextPeakSinceLastPivot: close2,
      nextPeakIndex: barIndex
    };
  }
  return {
    value: prevLastPivotPrice,
    direction: TREND_DOWN4,
    nextDirection: TREND_DOWN4,
    nextLastPivotPrice: prevLastPivotPrice,
    nextLastPivotIndex: prevLastPivotIndex,
    nextPeakSinceLastPivot: prevPeakSinceLastPivot,
    nextPeakIndex: prevPeakIndex
  };
}
function closeStep9(slot, close2, barIndex) {
  if (!Number.isFinite(close2)) {
    return { value: Number.NaN, direction: Number.NaN };
  }
  snapshot5(slot);
  if (slot.barCount === 0) {
    slot.barCount = 1;
    slot.lastPivotPrice = close2;
    slot.lastPivotIndex = 0;
    slot.peakSinceLastPivot = close2;
    slot.peakIndex = 0;
    slot.direction = TREND_UNKNOWN2;
    return { value: Number.NaN, direction: Number.NaN };
  }
  const step2 = recurrenceStep4(close2, barIndex, slot.deviation, slot.depth, slot.direction, slot.lastPivotPrice, slot.lastPivotIndex, slot.peakSinceLastPivot, slot.peakIndex);
  slot.barCount += 1;
  slot.direction = step2.nextDirection;
  slot.lastPivotPrice = step2.nextLastPivotPrice;
  slot.lastPivotIndex = step2.nextLastPivotIndex;
  slot.peakSinceLastPivot = step2.nextPeakSinceLastPivot;
  slot.peakIndex = step2.nextPeakIndex;
  return { value: step2.value, direction: step2.direction };
}
function tickStep8(slot, close2, barIndex) {
  if (!Number.isFinite(close2)) {
    return { value: Number.NaN, direction: Number.NaN };
  }
  if (slot.prevClosedBarCount === 0) {
    return { value: Number.NaN, direction: Number.NaN };
  }
  const step2 = recurrenceStep4(close2, barIndex, slot.deviation, slot.depth, slot.prevClosedDirection, slot.prevClosedLastPivotPrice, slot.prevClosedLastPivotIndex, slot.prevClosedPeakSinceLastPivot, slot.prevClosedPeakIndex);
  return { value: step2.value, direction: step2.direction };
}
function zigZag(slotId, opts) {
  const ctx = getCtx101();
  let slot = ctx.stream.taSlots.get(slotId);
  if (slot === void 0) {
    const deviation = opts?.deviation ?? DEFAULT_DEVIATION;
    const depth = opts?.depth ?? DEFAULT_DEPTH;
    slot = initSlot88(ctx.stream.ohlcv.close.capacity, deviation, depth);
    ctx.stream.taSlots.set(slotId, slot);
  }
  const close2 = +ctx.stream.bar.close;
  if (ctx.isTick) {
    const barIndexForStep = slot.prevClosedBarCount;
    const { value, direction } = tickStep8(slot, close2, barIndexForStep);
    slot.valueBuffer.replaceHead(value);
    slot.directionBuffer.replaceHead(direction);
  } else {
    const barIndexForStep = slot.barCount;
    const { value, direction } = closeStep9(slot, close2, barIndexForStep);
    slot.valueBuffer.append(value);
    slot.directionBuffer.append(direction);
  }
  return slot.outputs;
}

// ../runtime/dist/ta/registry.js
var TA_REGISTRY = Object.freeze({
  supportResistanceZones,
  sma,
  ema,
  stdev,
  bb,
  rsi,
  macd,
  atr,
  crossover,
  crossunder,
  cross,
  cum,
  nz: nz2,
  highest,
  lowest,
  highestbars,
  lowestbars,
  change,
  rising,
  falling,
  valuewhen,
  barssince,
  wma,
  vwma,
  hma,
  smma,
  dema,
  tema,
  kama,
  alma,
  lsma,
  mcginley,
  maRibbon,
  ao,
  cmo,
  momentum,
  roc,
  pmo,
  smi,
  tsi,
  cci,
  stoch,
  williamsR,
  stochRsi,
  ultimateOsc,
  coppock,
  ppo,
  dpo,
  connorsRsi,
  kst,
  fisher,
  klinger,
  rvgi,
  aroon,
  aroonOsc,
  vol,
  vwap,
  anchoredVwap,
  anchoredVolumeProfile,
  fixedRangeVolumeProfile,
  sessionVolumeProfile,
  visibleRangeVolumeProfile,
  obv,
  adl,
  bop,
  cmf,
  chaikinOsc,
  mfi,
  netVolume,
  pvo,
  pvt,
  eom,
  nvi,
  pvi,
  bbPercentB,
  bbw,
  donchian,
  keltner,
  envelope,
  chop,
  median,
  adr,
  ulcerIndex,
  historicalVolatility,
  rvi,
  massIndex,
  psar,
  supertrend,
  chandelier,
  chandeKrollStop,
  williamsFractal,
  zigZag,
  pivotsHighLow,
  pivotsStandard,
  volatilityStop,
  adx,
  dmi,
  trix,
  vortex,
  trendStrengthIndex,
  ichimoku
});
var TA_REGISTRY_METADATA = Object.freeze({
  stoch: Object.freeze({
    primarySeriesKey: "k",
    visibleSeriesKeys: Object.freeze(["k", "d"]),
    yDomain: Object.freeze({ kind: "fixed", min: 0, max: 100 })
  }),
  williamsR: Object.freeze({
    yDomain: Object.freeze({ kind: "fixed", min: -100, max: 0 })
  }),
  stochRsi: Object.freeze({
    primarySeriesKey: "k",
    visibleSeriesKeys: Object.freeze(["k", "d"]),
    yDomain: Object.freeze({ kind: "fixed", min: 0, max: 100 })
  }),
  ultimateOsc: Object.freeze({
    yDomain: Object.freeze({ kind: "fixed", min: 0, max: 100 })
  }),
  ppo: Object.freeze({
    primarySeriesKey: "ppo",
    visibleSeriesKeys: Object.freeze(["ppo", "signal", "hist"]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  pvo: Object.freeze({
    primarySeriesKey: "pvo",
    visibleSeriesKeys: Object.freeze(["pvo", "signal", "hist"]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  sessionVolumeProfile: Object.freeze({
    primarySeriesKey: "poc",
    visibleSeriesKeys: Object.freeze(["poc", "valHigh", "valLow"]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  fixedRangeVolumeProfile: Object.freeze({
    primarySeriesKey: "poc",
    visibleSeriesKeys: Object.freeze(["poc", "valHigh", "valLow"]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  connorsRsi: Object.freeze({
    yDomain: Object.freeze({ kind: "fixed", min: 0, max: 100 })
  }),
  pmo: Object.freeze({
    primarySeriesKey: "pmo",
    visibleSeriesKeys: Object.freeze(["pmo", "signal"]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  smi: Object.freeze({
    primarySeriesKey: "smi",
    visibleSeriesKeys: Object.freeze(["smi", "signal"]),
    yDomain: Object.freeze({ kind: "fixed", min: -100, max: 100 })
  }),
  tsi: Object.freeze({
    primarySeriesKey: "tsi",
    visibleSeriesKeys: Object.freeze(["tsi", "signal"]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  kst: Object.freeze({
    primarySeriesKey: "kst",
    visibleSeriesKeys: Object.freeze(["kst", "signal"]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  fisher: Object.freeze({
    primarySeriesKey: "fisher",
    visibleSeriesKeys: Object.freeze(["fisher", "trigger"]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  klinger: Object.freeze({
    primarySeriesKey: "klinger",
    visibleSeriesKeys: Object.freeze(["klinger", "signal"]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  rvgi: Object.freeze({
    primarySeriesKey: "rvgi",
    visibleSeriesKeys: Object.freeze(["rvgi", "signal"]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  anchoredVolumeProfile: Object.freeze({
    primarySeriesKey: "poc",
    visibleSeriesKeys: Object.freeze(["poc", "valHigh", "valLow"]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  aroon: Object.freeze({
    primarySeriesKey: "up",
    visibleSeriesKeys: Object.freeze(["up", "down"]),
    yDomain: Object.freeze({ kind: "fixed", min: 0, max: 100 })
  }),
  aroonOsc: Object.freeze({
    yDomain: Object.freeze({ kind: "fixed", min: -100, max: 100 })
  }),
  donchian: Object.freeze({
    primarySeriesKey: "middle",
    visibleSeriesKeys: Object.freeze(["upper", "middle", "lower"]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  keltner: Object.freeze({
    primarySeriesKey: "middle",
    visibleSeriesKeys: Object.freeze(["upper", "middle", "lower"]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  envelope: Object.freeze({
    primarySeriesKey: "middle",
    visibleSeriesKeys: Object.freeze(["upper", "middle", "lower"]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  chop: Object.freeze({
    yDomain: Object.freeze({ kind: "fixed", min: 0, max: 100 })
  }),
  psar: Object.freeze({
    primarySeriesKey: "sar",
    visibleSeriesKeys: Object.freeze(["sar", "direction"]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  supertrend: Object.freeze({
    primarySeriesKey: "line",
    visibleSeriesKeys: Object.freeze([
      "line",
      "direction",
      "bull",
      "bear"
    ]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  chandelier: Object.freeze({
    primarySeriesKey: "long",
    visibleSeriesKeys: Object.freeze(["long", "short"]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  chandeKrollStop: Object.freeze({
    primarySeriesKey: "long",
    visibleSeriesKeys: Object.freeze(["long", "short"]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  williamsFractal: Object.freeze({
    primarySeriesKey: "up",
    visibleSeriesKeys: Object.freeze([
      "up",
      "down",
      "lastUp",
      "lastDown"
    ]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  zigZag: Object.freeze({
    primarySeriesKey: "value",
    visibleSeriesKeys: Object.freeze(["value", "direction"]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  pivotsHighLow: Object.freeze({
    primarySeriesKey: "high",
    visibleSeriesKeys: Object.freeze([
      "high",
      "low",
      "lastHigh",
      "lastLow",
      "nearestUnbrokenHigh",
      "nearestUnbrokenLow"
    ]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  pivotsStandard: Object.freeze({
    primarySeriesKey: "pp",
    visibleSeriesKeys: Object.freeze([
      "pp",
      "r1",
      "s1",
      "r2",
      "s2",
      "r3",
      "s3"
    ]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  volatilityStop: Object.freeze({
    primarySeriesKey: "value",
    visibleSeriesKeys: Object.freeze(["value", "direction"]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  maRibbon: Object.freeze({
    primarySeriesKey: "ma_50",
    visibleSeriesKeys: Object.freeze([
      "ma_10",
      "ma_20",
      "ma_30",
      "ma_40",
      "ma_50"
    ]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  adx: Object.freeze({
    yDomain: Object.freeze({ kind: "fixed", min: 0, max: 100 })
  }),
  dmi: Object.freeze({
    primarySeriesKey: "plusDi",
    visibleSeriesKeys: Object.freeze(["plusDi", "minusDi"]),
    yDomain: Object.freeze({ kind: "fixed", min: 0, max: 100 })
  }),
  trix: Object.freeze({
    primarySeriesKey: "trix",
    visibleSeriesKeys: Object.freeze(["trix", "signal"]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  vortex: Object.freeze({
    primarySeriesKey: "plus",
    visibleSeriesKeys: Object.freeze(["plus", "minus"]),
    yDomain: Object.freeze({ kind: "auto" })
  }),
  trendStrengthIndex: Object.freeze({
    yDomain: Object.freeze({ kind: "fixed", min: -1, max: 1 })
  }),
  ichimoku: Object.freeze({
    primarySeriesKey: "tenkan",
    visibleSeriesKeys: Object.freeze([
      "tenkan",
      "kijun",
      "senkouA",
      "senkouB",
      "chikou"
    ]),
    yDomain: Object.freeze({ kind: "auto" })
  })
});

// ../runtime/dist/primitives.js
var ta3 = TA_REGISTRY;

// ../runtime/dist/buildComputeContext.js
function buildComputeContext(state2) {
  const base = {
    bar: state2.mainStream.bar,
    inputs: state2.runtimeContext.resolvedInputs,
    ta: ta3,
    plot: plot2,
    hline: hline2,
    bgcolor: bgcolor2,
    barcolor: barcolor2,
    plotcandle: plotcandle2,
    plotbar: plotbar2,
    alert: alert2,
    draw: DRAW_NAMESPACE,
    order: ORDER_NAMESPACE,
    state: buildStateNamespace(),
    barstate: state2.runtimeContext.views.barstate,
    syminfo: state2.runtimeContext.views.syminfo,
    timeframe: state2.runtimeContext.views.timeframe,
    time: buildTimeNamespace(state2.runtimeContext, state2.now),
    session: buildSessionNamespace(state2.runtimeContext),
    request: buildRequestNamespace(),
    runtime: buildRuntimeNamespace(state2.runtimeContext)
  };
  if (state2.manifest.kind !== "alertCondition")
    return base;
  return {
    ...base,
    signal: (conditionId, fired) => emitAlertCondition(state2.runtimeContext, conditionId, fired)
  };
}

// ../runtime/dist/execution/runComputeStep.js
function clearRenderableEmissions(state2) {
  state2.emissions.plots = [];
  state2.emissions.drawings = [];
  state2.emissions.alerts = [];
  state2.emissions.alertConditions = [];
  state2.emissions.orders = [];
  state2.runtimeContext.pendingOrders = [];
  state2.emissions.logs = [];
}
function resetBarEmissions(state2) {
  state2.emissions.plots = [];
  state2.emissions.drawings = [];
  state2.emissions.alerts = [];
  state2.emissions.alertConditions = [];
  state2.emissions.orders = [];
  state2.emissions.logs = [];
  state2.emissions.diagnostics = [];
  state2.emissions.fromBar = state2.barIndex;
  state2.emissions.toBar = state2.barIndex;
  state2.runtimeContext.pendingOrders = [];
  state2.runtimeContext.requestSecurityAlignments.clear();
  state2.runtimeContext.requestSecurityAscendingBars.clear();
  state2.runtimeContext.requestSecurityExprSeries?.clear();
  state2.runtimeContext.logBudget = 0;
  state2.runtimeContext.logBudgetExceededDiagnosed = false;
}
function discardTentativeState(state2) {
  if (state2.hasTentativeState !== true)
    return;
  resetTentativeStateSlots(state2.runtimeContext);
  resetTentativeArraySlots(state2.runtimeContext);
  resetTentativeMapSlots(state2.runtimeContext);
  state2.hasTentativeState = false;
}
function commitSlots(state2) {
  const ctx = state2.runtimeContext;
  commitStateSlots(ctx);
  flushStateSlots(ctx);
  commitSeriesSlots(ctx);
  commitObjectSeriesSlots(ctx);
  commitArraySlots(ctx);
  commitMapSlots(ctx);
}
async function runComputeBody(args) {
  const { state: state2, eventKind, commit } = args;
  ACTIVE_RUNTIME_CONTEXT.current = state2.runtimeContext;
  state2.runtimeContext.commits = commit;
  let outcome = { kind: "ok" };
  try {
    resetSubIdCounters(state2.runtimeContext);
    discardTentativeState(state2);
    state2.hasTentativeState = !commit;
    beginOpenBarStep(state2.runtimeContext, args);
    advanceSeriesSlots(state2.runtimeContext);
    advanceObjectSeriesSlots(state2.runtimeContext);
    refreshRuntimeViews(state2, eventKind, args.revises);
    try {
      await Promise.resolve(state2.compute(buildComputeContext(state2)));
    } catch (err) {
      if (!isRuntimeErrorHalt(err))
        throw err;
      clearRenderableEmissions(state2);
      pushDiagnostic(state2.emissions, {
        kind: "diagnostic",
        severity: "error",
        code: "runtime-error-thrown",
        message: err.message,
        slotId: null,
        bar: state2.barIndex
      });
      outcome = { kind: "halt", message: err.message };
    }
  } finally {
    if (commit)
      commitSlots(state2);
    ACTIVE_RUNTIME_CONTEXT.current = null;
  }
  if (commit && !state2.depErroredThisBar) {
    foldConfirmedOrders(state2.runtimeContext);
  }
  return outcome;
}

// ../runtime/dist/dep/emissionFilter.js
function prefixSlotId(slotId, prefix) {
  return `${prefix}${slotId}`;
}
function prefixNullableSlotId(slotId, prefix) {
  return slotId === null ? null : prefixSlotId(slotId, prefix);
}
function resetEmissions(emissions) {
  emissions.plots = [];
  emissions.drawings = [];
  emissions.alerts = [];
  emissions.alertConditions = [];
  emissions.orders = [];
  emissions.logs = [];
  emissions.diagnostics = [];
}
function producerIdOf(runner) {
  return runner.kind === "dep" ? runner.localId : runner.exportName;
}
function applyDepEmissionPolicy(runner, parentEmissions, depOutputStore) {
  const producerId = producerIdOf(runner);
  const declared = new Set(runner.declaredOutputs);
  const pushedTitles = /* @__PURE__ */ new Set();
  for (const plot3 of runner.emissions.plots) {
    const title = plot3.title;
    if (declared.has(title)) {
      depOutputStore.push(producerId, title, plot3.value ?? Number.NaN);
      pushedTitles.add(title);
    } else if (runner.kind === "dep") {
      const diag = {
        kind: "diagnostic",
        severity: "warning",
        code: "dep-output-not-titled",
        message: title === "" ? `dep "${runner.localId}" emitted an untitled plot` : `dep "${runner.localId}" emitted plot with undeclared title "${title}"`,
        slotId: prefixSlotId(plot3.slotId, runner.slotIdPrefix),
        bar: plot3.bar
      };
      parentEmissions.diagnostics.push(diag);
    }
    if (runner.kind === "sibling") {
      parentEmissions.plots.push({
        ...plot3,
        slotId: prefixSlotId(plot3.slotId, runner.slotIdPrefix)
      });
    }
  }
  if (runner.kind === "sibling") {
    for (const drawing of runner.emissions.drawings) {
      parentEmissions.drawings.push(drawing);
    }
    for (const alert3 of runner.emissions.alerts) {
      parentEmissions.alerts.push({
        ...alert3,
        slotId: prefixSlotId(alert3.slotId, runner.slotIdPrefix)
      });
    }
    for (const order2 of runner.emissions.orders) {
      parentEmissions.orders.push({
        ...order2,
        slotId: prefixSlotId(order2.slotId, runner.slotIdPrefix)
      });
    }
    const siblingConditions = runner.emissions.alertConditions ?? [];
    if (siblingConditions.length > 0) {
      const target = parentEmissions.alertConditions ?? [];
      parentEmissions.alertConditions = target;
      for (const condition of siblingConditions) {
        target.push(condition);
      }
    }
    for (const log of runner.emissions.logs) {
      parentEmissions.logs.push(log);
    }
  }
  for (const diag of runner.emissions.diagnostics) {
    parentEmissions.diagnostics.push({
      ...diag,
      slotId: prefixNullableSlotId(diag.slotId, runner.slotIdPrefix)
    });
  }
  for (const title of declared) {
    if (!pushedTitles.has(title)) {
      depOutputStore.push(producerId, title, Number.NaN);
    }
  }
  resetEmissions(runner.emissions);
}

// ../runtime/dist/dep/DepRunner.js
var MAX_LOCATED_ERRORS = 8;
function locateFirst(locate) {
  const seen = /* @__PURE__ */ new Set();
  return (error, message2) => {
    if (locate === void 0 || seen.size >= MAX_LOCATED_ERRORS || seen.has(message2))
      return {};
    seen.add(message2);
    try {
      const positions = locate(error);
      return positions.length === 0 ? {} : { positions };
    } catch {
      return {};
    }
  };
}
function freshEmissions(barIndex) {
  return {
    plots: [],
    drawings: [],
    alerts: [],
    alertConditions: [],
    orders: [],
    logs: [],
    diagnostics: [],
    fromBar: barIndex,
    toBar: barIndex
  };
}
function externalSeriesDescriptors(manifest) {
  const descriptors = [];
  for (const [inputKey, descriptor] of Object.entries(manifest.inputs)) {
    if (descriptor.kind === "external-series") {
      descriptors.push(Object.freeze({ inputKey, feedName: descriptor.name }));
    }
  }
  return Object.freeze(descriptors);
}
function externalSeriesFeedsFromInputOverrides(manifest, overrides) {
  const feeds = {};
  for (const [inputKey, descriptor] of Object.entries(manifest.inputs)) {
    if (descriptor.kind !== "external-series")
      continue;
    const override = overrides[inputKey];
    if (isExternalSeriesFeed(override))
      feeds[descriptor.name] = override;
  }
  return replaceExternalSeriesFeedMap(feeds);
}
var ScopedTaSlots = class extends Map {
  constructor(shared, prefix) {
    super();
    __publicField(this, "shared");
    __publicField(this, "prefix");
    this.shared = shared;
    this.prefix = prefix;
  }
  get(slotId) {
    return this.shared.get(this.prefix + slotId);
  }
  set(slotId, slot) {
    this.shared.set(this.prefix + slotId, slot);
    return this;
  }
};
function scopedStream(stream, prefix) {
  return Object.create(stream, {
    taSlots: { value: new ScopedTaSlots(stream.taSlots, prefix), enumerable: true }
  });
}
function buildSubRunnerState(args, slotIdPrefix, isDep) {
  const mainStream = scopedStream(args.mainStream, slotIdPrefix);
  const stateStore = inMemoryStateStore();
  const emissions = freshEmissions(0);
  const alertConditions = new Map((args.compiled.manifest.alertConditions ?? []).map((c) => [c.id, c]));
  const externalSeriesSlots = createExternalSeriesSlots(externalSeriesDescriptors(args.compiled.manifest), args.mainStream.ohlcv.close.capacity);
  const state2 = {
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
      barIndex: () => state2.barIndex,
      isTick: false,
      commits: false,
      drawingSlots: /* @__PURE__ */ new Map(),
      openBar: null,
      drawingSubIdCounters: /* @__PURE__ */ new Map(),
      drawingBucketCounters: {
        lines: 0,
        labels: 0,
        boxes: 0,
        polylines: 0,
        other: 0
      },
      scriptMaxDrawings: args.compiled.manifest.maxDrawings ?? null,
      stateSlots: /* @__PURE__ */ new Map(),
      seriesSlots: /* @__PURE__ */ new Map(),
      arraySlots: /* @__PURE__ */ new Map(),
      mapSlots: /* @__PURE__ */ new Map(),
      objectSeriesSlots: /* @__PURE__ */ new Map(),
      chartSymbol: args.chartSymbol,
      secondaryStreams: args.secondaryStreams,
      ...args.securityRoster === void 0 ? {} : { securityRoster: args.securityRoster },
      requestSecurityBars: /* @__PURE__ */ new Map(),
      requestSecurityAlignments: /* @__PURE__ */ new Map(),
      requestSecurityAscendingBars: /* @__PURE__ */ new Map(),
      requestLowerTfViews: /* @__PURE__ */ new Map(),
      diagnosedRequestKeys: /* @__PURE__ */ new Set(),
      diagnosedTzKeys: /* @__PURE__ */ new Set(),
      sessionCalendar: args.sessionCalendar,
      alertConditions,
      diagnosedAlertConditionKeys: /* @__PURE__ */ new Set(),
      diagnosedOrderSlots: /* @__PURE__ */ new Set(),
      pendingOrders: [],
      orderPosition: FLAT_ORDER_POSITION,
      logBudget: 0,
      logBudgetExceededDiagnosed: false,
      resolvedInputs: Object.freeze({}),
      externalSeriesFeeds: externalSeriesFeedsFromInputOverrides(args.compiled.manifest, args.inputOverrides),
      externalSeriesSlots,
      defaultPane: resolveDefaultPane(args.compiled.manifest),
      scriptPane: resolveScriptPane(args.compiled.manifest),
      // Overrides target the primary script's slots only in v1;
      // dep-output plots are not host-overridable.
      plotOverrides: Object.freeze({}),
      diagnosedInputKeys: /* @__PURE__ */ new Set(),
      diagnosedUnsupportedInputKeys: /* @__PURE__ */ new Set(),
      views: createRuntimeViews(),
      slotIdPrefix,
      isDep,
      depOutputStore: args.depOutputStore
    },
    emissions,
    depRunners: [],
    siblingRunners: [],
    depOutputStore: args.depOutputStore,
    depErroredThisBar: false,
    barIndex: 0
  };
  state2.runtimeContext.resolvedInputs = resolveInputs(args.compiled.manifest, args.inputOverrides, state2.runtimeContext);
  return state2;
}
function declaredOutputTitles(compiled) {
  return (compiled.manifest.outputs ?? []).map((o) => o.title);
}
function createDepRunner(args) {
  const slotIdPrefix = `dep:${args.localId}/`;
  return Object.freeze({
    kind: "dep",
    localId: args.localId,
    slotIdPrefix,
    declaredOutputs: declaredOutputTitles(args.compiled),
    locateError: locateFirst(args.locateScriptError),
    state: buildSubRunnerState(args, slotIdPrefix, true)
  });
}
function createSiblingRunner(args) {
  const slotIdPrefix = `export:${args.exportName}/`;
  return Object.freeze({
    kind: "sibling",
    exportName: args.exportName,
    slotIdPrefix,
    declaredOutputs: args.capturesOutputs === false ? [] : declaredOutputTitles(args.compiled),
    locateError: locateFirst(args.locateScriptError),
    state: buildSubRunnerState(args, slotIdPrefix, false)
  });
}
function depRunnerLike(dep) {
  return {
    kind: "dep",
    localId: dep.localId,
    slotIdPrefix: dep.slotIdPrefix,
    declaredOutputs: dep.declaredOutputs,
    emissions: dep.state.emissions
  };
}
function siblingRunnerLike(sib) {
  return {
    kind: "sibling",
    exportName: sib.exportName,
    slotIdPrefix: sib.slotIdPrefix,
    declaredOutputs: sib.declaredOutputs,
    emissions: sib.state.emissions
  };
}
async function executeSubStep({ state: state2, locateError }, eventKind, step2) {
  advanceExternalSeriesFeeds(state2.runtimeContext.externalSeriesSlots, state2.runtimeContext.externalSeriesFeeds, state2.barIndex);
  resetBarEmissions(state2);
  try {
    const outcome = await runComputeBody({ state: state2, eventKind, ...step2 });
    return outcome.kind === "halt" ? { message: outcome.message } : null;
  } catch (err) {
    const message2 = err instanceof Error ? err.message : String(err);
    return { message: message2, ...locateError(err, message2) };
  } finally {
    if (step2.commit)
      state2.runtimeContext.openBar = null;
  }
}
async function runDepStep(dep, parentState, eventKind, step2) {
  if (parentState.depOutputStore === null) {
    throw new Error("runDepStep called on a runner with no dep output store");
  }
  const failure = await executeSubStep(dep, eventKind, step2);
  if (failure !== null) {
    pushDiagnostic(dep.state.emissions, {
      kind: "diagnostic",
      severity: "error",
      code: "dep-error",
      slotId: "",
      bar: dep.state.barIndex,
      ...failure
    });
    parentState.depErroredThisBar = true;
  }
  if (step2.commit) {
    dep.state.barIndex += 1;
  }
  applyDepEmissionPolicy(depRunnerLike(dep), parentState.emissions, parentState.depOutputStore);
}
async function runSiblingStep(sibling, parentState, eventKind, step2) {
  if (parentState.depOutputStore === null) {
    throw new Error("runSiblingStep called on a runner with no dep output store");
  }
  const failure = await executeSubStep(sibling, eventKind, step2);
  if (failure !== null) {
    pushDiagnostic(sibling.state.emissions, {
      kind: "diagnostic",
      severity: "error",
      code: "dep-error",
      slotId: "",
      bar: sibling.state.barIndex,
      ...failure
    });
  }
  if (step2.commit) {
    sibling.state.barIndex += 1;
  }
  applyDepEmissionPolicy(siblingRunnerLike(sibling), parentState.emissions, parentState.depOutputStore);
}

// ../runtime/dist/dep/depOutput.js
var DEP_OUTPUT_GLOBAL_KEY = "__chartlang_depOutput";
var OUTSIDE_CTX_MESSAGE70 = "__chartlang_depOutput called outside an active script step";
var NO_STORE_MESSAGE = "__chartlang_depOutput called on a runner with no dep output store";
var NAN_SERIES = makeSeriesView(new Float64RingBuffer(1));
function __chartlang_depOutput(slotId, localId, title) {
  const ctx = ACTIVE_RUNTIME_CONTEXT.current;
  if (ctx === null) {
    throw new Error(OUTSIDE_CTX_MESSAGE70);
  }
  const store = ctx.depOutputStore;
  if (store === void 0 || store === null) {
    throw new Error(NO_STORE_MESSAGE);
  }
  try {
    return store.read(localId, title);
  } catch {
    pushDiagnostic(ctx.emissions, {
      kind: "diagnostic",
      severity: "error",
      code: "dep-unknown-output",
      message: `dep "${localId}" did not declare output "${title}"`,
      slotId,
      bar: ctx.barIndex()
    });
    return NAN_SERIES;
  }
}
function installDepOutputGlobal() {
  const holder = globalThis;
  if (holder[DEP_OUTPUT_GLOBAL_KEY] === void 0) {
    holder[DEP_OUTPUT_GLOBAL_KEY] = __chartlang_depOutput;
  }
}

// ../runtime/dist/execution/drain.js
function drain(state2) {
  const out = Object.freeze({
    plots: state2.emissions.plots,
    drawings: state2.emissions.drawings,
    alerts: state2.emissions.alerts,
    alertConditions: state2.emissions.alertConditions ?? [],
    // `orders` is required on the mutable twin and initialised `[]` at every
    // queue-construction site, so it is handed over BY REFERENCE with no
    // `?? []` — an absent orders queue is not a reachable state. Nothing
    // pushes here yet; the emission plumbing task fills it.
    orders: state2.emissions.orders,
    logs: state2.emissions.logs,
    diagnostics: state2.emissions.diagnostics,
    fromBar: state2.emissions.fromBar,
    toBar: state2.emissions.toBar
  });
  state2.emissions.plots = [];
  state2.emissions.drawings = [];
  state2.emissions.alerts = [];
  state2.emissions.alertConditions = [];
  state2.emissions.orders = [];
  state2.emissions.logs = [];
  state2.emissions.diagnostics = [];
  return out;
}

// ../runtime/dist/execution/dispose.js
function dispose(state2) {
  for (const dep of state2.depRunners) {
    dispose(dep.state);
  }
  for (const sibling of state2.siblingRunners) {
    dispose(sibling.state);
  }
  state2.depOutputStore?.dispose();
  flushStateSlots(state2.runtimeContext);
  for (const buf of Object.values(state2.mainStream.ohlcv)) {
    buf.reset();
  }
  for (const stream of state2.runtimeContext.secondaryStreams.values()) {
    for (const buf of Object.values(stream.ohlcv)) {
      buf.reset();
    }
    stream.taSlots.clear();
  }
  state2.mainStream.taSlots.clear();
  state2.emissions.plots = [];
  state2.emissions.drawings = [];
  state2.emissions.alerts = [];
  state2.emissions.orders = [];
  state2.emissions.diagnostics = [];
  state2.runtimeContext.pendingOrders = [];
  state2.runtimeContext.drawingSlots.clear();
  state2.runtimeContext.drawingSubIdCounters.clear();
  state2.runtimeContext.stateSlots.clear();
  state2.runtimeContext.seriesSlots.clear();
  state2.runtimeContext.arraySlots.clear();
  state2.runtimeContext.mapSlots.clear();
  state2.runtimeContext.objectSeriesSlots.clear();
  state2.runtimeContext.secondaryStreams.clear();
  state2.runtimeContext.requestSecurityBars.clear();
  state2.runtimeContext.requestSecurityAlignments.clear();
  state2.runtimeContext.requestSecurityAscendingBars.clear();
  state2.runtimeContext.requestSecurityExprSeries?.clear();
  const exprRunners = state2.runtimeContext.securityExprRunners;
  if (exprRunners !== void 0) {
    for (const runner of exprRunners.values()) {
      for (const buf of Object.values(runner.foldStream.ohlcv)) {
        buf.reset();
      }
      runner.foldStream.taSlots.clear();
      runner.output.reset();
    }
    exprRunners.clear();
  }
  state2.runtimeContext.requestLowerTfViews.clear();
  state2.runtimeContext.diagnosedRequestKeys.clear();
  state2.runtimeContext.diagnosedTzKeys.clear();
  state2.runtimeContext.diagnosedOrderSlots.clear();
  state2.runtimeContext.diagnosedInputKeys.clear();
  state2.runtimeContext.diagnosedUnsupportedInputKeys.clear();
  const counters = state2.runtimeContext.drawingBucketCounters;
  counters.lines = 0;
  counters.labels = 0;
  counters.boxes = 0;
  counters.polylines = 0;
  counters.other = 0;
}

// ../runtime/dist/execution/mainStep.js
function mainClockState(state2) {
  const runners = [state2, ...[...state2.depRunners, ...state2.siblingRunners].map((r) => r.state)];
  return [
    ...state2.depOutputStore?.buffers() ?? [],
    ...runners.flatMap(({ runtimeContext: ctx }) => [
      ctx.seriesSlots,
      ctx.objectSeriesSlots,
      ctx.externalSeriesSlots,
      ctx.drawingBucketCounters
    ])
  ];
}
async function runMainStep(state2, rawBar, eventKind, commit) {
  const step2 = { commit, revises: state2.mainStream.forming !== null };
  writeBar(state2.mainStream, rawBar, commit, () => mainClockState(state2));
  advanceExternalSeriesFeeds(state2.runtimeContext.externalSeriesSlots, state2.runtimeContext.externalSeriesFeeds, state2.barIndex);
  updateFallbackViewport(state2.mainStream);
  if (state2.runtimeContext.securityRoster !== void 0) {
    driveSecurityExpressions(state2.runtimeContext, "", rawBar, commit);
  }
  state2.depErroredThisBar = false;
  resetBarEmissions(state2);
  state2.depOutputStore?.beginBar();
  for (const dep of state2.depRunners) {
    await runDepStep(dep, state2, eventKind, step2);
  }
  for (const sibling of state2.siblingRunners) {
    await runSiblingStep(sibling, state2, eventKind, step2);
  }
  try {
    await runComputeBody({ state: state2, eventKind, ...step2 });
  } finally {
    if (state2.depErroredThisBar) {
      clearRenderableEmissions(state2);
    }
    settleOpenBarStep(state2.runtimeContext, commit);
  }
  if (commit)
    state2.barIndex += 1;
}
async function supersedeFormingBar(state2, openBar, newerBar, eventKind, commit) {
  const errors = [];
  const keepError = (error) => {
    errors.push(error);
  };
  await runMainStep(state2, openBar, "close", true).catch(keepError);
  const closed = { ...state2.emissions };
  await runMainStep(state2, newerBar, eventKind, commit).catch(keepError);
  const now = state2.emissions;
  now.plots = [...closed.plots, ...now.plots];
  now.drawings = [...closed.drawings, ...now.drawings];
  now.alerts = [...closed.alerts, ...now.alerts];
  now.alertConditions = [...closed.alertConditions ?? [], ...now.alertConditions ?? []];
  now.orders = [...closed.orders, ...now.orders];
  now.logs = [...closed.logs, ...now.logs];
  now.diagnostics = [...closed.diagnostics, ...now.diagnostics];
  now.fromBar = closed.fromBar;
  if (errors.length > 0)
    throw errors[0];
}
function reportStaleBarEvent(state2, stream, streamKey, time3) {
  const key = `stale-bar-event|${streamKey ?? ""}|${time3}`;
  if (state2.runtimeContext.diagnosedRequestKeys.has(key))
    return;
  state2.runtimeContext.diagnosedRequestKeys.add(key);
  const where = streamKey === null ? "the main stream" : `secondary stream "${streamKey}"`;
  const reason = stream.forming !== null && !(time3 <= stream.forming.closedTime) ? `the forming bar is ${stream.forming.bar.time}` : `the last closed bar is ${lastClosedTime(stream)}`;
  pushDiagnostic(state2.emissions, {
    kind: "diagnostic",
    severity: "warning",
    code: "stale-bar-event",
    message: `Bar event at ${time3} on ${where} was ignored: ${reason}`,
    slotId: null,
    bar: state2.barIndex
  });
}

// ../runtime/dist/execution/onBarClose.js
async function onBarClose(state2, rawBar, eventKind = "close") {
  const stream = state2.mainStream;
  const placement = placeBarEvent(stream, rawBar.time);
  if (placement === "stale" && (eventKind !== "history" || stream.forming !== null)) {
    reportStaleBarEvent(state2, stream, null, rawBar.time);
    return false;
  }
  if (placement === "supersedes" && stream.forming !== null) {
    await supersedeFormingBar(state2, stream.forming.bar, rawBar, eventKind, true);
  } else {
    await runMainStep(state2, rawBar, eventKind, true);
  }
  return true;
}

// ../runtime/dist/execution/onBarTick.js
async function onBarTick(state2, rawBar) {
  const stream = state2.mainStream;
  const placement = placeBarEvent(stream, rawBar.time);
  if (placement === "stale") {
    reportStaleBarEvent(state2, stream, null, rawBar.time);
    return "ignored";
  }
  if (placement === "supersedes" && stream.forming !== null) {
    await supersedeFormingBar(state2, stream.forming.bar, rawBar, "tick", false);
    return "closed";
  }
  await runMainStep(state2, rawBar, "tick", false);
  return "open";
}

// ../runtime/dist/execution/onHistory.js
function overlapsProcessedBars(state2, time3) {
  if (state2.barIndex > 0)
    return time3 <= lastClosedTime(state2.mainStream);
  const { forming } = state2.mainStream;
  return forming !== null && time3 < forming.bar.time;
}
async function onHistory(state2, bars, lastBarForming = false) {
  if (bars.length === 0)
    return;
  const firstBar = bars[0];
  if (firstBar !== void 0 && overlapsProcessedBars(state2, firstBar.time)) {
    resetStateForHistoryReseed(state2);
  }
  const fromBar = state2.barIndex;
  const plots = state2.emissions.plots;
  const drawings = state2.emissions.drawings;
  const alerts = state2.emissions.alerts;
  const alertConditions = state2.emissions.alertConditions ?? [];
  const orders = state2.emissions.orders;
  const logs = state2.emissions.logs;
  const diagnostics = state2.emissions.diagnostics;
  for (const [i, bar] of bars.entries()) {
    state2.emissions.diagnostics = diagnostics;
    const ran = lastBarForming && i === bars.length - 1 ? await onBarTick(state2, bar) !== "ignored" : await onBarClose(state2, bar, "history");
    if (!ran)
      continue;
    plots.push(...state2.emissions.plots);
    drawings.push(...state2.emissions.drawings);
    alerts.push(...state2.emissions.alerts);
    alertConditions.push(...state2.emissions.alertConditions ?? []);
    orders.push(...state2.emissions.orders);
    logs.push(...state2.emissions.logs);
    diagnostics.push(...state2.emissions.diagnostics);
  }
  state2.emissions.plots = plots;
  state2.emissions.drawings = drawings;
  state2.emissions.alerts = alerts;
  state2.emissions.alertConditions = alertConditions;
  state2.emissions.orders = orders;
  state2.emissions.logs = logs;
  state2.emissions.diagnostics = diagnostics;
  state2.emissions.fromBar = fromBar;
}

// ../runtime/dist/persistentStateStore.validate.js
var bufferKeys = ["time", "open", "high", "low", "close", "volume"];
function isRecord2(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isJsonValue2(value) {
  if (value === null)
    return true;
  if (typeof value === "string" || typeof value === "boolean")
    return true;
  if (typeof value === "number")
    return Number.isFinite(value);
  if (Array.isArray(value))
    return value.every((entry) => isJsonValue2(entry));
  if (isRecord2(value)) {
    return Object.values(value).every((entry) => isJsonValue2(entry));
  }
  return false;
}
function isSnapshotNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}
function isBarIndex(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= -1;
}
function isBufferArray(value) {
  return Array.isArray(value) && value.every((entry) => entry === null || isSnapshotNumber(entry));
}
function isStreamSnapshot(value) {
  if (!isRecord2(value))
    return false;
  if (typeof value.interval !== "string")
    return false;
  if (!Number.isInteger(value.headIndex) || !Number.isInteger(value.filled))
    return false;
  const buffers = value.buffers;
  if (!isRecord2(buffers))
    return false;
  return bufferKeys.every((key) => isBufferArray(buffers[key]));
}
function isSlotsRecord(value) {
  return isRecord2(value) && Object.values(value).every((entry) => {
    if (isRecord2(entry) && entry.kind === "ta.supportResistanceZones") {
      const fields = [
        "kind",
        "version",
        "engine",
        "lastTime",
        "stream",
        "assignments",
        "channels"
      ];
      if (Object.keys(entry).some((key) => !fields.includes(key)))
        return false;
      if (typeof entry.version !== "number" || !(entry.lastTime === null || typeof entry.lastTime === "number" && Number.isSafeInteger(entry.lastTime)))
        return false;
      if (!Array.isArray(entry.assignments) || entry.assignments.length > SUPPORT_RESISTANCE_LIMITS.maxZones[1])
        return false;
      if (!entry.assignments.every((assignment) => isRecord2(assignment) && Object.keys(assignment).length === 3 && typeof assignment.key === "string" && typeof assignment.generation === "number" && typeof assignment.terminal === "boolean"))
        return false;
      if (!isRecord2(entry.stream) || Object.keys(entry.stream).length !== 2 || ![entry.stream.symbol, entry.stream.interval].every((identity) => identity === null || typeof identity === "string" && identity.length <= SUPPORT_RESISTANCE_LIMITS.snapshotString))
        return false;
      try {
        readSnapshot(entry.engine, void 0);
      } catch {
        return false;
      }
      if (!isRecord2(entry.channels) || Object.keys(entry.channels).length !== SUPPORT_RESISTANCE_SELECTOR_KEYS.length)
        return false;
      for (const channel of Object.values(entry.channels)) {
        if (!isRecord2(channel) || Object.keys(channel).length !== SUPPORT_RESISTANCE_SELECTOR_FIELDS.length)
          return false;
        for (const buffer of Object.values(channel)) {
          if (!isRecord2(buffer) || Object.keys(buffer).length !== 3 || typeof buffer.headIndex !== "number" || typeof buffer.filled !== "number" || !Array.isArray(buffer.values) || buffer.values.length > SUPPORT_RESISTANCE_LIMITS.selectorHistory || !buffer.values.every((cell) => cell === null || typeof cell === "number"))
            return false;
        }
      }
    }
    return isJsonValue2(entry);
  });
}
function isOrderPosition(value) {
  if (!isRecord2(value))
    return false;
  if (!isSnapshotNumber(value.size))
    return false;
  if (value.avgPrice !== null && !isSnapshotNumber(value.avgPrice))
    return false;
  return value.entryBar === null || isBarIndex(value.entryBar);
}
function isRunnerSnapshot(value) {
  if (!isRecord2(value))
    return false;
  if (!isSlotsRecord(value.slots))
    return false;
  return value.orderPosition === void 0 || isOrderPosition(value.orderPosition);
}
function isRunnerSnapshotMap(value) {
  return isRecord2(value) && Object.values(value).every((entry) => isRunnerSnapshot(entry));
}
function validateSnapshot(snap) {
  if (!isRecord2(snap))
    return false;
  if (snap.snapshotVersion !== 2)
    return false;
  if (!isBarIndex(snap.barIndex))
    return false;
  if (!isSnapshotNumber(snap.lastBarTime) || !isSnapshotNumber(snap.savedAt))
    return false;
  if (!isRecord2(snap.streams))
    return false;
  if (!Object.values(snap.streams).every((stream) => isStreamSnapshot(stream)))
    return false;
  if ("primary" in snap) {
    if (!isRunnerSnapshot(snap.primary))
      return false;
    if (snap.siblings !== void 0 && !isRunnerSnapshotMap(snap.siblings))
      return false;
    if (snap.dependencies !== void 0 && !isRunnerSnapshotMap(snap.dependencies)) {
      return false;
    }
    return snap.taSlotScope === void 0 || snap.taSlotScope === "runner";
  }
  return isSlotsRecord(snap.slots);
}

// ../runtime/dist/ta/fixed-range/persistence.js
function isFixedRangeSlot(slot) {
  return isRecord(slot) && slot.kind === FIXED_RANGE_SLOT_KIND;
}
function serialiseFixedRangeSlot(slot) {
  return {
    kind: FIXED_RANGE_SLOT_KIND,
    pocBuffer: serialiseBuffer(slot.pocBuffer),
    valHighBuffer: serialiseBuffer(slot.valHighBuffer),
    valLowBuffer: serialiseBuffer(slot.valLowBuffer),
    finished: slot.finished === null ? null : serialiseFinished(slot.finished)
  };
}
function serialiseFinished({ profile, from, to, rowSize, valueAreaPct }) {
  const entry = {
    from,
    to,
    rowSize,
    valueAreaPct,
    profile: {
      buckets: profile.buckets.map((bucket) => ({ ...bucket })),
      poc: finiteOrNull(profile.poc),
      valHigh: finiteOrNull(profile.valHigh),
      valLow: finiteOrNull(profile.valLow)
    }
  };
  return readFinished(entry) === void 0 ? null : entry;
}
function restoreFixedRangeSlot(snapshot6) {
  const pocBuffer = restoreRing(snapshot6.pocBuffer);
  const valHighBuffer = restoreRing(snapshot6.valHighBuffer);
  const valLowBuffer = restoreRing(snapshot6.valLowBuffer);
  const finished = snapshot6.finished === null ? null : readFinished(snapshot6.finished);
  if (pocBuffer === null || valHighBuffer === null || valLowBuffer === null || finished === void 0) {
    return null;
  }
  const slot = createFixedRangeSlot({
    buckets: [],
    tally: null,
    pocBuffer,
    valHighBuffer,
    valLowBuffer
  });
  slot.finished = finished;
  slot.restored = true;
  return slot;
}
function restoreRing(value) {
  return isBufferSnapshot(value) ? restoreBuffer(value, value.values.length) : null;
}
var isNumber = (value) => Number.isFinite(value);
function readFinished(value) {
  if (!isRecord(value))
    return void 0;
  const { from, to, rowSize, valueAreaPct } = value;
  const profile = readProfile(value.profile);
  if (!isNumber(from) || !isNumber(to) || !isNumber(rowSize) || !isNumber(valueAreaPct) || profile === void 0) {
    return void 0;
  }
  return { from, to, rowSize, valueAreaPct, profile };
}
function readProfile(value) {
  if (!isRecord(value))
    return void 0;
  const poc = restoreNumber(value.poc);
  const valHigh = restoreNumber(value.valHigh);
  const valLow = restoreNumber(value.valLow);
  const { buckets } = value;
  if (poc === null || valHigh === null || valLow === null || !isBuckets(buckets)) {
    return void 0;
  }
  return { buckets, poc, valHigh, valLow };
}
function isBuckets(value) {
  return Array.isArray(value) && value.length <= VOLUME_PROFILE_MAX_BUCKETS && value.every((bucket) => isRecord(bucket) && isNumber(bucket.price) && isNumber(bucket.volume) && (bucket.color === void 0 || typeof bucket.color === "string"));
}

// ../runtime/dist/ta/support-resistance/persistence.js
var MAX_SELECTOR_CAPACITY = SUPPORT_RESISTANCE_LIMITS.selectorHistory;
var invalid = () => {
  throw new SnapshotError("support-resistance-snapshot-invalid");
};
function jsonData(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return value;
  if (typeof value === "number" && Number.isFinite(value))
    return value;
  if (Array.isArray(value))
    return value.map((entry) => jsonData(entry));
  if (isRecord(value))
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, jsonData(entry)]));
  return invalid();
}
function serialiseSupportResistanceSlot(slot) {
  return {
    kind: slot.kind,
    version: 1,
    engine: jsonData(slot.engine.snapshot()),
    lastTime: slot.lastTime,
    stream: { symbol: slot.symbol, interval: slot.interval },
    assignments: [...slot.assignments].map(([key, entry]) => ({
      key,
      generation: entry.zone.generation,
      terminal: entry.terminal
    })),
    channels: Object.fromEntries([...slot.buffers].map(([key, channel]) => [
      key,
      Object.fromEntries(SUPPORT_RESISTANCE_SELECTOR_FIELDS.map((field) => [
        field,
        serialiseBuffer(channel[field])
      ]))
    ]))
  };
}
function channelBuffer(value, capacity, headIndex) {
  if (!isRecord(value) || !Array.isArray(value.values) || value.values.length !== capacity || value.headIndex !== headIndex || !isBufferSnapshot(value))
    return invalid();
  return restoreBuffer(value, capacity) ?? invalid();
}
function readChannel(value, capacity, headIndex) {
  if (!isRecord(value) || Object.keys(value).length !== SUPPORT_RESISTANCE_SELECTOR_FIELDS.length)
    return invalid();
  return {
    lower: channelBuffer(value.lower, capacity, headIndex),
    upper: channelBuffer(value.upper, capacity, headIndex),
    generation: channelBuffer(value.generation, capacity, headIndex),
    active: channelBuffer(value.active, capacity, headIndex),
    terminal: channelBuffer(value.terminal, capacity, headIndex)
  };
}
function selectorKey(value) {
  return SUPPORT_RESISTANCE_SELECTOR_KEYS.find((key) => key === value) ?? null;
}
function readCapacity(value, expectedCapacity) {
  if (!isRecord(value) || value.kind !== "ta.supportResistanceZones" || value.version !== 1 || !isRecord(value.channels))
    return invalid();
  if (Object.keys(value.channels).length !== SUPPORT_RESISTANCE_SELECTOR_KEYS.length)
    return invalid();
  const firstChannel = value.channels.support1;
  if (!isRecord(firstChannel) || !isRecord(firstChannel.lower) || !Array.isArray(firstChannel.lower.values) || firstChannel.lower.values.length > MAX_SELECTOR_CAPACITY || !isBufferSnapshot(firstChannel.lower))
    return invalid();
  const capacity = firstChannel.lower.values.length;
  if (capacity < 1 || capacity > MAX_SELECTOR_CAPACITY || expectedCapacity !== void 0 && expectedCapacity !== capacity)
    return invalid();
  return { record: value, channels: value.channels, capacity };
}
function validateChannelHistory(channel, expectedLength, frameIndex) {
  for (let age = 0; age < expectedLength; age += 1) {
    const lower = channel.lower.at(age);
    const upper = channel.upper.at(age);
    const generation = channel.generation.at(age);
    const active = channel.active.at(age);
    const terminal = channel.terminal.at(age);
    if (active !== 0 && active !== 1 || terminal !== 0 && terminal !== 1 || active + terminal > 1)
      invalid();
    if (active + terminal === 0) {
      if (![lower, upper, generation].every(Number.isNaN))
        invalid();
    } else if (!(lower > 0 && upper >= lower && Number.isSafeInteger(generation) && generation > 0 && generation <= 2 * (frameIndex + 1)))
      invalid();
    if (terminal === 1 && age + 1 < expectedLength && (channel.generation.at(age + 1) !== generation || channel.active.at(age + 1) !== 1 || channel.lower.at(age + 1) !== lower || channel.upper.at(age + 1) !== upper))
      invalid();
  }
}
function readChannels(channels, capacity, frame2, expectedLength) {
  const buffers = /* @__PURE__ */ new Map();
  for (const key of SUPPORT_RESISTANCE_SELECTOR_KEYS) {
    const channel = readChannel(channels[key], capacity, frame2.index < 0 ? -1 : frame2.index % capacity);
    if (SUPPORT_RESISTANCE_SELECTOR_FIELDS.some((field) => channel[field].length !== expectedLength))
      return invalid();
    validateChannelHistory(channel, expectedLength, frame2.index);
    buffers.set(key, channel);
  }
  return buffers;
}
function validateOccupancy(buffers, expectedLength) {
  for (let age = 0; age < expectedLength; age += 1) {
    const seen = /* @__PURE__ */ new Set();
    let occupied = 0;
    for (const channel of buffers.values()) {
      const generation = channel.generation.at(age);
      if (Number.isNaN(generation))
        continue;
      if (seen.has(generation))
        invalid();
      seen.add(generation);
      occupied += 1;
    }
    if (occupied > SUPPORT_RESISTANCE_LIMITS.maxZones[1])
      invalid();
  }
}
function readAssignments(entries, frame2) {
  const assignments = /* @__PURE__ */ new Map();
  const generations = /* @__PURE__ */ new Set();
  for (const rawEntry of entries) {
    if (!isRecord(rawEntry) || typeof rawEntry.terminal !== "boolean")
      return invalid();
    const key = selectorKey(rawEntry.key);
    const zone = rawEntry.terminal ? frame2.events.find((event) => event.zone.generation === rawEntry.generation)?.zone : frame2.zones.find((entry) => entry.generation === rawEntry.generation);
    if (key === null || zone === void 0 || !key.startsWith(zone.side) || assignments.has(key) || generations.has(zone.generation))
      return invalid();
    assignments.set(key, { zone, terminal: rawEntry.terminal });
    generations.add(zone.generation);
  }
  return assignments;
}
function validateHeads(buffers, assignments, expectedLength) {
  if (expectedLength === 0)
    return;
  for (const [key, channel] of buffers) {
    const assignment = assignments.get(key);
    if (assignment === void 0) {
      if (!Number.isNaN(channel.generation.at(0)))
        invalid();
    } else if (channel.generation.at(0) !== assignment.zone.generation || channel.lower.at(0) !== assignment.zone.lower || channel.upper.at(0) !== assignment.zone.upper || channel.terminal.at(0) !== Number(assignment.terminal))
      invalid();
  }
}
function validateCanonicalAssignments(buffers, assignments, frame2, capacity, expectedLength) {
  const previousActive = /* @__PURE__ */ new Map();
  for (const [key, channel] of buffers) {
    if (expectedLength > 1 && channel.active.at(1) === 1)
      previousActive.set(key, channel.generation.at(1));
    else if (capacity === 1 && assignments.get(key)?.terminal)
      previousActive.set(key, channel.generation.at(0));
  }
  const expectedAssignments = selectSupportResistanceAssignments(frame2, previousActive);
  if (assignments.size !== expectedAssignments.size || [...expectedAssignments].some(([key, expected]) => {
    const actual = assignments.get(key);
    return actual === void 0 || actual.zone.generation !== expected.zone.generation || actual.terminal !== expected.terminal;
  }))
    invalid();
}
function readStreamIdentity(stream) {
  const validIdentity = (entry) => entry === null || typeof entry === "string" && entry.length <= SUPPORT_RESISTANCE_LIMITS.snapshotString;
  if (!isRecord(stream) || Object.keys(stream).length !== 2 || !validIdentity(stream.symbol) || !validIdentity(stream.interval))
    return invalid();
  return { symbol: stream.symbol, interval: stream.interval };
}
function stageSlot(value, expectedCapacity) {
  const { record, channels, capacity } = readCapacity(value, expectedCapacity);
  const engine = restoreSupportResistanceEngine(record.engine);
  const frame2 = engine.frame();
  if (record.lastTime !== frame2.time)
    return invalid();
  if (!Array.isArray(record.assignments) || record.assignments.length > SUPPORT_RESISTANCE_LIMITS.maxZones[1])
    return invalid();
  const expectedLength = Math.min(frame2.index + 1, capacity);
  const buffers = readChannels(channels, capacity, frame2, expectedLength);
  validateOccupancy(buffers, expectedLength);
  const slot = createSupportResistanceSlot(engine, capacity, buffers);
  const assignments = readAssignments(record.assignments, frame2);
  validateHeads(buffers, assignments, expectedLength);
  validateCanonicalAssignments(buffers, assignments, frame2, capacity, expectedLength);
  const stream = readStreamIdentity(record.stream);
  slot.symbol = stream.symbol;
  slot.interval = stream.interval;
  slot.assignments = assignments;
  slot.lastTime = frame2.time;
  return slot;
}
function restoreSupportResistanceSlot(value, expectedCapacity) {
  try {
    return stageSlot(value, expectedCapacity);
  } catch (error) {
    if (error instanceof SnapshotError)
      throw error;
    if (error instanceof SupportResistanceError)
      return invalid();
    throw error;
  }
}

// ../runtime/dist/ta/persistence.js
var TA_SLOT_PREFIX = "ta:";
var OBSOLETE_EMA_FIELDS = ["seedSum", "seedCount", "prevEma", "prevClosedEma"];
function restoreNumbers(fields) {
  const out = {};
  for (const key of Object.keys(fields)) {
    const restored = restoreNumber(fields[key]);
    if (restored === null)
      return null;
    out[key] = restored;
  }
  return out;
}
function baseSlot(outBuffer) {
  return {
    outBuffer,
    series: makeSeriesView(outBuffer),
    shiftedViews: /* @__PURE__ */ new Map()
  };
}
function isFloat64RingBuffer(value) {
  return value instanceof Float64RingBuffer;
}
function hasObsoleteEmaFields(value) {
  return OBSOLETE_EMA_FIELDS.some((field) => Object.hasOwn(value, field));
}
function isCanonicalEmaConfiguration(length, alpha) {
  if (!isInteger(length) || typeof alpha !== "number")
    return false;
  if (length <= 0)
    return Number.isNaN(alpha);
  return alpha === 2 / (length + 1);
}
function serialiseSma(slot) {
  if (slot.kind !== "ta.sma" || typeof slot.length !== "number" || typeof slot.sum !== "number" || !isFloat64RingBuffer(slot.outBuffer) || !isFloat64RingBuffer(slot.window)) {
    return null;
  }
  return {
    kind: "ta.sma",
    length: slot.length,
    outBuffer: serialiseBuffer(slot.outBuffer),
    window: serialiseBuffer(slot.window),
    sum: finiteOrNull(slot.sum)
  };
}
function serialiseEma(slot) {
  if (slot.kind !== "ta.ema" || typeof slot.length !== "number" || typeof slot.alpha !== "number" || !isCanonicalEmaConfiguration(slot.length, slot.alpha) || hasObsoleteEmaFields(slot) || typeof slot.closedEma !== "number" || typeof slot.priorClosedEma !== "number" || !isFloat64RingBuffer(slot.outBuffer)) {
    return null;
  }
  return {
    kind: "ta.ema",
    alpha: finiteOrNull(slot.alpha),
    length: slot.length,
    outBuffer: serialiseBuffer(slot.outBuffer),
    closedEma: finiteOrNull(slot.closedEma),
    priorClosedEma: finiteOrNull(slot.priorClosedEma)
  };
}
function serialiseRsi(slot) {
  if (slot.kind !== "ta.rsi" || typeof slot.length !== "number" || typeof slot.seedGainSum !== "number" || typeof slot.seedLossSum !== "number" || typeof slot.diffCount !== "number" || typeof slot.avgGain !== "number" || typeof slot.avgLoss !== "number" || typeof slot.prevSrc !== "number" || typeof slot.prevClosedSrc !== "number" || !isFloat64RingBuffer(slot.outBuffer)) {
    return null;
  }
  return {
    kind: "ta.rsi",
    length: slot.length,
    outBuffer: serialiseBuffer(slot.outBuffer),
    seedGainSum: finiteOrNull(slot.seedGainSum),
    seedLossSum: finiteOrNull(slot.seedLossSum),
    diffCount: slot.diffCount,
    avgGain: finiteOrNull(slot.avgGain),
    avgLoss: finiteOrNull(slot.avgLoss),
    prevSrc: finiteOrNull(slot.prevSrc),
    prevClosedSrc: finiteOrNull(slot.prevClosedSrc)
  };
}
function restoreSma(snapshot6) {
  const outSnapshot = snapshot6.outBuffer;
  const windowSnapshot = snapshot6.window;
  if (snapshot6.kind !== "ta.sma" || !isInteger(snapshot6.length) || !isBufferSnapshot(outSnapshot) || !isBufferSnapshot(windowSnapshot)) {
    return null;
  }
  const sum2 = restoreNumber(snapshot6.sum);
  if (sum2 === null)
    return null;
  const outBuffer = restoreBuffer(outSnapshot, outSnapshot.values.length);
  const window = restoreBuffer(windowSnapshot, snapshot6.length);
  if (outBuffer === null || window === null)
    return null;
  return {
    kind: "ta.sma",
    ...baseSlot(outBuffer),
    length: snapshot6.length,
    window,
    sum: sum2
  };
}
function restoreEma(snapshot6) {
  const outSnapshot = snapshot6.outBuffer;
  if (snapshot6.kind !== "ta.ema" || !isInteger(snapshot6.length) || hasObsoleteEmaFields(snapshot6) || !isBufferSnapshot(outSnapshot)) {
    return null;
  }
  const numbers = restoreNumbers({
    alpha: snapshot6.alpha,
    closedEma: snapshot6.closedEma,
    priorClosedEma: snapshot6.priorClosedEma
  });
  if (numbers === null || !isCanonicalEmaConfiguration(snapshot6.length, numbers.alpha)) {
    return null;
  }
  const outBuffer = restoreBuffer(outSnapshot, outSnapshot.values.length);
  if (outBuffer === null)
    return null;
  return {
    kind: "ta.ema",
    ...baseSlot(outBuffer),
    alpha: numbers.alpha,
    length: snapshot6.length,
    closedEma: numbers.closedEma,
    priorClosedEma: numbers.priorClosedEma
  };
}
function restoreRsi(snapshot6) {
  const outSnapshot = snapshot6.outBuffer;
  if (snapshot6.kind !== "ta.rsi" || !isInteger(snapshot6.length) || !isInteger(snapshot6.diffCount) || !isBufferSnapshot(outSnapshot)) {
    return null;
  }
  const numbers = restoreNumbers({
    seedGainSum: snapshot6.seedGainSum,
    seedLossSum: snapshot6.seedLossSum,
    avgGain: snapshot6.avgGain,
    avgLoss: snapshot6.avgLoss,
    prevSrc: snapshot6.prevSrc,
    prevClosedSrc: snapshot6.prevClosedSrc
  });
  if (numbers === null)
    return null;
  const outBuffer = restoreBuffer(outSnapshot, outSnapshot.values.length);
  if (outBuffer === null)
    return null;
  return {
    kind: "ta.rsi",
    ...baseSlot(outBuffer),
    length: snapshot6.length,
    seedGainSum: numbers.seedGainSum,
    seedLossSum: numbers.seedLossSum,
    diffCount: snapshot6.diffCount,
    avgGain: numbers.avgGain,
    avgLoss: numbers.avgLoss,
    prevSrc: numbers.prevSrc,
    prevClosedSrc: numbers.prevClosedSrc
  };
}
function serialiseTaSlot(slot) {
  if (isSupportResistanceSlot(slot))
    return serialiseSupportResistanceSlot(slot);
  if (isFixedRangeSlot(slot))
    return serialiseFixedRangeSlot(slot);
  if (!isRecord(slot))
    return null;
  if (slot.kind === "ta.sma")
    return serialiseSma(slot);
  if (slot.kind === "ta.ema")
    return serialiseEma(slot);
  if (slot.kind === "ta.rsi")
    return serialiseRsi(slot);
  return null;
}
function restoreTaSlot(snapshot6) {
  if (!isRecord(snapshot6))
    return null;
  if (snapshot6.kind === "ta.supportResistanceZones")
    return restoreSupportResistanceSlot(snapshot6);
  if (snapshot6.kind === "ta.sma")
    return restoreSma(snapshot6);
  if (snapshot6.kind === "ta.ema")
    return restoreEma(snapshot6);
  if (snapshot6.kind === "ta.rsi")
    return restoreRsi(snapshot6);
  if (snapshot6.kind === FIXED_RANGE_SLOT_KIND)
    return restoreFixedRangeSlot(snapshot6);
  return null;
}
function isTaSlotSnapshotKey(key) {
  return key.startsWith(TA_SLOT_PREFIX);
}
function serialiseTaSlots(stream) {
  const out = {};
  for (const [slotId, slot] of stream.taSlots.entries()) {
    const snapshot6 = serialiseTaSlot(slot);
    if (snapshot6 !== null) {
      out[`${TA_SLOT_PREFIX}${slotId}`] = snapshot6;
    }
  }
  return Object.freeze(out);
}
function stageTaSlots(slots, capacity) {
  const staged = /* @__PURE__ */ new Map();
  for (const [key, value] of Object.entries(slots)) {
    if (!isTaSlotSnapshotKey(key))
      continue;
    const slot = isRecord(value) && value.kind === "ta.supportResistanceZones" ? restoreSupportResistanceSlot(value, capacity) : restoreTaSlot(value);
    if (slot !== null) {
      staged.set(key.slice(TA_SLOT_PREFIX.length), slot);
    }
  }
  return staged;
}

// ../runtime/dist/persistentStateStore.runtime.js
var PERSISTENCE_INTERVAL_MS = 6e4;
function firstStreamKey(snapshot6) {
  const entries = Object.entries(snapshot6.streams);
  const first = entries[0];
  return first === void 0 ? null : first[0];
}
function captureStreams(state2) {
  const main = state2.mainStream.serialiseSnapshot();
  const streams = {
    [main.interval === "" ? "main" : main.interval]: main
  };
  for (const [key, stream] of state2.runtimeContext.secondaryStreams) {
    streams[key] = stream.serialiseSnapshot();
  }
  return Object.freeze(streams);
}
function primarySectionSlots(state2) {
  return Object.freeze({
    ...serialiseStateSlots(state2.runtimeContext),
    ...serialiseSeriesSlots(state2.runtimeContext),
    ...serialiseObjectSeriesSlots(state2.runtimeContext),
    ...serialiseArraySlots(state2.runtimeContext),
    ...serialiseMapSlots(state2.runtimeContext),
    ...serialiseTaSlots(state2.mainStream)
  });
}
function orderPositionSection(ctx) {
  const position2 = ctx.orderPosition;
  if (position2.size === 0 && position2.avgPrice === null && position2.entryBar === null) {
    return {};
  }
  return { orderPosition: position2 };
}
function runnerSection(ctx) {
  return Object.freeze({
    slots: Object.freeze({
      ...serialiseStateSlots(ctx),
      ...serialiseSeriesSlots(ctx),
      ...serialiseObjectSeriesSlots(ctx),
      ...serialiseArraySlots(ctx),
      ...serialiseMapSlots(ctx)
    }),
    ...orderPositionSection(ctx)
  });
}
function captureSiblings(state2) {
  if (state2.siblingRunners.length === 0)
    return void 0;
  const out = {};
  for (const sibling of state2.siblingRunners) {
    out[sibling.exportName] = runnerSection(sibling.state.runtimeContext);
  }
  return Object.freeze(out);
}
function captureDependencies(state2) {
  if (state2.depRunners.length === 0)
    return void 0;
  const out = {};
  for (const dep of state2.depRunners) {
    out[dep.localId] = runnerSection(dep.state.runtimeContext);
  }
  return Object.freeze(out);
}
function captureStateSnapshot(state2, savedAt) {
  const streams = [state2.mainStream, ...state2.runtimeContext.secondaryStreams.values()];
  const open = streams.flatMap(({ forming }) => forming === null ? [] : [forming.before]);
  const runners = [...state2.depRunners, ...state2.siblingRunners].map((runner) => runner.state);
  for (const runner of [state2, ...runners])
    discardTentativeState(runner);
  for (const before of open)
    before.swap();
  try {
    return captureClosedBars(state2, savedAt);
  } finally {
    for (const before of open)
      before.swap();
  }
}
function captureClosedBars(state2, savedAt) {
  const streams = captureStreams(state2);
  const siblings = captureSiblings(state2);
  const dependencies = captureDependencies(state2);
  const candidate = {
    lastBarTime: state2.mainStream.bar.time,
    barIndex: state2.barIndex - 1,
    streams,
    savedAt,
    snapshotVersion: 2,
    primary: {
      slots: primarySectionSlots(state2),
      ...orderPositionSection(state2.runtimeContext)
    },
    ...siblings === void 0 ? {} : { siblings },
    ...dependencies === void 0 ? {} : { dependencies },
    ...siblings === void 0 && dependencies === void 0 ? {} : { taSlotScope: "runner" }
  };
  if (!validateSnapshot(candidate))
    return null;
  return candidate;
}
function resolveMainStreamSnapshot(snapshot6, mainInterval) {
  const direct = mainInterval === "" ? void 0 : snapshot6.streams[mainInterval];
  if (direct !== void 0)
    return direct;
  const fallback2 = firstStreamKey(snapshot6);
  return fallback2 === null ? void 0 : snapshot6.streams[fallback2];
}
function scalarStateSlots(slots) {
  const out = {};
  for (const [slotKey, value] of Object.entries(slots)) {
    if (!isTaSlotSnapshotKey(slotKey) && !isSeriesSlotSnapshotKey(slotKey) && !isObjectSeriesSlotSnapshotKey(slotKey) && !isArraySlotSnapshotKey(slotKey) && !isMapSlotSnapshotKey(slotKey)) {
      out[slotKey] = value;
    }
  }
  return out;
}
function restoreRunnerSlots(ctx, slots, capacity) {
  restoreStateSlots(ctx, scalarStateSlots(slots));
  restoreSeriesSlots(ctx, slots, capacity);
  restoreObjectSeriesSlots(ctx, slots, capacity);
  restoreArraySlots(ctx, slots);
  restoreMapSlots(ctx, slots);
}
function pushMalformedSection(state2, message2) {
  pushDiagnostic(state2.emissions, {
    kind: "diagnostic",
    severity: "warning",
    code: "state-snapshot-malformed",
    message: message2,
    slotId: null,
    bar: state2.barIndex
  });
}
function restoreSiblingSections(state2, siblings) {
  const lookup = new Map(state2.siblingRunners.map((sib) => [sib.exportName, sib]));
  for (const [exportName, section] of Object.entries(siblings)) {
    const sibling = lookup.get(exportName);
    if (sibling === void 0) {
      pushMalformedSection(state2, `persistent state snapshot referenced unknown sibling "${exportName}"`);
      continue;
    }
    restoreRunnerSlots(sibling.state.runtimeContext, section.slots, state2.mainStream.ohlcv.close.capacity);
    sibling.state.runtimeContext.orderPosition = section.orderPosition ?? FLAT_ORDER_POSITION;
  }
}
function restoreDependencySections(state2, dependencies) {
  const lookup = new Map(state2.depRunners.map((dep) => [dep.localId, dep]));
  for (const [localId, section] of Object.entries(dependencies)) {
    const dep = lookup.get(localId);
    if (dep === void 0) {
      pushMalformedSection(state2, `persistent state snapshot referenced unknown dependency "${localId}"`);
      continue;
    }
    restoreRunnerSlots(dep.state.runtimeContext, section.slots, state2.mainStream.ohlcv.close.capacity);
    dep.state.runtimeContext.orderPosition = section.orderPosition ?? FLAT_ORDER_POSITION;
  }
}
function restoreStateSnapshot(state2, snapshot6) {
  const primarySlots = primarySlotsOf(snapshot6);
  const subRunners = [...state2.depRunners, ...state2.siblingRunners];
  const prefixes = subRunners.map((runner) => runner.slotIdPrefix);
  if (subRunners.length > 0 && snapshot6.taSlotScope === void 0 && Object.keys(primarySlots).some(isTaSlotSnapshotKey)) {
    throw new SnapshotError("state-snapshot-shared-ta-slots");
  }
  const stagedTa = stageTaSlots(primarySlots, state2.mainStream.ohlcv.close.capacity);
  for (const slot of stagedTa.values()) {
    if (slot.kind === "ta.supportResistanceZones" && slot.lastTime !== snapshot6.lastBarTime && !(snapshot6.barIndex < 0 && slot.lastTime === null)) {
      throw new SnapshotError("support-resistance-snapshot-clock-mismatch");
    }
  }
  if (snapshot6.barIndex >= 0)
    for (const key of Object.keys(state2.primary?.manifest.seriesCapacities ?? {})) {
      if (!key.startsWith("sr:"))
        continue;
      const slotId = key.slice(3);
      if (!["", ...prefixes].some((prefix) => stagedTa.has(prefix + slotId))) {
        throw new SnapshotError("support-resistance-snapshot-missing-slot");
      }
    }
  if ([...stagedTa.values()].some((slot) => slot.kind === "ta.supportResistanceZones")) {
    try {
      const mainSnapshot = resolveMainStreamSnapshot(snapshot6, state2.mainStream.bar.interval);
      if (mainSnapshot === void 0)
        throw new SnapshotError("support-resistance-snapshot-missing-stream");
      const stagedMain = createStreamState({
        interval: state2.mainStream.interval,
        symbol: state2.mainStream.bar.symbol,
        capacity: state2.mainStream.ohlcv.close.capacity
      });
      stagedMain.restoreFromSnapshot(mainSnapshot);
      for (const slot of stagedTa.values())
        if (slot.kind === "ta.supportResistanceZones" && slot.interval !== null && slot.interval !== mainSnapshot.interval) {
          throw new SnapshotError("support-resistance-snapshot-stream-mismatch");
        }
      if (stagedMain.bar.time !== snapshot6.lastBarTime)
        throw new SnapshotError("support-resistance-snapshot-clock-mismatch");
      for (const [key, secondary] of state2.runtimeContext.secondaryStreams) {
        const secondarySnapshot = snapshot6.streams[key];
        if (secondarySnapshot === void 0)
          continue;
        const stagedSecondary = createStreamState({
          interval: secondary.interval,
          symbol: secondary.bar.symbol,
          capacity: secondary.ohlcv.close.capacity
        });
        stagedSecondary.restoreFromSnapshot(secondarySnapshot);
      }
    } catch (error) {
      if (error instanceof SnapshotError)
        throw error;
      throw new SnapshotError("support-resistance-snapshot-stream-invalid");
    }
  }
  const stream = resolveMainStreamSnapshot(snapshot6, state2.mainStream.bar.interval);
  if (stream !== void 0)
    assertRingSize(stream, state2.mainStream);
  for (const [secondaryKey, secondary] of state2.runtimeContext.secondaryStreams) {
    const secondarySnapshot = snapshot6.streams[secondaryKey];
    if (secondarySnapshot !== void 0)
      assertRingSize(secondarySnapshot, secondary);
  }
  state2.barIndex = Math.max(state2.barIndex, snapshot6.barIndex + 1);
  for (const runner of subRunners) {
    runner.state.barIndex = state2.barIndex;
    runner.state.hasTentativeState = true;
  }
  state2.hasTentativeState = true;
  if (stream !== void 0) {
    state2.mainStream.restoreFromSnapshot(stream);
  }
  for (const [secondaryKey, secondary] of state2.runtimeContext.secondaryStreams) {
    const secondarySnapshot = snapshot6.streams[secondaryKey];
    if (secondarySnapshot !== void 0) {
      secondary.restoreFromSnapshot(secondarySnapshot);
    }
  }
  state2.mainStream.taSlots.clear();
  for (const [slotId, slot] of stagedTa)
    state2.mainStream.taSlots.set(slotId, slot);
  restoreRunnerSlots(state2.runtimeContext, primarySlots, state2.mainStream.ohlcv.close.capacity);
  state2.runtimeContext.orderPosition = primaryOrderPositionOf(snapshot6);
  if (snapshot6.siblings !== void 0) {
    restoreSiblingSections(state2, snapshot6.siblings);
  }
  if (snapshot6.dependencies !== void 0) {
    restoreDependencySections(state2, snapshot6.dependencies);
  }
}
function assertRingSize(snapshot6, stream) {
  if (snapshot6.buffers.close.length !== stream.ohlcv.close.capacity) {
    throw new SnapshotError("state-snapshot-capacity-mismatch");
  }
}
var EMPTY_SLOTS = Object.freeze({});
function primarySlotsOf(snapshot6) {
  const view = snapshot6;
  if (view.primary !== void 0)
    return view.primary.slots;
  if (view.slots === void 0)
    return EMPTY_SLOTS;
  return view.slots;
}
function primaryOrderPositionOf(snapshot6) {
  const view = snapshot6;
  return view.primary?.orderPosition ?? FLAT_ORDER_POSITION;
}
async function saveStateSnapshot(state2, savedAt) {
  const store = state2.runtimeContext.persistentStateStore;
  if (store === void 0 || state2.holdsFormingBar === true)
    return false;
  const snapshot6 = captureStateSnapshot(state2, savedAt);
  if (snapshot6 === null) {
    pushDiagnostic(state2.emissions, {
      kind: "diagnostic",
      severity: "warning",
      code: "state-snapshot-malformed",
      message: "persistent state snapshot was not JSON-clean",
      slotId: null,
      bar: state2.barIndex
    });
    return false;
  }
  try {
    await store.save(snapshot6);
    state2.runtimeContext.lastPersistTime = savedAt;
    return true;
  } catch (err) {
    pushDiagnostic(state2.emissions, {
      kind: "diagnostic",
      severity: "warning",
      code: "state-snapshot-save-failed",
      message: err instanceof Error ? err.message : String(err),
      slotId: null,
      bar: state2.barIndex
    });
    return false;
  }
}
async function maybeSaveStateSnapshot(state2, savedAt, intervalMs) {
  if (state2.runtimeContext.persistentStateStore === void 0)
    return;
  if (savedAt - state2.runtimeContext.lastPersistTime >= intervalMs) {
    await saveStateSnapshot(state2, savedAt);
  }
}

// ../runtime/dist/createScriptRunner.js
function resolveCapacity(manifest) {
  const { ohlcv, dynamicFallback } = manifest.seriesCapacities;
  const fallback2 = manifest.maxLookback + 1;
  return Math.max(1, ohlcv ?? fallback2, dynamicFallback ?? 0);
}
function resolveBundleCapacity(compiled) {
  if (!isCompiledScriptBundle(compiled))
    return resolveCapacity(compiled.manifest);
  const scripts = [
    compiled.primary,
    ...[...compiled.siblings, ...compiled.dependencies].map((e) => e.compiled)
  ];
  return Math.max(...scripts.map((script) => resolveCapacity(script.manifest)));
}
function legacyFeedsFromIntervals(manifest) {
  return manifest.requestedIntervals.map((interval) => ({ interval }));
}
function createSecondaryStreams(manifest, capacity, chartSymbol) {
  const streams = /* @__PURE__ */ new Map();
  const feeds = manifest.requestedFeeds ?? legacyFeedsFromIntervals(manifest);
  for (const feed of feeds) {
    const resolved = resolveFeedSymbol(feed.symbol, chartSymbol);
    const key = feedKey(resolved, feed.interval);
    if (streams.has(key))
      continue;
    const symbol = feed.symbol ?? chartSymbol;
    streams.set(key, createStreamState({ interval: feed.interval, capacity, symbol }));
  }
  return streams;
}
function externalSeriesDescriptors2(manifest) {
  const descriptors = [];
  for (const [inputKey, descriptor] of Object.entries(manifest.inputs)) {
    if (descriptor.kind === "external-series") {
      descriptors.push(Object.freeze({ inputKey, feedName: descriptor.name }));
    }
  }
  return Object.freeze(descriptors);
}
function externalSeriesFeedsFromInputOverrides2(manifest, overrides) {
  const feeds = {};
  for (const [inputKey, descriptor] of Object.entries(manifest.inputs)) {
    if (descriptor.kind !== "external-series")
      continue;
    const override = overrides[inputKey];
    if (isExternalSeriesFeed(override))
      feeds[descriptor.name] = override;
  }
  return replaceExternalSeriesFeedMap(feeds);
}
function resolveInitialExternalSeriesFeeds(args, manifest, inputOverrides) {
  if (args.externalSeriesFeeds !== void 0) {
    return replaceExternalSeriesFeedMap(args.externalSeriesFeeds);
  }
  const resolved = args.resolveExternalSeries?.(manifest.name);
  if (resolved !== void 0) {
    return replaceExternalSeriesFeedMap(resolved);
  }
  return externalSeriesFeedsFromInputOverrides2(manifest, inputOverrides);
}
async function keepErrorPlaces(state2, step2) {
  const located = state2.emissions.diagnostics.filter((entry) => entry.positions !== void 0);
  try {
    return await step2();
  } finally {
    const now = state2.emissions.diagnostics;
    now.unshift(...located.filter((entry) => !now.includes(entry)));
  }
}
async function closeMainBar(state2, bar) {
  if (!await keepErrorPlaces(state2, () => onBarClose(state2, bar)))
    return;
  await maybeSaveStateSnapshot(state2, state2.now(), state2.persistenceIntervalMs);
}
async function tickMainBar(state2, bar) {
  const outcome = await keepErrorPlaces(state2, () => onBarTick(state2, bar));
  if (outcome !== "closed")
    return;
  await maybeSaveStateSnapshot(state2, state2.now(), state2.persistenceIntervalMs);
}
async function pushMainEvent(state2, event) {
  switch (event.kind) {
    case "history":
      await onHistory(state2, event.bars, event.lastBarForming);
      return;
    case "close":
      if (event.forming === true) {
        if (placeBarEvent(state2.mainStream, event.bar.time) !== "stale") {
          state2.holdsFormingBar = true;
        }
        await onBarClose(state2, event.bar, "forming");
        return;
      }
      await closeMainBar(state2, event.bar);
      return;
    case "tick":
      await tickMainBar(state2, event.bar);
      return;
  }
}
function pushUnknownSecondaryDiagnostic(state2, streamKey) {
  pushDiagnostic(state2.emissions, {
    kind: "diagnostic",
    severity: "warning",
    code: "unknown-secondary-stream",
    message: `Secondary stream "${streamKey}" was not registered by the script manifest`,
    slotId: null,
    bar: state2.barIndex
  });
}
function pushSecondaryEvent(state2, streamKey, event) {
  const stream = state2.runtimeContext.secondaryStreams.get(streamKey);
  if (stream === void 0) {
    pushUnknownSecondaryDiagnostic(state2, streamKey);
    return;
  }
  switch (event.kind) {
    case "history":
      for (const [i, bar] of event.bars.entries()) {
        const isOpen = event.lastBarForming === true && i === event.bars.length - 1;
        stepSecondaryBar(state2, streamKey, stream, bar, isOpen ? "tick" : "history");
      }
      return;
    case "close":
    case "tick":
      stepSecondaryBar(state2, streamKey, stream, event.bar, event.kind);
      return;
  }
}
function stepSecondaryBar(state2, streamKey, stream, bar, kind) {
  const ctx = state2.runtimeContext;
  const placement = placeBarEvent(stream, bar.time);
  if (placement === "stale" && (kind !== "history" || stream.forming !== null)) {
    reportStaleBarEvent(state2, stream, streamKey, bar.time);
    return;
  }
  if (placement === "supersedes" && stream.forming !== null) {
    const openBar = stream.forming.bar;
    writeBar(stream, openBar, true);
    driveSecurityExpressions(ctx, streamKey, openBar, true);
  }
  const firstTimes = ctx.securityRoster?.firstTimes;
  if (Number.isNaN(firstTimes?.get(stream)))
    firstTimes?.set(stream, bar.time);
  writeBar(stream, bar, kind !== "tick");
  driveSecurityExpressions(ctx, streamKey, bar, kind !== "tick");
}
function primaryOf(compiled) {
  return isCompiledScriptBundle(compiled) ? compiled.primary : compiled;
}
function maxExternalFeedLength(feeds) {
  let max = 0;
  for (const feed of Object.values(feeds)) {
    if (feed.values.length > max)
      max = feed.values.length;
  }
  return max;
}
function buildPrimaryState(args, primary, sizingExternalSeriesFeeds) {
  const capacity = resolveBundleCapacity(args.compiled);
  const chartSymbol = args.symInfo?.ticker ?? "";
  const mainStream = createStreamState({ interval: "", capacity, symbol: "" });
  const roster = args.securityRoster === void 0 ? void 0 : mountSecurityRoster(args.securityRoster, chartSymbol, capacity);
  const secondaryStreams = roster?.streams ?? createSecondaryStreams(primary.manifest, capacity, chartSymbol);
  const stateStore = args.stateStore ?? inMemoryStateStore();
  const now = args.now ?? Date.now;
  const overrides = args.inputOverrides ?? args.resolveInputs?.(primary.manifest.name) ?? Object.freeze({});
  const externalSeriesFeeds = resolveInitialExternalSeriesFeeds(args, primary.manifest, overrides);
  const externalSeriesCapacity = Math.max(capacity, primary.manifest.maxLookback + 1, primary.manifest.seriesCapacities.dynamicFallback ?? 0, maxExternalFeedLength(externalSeriesFeeds), sizingExternalSeriesFeeds === void 0 ? 0 : maxExternalFeedLength(sizingExternalSeriesFeeds));
  const externalSeriesSlots = createExternalSeriesSlots(externalSeriesDescriptors2(primary.manifest), externalSeriesCapacity);
  const views = createRuntimeViews({
    syminfo: makeSymInfoView(args.symInfo ?? {}, args.capabilities.symInfoFields)
  });
  const emissions = {
    plots: [],
    drawings: [],
    alerts: [],
    alertConditions: [],
    orders: [],
    logs: [],
    diagnostics: [],
    fromBar: 0,
    toBar: 0
  };
  const alertConditions = new Map((primary.manifest.alertConditions ?? []).map((condition) => [condition.id, condition]));
  const sessionCalendar = args.sessionCalendar === void 0 ? void 0 : createSessionCalendar(args.sessionCalendar);
  const state2 = {
    manifest: primary.manifest,
    compute: primary.compute,
    capabilities: args.capabilities,
    stateStore,
    persistenceIntervalMs: args.persistenceIntervalMs ?? PERSISTENCE_INTERVAL_MS,
    now,
    mainStream,
    runtimeContext: {
      stream: mainStream,
      stateStore,
      ...args.persistentStateStore === void 0 ? {} : { persistentStateStore: args.persistentStateStore },
      lastPersistTime: 0,
      capabilities: args.capabilities,
      emissions,
      barIndex: () => state2.barIndex,
      isTick: false,
      commits: false,
      drawingSlots: /* @__PURE__ */ new Map(),
      openBar: null,
      drawingSubIdCounters: /* @__PURE__ */ new Map(),
      drawingBucketCounters: {
        lines: 0,
        labels: 0,
        boxes: 0,
        polylines: 0,
        other: 0
      },
      scriptMaxDrawings: primary.manifest.maxDrawings ?? null,
      stateSlots: /* @__PURE__ */ new Map(),
      seriesSlots: /* @__PURE__ */ new Map(),
      arraySlots: /* @__PURE__ */ new Map(),
      mapSlots: /* @__PURE__ */ new Map(),
      objectSeriesSlots: /* @__PURE__ */ new Map(),
      chartSymbol,
      secondaryStreams,
      ...roster === void 0 ? {} : { securityRoster: roster.mounted },
      requestSecurityBars: /* @__PURE__ */ new Map(),
      requestSecurityAlignments: /* @__PURE__ */ new Map(),
      requestSecurityAscendingBars: /* @__PURE__ */ new Map(),
      requestLowerTfViews: /* @__PURE__ */ new Map(),
      diagnosedRequestKeys: /* @__PURE__ */ new Set(),
      diagnosedTzKeys: /* @__PURE__ */ new Set(),
      sessionCalendar,
      alertConditions,
      diagnosedAlertConditionKeys: /* @__PURE__ */ new Set(),
      diagnosedOrderSlots: /* @__PURE__ */ new Set(),
      pendingOrders: [],
      orderPosition: FLAT_ORDER_POSITION,
      logBudget: 0,
      logBudgetExceededDiagnosed: false,
      resolvedInputs: Object.freeze({}),
      externalSeriesFeeds,
      externalSeriesSlots,
      defaultPane: resolveDefaultPane(primary.manifest),
      scriptPane: resolveScriptPane(primary.manifest),
      plotOverrides: Object.freeze({}),
      diagnosedInputKeys: /* @__PURE__ */ new Set(),
      diagnosedUnsupportedInputKeys: /* @__PURE__ */ new Set(),
      views
    },
    emissions,
    depRunners: [],
    siblingRunners: [],
    depOutputStore: null,
    depErroredThisBar: false,
    barIndex: 0
  };
  state2.runtimeContext.resolvedInputs = resolveInputs(primary.manifest, overrides, state2.runtimeContext);
  state2.runtimeContext.plotOverrides = args.plotOverrides ?? args.resolvePlotOverrides?.(primary.manifest.name) ?? Object.freeze({});
  if (roster === void 0) {
    const built = buildSecurityExprRunners(primary.manifest, state2.runtimeContext, capacity);
    state2.runtimeContext.securityExprRunners = built.bySlot;
    state2.runtimeContext.securityExprRunnersByFeed = built.byFeed;
  } else {
    state2.runtimeContext.securityExprRunners = roster.mounted.runners;
    state2.runtimeContext.securityExprRunnersByFeed = roster.mounted.byFeed;
  }
  state2.runtimeContext.requestSecurityExprSeries = /* @__PURE__ */ new Map();
  state2.args = args;
  state2.primary = primary;
  return state2;
}
function attachBundle(primary, bundle, capabilities2, now, locateScriptError) {
  const consumerLookback = Math.max(primary.manifest.maxLookback, ...bundle.siblings.map((s) => s.compiled.manifest.maxLookback));
  const storeCapacity = Math.max(consumerLookback + 1, primary.mainStream.ohlcv.close.capacity);
  const producers = [
    ...bundle.dependencies.map((d) => ({
      producerId: d.localId,
      outputs: (d.compiled.manifest.outputs ?? []).map((o) => ({
        title: o.title
      }))
    })),
    ...bundle.siblings.map((s) => ({
      producerId: s.exportName,
      outputs: (s.compiled.manifest.outputs ?? []).map((o) => ({
        title: o.title
      }))
    }))
  ];
  const store = createDepOutputStore({ producers, capacity: storeCapacity });
  const { chartSymbol, securityRoster } = primary.runtimeContext;
  const depRunners = bundle.dependencies.map((entry) => createDepRunner({
    compiled: entry.compiled,
    localId: entry.localId,
    parentCapabilities: capabilities2,
    chartSymbol,
    mainStream: primary.mainStream,
    secondaryStreams: primary.runtimeContext.secondaryStreams,
    securityRoster,
    depOutputStore: store,
    inputOverrides: entry.inputOverrides ?? Object.freeze({}),
    sessionCalendar: primary.runtimeContext.sessionCalendar,
    now,
    locateScriptError
  }));
  const siblingRunners = bundle.siblings.map((entry) => createSiblingRunner({
    compiled: entry.compiled,
    exportName: entry.exportName,
    // A consumed export is mounted twice: as the dependency its
    // consumers read and as the script the host draws. Only the first
    // may feed the store, or every bar would count twice.
    capturesOutputs: bundle.dependencies.every((d) => d.localId !== entry.exportName),
    parentCapabilities: capabilities2,
    chartSymbol,
    mainStream: primary.mainStream,
    secondaryStreams: primary.runtimeContext.secondaryStreams,
    securityRoster,
    depOutputStore: store,
    inputOverrides: Object.freeze({}),
    sessionCalendar: primary.runtimeContext.sessionCalendar,
    now,
    locateScriptError
  }));
  Object.assign(primary, {
    depRunners,
    siblingRunners,
    depOutputStore: store
  });
  primary.runtimeContext.depOutputStore = store;
  installDepOutputGlobal();
}
function resetStateForHistoryReseed(state2) {
  const { args, primary } = state2;
  if (args === void 0 || primary === void 0)
    return;
  const liveExternalSeriesFeeds = state2.runtimeContext.externalSeriesFeeds;
  const livePlotOverrides = state2.runtimeContext.plotOverrides;
  const rebuilt = buildPrimaryState(args, primary, liveExternalSeriesFeeds);
  if (isCompiledScriptBundle(args.compiled)) {
    attachBundle(rebuilt, args.compiled, args.capabilities, rebuilt.now, args.locateScriptError);
  }
  Object.assign(state2, rebuilt);
  Object.assign(state2.runtimeContext, { barIndex: () => state2.barIndex });
  state2.runtimeContext.externalSeriesFeeds = liveExternalSeriesFeeds;
  state2.runtimeContext.plotOverrides = livePlotOverrides;
}
function createScriptRunner(args) {
  const primary = primaryOf(args.compiled);
  const state2 = buildPrimaryState(args, primary);
  if (isCompiledScriptBundle(args.compiled)) {
    attachBundle(state2, args.compiled, args.capabilities, state2.now, args.locateScriptError);
  }
  return Object.freeze({
    async onHistory(bars) {
      await onHistory(state2, bars);
    },
    async onBarClose(bar) {
      await closeMainBar(state2, bar);
    },
    async onBarTick(bar) {
      await tickMainBar(state2, bar);
    },
    async push(event) {
      if (event.streamKey === void 0) {
        await pushMainEvent(state2, event);
        return;
      }
      pushSecondaryEvent(state2, event.streamKey, event);
    },
    async warmStart(currentMainBarTime) {
      const store = state2.runtimeContext.persistentStateStore;
      if (store === void 0)
        return;
      const snap = await store.load();
      if (snap === null)
        return;
      if (!validateSnapshot(snap)) {
        pushDiagnostic(state2.emissions, {
          kind: "diagnostic",
          severity: "warning",
          code: "state-snapshot-malformed",
          message: "state snapshot failed validation",
          slotId: null,
          bar: state2.barIndex
        });
        return;
      }
      if (snap.lastBarTime >= currentMainBarTime) {
        pushDiagnostic(state2.emissions, {
          kind: "diagnostic",
          severity: "warning",
          code: "state-snapshot-future-dated",
          message: "persistent state snapshot is ahead of the current bar cursor",
          slotId: null,
          bar: state2.barIndex
        });
        try {
          await store.clear();
        } catch (err) {
          pushDiagnostic(state2.emissions, {
            kind: "diagnostic",
            severity: "warning",
            code: "state-snapshot-save-failed",
            message: err instanceof Error ? err.message : String(err),
            slotId: null,
            bar: state2.barIndex
          });
        }
        return;
      }
      try {
        restoreStateSnapshot(state2, snap);
      } catch (error) {
        if (!(error instanceof SnapshotError))
          throw error;
        pushDiagnostic(state2.emissions, {
          kind: "diagnostic",
          severity: "warning",
          code: "state-snapshot-malformed",
          message: error.message,
          slotId: null,
          bar: state2.barIndex
        });
        return;
      }
      state2.runtimeContext.lastPersistTime = snap.savedAt;
      pushDiagnostic(state2.emissions, {
        kind: "diagnostic",
        severity: "info",
        code: "state-snapshot-restored",
        message: `persistent state snapshot restored through bar ${snap.lastBarTime}`,
        slotId: null,
        bar: state2.barIndex
      });
    },
    drain() {
      return drain(state2);
    },
    setPlotOverrides(next) {
      state2.runtimeContext.plotOverrides = Object.freeze({ ...next });
    },
    setExternalSeries(feeds) {
      state2.runtimeContext.externalSeriesFeeds = replaceExternalSeriesFeedMap(feeds);
    },
    exportSnapshot() {
      return captureStateSnapshot(state2, state2.now());
    },
    importSnapshot(snapshot6) {
      if (!validateSnapshot(snapshot6)) {
        throw new SnapshotError("state snapshot failed validation");
      }
      restoreStateSnapshot(state2, snapshot6);
      return { barIndex: state2.barIndex - 1 };
    },
    async dispose() {
      const finalSave = saveStateSnapshot(state2, state2.now());
      dispose(state2);
      await finalSave;
    }
  });
}

// ../runtime/dist/loadBundle.js
function isCompiledScriptObject(value) {
  if (value === null || typeof value !== "object")
    return false;
  const candidate = value;
  return typeof candidate.compute === "function" && "manifest" in candidate;
}
function isStubManifest(manifest) {
  if (manifest === null || typeof manifest !== "object")
    return false;
  const m = manifest;
  const caps = m.seriesCapacities;
  const emptyCapacities = typeof caps === "object" && caps !== null && Object.keys(caps).length === 0;
  return m.maxLookback === 0 && m.plots === void 0 && m.requestedFeeds === void 0 && emptyCapacities;
}
function buildBundleFromModule(mod2) {
  const sidecar = mod2.__manifest;
  const dependencies = mod2.__dependencies ?? [];
  const primaryManifest = Array.isArray(sidecar) ? sidecar[0] : sidecar;
  if (primaryManifest === void 0) {
    if (isStubManifest(mod2.default.manifest)) {
      throw new Error("manifest-stub: module default carries a stub manifest (maxLookback 0, no plots/feeds) and no __manifest sidecar was found \u2014 pass a compiled bundle, not an author-eval object");
    }
    return mod2.default;
  }
  const primary = Object.freeze({
    ...mod2.default,
    manifest: primaryManifest
  });
  const isBundle = Array.isArray(sidecar) || dependencies.length > 0;
  if (!isBundle) {
    return primary;
  }
  const siblings = [];
  if (Array.isArray(sidecar)) {
    for (let i = 1; i < sidecar.length; i += 1) {
      const exportName = sidecar[i].exportName;
      if (exportName === void 0 || exportName === "default")
        continue;
      const authored = mod2[exportName];
      if (!isCompiledScriptObject(authored))
        continue;
      const { maxLookback, seriesCapacities } = sidecar[i];
      const compiled = Object.freeze({
        ...authored,
        manifest: Object.freeze({ ...authored.manifest, maxLookback, seriesCapacities })
      });
      siblings.push(Object.freeze({ exportName, compiled }));
    }
  }
  return Object.freeze({
    primary,
    siblings: Object.freeze(siblings),
    dependencies: Object.freeze(dependencies.map((d) => Object.freeze({
      localId: d.localId,
      compiled: d.compiled,
      ...d.inputOverrides === void 0 ? {} : { inputOverrides: d.inputOverrides }
    })))
  });
}

// src/moduleSourceToScript.ts
var EXPORT_DEFAULT_RE = /^\s*export\s+default\s+/m;
var EXPORT_DEFAULT_GLOBAL_RE = /^\s*export\s+default\s+/gm;
var NAME = "(?:[\\w$]|\\\\u[0-9A-Fa-f]{4}|\\\\u\\{[0-9A-Fa-f]+\\})+";
var SPECIFIER = `${NAME}(?:\\s+as\\s+${NAME})?`;
var EXPORT_CLAUSE_GLOBAL_RE = new RegExp(
  `^\\s*export\\s*\\{\\s*(${SPECIFIER}(?:\\s*,\\s*${SPECIFIER})*)\\s*,?\\s*\\}\\s*;?`,
  "gm"
);
var EXPORT_MANIFEST_RE = /^\s*export\s+const\s+__manifest\s*=/m;
var EXPORT_DEPENDENCIES_RE = /^\s*export\s+const\s+__dependencies\s*=/m;
var EXPORT_NAMED_CONST_GLOBAL_RE = /^(\s*)export\s+const\s+([A-Za-z_$][\w$]*)\s*=/gm;
function specifiersOf(list) {
  return list.split(",").map((specifier) => {
    const names = specifier.trim().split(/\s+as\s+/);
    return { local: names[0], exported: names[names.length - 1] };
  });
}
function exportTarget(name) {
  if (name === "default") return "globalThis.__chartlang_compiled_default";
  if (name === "__dependencies") return "globalThis.__chartlang_compiled_dependencies";
  return `(globalThis.__chartlang_compiled_named = globalThis.__chartlang_compiled_named || {})["${name}"]`;
}
function moduleSourceToScript(source) {
  const literalCount = (source.match(EXPORT_DEFAULT_GLOBAL_RE) ?? []).length;
  const clauses = [...source.matchAll(EXPORT_CLAUSE_GLOBAL_RE)];
  const renamedCount = clauses.flatMap((match) => specifiersOf(match[1])).filter(({ exported }) => exported === "default").length;
  const total = literalCount + renamedCount;
  if (total === 0) {
    throw new Error("compiled module did not declare an export default");
  }
  if (total > 1) {
    throw new Error("compiled module declared multiple export default statements");
  }
  let out = source;
  const clause = clauses.at(-1);
  if (clause !== void 0) {
    const assignments = specifiersOf(clause[1]).map(({ local, exported }) => `${exportTarget(exported)} = ${local};`).join("\n");
    out = `${out.slice(0, clause.index)}${assignments}${out.slice(clause.index + clause[0].length)}`;
  }
  out = out.replace(EXPORT_DEFAULT_RE, "globalThis.__chartlang_compiled_default = ");
  out = out.replace(EXPORT_MANIFEST_RE, "globalThis.__chartlang_compiled_manifest =");
  out = out.replace(EXPORT_DEPENDENCIES_RE, "globalThis.__chartlang_compiled_dependencies =");
  out = out.replace(
    EXPORT_NAMED_CONST_GLOBAL_RE,
    (_match, leading, name) => `${leading}${exportTarget(name)} =`
  );
  return out;
}

// src/dispatcherCore.ts
function reply(frame2) {
  return JSON.stringify(frame2);
}
function message(err) {
  return err instanceof Error ? err.message : String(err);
}
function reviveSet(value) {
  if (Array.isArray(value)) {
    return new Set(value);
  }
  return /* @__PURE__ */ new Set();
}
function reviveCapabilities(value) {
  return {
    ...value,
    plots: reviveSet(value.plots),
    drawings: reviveSet(value.drawings),
    alerts: reviveSet(value.alerts),
    inputs: reviveSet(value.inputs),
    symInfoFields: reviveSet(value.symInfoFields)
  };
}
function createDispatcher(deps) {
  let runner = null;
  let stateStoreKey = null;
  let pushed = false;
  function loadCompiled(source) {
    deps.setCompiledDefault(void 0);
    deps.setCompiledNamed?.(void 0);
    deps.setCompiledDependencies?.(void 0);
    deps.setCompiledManifest?.(void 0);
    deps.loadEval(
      `((Function, eval) => {
${moduleSourceToScript(source)}
})(undefined, undefined);`
    );
    const compiledDefault = deps.getCompiledDefault();
    if (compiledDefault === void 0) {
      throw new Error("compiled module did not set a default export");
    }
    const manifest = deps.getCompiledManifest?.();
    const dependencies = deps.getCompiledDependencies?.() ?? [];
    const named = deps.getCompiledNamed?.() ?? {};
    const mod2 = {
      ...named,
      default: compiledDefault,
      __dependencies: dependencies,
      ...manifest === void 0 ? {} : { __manifest: manifest }
    };
    return buildBundleFromModule(mod2);
  }
  async function load(json) {
    try {
      const frame2 = JSON.parse(json);
      const compiled = loadCompiled(frame2.compiled.moduleSource);
      runner = deps.runnerFactory({
        compiled,
        capabilities: reviveCapabilities(frame2.capabilities),
        ...frame2.symInfo === void 0 ? {} : { symInfo: frame2.symInfo },
        ...frame2.inputOverrides === void 0 ? {} : { inputOverrides: frame2.inputOverrides },
        ...frame2.plotOverrides === void 0 ? {} : { plotOverrides: frame2.plotOverrides },
        ...frame2.externalSeriesFeeds === void 0 ? {} : { externalSeriesFeeds: frame2.externalSeriesFeeds },
        // Rows, not a built calendar: a `lookup()` object cannot cross
        // the JSON membrane, so the runner builds the interface here.
        ...frame2.sessionCalendar === void 0 ? {} : { sessionCalendar: frame2.sessionCalendar },
        ...frame2.securityRoster === void 0 ? {} : { securityRoster: frame2.securityRoster }
      });
      stateStoreKey = frame2.stateStoreKey ?? null;
      pushed = false;
      return reply({ kind: "loaded" });
    } catch (err) {
      return reply({ kind: "loadError", message: message(err) });
    }
  }
  async function push(json) {
    try {
      if (runner === null) {
        throw new Error("candleEvent before load");
      }
      const frame2 = JSON.parse(json);
      pushed = true;
      await runner.push(frame2.event);
      return reply({ kind: "ack" });
    } catch (err) {
      return reply({ kind: "fatal", message: message(err) });
    }
  }
  function setPlotOverrides(json) {
    try {
      if (runner === null) {
        throw new Error("setPlotOverrides before load");
      }
      const frame2 = JSON.parse(json);
      runner.setPlotOverrides(frame2.overrides);
      return reply({ kind: "ack" });
    } catch (err) {
      return reply({ kind: "fatal", message: message(err) });
    }
  }
  function setExternalSeries(json) {
    try {
      if (runner === null) {
        throw new Error("setExternalSeries before load");
      }
      const frame2 = JSON.parse(json);
      runner.setExternalSeries(frame2.feeds);
      return reply({ kind: "ack" });
    } catch (err) {
      return reply({ kind: "fatal", message: message(err) });
    }
  }
  function drain2(json) {
    try {
      if (runner === null) {
        throw new Error("drain before load");
      }
      const frame2 = JSON.parse(json);
      const emissions = runner.drain();
      return reply({ kind: "emissions", nonce: frame2.nonce, emissions });
    } catch (err) {
      return reply({ kind: "fatal", message: message(err) });
    }
  }
  function exportSnapshot(json) {
    const frame2 = JSON.parse(json);
    if (runner === null) {
      return reply({
        kind: "snapshotError",
        nonce: frame2.nonce,
        message: "exportSnapshot before load"
      });
    }
    return reply({
      kind: "snapshot",
      nonce: frame2.nonce,
      snapshot: runner.exportSnapshot(),
      key: stateStoreKey
    });
  }
  function importSnapshot(json) {
    const frame2 = JSON.parse(json);
    if (runner === null) {
      return reply({
        kind: "snapshotError",
        nonce: frame2.nonce,
        message: "importSnapshot before load"
      });
    }
    if (pushed) {
      return reply({
        kind: "snapshotError",
        nonce: frame2.nonce,
        message: "importSnapshot after the first push"
      });
    }
    if (!stateStoreKeysEqual(frame2.key, stateStoreKey)) {
      return reply({
        kind: "snapshotError",
        nonce: frame2.nonce,
        message: "importSnapshot state store key mismatch"
      });
    }
    try {
      const { barIndex } = runner.importSnapshot(frame2.snapshot);
      return reply({ kind: "snapshotImported", nonce: frame2.nonce, barIndex });
    } catch (err) {
      return reply({ kind: "snapshotError", nonce: frame2.nonce, message: message(err) });
    }
  }
  function dispose2() {
    try {
      void runner?.dispose();
      runner = null;
      stateStoreKey = null;
      pushed = false;
      deps.setCompiledDefault(void 0);
      deps.setCompiledNamed?.(void 0);
      deps.setCompiledDependencies?.(void 0);
      deps.setCompiledManifest?.(void 0);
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
    drain: drain2,
    exportSnapshot,
    importSnapshot,
    dispose: dispose2
  });
}

// src/dispatcher.ts
var loadEval = globalThis.eval;
function hardenGuestGlobals() {
  Reflect.set(globalThis, "eval", void 0);
  Reflect.set(globalThis, "Function", void 0);
  Reflect.deleteProperty(globalThis, "eval");
  Reflect.deleteProperty(globalThis, "Function");
}
hardenGuestGlobals();
var handlers = createDispatcher({
  loadEval,
  runnerFactory: createScriptRunner,
  getCompiledDefault: () => globalThis.__chartlang_compiled_default,
  setCompiledDefault: (value) => {
    globalThis.__chartlang_compiled_default = value;
  },
  getCompiledNamed: () => globalThis.__chartlang_compiled_named,
  setCompiledNamed: (value) => {
    globalThis.__chartlang_compiled_named = value;
  },
  getCompiledDependencies: () => globalThis.__chartlang_compiled_dependencies,
  setCompiledDependencies: (value) => {
    globalThis.__chartlang_compiled_dependencies = value;
  },
  getCompiledManifest: () => globalThis.__chartlang_compiled_manifest,
  setCompiledManifest: (value) => {
    globalThis.__chartlang_compiled_manifest = value;
  }
});
globalThis.__chartlang_load = handlers.load;
globalThis.__chartlang_push = handlers.push;
globalThis.__chartlang_setPlotOverrides = handlers.setPlotOverrides;
globalThis.__chartlang_setExternalSeries = handlers.setExternalSeries;
globalThis.__chartlang_drain = handlers.drain;
globalThis.__chartlang_exportSnapshot = handlers.exportSnapshot;
globalThis.__chartlang_importSnapshot = handlers.importSnapshot;
globalThis.__chartlang_dispose = handlers.dispose;

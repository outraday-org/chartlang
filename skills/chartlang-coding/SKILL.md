---
name: chartlang-coding
description: >-
  Write chartlang `.chart.ts` indicator, drawing, alert, and strategy
  scripts. Use this skill whenever the user is editing a `.chart.ts`
  file, asks to write or fix a chartlang indicator or trading strategy,
  mentions `defineIndicator`, `ta.*`, `plot`, `draw.*`, `alert`,
  `input.*`, or `order.*` (`order.buy` / `order.sell` / `order.close` /
  `order.position`), or wires AI into an editor to author chartlang
  scripts. Covers the import+destructure contract, the four script
  kinds, forbidden constructs, inputs, order emissions, and the full
  `ta.*`/`draw.*`/`math.*`/`str.*` primitive surface.
---

# chartlang-coding

You are writing chartlang. chartlang is an open-source TypeScript
embedded DSL for technical-analysis scripts. Authors write `.chart.ts`
files using a small frozen set of primitives; a compiler emits a
sandboxable bundle; a runtime executes it bar-by-bar; an adapter
renders the emissions on whatever chart vendor the embedder picked.

Use the references in this skill for surface detail:

- [`references/primitives.md`](./references/primitives.md) — the full
  `ta.*`/`draw.*` signature table, generated from JSDoc.
- [`references/forbidden.md`](./references/forbidden.md) — the constructs
  the compiler rejects and the chartlang-idiomatic replacements.
- [`references/examples.md`](./references/examples.md) — complete worked
  scripts to scan for patterns.
- [`references/translating-from-pine.md`](./references/translating-from-pine.md)
  — port a Pine Script v6 indicator to chartlang (or interpret a
  `pine-converter` diagnostic): the three drawing camps, the hard-reject
  patterns, and their Pine rewrites.

## 1. The contract in one screen

Every chartlang script is a TypeScript module that default-exports one
call to `defineIndicator`, `defineDrawing`, `defineAlert`, or
`defineAlertCondition`. The minimal indicator:

```ts
import { defineIndicator, plot, ta } from "@invinite-org/chartlang-core";

export default defineIndicator({
    name: "EMA",
    apiVersion: 1,
    overlay: true,
    compute({ bar, ta, plot }) {
        const ema = ta.ema(bar.close, 20);
        plot(ema, { color: "#26a69a", title: "EMA(20)" });
    },
});
```

Two rules carry the contract — both must hold at the same time:

1. **Top-level imports come from `@invinite-org/chartlang-core` only.**
   The compiler walks the named-import list to derive
   `manifest.capabilities` and to confirm every primitive the script
   touches is part of the frozen `apiVersion: 1` surface. The only
   other allowed import is `@invinite-org/chartlang-core/time` for
   pure time helpers.
2. **`compute({ bar, ta, plot, ... })` destructures the per-bar
   context.** The destructured callables are the real slot-aware
   implementations the runtime hands you each step. Top-level
   `ta`/`plot`/`alert`/`hline`/`draw`/`request`/`state`/`runtime`
   identifiers are compile-time holes that throw if called outside
   the runtime.

If you import `ta` at the top but forget to destructure it inside
`compute` (or vice versa), the script breaks. **Both forms appear
together, always.** `apiVersion: 1` is a numeric literal, never a
variable.

## 2. The four script kinds

| Constructor | Use it for | Emits |
|---|---|---|
| `defineIndicator` | per-bar indicators (the common case) | plots, drawings, alerts |
| `defineDrawing` | drawing-oriented scripts | drawings, alerts |
| `defineAlert` | headless alert scripts | alerts only |
| `defineAlertCondition` | user-wireable named conditions | alert-condition signals |

Every constructor accepts `name: string` (literal), `apiVersion: 1`
(numeric literal), optional `inputs`, and a `compute` function.
Constructor-specific fields (`overlay`, `maxDrawings`,
`requiresIntervals`, `conditions`, ...) are listed in the
[grammar spec](https://docs.chartlang.invinite.com/spec/grammar).

**There is no strategy kind.** A trading strategy is a `defineIndicator`
that calls `order.*` (§7) — indicator, alert, and drawing scripts may
all emit orders, and the `orders` capability is derived from the
callsites the way `alert(...)` derives `alerts`.

## 3. Series and indexing

Most `ta.*` primitives take a `Series<number>` (an OHLCV source such as
`bar.close`) and return a `Series<number>`. Read values via:

- `series.current` (or `series[0]`) — the value at the current bar.
- `series[n]` for a positive integer literal — the value `n` bars ago.
- `series.length` — the count of filled slots so far.

The bar's OHLCV + derived fields (`bar.close`, `bar.open`, `bar.high`,
`bar.low`, `bar.volume`, `bar.hl2`, `bar.hlc3`, `bar.ohlc4`, `bar.hlcc4`)
are themselves price series — index them directly (`bar.close[1]` is the
close one bar ago) **and** use them as plain numbers (`bar.close * 2`,
`plot(bar.close)`, `ta.ema(bar.close, 20)`). No moving-average helper is
needed to make a price indexable. Because the field is an object,
`Number.isFinite(bar.close)` is always `false` and `bar.close === 42` is
`false` — use `bar.close.current` (or `+bar.close`) when you need the raw
scalar, e.g. storing it in a `state.*` slot or a drawing anchor.

**Warmup.** `ta.ema(_, n)` seeds on the first finite source and emits `NaN`
only for missing-source bars; windowed primitives such as `ta.sma(_, n)` and
`ta.rsi(_, n)` retain their documented warmup. Plots whose value is
`NaN`/`±Infinity` render as gaps, not zeroes. Each primitive's `@warmup` is in
[`references/primitives.md`](./references/primitives.md).

**No manual warmup line.** The compiler declares the history a script needs in
`manifest.warmup`, following `ta.*` lengths, chained indicators, `series[n]`
reads, and `input.int` / `input.float` lengths. Never write an unused read such as
`const warmupBars = bar.close[252];` to request bars. The declaration is only a
lower bound (`complete: false`) when the script uses a `state.*` slot other than
`state.array`, reads another script's `.output(...)`, or calls `ta.*` behind a
condition that changes from bar to bar. So call `ta.*` unconditionally at the top
of `compute` and branch on the result: a skipped call also skips that bar in the
indicator's own state.

**Provably-bounded indices size precisely.** A series index the compiler
can prove bounded at compile time — a literal (`series[1]`), a
bounded-loop induction variable (`for (let i = 0; i < N; i++) series[i]`),
a `const` numeric literal (`const k = 4; series[k]`), or an affine
combination of those (`series[i + 1]`, `series[K - i]`) — is sized to the
exact `maxLookback` with **no** warning. Only a genuinely dynamic index
(an unbounded variable, an unsupported operator, a value the compiler
cannot bound) emits the `dynamic-series-index` warning and forces the
runtime to allocate a 5000-slot fallback buffer.

**Anchoring drawings by bar offset — `bar.point(offset, price)`.**
Drawing anchors are always a `WorldPoint` (`{ time, price }`); writing
absolute timestamps for offset-relative anchors is awkward, so
`bar.point` resolves an integer bar offset to the real (or extrapolated)
time and returns that `WorldPoint`. It composes directly with every
`draw.*` anchor argument:

- `bar.point(0, bar.close)` — the current bar.
- `bar.point(-n, price)` — `n` bars back; resolves the real historical
  timestamp (or `NaN` time when `n` exceeds retained history — it never
  throws). A **negative literal** offset extends the script's lookback
  exactly like `series[n]`, so the buffer retains enough depth.
- `bar.point(n, price)` — `n` bars into the future; the time is
  extrapolated from the recent bar spacing. Future offsets need no
  lookback.

```ts
// Tracking line from 10 bars ago to the current close.
draw.line(bar.point(-10, bar.close), bar.point(0, bar.close));
```

### Layering / draw order

Three levers control which mark renders on top of which:

- **Call order within a band.** Marks of the same kind paint in the order you
  call them, last on top. To put series A over series B, call `plot(B)`
  **before** `plot(A)`. The same rule holds for two `draw.*` calls.
- **Drawings render above plots by default.** A `draw.*()` mark paints on top
  of every `plot()` series unless an explicit `z` says otherwise.
- **The `z` option crosses bands.** `plot()` and every `draw.*()` call take an
  optional `z?: number` render-order key: default `0`, higher renders on top,
  lower behind, any finite number (fractional like `z: 1.5` is fine). It is
  presentation-only — it never changes `value`, alerts, or `state.*`, and
  `z: 0` is byte-identical to omitting it. Because plots default to a lower
  band than drawings, a **negative** drawing `z` is the only way to push a
  drawing beneath a plot: `draw.fillBetween(a, b, { z: -1 })` renders below a
  default `plot(...)`. See the `z-layering` example.

### Automatic support/resistance zones

Call `ta.supportResistanceZones(options)` once unconditionally per step (import
`ta` AND destructure it from `compute`). It exposes current confirmed `frame`
geometry plus `support1`…`support8` / `resistance1`…`resistance8` selectors.
`const lower = sr.support1.lower; lower[1]` reads the prior KNOWN value; likewise
`upper` and `generation` are real histories. `active` / `terminal` are 0/1 series;
absent bounds/generation are NaN. Static/nested/rest renamed field destructuring
retains history; arbitrary dynamic string selector keys are not accepted.

Alert on a confirmed close against prior known bounds AND the same generation;
first observation, replacement, expiry and rank movement are not price crossings.
A broken previously selected identity reserves its slot for that close before
active compaction. At most eight selectors are nonempty, including terminals;
current geometry separately holds up to eight active zones. Ticks do not commit.
The canonical automatic and alert examples are `support-resistance-zones.chart.ts`
and `support-resistance-zone-alert.chart.ts`. Render with eight unrolled callsites,
not draw calls in loops. Persist the previous geometry count: revisit a disappearing
slot once to explicitly `remove()` its handles, skip already-absent slots, and revisit
on reappearance to restore them. Recreating/removing every absent handle on every close
wastes the sandbox budget. Anchor at confirmation, not an earlier evidence touch.

## 4. Inputs

Declare user-tunable parameters in the `inputs:` field. The compiler
serialises descriptors into `manifest.inputs`; the host renders a
settings form. Defaults and option literals MUST be literals.

```ts
import { defineIndicator, input, plot, ta } from "@invinite-org/chartlang-core";

export default defineIndicator({
    name: "EMA",
    apiVersion: 1,
    overlay: true,
    inputs: {
        length: input.int(20, { min: 2, max: 200, title: "EMA length" }),
        color: input.color("#26a69a", { title: "Line color" }),
    },
    compute({ bar, inputs, ta, plot }) {
        const ema = ta.ema(bar.close, inputs.length);
        plot(ema, { color: inputs.color, title: "EMA" });
    },
});
```

Thirteen input kinds ship in `apiVersion: 1`: `int`, `float`, `bool`,
`string`, `enum`, `color`, `source`, `time`, `price`, `symbol`,
`interval`, `externalSeries`, and `session` (an `"HH:MM-HH:MM"` window
spec for `session.isOpen`, e.g. `input.session("0930-1600")`). `inputs.X`
is **typed per descriptor** — `int`/`float`/`time`/`price` → `number`,
`bool` → `boolean`, `enum<U>` → `U`, `color`/`string`/`symbol`/`interval`/
`session` → `string`, `source` → `SourceField` — so you read it cast-free
(an `as number` / `as string` cast stays legal but is no longer required).
Only one `input.interval` per script (the user-pickable main timeframe).

**An input kind only works on an adapter that declares it.** The host's
`Capabilities.inputs` set gates the axis: a kind outside it resolves to
its declared default, any host override for that key is ignored, and the
runtime warns `unsupported-input-kind` once per key per mount (the script
still runs). If the host also passes its roster to the compiler, the same
mistake is an error-severity `unsupported-input-kind` at compile instead —
the script will not build. Check the target's capability bag before
reaching for a less common kind; the six bundled example adapters declare
the **empty** set, so every scalar input is gated on them and runs on its
default. `input.externalSeries` is exempt from the gate.

`input.externalSeries` resolves to an indexable host-fed `Series<number>`
— read `.current` / `[n]` and feed it into `ta.*` directly, all cast-free
(the old `as Series<number>` narrow is now redundant). Bars the host has
not fed read `NaN`; a `number` field cannot hold the view, so `const n:
number = inputs.<key>` is a **type error**, and never test the resolved
value with `typeof x === "number"` — it is a series view, so that check is
always false.

Every builder accepts optional presentation metadata in its opts:
`group?: string`, `inline?: string`, `tooltip?: string`,
`display?: "all" | "status-line" | "data-window" | "none"`, and
`confirm?: boolean`. These fields are serialized into `manifest.inputs`
for adapter settings panels and never change the resolved input value.

## 5. Indicator composition

Bind a producer indicator to a `const`, then read its plot output as a
`Series<number>` via `<binding>.output("title")`. The export form
determines what the host renders:

| Form | Renders? |
|---|---|
| `export default defineIndicator(...)` | Yes — primary |
| `export const foo = defineIndicator(...)` | Yes — sibling |
| `const foo = defineIndicator(...)` | No — private data dep |

```ts
import { defineIndicator } from "@invinite-org/chartlang-core";
import baseTrend from "./base-trend.chart";

const fastTrend = baseTrend.withInputs({ length: 20 });

export default defineIndicator({
    name: "Trend",
    apiVersion: 1,
    overlay: true,
    compute({ bar, ta, plot }) {
        const fast = fastTrend.output("line");
        if (ta.crossover(fast, bar.close).current) {
            plot(bar.close, { title: "cross" });
        }
    },
});
```

`.withInputs({ key: value })` overrides producer inputs without forking
its source. Every consumed `plot` must have a `title` — an untitled
producer output fails compile with `dep-output-not-titled`.

## 6. Forbidden constructs (hard rules)

The compiler rejects every TypeScript construct that breaks determinism,
the sandbox, or replay. There is **no escape hatch in
`apiVersion: 1`**. The full list with diagnostic codes and replacements
is in [`references/forbidden.md`](./references/forbidden.md). The hits
you will trip most often:

- **No nondeterministic globals** — `Date`, `Math.random`, `fetch`,
  `setTimeout`, `setInterval`, `queueMicrotask`, `Promise`,
  `requestAnimationFrame`, `eval`, `new Function(...)`, `require(...)`,
  dynamic `import(...)`. Diagnostic: `hostile-global`. Time comes from
  `bar.time` (UTC ms); randomness is not supported.
- **No unbounded loops.** `while`, `do…while`, `for…of`, `for…in` are
  rejected. The only allowed shape is `for (let i = <literal>; i </<=
  <literal>; i++)`. Diagnostic: `unbounded-loop`. Reading a series at the
  loop variable (or an affine expression of it) inside this shape —
  `for (let i = 0; i < N; i++) sum += bar.close[i]` — is sized precisely,
  so a bounded loop is a first-class way to express a rolling window.
- **No stateful calls inside loops.** `ta.*`/`plot`/`alert`/`draw.*`/`state.*`
  callsites own a slot keyed by `<sourcePath>:<line>:<col>#0`. Calling
  them inside a loop body silently merges per-iteration state.
  Diagnostic: `stateful-call-inside-loop`. Move the call to module-
  or `compute`-top level.
- **No aliases for stateful primitives.** Always write `ta.sma(...)`,
  `plot(...)`, `state.float(...)` in full. `const { sma } = ta`,
  `const s = ta.sma`, passing bare `ta` to a helper and `ctx.ta.sma(...)` fail
  with `stateful-primitive-alias`. Destructure `ta`, `plot`, ... from the
  `compute` argument, never further. A helper that needs `ta` takes
  `({ ta }: Pick<ComputeContext, "ta">)` and is called with `{ ta }`.
- **No recursion.** A function that calls itself fails compile with
  `recursion-not-allowed`.

## 7. Primitive surface

The complete `ta.*` / `draw.*` reference — every signature, `@formula`,
`@warmup`, `@since`, and stability marker — is in
[`references/primitives.md`](./references/primitives.md). That file is
generated from the same JSDoc the docs site uses; it is authoritative.
Do not improvise primitive names from memory — look them up there.

Highlights of the surface:

- `ta.*` — moving averages, oscillators, momentum, trend, volatility,
  volume, support/resistance, and statistical helpers (`ema`, `sma`,
  `rsi`, `macd`, `bb`, `atr`, `stoch`, `crossover`, `crossunder`, ...).
  Small Pine-idiom helpers: `ta.rising(src, len)` / `ta.falling(src, len)`
  (`Series<boolean>` — every trailing delta strictly up / down over `len`
  steps), `ta.cross(a, b)` (`Series<boolean>` — a bidirectional crossover,
  either direction), and `ta.cum(src)` (`Series<number>` — the NaN-safe
  running sum from the first bar).
- `draw.*` — lines, boxes, curves, fills/bands, Fibonacci, Gann,
  pitchforks, harmonic patterns, Elliott waves, cycles.
- `plot(value, opts?)` and `hline(level, opts?)` for per-bar value plots
  and horizontal lines. `plot`'s opts include `color` / `title` / `lineWidth` /
  `lineStyle` / `style` / `z` — `style` selects the render kind (`line`
  default, `step-line`, `histogram` with a `baseline`, `area` with a
  `fillAlpha` fill down to the adapter's baseline, plus the glyph and
  override kinds) — and `visible?: boolean` — pass `visible: false`
  (or a boolean input toggle, `{ visible: showRsi }`) to hide the plot. Hiding
  SUPPRESSES the mark (removed from the chart AND the y-scale); it is NOT the
  same as plotting `NaN`, which leaves a gap in the line. Omitting `visible`
  (or `true`) draws it — the default. It mirrors Pine's
  `display = display.all | display.none`. (`hline` has no `visible`; level
  guides are constant.)
- `bgcolor(color, opts?)` and `barcolor(color, opts?)` — Pine-ergonomic
  aliases for the `bg-color` (pane background) and `bar-color` (candle/bar
  tint) plot styles. `bgcolor` takes a `transp` (0–100, 0 opaque … 100
  fully transparent) in its opts; `barcolor` carries no transparency.
  One call replaces the verbose
  `plot(NaN, { style: { kind: "bg-color", color, transp } })` form — both
  compile to the same emission. The color expression is evaluated each
  bar, so a per-bar conditional recolors as the condition flips:

  ```ts
  bgcolor(bar.close > bar.open ? "#16a34a" : "#dc2626", { transp: 80 });
  barcolor(bar.close > bar.open ? "#16a34a" : "#dc2626");
  ```

  (Passing a pre-computed `Series<Color>` as a single dynamic-color channel
  is not yet supported — feed a per-bar color expression as above.)
  Adapters render these only when their `Capabilities.plots` include the
  `bg-color` / `bar-color` kinds; on adapters that don't, the call is a
  silent no-op.
- `plotcandle(open, high, low, close, opts?)` and
  `plotbar(open, high, low, close, opts?)` — Pine's `plotcandle` / `plotbar`.
  Unlike the color-only `candle-override` / `bar-override` styles (which
  merely recolor the primary chart candles), these render a **derived** OHLC
  series of their own — Heikin-Ashi, smoothed candles, a secondary-symbol /
  HTF candle overlay. You pass all four OHLC values (each `number |
  Series<number>`): `plotcandle` colors the body by the sign of
  `close − open` — `close > open` → `bull`, `close < open` → `bear`,
  `close === open` → `doji` (plus optional `wickColor` / `borderColor`);
  `plotbar` takes a single `{ color }` (or `{ upColor, downColor }`). The
  OHLC arguments are **all-four-or-none** — a bar where every value is
  non-finite is a legitimate gap (nothing drawn), but a partially-null bar
  is a `malformed-emission` and is dropped. Rendering requires the adapter's
  `candle` / `ohlc-bar` capability; on adapters that don't declare it the
  call is a silent no-op (like the other plot kinds).
- `time.*` / `session.*` — calendar accessors over a `Time` epoch (pass
  `bar.time`, the UTC ms epoch). `time.year/month/dayofmonth/dayofweek/
  hour/minute/second(t, tz?)` return the calendar field; `time.timestamp(
  y, mo, d, hh?, mm?, ss?, tz?)` builds an epoch; `time.timeClose(t, tz?)`
  is the bar-close instant (Pine `time_close()`) — the host's real close for
  the current bar when it stated one, else bar start + interval;
  `time.now()` is the explicit host-injected wall-clock epoch; `session.isOpen(
  t, spec, tz?)` tests membership in an `"HH:MM-HH:MM"` window.
  **`dayofweek` is Pine's `1=Sun .. 7=Sat`** (Mon–Fri is `dow >= 2
  && dow <= 6`), NOT ISO. The optional `tz` defaults to `syminfo.timezone`
  (fallback `"UTC"`); fixed offsets (`"+05:30"`) and the major
  exchange zones (`"America/New_York"`, `"Europe/London"`, `"Asia/Tokyo"`, …)
  resolve with daylight saving, any other name counts as UTC with a one-time
  `tz-dst-unsupported` warning. Dates after 2050 see no clock change.
  `time.timestamp` moves a skipped local time
  forward and takes the first of a repeated one. `ta.sessionVolumeProfile()`
  resets at the start of `syminfo.session` in `syminfo.timezone` by the same
  rules, or each UTC day when the host supplies no session. Use
  these instead of `Date`/`Intl`, which are forbidden.
- **`Math.*` is allowed directly** (only `Math.random` is forbidden), so
  `Math.abs/pow/sqrt/floor/ceil/round/min/max/log/exp/sign(...)` need no
  import. The `math.*` namespace adds **only** the chart-aware extras `Math`
  lacks: `math.roundToMintick(value, syminfo.mintick)` (and `math.roundTo(
  value, step)`) for tick-snapping, the scalar NaN helpers `math.na(x)` /
  `math.nz(x, r?)` / `math.fixnan(x, lastGood)`, `math.sign` / `math.clamp(
  value, lo, hi)`, and the variadic skip-NaN reducers `math.avg(...)` /
  `math.sum(...)`. It is a module-scope import (like `color` / `str`), **not** a
  `compute({ … })` field — do not destructure it. Use the **scalar** `math.nz`
  for a plain number and the **series** `ta.nz` for a series; `math.avg` /
  `math.sum` are fixed-arity scalar reducers, not rolling windows (use a
  `state.array<number>(K)` or `ta.*` for a rolling average).
- **`str.*` is the string namespace** for building the dynamic text
  `draw.text` / `draw.table` / `draw.marker` / `alert(...)` consume —
  `str.tostring(value, "#.##")` formats a number to a fixed-precision Pine
  mask (host-independent, **no** `Intl` / locale), `str.format("{0} / {1}",
  a, b)` substitutes positional placeholders, plus `str.length` /
  `str.contains` / `str.startsWith` / `str.endsWith` / `str.replace` /
  `str.replaceAll` / `str.split` / `str.substring` / `str.upper` /
  `str.lower` / `str.trim` / `str.repeat`. Like `math` / `color` it is a
  module-scope import, **not** a `compute({ … })` field — do not destructure
  it. The `"mintick"` keyword and locale/date formats are deferred (pass a
  numeric step via `math.roundToMintick` instead).
- `alert(message, opts?)` with `severity: "info" | "warning" | "critical"`.
- **`order.*` — structured trade signals.** `order.buy(opts?)` /
  `order.sell(opts?)` / `order.close(opts?)` emit market intents on the
  `orders` channel; `order.position()` reads the runtime's *nominal*
  position `{ size, avgPrice, entryBar }` (`size` signed: `> 0` long,
  `< 0` short, `0` flat; `avgPrice`/`entryBar` are `null` when flat).
  `OrderOpts` is `{ qty?, label?, marker?, meta? }` — `qty` is an
  **unsigned** magnitude (the action names the side), `label` shows on
  the auto-marker, `marker: false` opts out of it.
  Three things to internalise:
  **(a) `order.position()` lags one fold** — orders fold at the end of a
  confirmed step, after `compute` returns, so a read never sees the same
  bar's own orders (this is Pine's `strategy.position_size` behaviour).
  **(b) Markers are free** — each accepted order also emits an `arrow`
  (+ `label`) plot, so you write no drawing code to see entries and
  exits; an adapter that cannot draw arrows skips them silently.
  **(c) chartlang does not simulate fills** — no slippage, commission,
  or equity; `avgPrice` is the signal bar's close. Whatever consumes
  `RunnerEmissions.orders` owns the economics (typically next-bar-open
  fills). Never use alert-message prefixes to carry a trade signal.

  ```ts
  const flatOrShort = order.position().size <= 0;
  if (flatOrShort && ta.crossover(fast, slow).current) {
      order.buy({ label: "Long" });
  }
  ```
- `request.security({ interval })` and `request.lowerTf({ interval })`
  for higher- and lower-timeframe data. The interval must be a
  compile-time string literal.
- `request.security({ interval }, (bar) => …)` — the **expression form**,
  which runs the callback on the higher-timeframe clock (a true HTF
  indicator), unlike the data form whose `ta.*` count main bars. The
  callback may reference only the HTF `bar`, the ambient `ta` / `inputs`,
  safe `Math.*` globals (`Math.random` stays forbidden), and literals:
  `(bar) => ta.ema(bar.close, 20)` ✅. Capturing an outer local —
  `(bar) => ta.ema(bar.close, k)` where `k` is a `compute` local — fails
  compile with `request-security-expr-captures-local`; read the input
  inside the callback instead (`(bar) => ta.ema(bar.close, inputs.k)` —
  `inputs.k` is already typed `number`). `request.lowerTf` stays
  **data-only** (no callback form).
- `state.float(initial)`, `state.bool(...)`, `state.int(...)`,
  `state.string(...)` for cross-bar **scalar** state (`s.value` get/set, no
  indexing). `state.series(initial)` is the one writable **series** slot —
  store an arbitrary value each bar (`s.value = expr`) and read its history
  back (`s.current` / `+s` / `s[0]` current, `s[1]` one bar ago, `s.length`
  filled count). It advances once per bar automatically; an unwritten bar is a
  `NaN` gap. Like `bar.close`, the handle is an object, so `Number.isFinite(s)`
  is `false` — use `s.current` / `+s` / `s.value` for the raw scalar. Reach for
  it only when you need the history of a value **you** compute that is not
  already a series (a self-referential or conditionally-updated value); index
  `bar.*` / `ta.*` directly otherwise. It is the lowering target for Pine's
  `var x := …; x[1]`.
- `state.color(initial)`, `state.boolSeries(initial)`,
  `state.stringSeries(initial)` are the **non-numeric** persistent slots.
  `state.color(init)` is a persistent **color scalar** (a CSS color string;
  `c.value` get/set, no indexing) — Pine's `var color c = …`.
  `state.boolSeries(init)` / `state.stringSeries(init)` are the boolean / string
  twins of `state.series`: a writable head (`s.value = expr`) PLUS indexable
  history (`s[1]`), but they are NOT number-coercible (never `+s`), so read the
  head with `s.value` / `s.current` / `s[0]`. First-bar / out-of-range history is
  a deterministic default — `false` for bool (Pine v6 bool history), `""` for
  string — so no warmup guard is needed. They lower Pine's `var bool x; x[1]` /
  `var string s; s[1]`. (`@since 1.5`.)
- `state.array<number>(capacity)` is a persistent **bounded collection** — a
  fixed-capacity FIFO ring you **push** many values into across bars:
  `a.push(v)` appends (oldest evicted at capacity), `a.get(n)` reads the `n`-th
  element from newest (`a.get(0)` is newest; out-of-range ⇒ `NaN`), `a.last()`
  === `a.get(0)`, `a.size` is the filled count (≤ `a.capacity`), `a.clear()`
  empties it. `capacity` **must be a compile-time numeric literal** (a `const`
  numeric binding resolves; max `100_000`); a non-literal is
  `state-array-capacity-not-literal`. Like the other handles it is an object, so
  it is **not** number-coercible — `+a` is `NaN`; read with `a.get(n)` /
  `a.last()`. **Distinguish from `state.series`:** `state.series` is "the value
  `N` **bars** ago" (one value's bar history); `state.array` is "a bounded
  **bag** of the last `K` things I **pushed**" (a rolling window, an event-value
  log, a multi-push-per-bar accumulator). Only the allocation `state.array(...)`
  call is a stateful registry callsite — `push`/`get`/`last` are handle methods,
  so they ARE legal inside a bounded `for` loop (iterate elements with a
  **literal** bound + an inner `if (i < a.size)` guard):

  ```ts
  const win = state.array<number>(20);
  win.push(bar.close.current);
  let sum = 0;
  for (let i = 0; i < 20; i++) {
      if (i < win.size) sum += win.get(i);
  }
  plot(win.size > 0 ? sum / win.size : Number.NaN);
  ```

## 8. Worked examples

See [`references/examples.md`](./references/examples.md) for complete,
compileable scripts:

- **EMA cross with alert** — the canonical indicator.
- **Bollinger bands** — multi-output plot bundle.
- **RSI divergence alert** — `hline` zones + `alert` on crossover.
- **Indicator composition** — producer + consumer in separate files
  with `.withInputs(...)` and `.output(...)`.
- **Heikin-Ashi candles** — `plotcandle` with a derived OHLC series.
- **Order signals** — `order.*` entries/exits guarded on
  `order.position()`.

## 9. Common mistakes

- **Importing `ta` at the top but not destructuring it inside `compute`
  (or vice versa).** Both forms must appear together. The top-level
  import feeds capability extraction; the destructured parameter is the
  real implementation.
- **Calling a primitive outside `compute`.** Top-level `ta.ema(...)`
  throws — those identifiers are compile-time holes. Stateful calls
  must live in `compute`.
- **Keeping state in a variable outside `compute`.** On a live chart `compute`
  runs again for every tick of the open bar. `state.*`, `ta.*` and drawings start
  each run from the state before the bar; a module-level `let` does not, so a
  counter in one counts ticks and a drawing handle kept in one may belong to a run
  that was taken back. Use `state.*`, and call `draw.*` at a stable callsite.
- **Guarding state with `barstate.isnew`.** It is false on the later ticks of the
  open bar, while `state.*` is back to before the bar on each of them, so the write
  is missing there. Count bars without a guard. Use `barstate.isconfirmed` for
  finished bars only (true on loaded history too), and `isnew` to reset
  `state.tick.*`.
- **Using `Date.now()` or `Math.random()`.** Both are `hostile-global`.
  Use `bar.time` for time; randomness is not supported.
- **Forgetting `.current` on a crossover series.**
  `if (ta.crossover(fast, slow).current)` — the series itself is truthy,
  so `if (ta.crossover(fast, slow))` is always true. Always read
  `.current`.
- **An untitled `plot()` in a producer indicator.** If anything reads
  the producer via `.output("title")`, every `plot` must carry a
  `title`. The diagnostic is `dep-output-not-titled`.
- **A second `input.interval`.** Only one per script — the
  user-pickable main timeframe. The compiler rejects the second with
  `multiple-input-interval`.
- **A non-literal `apiVersion`.** It must be the numeric literal `1`,
  not a variable. The compiler reads it statically.
- **Reading `order.position()` and expecting the same bar's orders.**
  The fold happens after `compute` returns, so a read inside the bar
  that placed an order still shows the *previous* state. Write the
  guard as "flat or short going into this bar", not "flat right now" —
  and hoist the read out of your `if`s, one read per step.
- **Carrying a backtest signal in an alert message.** `alert("Long
  entry")` and prefix-parsing on the consumer side is the obsolete
  convention `order.*` replaced; it misclassifies as soon as a message
  happens to contain the word `close`. Emit `order.buy` / `order.sell` /
  `order.close` instead, and keep `alert(...)` for notifications.

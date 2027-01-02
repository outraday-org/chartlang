---
title: "Execution semantics"
since: "1.0"
status: "stable"
---

# Execution Semantics

This document normatively specifies the `apiVersion: 1` runtime contract. A
conforming runtime MUST produce the same observable script behavior, queue
shape, diagnostics, and warm-start result for the same compiled script,
inputs, candle events, and adapter capabilities.

Compiler-facing source restrictions are specified in
[Grammar and static analyses](./grammar.md). The frozen compatibility policy is
specified in [apiVersion contract](./versioning.md).

## Execution Model

A compiled script exposes one `compute(ctx)` function. The runtime invokes
`compute` once for each main-stream bar event that reaches script execution.
Secondary-stream events update request buffers and do not invoke `compute` by
themselves.

The supported candle event kinds are:

| Event kind | Runtime behavior |
| --- | --- |
| `history` | A batch of finalised main-stream bars. On a fresh runner (bar index `0`), or when the batch is a forward continuation (its first bar is strictly newer than the last closed bar), the runtime processes each bar as a close event in source order, taking the batch as given. With `lastBarForming: true` the last bar is still open and runs as the first tick of that bar: nothing of it commits, and its emissions stay in the batch's drain. Without the flag every bar is closed. When the batch **overlaps** already-processed history on a non-fresh runner, the `history` event is a full **re-seed** — see [History re-seed](#history-re-seed) below. |
| `close` | A finalised main-stream bar. The runtime appends it to every main OHLCV series, or replaces the forming bar with it if ticks opened that bar, refreshes runtime views, runs `compute`, commits close-persistent state, then advances the bar index. With `forming: true` the bar is still open and the event is meant for a throwaway copy of the runner: the runtime processes it the same way, but reports `barstate.isrealtime` as `true` and MUST NOT save an automatic state snapshot of that runner from then on, `dispose` included. |
| `tick` | An update of the bar that is still open (the *forming bar*). The first tick of a bar appends it to every main OHLCV series; later ticks start again from the state before the bar and keep its `time` and `open`. The runtime refreshes runtime views and runs `compute`. Nothing commits and the bar index does not advance. |

### The forming bar

A stream has at most one forming bar: the newest one, opened by a tick and not
closed yet. Where a `tick` or `close` lands depends on its bar time alone:

| Event | Bar time | Series | State | Bar index |
| --- | --- | --- | --- | --- |
| `tick` | newer than the last closed bar, nothing forming | append | not committed | same |
| `tick` | the forming bar's | as if the earlier ticks had not been | not committed | same |
| `tick` | newer than the forming bar | close the forming bar first, then append | the forming bar's commits | + 1 |
| `close` | newer than the last closed bar, nothing forming | append | committed | + 1 |
| `close` | the forming bar's | as if the ticks had not been, `open` included | committed | + 1 |
| `close` | newer than the forming bar | close the forming bar first, then append | both commit | + 2 |
| `tick` or `close` | a closed bar's, or older than the forming bar | ignored | unchanged | same |

Closing the forming bar without its own `close` runs one more compute step with
the values of its last tick. Its emissions MUST appear in the same drain as
those of the event that caused it, before them.

An ignored event runs no compute step. The runtime MUST emit `stale-bar-event`
for it, at most once per stream and bar time.

**Every step of a bar starts from the state before that bar.** Before a later
tick, and before the close that confirms the bar, the runtime MUST put back
everything that moves with the clock: series, TA state, `state.*` slots (a slot
first used on a tick is set up again), dependency outputs, drawing slots and
their budget. So the last step alone decides what a bar looks like, and any order
of these events leaves the same closed bars as one `history` batch of them. Not
put back are `state.tick.*`, and variables a script declares outside `compute`:
the runtime cannot see those, and a script that counts in one counts every tick.

A later step takes back what an earlier step of the same bar showed and it does
not: a plot point as an emission with `value: null` and `colorValue: null`, a
drawing as `remove`, or as `update` with its state before the bar. Alerts, orders
and logs are events and cannot be taken back; the ones of the bar's last step are
those of a replay.

With several streams this holds per stream. What a main bar reads from another
stream depends on which of their events came first, so a host that wants reload
equality delivers a bar's `close` before the next bar of a faster or equal stream.

A `history` batch that arrives while a bar is forming confirms or closes that
bar in the same way. Its bars that lie between the last closed bar and the
forming bar cannot be inserted and are ignored with `stale-bar-event`; if
nothing is closed yet, such a batch is a re-seed.

Events MUST be processed in delivery order. Script execution is
single-threaded and non-reentrant: one `compute` call MUST finish before the
next `compute` call begins. Runtime namespaces such as `plot`, `draw`,
`alert`, `state`, and `request` are valid only during the active `compute`
call.

At the start of every close or tick compute step, the runtime MUST reset the
per-step emission queues, request alignment caches, drawing sub-id counters,
and log budget. A runtime error raised through the script runtime namespace
MUST clear renderable emissions from the active step and emit one
`runtime-error-thrown` diagnostic.

### Bar state

`barstate.*` depends on the step alone:

| Step | `isnew` | `ishistory` | `isrealtime` | `isconfirmed` | `islast` |
| --- | --- | --- | --- | --- | --- |
| Loaded history bar | true | true | false | true | false |
| First tick of a bar, or a last history bar sent as open | true | false | true | false | true |
| Later tick of the same bar | false | false | true | false | true |
| Close after ticks | true | false | false | true | true |
| Close without ticks | true | false | false | true | true |
| Open bar finished by a newer bar | true | false | false | true | true |
| Pre-close run of an alert | true | false | true | true | true |

`isfirst` is true on every step of bar index `0`, also after a restore.

`isnew` is true on the step that closes a bar after ticks, because that step starts
from the state before the bar: what a script does once per new bar has to happen
again there, or the bar would differ from a replayed one.

### History re-seed

A `history` event delivered to a runner whose bar index is already `> 0` AND
whose first bar **overlaps** already-processed history — its `time` is not
strictly after the last closed bar's `time` — is a full **re-seed**, not an
append. A conforming runtime MUST, before processing the event's bars:

- Rebuild the runner's state — main and secondary stream buffers, TA and
  `state.*` slot stores, dependency and sibling runners, and external-series
  slots — to their initial empty shape, the forming bar included, so the batch's bars replay from bar
  index `0`.
- **Preserve** the latest live external-series feed map and plot-override map
  (the values most recently supplied by the host, not the load-time seed), so
  a feed or override that changed after the first seed is re-read from bar `0`.
  The persistent store handle is preserved by reference; the runtime MUST NOT
  auto-run warm start on a re-seed.
- **Reset secondary streams to empty.** The runtime cannot know the host's
  secondary history sources, so a re-seeded `request.security` /
  `request.lowerTf` reads warmup values (`NaN` / empty buckets) until the host
  re-pushes the secondary history for the corresponding `streamKey`.
- **Drop any undrained emissions** queued before the re-seed. Their bar
  indices belong to the abandoned pre-reseed range and MUST NOT appear in the
  post-reseed drain.

A fresh runner (bar index `0`) processes `history` as the plain close-walk
above, byte-identically to a runtime without re-seed support. A **forward
continuation** — a batch whose first bar is strictly newer than the last
closed bar — also takes the plain close-walk append path: this is the shape a
host emits when it chunks one conceptual history load into several `history`
events (for example, to interleave secondary-stream closes between main-stream
chunks), and it MUST NOT trigger a re-seed. The re-seed MUST fire identically
regardless of whether the event arrives through the `onHistory` entry point or
a `history` `push`.

## Series and Indexing

`Series<T>` is the script-visible view over bounded runtime history:

- `series.current` and `series[0]` are the current bar value.
- `series[n]`, where `n` is a positive integer, is the value `n` bars ago.
- `series.length` is the number of filled slots currently available, capped by
  the runtime buffer capacity.
- Negative indices are out of range.

Numeric market and TA series MUST use IEEE-754 double values and MUST return
`NaN` for out-of-range reads. Object-valued series MAY use `undefined` as the
out-of-range sentinel when the script-visible surface is not numeric. The
`request.lowerTf` series is object-valued and uses an empty frozen array for
unsupported or unfilled bucket reads.

The compiler records the largest **provably-bounded** series index in the
manifest's `maxLookback`. The runtime MUST size main numeric ring buffers to at
least `maxLookback + 1`, unless a larger manifest `seriesCapacities` entry is
present. A script that never looks back still has capacity for the current bar.
The default export, the named exports and the dependencies of a file share these
buffers, so the runtime MUST size them for the largest requirement among their
manifests.

A series index the compiler **cannot prove bounded at compile time** is a
diagnostic under the grammar spec. For `apiVersion: 1`, the shipped compiler
emits `dynamic-series-index` as a warning and records a `dynamicFallback`
capacity of 5000 only for such an index. An index the compiler **can** prove
bounded — a numeric literal, a bounded-loop induction variable, a `const`
numeric literal, or an affine combination of those — folds into `maxLookback`
precisely, with no warning and no `dynamicFallback`. A conforming runtime MUST
treat manifest capacities as hard bounds: it MUST NOT grow a series unboundedly
at runtime to satisfy a dynamic index.

## Warmup and NaN

Every `ta.*` primitive declares its own warmup window. The primitive reference
pages surface that window from the primitive JSDoc `@warmup` tag. During
warmup, numeric outputs MUST be `NaN` unless the primitive's own page defines a
more specific seed behavior.

All numeric calculation uses JavaScript `number` semantics, i.e. IEEE-754
binary64. There is no decimal or fixed-point arithmetic layer in
`apiVersion: 1`.

The default numeric rules are:

- Arithmetic with `NaN` follows IEEE-754 propagation.
- Equality and ordering comparisons involving `NaN` evaluate according to
  JavaScript number semantics.
- Boolean TA helpers that define special NaN behavior, such as crossover-style
  comparisons, MUST follow their primitive pages.
- Plot emissions carry numeric gaps as `value: null` when the script value is
  not finite. Adapters MUST render those as gaps, not as zeroes and not by
  dropping neighboring points.
- Cumulative primitives MAY accumulate normal binary64 rounding error. Any
  tighter error envelope belongs on the primitive's reference page.

## Determinism

For the same compiled script, same candle event stream, same input overrides,
same symbol metadata, same initial state, and same adapter capabilities, a
conforming runtime MUST produce byte-identical drained emissions.

The determinism preconditions are:

- The script grammar excludes wall-clock reads, randomness, network I/O,
  timers, dynamic imports, and host globals.
- The runtime processes events in delivery order and runs only one `compute`
  call at a time.
- Adapter capabilities are immutable for the lifetime of one script runner.
- Input overrides are resolved once at mount and then frozen for every compute
  step.
- Host-side input changes take effect by remounting or reloading the compiled
  script with a new override record. Runtimes do not mutate an active
  runner's input bag mid-stream.
- Secondary streams are delivered in deterministic order by their
  `streamKey`.
- A persistent snapshot, when used, has already been validated before restore.

The conformance suite's determinism check runs equivalent streams more than
once and diffs the resulting emissions. Warm-start determinism is checked by
running a cold stream and comparing its suffix with a stream restored from a
saved snapshot.

## Callsite-Id Stability and State Slots

Every stateful primitive call site owns one stable callsite id assigned by the
compiler. The id is derived from source position and is stable across
recompiles of identical source with the same source path. Stateful primitive
calls include TA calls that allocate history, `state.*`, `state.tick.*`,
`request.security`, `request.lowerTf`, plotting, drawing, alerting, and other
entries in the frozen stateful-primitive registry.

The runtime treats callsite ids as opaque strings. Each slot-allocating
primitive uses its callsite id as the key for its own state. Slots survive from
bar to bar inside one runner.

`state.*` and `state.tick.*` expose mutable script slots:

| Slot family | Close behavior | Tick behavior |
| --- | --- | --- |
| `state.*` | Writes are tentative during `compute` and commit after the close compute. | Tick writes do not commit: every step that follows a tick, the close included, starts from the value the bar started with. An unwritten series slot starts a bar as `NaN` (`false`, `""`), on a later tick too. |
| `state.tick.*` | Writes update the committed value immediately. | Tick writes update the committed value immediately and survive subsequent ticks of the same bar. |

If a close compute halts through a runtime error, renderable emissions for that
step are cleared. State written before the error is kept and the next bar
starts from it.

## State Persistence

The runtime has two state layers:

- The per-run `StateStore` stores live state-slot payloads for the active
  runner.
- The cross-mount persistent store saves and restores whole runner snapshots.

A persistent store key MUST contain these identity fields:

| Field | Meaning |
| --- | --- |
| `scriptHash` | Hash of the compiled script source or equivalent compiled identity. |
| `compilerVersion` | Compiler version that produced the compiled script. |
| `apiVersion` | Script language version; for this spec it is `1`. |
| `capabilitiesHash` | Hash of normalised adapter capabilities. |
| `symbol` | Main-stream symbol. |
| `mainInterval` | Main stream interval. |
| `requestedIntervals` | Ordered list of secondary intervals requested by the manifest. |

A snapshot contains:

- `snapshotVersion`, currently `2`.
- `lastBarTime`, the time of the last closed main-stream bar.
- `barIndex`, the absolute index of the last bar folded into the snapshot
  (`-1` when none), so a host resumes at bar `barIndex + 1`.
- `streams`, including main and registered secondary stream ring-buffer state.
  Only closed bars: a snapshot taken while a bar forms is the one taken before
  it. After a restore the host sends each stream's open bar again.
- `slots`, including script state slots and TA state slots.
- `savedAt`, the host-provided save timestamp.
- `taSlotScope: "runner"`, only for a file with several exports or with
  producers: the TA slots of each export and producer are stored apart. Such a
  snapshot without this field that holds TA slots comes from an earlier runtime
  and MUST be refused, because two scripts may have shared one slot in it.

The runtime also refuses a snapshot whose ring buffers have another size than
its own. After a refusal the host replays from history.

On warm start, the runtime MUST load a snapshot, validate its JSON-clean shape,
reject unsupported snapshot versions, and ignore malformed snapshots. A
snapshot whose `lastBarTime` is at or after the requested warm-start cursor is
future-dated; the runtime MUST diagnose `state-snapshot-future-dated`, clear
the store if possible, and continue cold.

When a valid past snapshot is restored, the runtime restores stream buffers and
slot payloads, then processes subsequently delivered events normally. The host
is responsible for replaying any gap between `lastBarTime` and the live cursor
if byte-identical continuity requires it.

The guarantee is: a warm-started run followed by the same replayed gap and
live suffix MUST produce byte-identical emissions to a cold run over the full
stream, excluding informational persistence diagnostics that are explicitly
about restore/save operations.

Snapshots are saved on runner disposal and on the configured close-event save
cadence. Snapshot validation or save failures MUST be converted into
diagnostics, not thrown through script code.

## Dependency Execution Order

A compiled `.chart.ts` MAY declare multiple `defineIndicator(...)`
results in one file. The export form selects whether the host renders
each result:

| Export form | Runtime role | Slot-id prefix |
| --- | --- | --- |
| `export default defineIndicator(...)` | Primary script — drawn. | (none) |
| `export const foo = defineIndicator(...)` | Sibling — drawn. | `export:foo/` |
| `const foo = defineIndicator(...)` | Private dep — data feed only. | `dep:foo/` |

For each main-stream `close` or `tick` event, a conforming runtime MUST
execute scripts in this deterministic order:

1. Every private dep, in topological order (deps with no nested deps
   first).
2. Every drawn sibling, in source declaration order.
3. The primary (default-export) script.

Renderable emissions are routed by source role:

- Private-dep `plot` / `draw.*` / `alert` / `runtime.log` emissions are
  captured into the `DepOutputStore` (so consumers can read them via
  `__chartlang_depOutput`) and then dropped before they reach the
  adapter.
- Sibling `plot` / `draw.*` emissions are forwarded to the adapter with
  the `export:<exportName>/` prefix applied to their slot ids. Sibling
  alerts and logs forward unchanged.
- The primary script's emissions forward to the adapter under their
  existing slot-id format (`<sourcePath>:<line>:<col>#<callIndex>`,
  unchanged from the single-script runtime).
- Diagnostics from **every** source forward to the adapter. Diagnostics
  raised inside a dep or sibling carry a slot id prefixed by the
  source's role (`dep:<localId>/` or `export:<exportName>/`).

State slots inherit the same prefix scheme — see
[Callsite-Id Stability and State Slots](#callsite-id-stability-and-state-slots).
Each dep / sibling has its own slot store section in the persistent
snapshot; warm-restart replays restore every section deterministically.

If a private dep's `compute` throws (or calls `runtime.error(...)`),
the runtime MUST:

1. Emit a `dep-error` diagnostic carrying the inner message + the
   dep's namespaced slot id.
2. Drop the primary script's renderable emissions for that bar.
3. Preserve sibling emissions for that bar — siblings are independent.
4. Resume normal execution on the following bar.

A sibling's `runtime.error(...)` halts only that sibling's bar; the
primary keeps running.

## Multi-Stream Alignment

Secondary streams are keyed by interval value. The manifest's
`requestedIntervals` declares which stream keys a runner knows. Main-stream
events invoke `compute`; secondary `history`, `close`, and `tick` events only
mutate secondary buffers.

Secondary streams follow the [forming bar](#the-forming-bar) table on their own
clock, without a compute step.

If a secondary event names an unknown `streamKey`, the runtime MUST emit
`unknown-secondary-stream` and ignore that event.

### Higher-Timeframe `request.security`

`request.security({ interval })` returns a bar-shaped object whose numeric
fields are series aligned onto the main stream. For each main bar time `T`, the
value is the most recent higher-timeframe bar value whose time is less than or
equal to `T`. Main bars before the first secondary bar receive `NaN`.

This alignment deliberately exposes the in-progress higher-timeframe bar. A
secondary tick opens or replaces the secondary head, and the next main compute sees the
latest head value when that secondary bar is the most recent bar at or before
the main time.

#### Data form vs expression form

The two `request.security` overloads differ in **which clock the expression
runs on**:

- **Data form** — `request.security({ interval })` returns the `SecurityBar`
  aligned onto the main timeline (the rule above). A `ta.*` applied to one of
  its fields runs on the **main** clock, counting its window in main bars.
- **Expression form** — `request.security({ interval }, (bar) => …)` evaluates
  the callback on the **higher-timeframe** clock. The runtime mounts one
  expression runner per `manifest.securityExpressions` entry, drives the
  callback once per HTF event, by the forming-bar table, against a
  dedicated higher-timeframe fold state so the callback's `ta.*` accumulate on
  the HTF clock, and samples one value per HTF bar into a per-slot output
  buffer. The returned `Series<number>` is that buffer aligned **no-lookahead**
  onto the main timeline — identical alignment to the data form, applied to the
  expression's output rather than to raw OHLCV.

Both forms take a `symbol`, omitted for the chart's own, and share the
alignment rule and the fallback table below; the expression form returns an
all-`NaN` series under the same conditions. A different symbol with the interval
`""` is that instrument on the chart's own timeframe.

#### Feeds the host resolves

The manifest lists the feeds a script reads with its inputs' **defaults**. A host
MAY pass the resolved list instead (`securityRoster` of `createScriptRunner`:
feeds, and spellings of the chart's own symbol). Then:

- Streams exist for the listed feeds only. Both forms look them up with the
  inputs' current values; an expression mounts on its first call.
- A symbol that is omitted, blank, the chart's ticker or one of the listed
  spellings is the chart's own. Symbols are compared as written.
- The chart's own symbol on its own timeframe is the main stream in both forms:
  the expression runs once per main bar. Without the list, the expression form
  of that call is not evaluated.
- A request outside the list, whatever its interval, diagnoses
  `unknown-secondary-stream` (or `multi-symbol-not-supported`) with severity
  `error`. So does a read further back than the host keeps bars of another
  symbol, as `lookback-exceeded`; a feed that merely starts later reads `NaN`.
- An error thrown by an expression is thrown by the main steps that read that
  bar, not by the secondary event. If no main bar reads it, the first main bar
  after it throws.

Fallback behavior is:

| Condition | Result |
| --- | --- |
| `Capabilities.multiTimeframe` is `false` | Return an all-`NaN` security bar and diagnose `multi-timeframe-not-supported`. |
| `Capabilities.multiSymbol` is `false` and the symbol is not the chart's own | Return an all-`NaN` security bar and diagnose `multi-symbol-not-supported`. |
| Requested interval is absent from `Capabilities.intervals` | Return an all-`NaN` security bar and diagnose `unsupported-interval`. |
| Manifest did not register the secondary stream | Return an all-`NaN` security bar and diagnose `unknown-secondary-stream`. |

Each request diagnostic is deduplicated per diagnostic code, callsite id,
interval, and request kind.

### Lower-Timeframe `request.lowerTf`

`request.lowerTf({ interval })` returns a `Series<ReadonlyArray<Bar>>`. Each
main bar bucket contains every lower-timeframe bar whose time falls in:

```txt
[mainBar.time, nextMainBar.time)
```

The final main bar has no successor, so its bucket contains every available
lower-timeframe bar with `time >= mainBar.time`. This exposes the current
in-progress lower-timeframe bar in the current main bucket when a secondary
tick has updated the lower-timeframe stream head.

Fallback behavior is:

| Condition | Result |
| --- | --- |
| `Capabilities.multiTimeframe` is `false` | Return an empty bucket and diagnose `multi-timeframe-not-supported`. |
| Requested interval is absent from `Capabilities.intervals` | Return an empty bucket and diagnose `unsupported-interval`. |
| Manifest did not register the secondary stream | Return an empty bucket and diagnose `unknown-secondary-stream`. |

The compiler owns the static rule that a lower-timeframe interval must be
strictly lower than the main interval. The runtime owns the bounded bucket
series behavior and capability fallback.

## Emission Ordering

Within one compute step, primitive calls execute in script order, but drained
emissions are grouped by queue. The `RunnerEmissions` payload MUST expose
queues in this order:

1. `plots`
2. `drawings`
3. `alerts`
4. `alertConditions`
5. `orders`
6. `logs`
7. `diagnostics`
8. `fromBar`
9. `toBar`

Adapters MUST process a drain payload as one atomic batch for the covered bar
range. The runtime clears queues at the start of every close/tick compute step
and after each drain. A second drain before another compute step returns empty
queues with the previous `fromBar` and `toBar`.

Plots and alerts dedupe within their own queues by `(slotId, bar)`;
last-write-wins. Drawings dedupe within the drawing queue by
`(handleId, bar)`; last-write-wins. Alert-condition emissions, orders, and logs
preserve append order and are not queue-deduped.

### Render ordering (normative)

The queue order above fixes how emissions *drain*; this subsection fixes how
adapters *paint* them. A conformant adapter MUST paint marks in the following
group bands, from bottom to top:

1. **background fills** — paint first, underneath everything.
2. **plots** — `plot()` / `hline()` series.
3. **drawings** — `draw.*()` marks.
4. **alert badges** — paint last, on top of everything.

Within a single band, marks MUST render in **declaration order** — the order
their `plot()` / `draw.*()` primitive was first called in `compute` on that bar
— so that a later-declared mark in the same band appears on top of an earlier
one. This is the same order in which emissions drain into their queues (see the
queue list above): the surviving mark after `(slotId, bar)` / `(handleId, bar)`
last-write-wins dedup keeps its first-declaration position in the queue.

Consequences an adapter MUST honor:

- Drawings paint above plots **by default**, because the `drawings` band sits
  above the `plots` band.
- To put series A on top of series B, an author calls `plot(B)` before
  `plot(A)` — last call in the band wins the top.

The default placement of a mark within its band MAY be overridden by an
explicit numeric `z` (see *Render order key* below).

### Render order key

A presentation-only numeric `z` lets a single mark cross band boundaries. It
is an optional `apiVersion: 1` field on `PlotOpts` and every `draw.*` option
bag. Its contract:

- The default is `0`. Omitting `z` (or setting `z === 0`) leaves rendering
  **identical** to the band + declaration-order rule above — every no-`z`
  emission is byte-identical to a pre-feature run.
- An adapter computes one global render order as a **stable sort** by
  `(z, groupBand, declarationOrder)`: `z` is the primary key, the group band
  is the tiebreak that keeps the sane default (plots under drawings) when `z`
  ties, and declaration order keeps last-declared-on-top within a band.
- Lower `z` paints lower (further back); higher `z` paints higher (further
  front). A drawing at `z = -1` renders below `z = 0` plots; a plot at
  `z = 10` renders above `z = 0` drawings.
- `z` is any finite number; fractional values (e.g. `1.5`) slot a mark
  between two layers without renumbering. NaN/±Infinity are rejected by the
  wire validator.

At the default `z = 0` the band + declaration rule above is the whole
contract, so it stands alone and is back-compatible. The field's full wire
documentation is on [`PlotEmission`](./emissions.md#plotemission) and
[`DrawingEmission`](./emissions.md#drawingemission).

## Drawing Handle Lifecycle

Every `draw.*` call returns a drawing handle. The runtime constructs the
handle id from:

```txt
<callsite-id>#<sub-id>
```

The sub-id is allocated per callsite within the current bar. The first drawing
created at a callsite in a bar uses sub-id `0`, the next uses `1`, and so on.
Sub-id counters reset at the start of every close and tick compute step, so the
same loop iteration or call order across bars produces the same handle id.

Lifecycle rules:

| Operation | Semantics |
| --- | --- |
| First `draw.*` call for a handle id | Allocates a drawing slot and emits `op: "create"` with the full initial drawing state. |
| Later `draw.*` call for the same handle id | Merges the new initial state into the stored state, clears the removed flag, and emits `op: "update"` with the full merged state. |
| `handle.update(patch)` during compute | Merges the patch into the stored state and emits `op: "update"` with the full merged state, not a patch. |
| `handle.remove()` during compute | Emits `op: "remove"` with the last-known full state and marks the slot removed. |
| `update` or `remove` outside compute | No-op. |
| `update` or `remove` after removal | No-op until a later `draw.*` call at the same handle id resurrects the slot. |

Capability and budget gates apply before an emission reaches the drawing
queue:

- If the adapter does not declare the drawing kind, the emission is dropped
  with `unsupported-drawing-kind`.
- If the emission fails wire validation, it is dropped with the validation
  diagnostic.
- On `op: "create"`, the runtime checks the bucket budget. The effective
  budget is the minimum of the script's `maxDrawings` bucket and the adapter's
  `maxDrawingsPerScript` bucket. If the bucket is exhausted, the create is
  dropped with `drawing-budget-exceeded`.
- Successful creates increment the bucket counter. Removes decrement it,
  clamped at zero. Updates are free.

The conformance budget-overflow scenario requires that only the
budget-respecting subset survives and that overflow creates diagnose
`drawing-budget-exceeded`.

## Alert Deduplication

`alert(message, opts)` emits at most one alert per `(slotId, bar)` in a single
drained queue. If a script calls `alert` more than once from the same callsite
for the same bar before drain, the later alert replaces the earlier one.

The emitted `dedupeKey` is stable and includes the callsite id, bar index, and
a stable hash of the message plus JSON metadata. Adapters MAY use this key for
downstream idempotency across asynchronous delivery channels.

Ticks share the current in-progress bar index. Therefore repeated alerts from
the same callsite across ticks of the same bar use the same bar component in
their dedupe key. Because each tick is a separate compute step and can be
drained separately, a host that drains every tick can observe repeated alert
emissions for the same bar. A host or adapter that needs once-per-bar external
dispatch MUST use `dedupeKey` for idempotency.

If the adapter declares no alert channels, `alert` drops with
`unsupported-alert-channel`.

`defineAlertCondition` scripts use `signal(conditionId, fired)`. Signal
emissions are gated by `Capabilities.alertConditions`. If the capability is
false, the runtime drops signals and diagnoses
`alert-conditions-not-supported` once per condition id. If a condition id is
not declared in the manifest, the runtime diagnoses `unknown-alert-condition`.
Both `fired: true` and `fired: false` transitions are emitted when supported;
they are not queue-deduped.

## Order Semantics

`order.buy(...)`, `order.sell(...)`, and `order.close(...)` queue one
`OrderEmission` each. `order.position()` is a pure read and queues nothing.

**The orders queue is append-only.** Orders are explicitly NOT deduped by
`(slotId, bar)` the way plots and alerts are: replacement dedup exists for
idempotent visuals, where the last state of a bar is the truth, but an order is
an *event*, and the runtime's position tracker folds every accepted one. A
dropped duplicate would leave the emitted stream and the reported position
disagreeing. Host idempotency is served by `dedupeKey` instead, exactly as for
alerts. A loop that issues two orders from one callsite in one bar therefore
emits both.

**Orders queue on any step; the position folds only at the end of a *confirmed*
step** (`history` or `close`).

- On a `tick` step an order emits — the host receives it, as it receives a
  tick's alerts — but the position does not move and no markers are emitted.
  Ticks are replaced rather than accumulated, so a folding tick would
  double-apply the moment the head bar is re-ticked.
- The close that confirms a forming bar folds once, whatever its ticks emitted.
- On a halted step (`runtime.error()`) or after a dependency error, the bar's
  pending orders are discarded along with the visual queues. A halted bar's
  intents are not trustworthy, and folding one that never reached the wire
  would diverge the position from the stream.
- `order.position()` therefore reads the state as of the **previous** confirmed
  fold. This reproduces Pine's `strategy.position_size` lag and needs no
  special case: reads happen during `compute`, folds happen after it returns.

The nominal fill price is the folding step's `bar.close` and an absent `qty` is
one unit. The position is *nominal* — no capital, no slippage, no commission,
no P&L — so a consumer that fills at the next bar's open will legitimately
report a different average price. Fold arithmetic and the consumer contract are
in [Orders](../language/orders.md).

Each runner folds its own position. A private dep's orders are dropped (only
diagnostics escape a private dep); a sibling's orders are forwarded with the
`export:<name>/` slot-id prefix, with `dedupeKey` left unrewritten.

**Render bands are unchanged.** The auto-rendered entry/exit markers are
ordinary `arrow` / `label` plot emissions on synthetic `${slotId}#marker` /
`${slotId}#label` slots, so they inherit the plot render ordering above with no
new band and no new kind — and they inherit plot dedup too, which is why a
repeated same-bar fold collapses to one picture while the `orders` channel
keeps every event.

## Capability Fallback

Adapters declare their capability set up front. A conforming runtime MUST NOT
throw from script code merely because an adapter lacks an optional rendering
capability. It MUST either drop the unsupported emission with the matching
runtime diagnostic or use the documented no-op fallback for that surface.

Required fallback behavior:

| Surface | Missing capability behavior |
| --- | --- |
| Plot kind | Drop the plot and diagnose `unsupported-plot-kind`. |
| Requested pane | Fold to `overlay` and diagnose `unsupported-pane`. |
| Drawing kind | Drop the drawing and diagnose `unsupported-drawing-kind`. |
| Drawing budget | Drop overflow creates and diagnose `drawing-budget-exceeded`. |
| Alert channels | Drop the alert and diagnose `unsupported-alert-channel`. |
| Alert conditions | Drop signals and diagnose `alert-conditions-not-supported`. |
| Input kind | Resolve the input to its manifest default, ignore any host override for that key, and diagnose `unsupported-input-kind`. `external-series` is exempt. |
| Multi-timeframe requests | Return all-`NaN` security bars or empty lower-timeframe buckets and diagnose `multi-timeframe-not-supported`, `unsupported-interval`, or `unknown-secondary-stream`. |
| Runtime logs | If `Capabilities.logs` is false, drop the log without rendering. |

This is capability honesty from the runtime perspective: unsupported work is
never secretly rendered as if supported, never promoted to a hard script
exception, and never allowed to grow runtime state without bounds.

## Conformance Checklist

- `compute(ctx)` runs once per main-stream close/tick execution step, in event
  delivery order, with no re-entrancy.
- Numeric series implement `current`, numeric lookback indexing, bounded
  length, and `NaN` out-of-range behavior.
- Manifest `maxLookback` and `seriesCapacities` bound every ring buffer; no
  runtime path grows history unboundedly.
- Every TA primitive follows its documented warmup window and numeric
  `NaN` behavior.
- Repeated runs over the same script, events, inputs, metadata, capabilities,
  and initial state produce byte-identical drained emissions.
- Stateful callsite ids map to stable runtime slots across bars.
- `state.*` and `state.tick.*` implement the close/tick commit rules above.
- Persistent snapshots validate shape, restore streams and slots, reject
  future-dated snapshots, and produce byte-identical warm-start suffixes when
  the host replays the gap.
- `request.security` aligns the most recent secondary bar at or before each
  main time and exposes in-progress secondary heads.
- `request.lowerTf` buckets lower-timeframe bars by main-bar containment and
  exposes the current in-progress lower-timeframe bucket.
- Drained emissions expose plots, drawings, alerts, alert conditions, logs,
  diagnostics, and bar range fields in the specified grouping.
- Drawing handles create, update, remove, resurrect, allocate sub-ids, and
  enforce budgets exactly as specified.
- Alerts use stable dedupe keys; alert-condition signals are capability gated
  and preserve true/false transitions.
- Unsupported capabilities fall back through documented drops, no-ops, and
  diagnostics rather than throwing through script code.

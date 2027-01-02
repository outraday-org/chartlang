# @invinite-org/chartlang-host-quickjs

## 1.12.4

### Patch Changes

- cd2b34a: The alert runner can feed a script bars of other symbols. Nothing changes without the new options: values, snapshots and snapshot keys stay as they are.

  - alert-runner: `securityFeeds` lists what the script's `request.security` calls read with the alert's inputs, and `ownSymbols` the spellings that mean the alert's own symbol. So an `input.symbol` or `input.interval` counts with the value that was set, not with the script's default. Bars go in under `feedKey(symbol, interval)`, which the package now exports.
  - alert-runner: `onPreClose` takes the forming bars of other feeds in `secondary`, so an evaluation before the close sees both symbols at the same moment. `warmUp` and `onPreClose` refuse a listed feed that is left out; `[]` and `null` say that there is nothing.
  - alert-runner: another symbol's history is fed in time order with the main bars, so no single call computes years of it. A runner that reads another symbol is `"lossy"`: it stores no snapshot and warms up at each start.
  - With `securityFeeds`, the expression form `request.security({ symbol, interval: "" }, (bar) => ...)` on the chart's own symbol is computed. Without it, the callback is still ignored.
  - With `securityFeeds`, a value that cannot be given is an error and never a silent `NaN`: a call outside the list, a read further back than the 5,000 bars kept of another symbol, and an error in an expression, which the bar that reads it throws.
  - runtime and both hosts: the same through `securityRoster`.

- Updated dependencies [cd2b34a]
  - @invinite-org/chartlang-runtime@1.23.0
  - @invinite-org/chartlang-host-worker@1.9.1

## 1.12.3

### Patch Changes

- ef6986a: `barstate` is right on loaded history and on the open bar, and a host can say that its last history bar is still open.

  - **Behaviour change:** `barstate.isconfirmed` is true on loaded history. Before, it was true on live closes only, so a script guarded by it did nothing during a replay. Such scripts now also count, draw and alert on old bars, and scripts that keep state on confirmed bars warm up correctly in the alert runner.
  - **Behaviour change:** `barstate.isnew` is true on the first tick of a bar. It stays false on later ticks and true on closes, also on a close after ticks.
  - A `history` event takes `lastBarForming: true`: its last bar runs as the first tick of that bar. Nothing of it is committed, and ticks or the close of the same bar continue it. Without the flag every bar is closed, as before. Secondary streams and both hosts support it.
  - A pre-close run of the alert runner still reports `isrealtime` and `isconfirmed` both true.
  - adapter-kit: `applyBarEvent(bars, event)` keeps an adapter's candle list in step with the runtime. `isTakenBack`, `putBarPoint` and `putLatest` do the same for its plots. The example adapters, and the copies `chartlang add-adapter` writes, use them. Before, a tick always overwrote their last candle, also when it belonged to a new bar, and each tick added one more point of the same bar.
  - pine-converter: a Pine `var` that is read with `[n]` keeps its value on later ticks of the open bar.

- e97c81e: `ta.fixedRangeVolumeProfile` keeps its finished profile across a state snapshot. Until now a restored runner built it again from the bars it still held, and showed an empty or partial profile once the range was older than those. Snapshots written before still restore, and older runtimes accept the new ones; in both cases the profile is rebuilt as before.

  The alert runner now stores and restores scripts that use it, instead of warming them up at every start.

- bcbe51a: Live equals reload: a chart fed with ticks now ends up with the same closed bars as one that loads them, for every primitive, drawing, alert, order, dependency and `request.security`.

  The first `tick` of a bar opens it, later ticks revise it, and the `close` with the same time confirms it. Each of these steps starts from the state before the bar. Before, a tick overwrote the last CLOSED bar, and the close after it added that bar a second time.

  - A tick or close of a newer bar first closes the open one with its last values; its emissions come in the same drain. A feed without closes works.
  - **Behaviour change:** a tick or close for a bar that is already closed is ignored and reported once as `stale-bar-event` (new diagnostic code). A host that puts the open bar into `history` and then ticks it has to send that bar as a `tick` instead.
  - **Behaviour change:** what an earlier tick of a bar drew and a later one does not is taken back: a plot as a point with `value: null` and `colorValue: null`, a drawing as `remove` or as an `update` to what it was before the bar. An adapter of your own has to forget that point (`isTakenBack` in adapter-kit).
  - Variables a script declares outside `compute` are not reset between ticks. Keep state in `state.*`.
  - A snapshot taken while a bar is open holds the closed bars only. The snapshot format is unchanged.
  - For code that drives the runtime's internals: `RuntimeContext` has `commits` and `openBar`, and `isTick` is always `false`; `DrawingSlot` is read-only; `runDepStep` / `runSiblingStep` take a step `{ commit, revises }` instead of the bar and `isTick`; `DepOutputStore` has `buffers`.

  Closed bars and full replays compute the same values as before.

- 435aa44: A runner that took a `close` with `forming: true` no longer writes to its persistent state store, on `dispose` either. Before, disposing such a copy saved the state of the unfinished bar. The alert runner was not affected: its copies have no store.
- 1beb8f5: For script authors: three things behave differently. You do not have to change or recompile a script for them.

  1. **`barstate.isconfirmed` is true on loaded bars.** Until now it was true only on bars that closed while the script was running, so a script that counts, draws or alerts on confirmed bars did nothing on history. It now does so on every loaded bar. Counters and "already in a trade" flags are therefore filled when the live bars begin. Alerts for loaded bars are not sent: the alert runner delivers only the bar it is evaluating. (If you built a host of your own: do not deliver alerts that you drain after a `history` event.)
  2. **`barstate.isnew` is true on the first tick of a bar.** It was false on every tick. It is false on the later ticks, and true again on the close.
  3. **A tick changes the open bar, never the last closed one.** `bar.close[1]` is the bar before the open one, and averages and counters include the open bar once. Until now the first tick overwrote the last closed bar, and the close added that bar a second time. Each tick starts from the state before the bar: what an earlier tick counted, plotted or drew is taken back. Use `state.tick.*` to keep something from tick to tick.

- de09153: A runtime error can now name the line in the author's script. Compile with `sourcemap: "external"`, pass the map to `createWorkerHost(...).load()` and set the new `onScriptError`: it gets `{ message, source, line, column }`. Without it, `onWorkerError` gets every error as before. A consumer with its own worker uses the new exports `readScriptErrorPositions` and `createScriptPositionMapper`.

  An error in an imported script or in a second export does not stop the script. Its `dep-error` diagnostic now names the line as `sourcePosition`, on the first bar it happens, and it waits for the next drain. For a worker of your own: `createScriptRunner` takes `locateScriptError`, and the diagnostic carries `positions`.

  The compiler's sourcemap was wrong: it led to the compiler's printed text, not to the author's, and listed core's files under paths of the build machine. It now leads to the lines the author wrote, in imported `.chart` files too, and holds those files alone. `moduleSource` is unchanged, with and without a map.

  The message of a worker error no longer contains the `data:` address of the module.

- Updated dependencies [ef6986a]
- Updated dependencies [e97c81e]
- Updated dependencies [bcbe51a]
- Updated dependencies [435aa44]
- Updated dependencies [1beb8f5]
- Updated dependencies [de09153]
- Updated dependencies [1e5d58a]
  - @invinite-org/chartlang-runtime@1.22.0
  - @invinite-org/chartlang-adapter-kit@1.16.0
  - @invinite-org/chartlang-core@1.21.2
  - @invinite-org/chartlang-host-worker@1.9.0

## 1.12.2

### Patch Changes

- 780e52a: A script now sees `barstate.isrealtime` as `true` in the alert runner's `onPreClose`. **Scripts that check `isrealtime` can now fire before the close, where they were silent until now.** `barstate.isconfirmed` stays `true` there, so scripts guarded by it fire as before. Bar closes, history and ticks are unchanged.

  A `close` candle event takes the new optional `forming: true` for this: the bar is evaluated and committed like a close, but reported as still forming, and no automatic state snapshot is saved for it. Use it only on a throwaway copy of a runner, before the bar's real close.

- Updated dependencies [780e52a]
  - @invinite-org/chartlang-adapter-kit@1.15.0
  - @invinite-org/chartlang-runtime@1.21.0
  - @invinite-org/chartlang-core@1.21.1
  - @invinite-org/chartlang-host-worker@1.8.6

## 1.12.1

### Patch Changes

- 36df9ce: `manifest.warmup` no longer claims `complete: true` with too few bars. These shapes are now counted in full or marked `complete: false`:

  - a destructured input or context member that is assigned to later (`let { len } = inputs; len = 100`);
  - a `state.array` that is read before the bar's own push (it needs one more bar), or pushed to through a helper, an alias, `a["push"]` or behind `continue` / `break`;
  - a series among the options or as the replacement of `ta.nz`, e.g. `ta.bb(src, 20, { multiplier: ta.sma(...).current })`;
  - history reads through `any`, a cast, a numeric destructuring key (`const { 5: old } = series`) or a helper with a type of its own;
  - calls behind `&&=`, `||=`, `??=`, `f?.(...)` or a destructuring default;
  - file-level variables that keep a value from bar to bar, and `order.position()`.

  A series index no longer takes the value of an outer constant that a destructured or later-declared name shadows, or that a destructuring assignment changes. `maxLookback` was too small there and the read stayed `NaN`.

  A volume profile with a `rowSize` of `NaN` (from an indicator that is still cold) threw since the last change; it falls back to one bucket again.

  A named export's manifest carries its own `maxBarsBack`; it repeated the default export's. In a file with several exports, `manifest.warmup` of a script that reads a same-file producer counts the producer's own calls in its lower bound, as in a file with one export. Both reach the alert runner's `requiredHistoryFor`.

  `validateAlertInputs` refuses a file in which a named export declares `input.externalSeries`: the runner can feed the default export only, so the named one would have run on `NaN`.

- Updated dependencies [36df9ce]
  - @invinite-org/chartlang-runtime@1.20.1
  - @invinite-org/chartlang-host-worker@1.8.5

## 1.12.0

### Minor Changes

- 2b0c02a: Indicator composition works in more shapes and **computes correct values where it silently did not**:

  - `ta.*` state is kept per mounted script. Two `withInputs` aliases of one producer shared their state, and so did a named export that another indicator reads: averages advanced twice per bar and both lines were wrong. This also corrects stored modules.
  - Reading a consumed named export's history (`slow.output("line")[2]`) counts bars; it counted every bar twice.
  - A producer that only a named export reads, or that another private producer reads, is mounted. It returned `NaN`. Producers run before their readers whatever the order of the reads. Needs a recompile.
  - `.output(...)` directly on an imported indicator works without a `withInputs` alias. It threw at run time. Needs a recompile.
  - A module that imports a producer can be the first one a realm evaluates. It threw "runtime >= 0.7 is required". Needs a recompile.
  - `withInputs({ key: value })` accepts the declared inputs of a producer in the same file. It rejected every key.
  - After a snapshot restore, named exports continue at the right bar index.

  Files with several exports or with producers load in QuickJS, and so in the alert runner, which delivers the alerts of named exports. `requiredHistoryFor(manifest, ...)` and `runner.requiredHistory()` count `manifest.siblings`.

  A state snapshot of a composed script or multi-export file that holds `ta.*` state from an earlier runtime is refused once with a `SnapshotError` (`state-snapshot-shared-ta-slots`; `warmStart` reports `state-snapshot-malformed`), and the host replays: two aliases may have shared one state in it. New snapshots of such files carry `taSlotScope: "runner"`. Snapshots of single scripts do not change.

### Patch Changes

- 2b0c02a: A named export or a dependency that reads further back than the default export no longer gets `NaN`. The runtime sized the shared bar buffers from the default export's manifest; it now takes the largest requirement of the default export, the named exports and the dependencies. This also fixes stored modules, without recompiling them. Reading a dependency's output at a dynamic index works too.

  The compiler adds the depth of consumed producers (same-file and cross-file) and, in files with several exports, of file-level helpers to `maxLookback` and `seriesCapacities`. Recompiled scripts of that kind get a new module text and therefore a new snapshot key.

  A state snapshot whose buffers have another size than the runner's is refused with a `SnapshotError` (`state-snapshot-capacity-mismatch`; `warmStart` reports `state-snapshot-malformed`) and the host replays. This happens once for stored snapshots of multi-export files whose buffers are now larger.

- 2b0c02a: **`ta.sessionVolumeProfile`, `ta.anchoredVolumeProfile`, `ta.fixedRangeVolumeProfile` and `ta.visibleRangeVolumeProfile` return different, correct results once a script is recompiled.** They read their window from the bar buffer, which was sized for the script's own lookback, so a script that never looks back profiled a single bar. The compiler now adds the window to `maxLookback`: 100 bars for the visible range, 1,500 for the others (a full day of 1-minute bars). Longer windows cover the latest 1,500 bars.

  What this costs: the bar buffers and series of such a script hold up to 1,500 values (12 KB each), and the alert runner asks for 1,500 bars of warm-up. The runtime adds a new bar to the existing profile instead of recomputing the window, unless the price range changes or the window is longer than the buffer. In QuickJS, a bar that recomputes 1,500 bars takes a few milliseconds and exceeds the host's default `maxStepMs` of 1 ms; set a larger one, as the alert runner does (250 ms).

  `Float64RingBuffer.latest(count)` is new: the newest values as an array, oldest first.

  The compiler also knows `buckets` on the result of `ta.visibleRangeVolumeProfile`; it was documented but rejected.

- Updated dependencies [2b0c02a]
- Updated dependencies [2b0c02a]
- Updated dependencies [2b0c02a]
- Updated dependencies [2b0c02a]
  - @invinite-org/chartlang-runtime@1.20.0
  - @invinite-org/chartlang-host-worker@1.8.4
  - @invinite-org/chartlang-core@1.21.0

## 1.11.2

### Patch Changes

- cc7f59e: `time.*` and `session.isOpen` follow daylight saving in 55 bundled exchange timezones (plus 5 aliases). **Scripts that name one of them, or run with it as `syminfo.timezone`, now return different, correct results**: `session.isOpen(bar.time, "0930-1600", "America/New_York")` used to test 09:30-16:00 UTC and now tests New York time, including holidays and half days from the session calendar. `time.timestamp` moves a skipped local time forward and takes the first of a repeated one. UTC and fixed offsets are unchanged. `tz-dst-unsupported` now fires only for names outside the table, with a new message. The conformance suite gains `CALENDAR_SESSION_DST_SCENARIO`.
- cc7f59e: Bars can carry the feed's own volume-weighted average price in the new optional `Bar.vwap`. `ta.vwap()` and `ta.anchoredVwap(anchor)` without a `source` now use it instead of `hlc3` for every bar where it is finite and positive, and fall back to `hlc3` otherwise. **Hosts that already send a `vwap` field on their bars get different values from these two calls.** An explicit `source`, `"hlc3"` included, is unaffected, and so are hosts that send no `vwap`. Scripts can read `bar.vwap`; the alert runner accepts it on `AlertBar`.
- cc7f59e: `ta.sessionVolumeProfile` resets at the start of `syminfo.session` in `syminfo.timezone`, daylight saving included. **Hosts that supply a parseable `session` together with a timezone get different session boundaries**, whether the timezone is a bundled exchange zone or a fixed offset such as `"+05:30"`: `"0930-1600"` in `America/New_York` used to reset at 09:30 UTC and now resets at 09:30 New York time. A timezone outside the table counts as UTC and raises `tz-dst-unsupported` once. Hosts that supply no timezone, or no usable session, get the same output as before.
- Updated dependencies [cc7f59e]
- Updated dependencies [cc7f59e]
- Updated dependencies [cc7f59e]
- Updated dependencies [cc7f59e]
- Updated dependencies [cc7f59e]
- Updated dependencies [cc7f59e]
  - @invinite-org/chartlang-runtime@1.19.0
  - @invinite-org/chartlang-core@1.20.0
  - @invinite-org/chartlang-adapter-kit@1.14.1
  - @invinite-org/chartlang-host-worker@1.8.3

## 1.11.1

### Patch Changes

- 9aa216c: `ta.pivotsHighLow`: `nearestUnbrokenHigh` / `nearestUnbrokenLow` answer `NaN` when `bar.close` is not finite (there is no price to be nearest to) instead of an arbitrary fallback level; the closed-bar snapshot of the unbroken sets is aliased rather than copied on every bar; the result's hover summary names all eight series; the JSDoc states that the 64-per-side tracked set is wider than a chart that draws only its recent pivots.
- Updated dependencies [9aa216c]
  - @invinite-org/chartlang-core@1.19.1
  - @invinite-org/chartlang-runtime@1.18.1

## 1.11.0

### Minor Changes

- f5fab88: Extend `ta.pivotsHighLow`, `ta.williamsFractal`, and `ta.supertrend` outputs:

  - `ta.pivotsHighLow`: add `breakRule?: "wick" | "close"` option (default `"wick"`) and `lastHigh`, `lastLow`, `nearestUnbrokenHigh`, `nearestUnbrokenLow`, `unbrokenHighBreak`, `unbrokenLowBreak` series (bounded 64-pivot tracking per side, tick-safe non-mutating replay, matching the chart break-line semantics).
  - `ta.williamsFractal`: add forward-filled `lastUp` and `lastDown` series.
  - `ta.supertrend`: add mutually exclusive `bull` and `bear` regime series alongside `line` and `direction`.
  - Regenerate compiler ambient shim, QuickJS dispatcher bundle, language-service hover registry, primitive docs, and skills reference.

### Patch Changes

- Updated dependencies [f5fab88]
  - @invinite-org/chartlang-core@1.19.0
  - @invinite-org/chartlang-runtime@1.18.0

## 1.10.3

### Patch Changes

- Updated dependencies
  - @invinite-org/chartlang-host-worker@1.8.2

## 1.10.2

### Patch Changes

- Updated dependencies
  - @invinite-org/chartlang-core@1.18.0
  - @invinite-org/chartlang-runtime@1.17.0

## 1.10.1

### Patch Changes

- 5512b35: Harden Support & Resistance Zones.

  - core: export `SUPPORT_RESISTANCE_DEFAULT_TOLERANCE_PERCENT` (0.5 percent), the
    shared percent-mode default the engine now reads instead of a literal.
  - adapter-kit: two new diagnostic codes, `support-resistance-bar-skipped` and
    `support-resistance-reset`.
  - runtime: `ta.supportResistanceZones` no longer throws on a close the engine
    refuses. Invalid, forming, out-of-order or history-limit closes are skipped
    (previous outputs kept) with a `support-resistance-bar-skipped` warning; a
    changed close at an already committed time resets the slot with a
    `support-resistance-reset` warning. Option comparison is field by field, and
    engine/snapshot/slot restore boundaries relabel only engine refusals, so
    foreign failures are no longer reported as malformed input or snapshots. The
    candidate expiry decision text now says "at or older than lookback", matching
    the transition. Internal refactors keep output byte-identical.
  - compiler: the ambient core shim declares the new constant.
  - host-worker, host-quickjs: rebuild the bundled runtime to pick these changes up.

- Updated dependencies [5512b35]
  - @invinite-org/chartlang-core@1.17.0
  - @invinite-org/chartlang-adapter-kit@1.14.0
  - @invinite-org/chartlang-runtime@1.16.1
  - @invinite-org/chartlang-host-worker@1.8.1

## 1.10.0

### Minor Changes

- e746cda: Add causal Support & Resistance Zones through the public, context-free
  `@invinite-org/chartlang-runtime/structures` engine and
  `ta.supportResistanceZones`. Confirmed-pivot formation freezes zone bounds;
  selector rank is not identity, and replacement/disappearance never invents a
  price transition. Export bounded options, lifecycle evidence and exact engine
  snapshot/restore contracts without introducing a core-to-runtime import.

  Compile structured selector histories and persist their complete state through
  both shipped hosts. Exact alert-runner snapshots include draw-free primary-clock
  zone scripts; missing, incompatible or corrupt state refuses restoration and
  requires bounded replay. Secondary-expression folds and drawing-bearing scripts
  retain their documented lossy boundary.

  Ship automatic rectangle/text and ordinary zone-alert examples plus generated
  editor hover documentation. Existing rectangle/scalar indicator behavior stays
  unchanged. Publish the matched core/runtime/compiler/host closure together; a
  workspace build under its old version is not a published compatible artifact.

### Patch Changes

- Updated dependencies [e746cda]
  - @invinite-org/chartlang-core@1.16.0
  - @invinite-org/chartlang-runtime@1.16.0
  - @invinite-org/chartlang-host-worker@1.8.0

## 1.9.0

### Minor Changes

- 929ce60: External-series feeds can be windows. `ExternalSeriesFeed` gains an optional
  `offset` — the absolute primary bar index of `values[0]` (default `0`) — and
  the runtime reads bar `i` from `values[i - offset]`; a bar outside the window
  reads `NaN`, and a feed whose `offset` is not a non-negative safe integer is
  dropped. A host that advances bar by bar sends `{ values: [v], offset: i }`
  through the existing `setExternalSeries` before bar `i` instead of re-sending
  the whole history, so a long-lived runner costs O(1) per bar. External-series
  rings are now also sized to the manifest's `maxLookback + 1` /
  `dynamicFallback`, so a `bound[n]` read stays deep when a window feed carries
  no length. Feeds without `offset` behave exactly as before. The QuickJS
  dispatcher bundle inlines the new runtime; no protocol change.

### Patch Changes

- 929ce60: Fix a silent stall: a host read each `load` / `push` reply
  through quickjs-emscripten's `resolvePromise`, which spends two 16-bit
  host-function ids per call, so the 32,769th reply on one host never settled
  (and every call leaked). The host now pumps the job queue and reads the
  settled state with `getPromiseState` (`QuickJsContextLike.getPromiseState`,
  optional; `resolvePromise` stays the fallback). A long-lived host — an alert
  runner past ~32,000 bars — keeps going.
- Updated dependencies [929ce60]
  - @invinite-org/chartlang-core@1.15.0
  - @invinite-org/chartlang-runtime@1.15.0

## 1.8.0

### Minor Changes

- 7206272: Deterministic step budget: the new optional limit `QuickJsHostLimits.maxSteps` (default `Infinity`, so nothing
  changes unless it is set) bounds every `load()` / `push()` by QuickJS interrupt checkpoints, charged
  `QUICKJS_STEPS_PER_INTERRUPT_POLL` (10,000, exported) per interrupt poll — the same script on the same bars aborts at
  the same place on any machine. `QuickJsStepAbortedError` gains an optional `reason: "time" | "steps"` (constructor
  `(message, reason?)`, backwards compatible), set on every interrupt abort and carried onto the refusals of a poisoned
  host. `QuickJsAbortReason` is exported.

## 1.7.7

### Patch Changes

- 3dd0dc4: Make canonical EMA Pine-compatible: seed on the first finite source, emit gaps
  without losing recurrence state, and isolate tentative ticks from later closes.
  Re-pin EMA-composed primitives and conformance scenarios to the new recurrence.
  Regenerate the QuickJS dispatcher so its inlined runtime uses the same EMA.
- Updated dependencies [d0d425a]
- Updated dependencies [3dd0dc4]
- Updated dependencies [3dd0dc4]
  - @invinite-org/chartlang-host-worker@1.7.1
  - @invinite-org/chartlang-core@1.14.0
  - @invinite-org/chartlang-adapter-kit@1.13.0
  - @invinite-org/chartlang-runtime@1.14.0

## 1.7.6

### Patch Changes

- 3e876fb: Route runtime drawing emissions through the script's resolved pane. Adapters
  can now keep converted Pine labels and other `draw.*` marks inside
  `overlay: false` indicator panes instead of forcing them onto the price pane.

  Preserve standalone Pine label, line, and box constructors at their lexical
  callsites, including named label text and text styling. Fractional bar-index
  anchors now interpolate between retained bar timestamps so midpoint exit labels
  stay visible and aligned with TradingView.

- Updated dependencies [3e876fb]
  - @invinite-org/chartlang-adapter-kit@1.12.0
  - @invinite-org/chartlang-runtime@1.13.1

## 1.7.5

### Patch Changes

- 72208bc: Regenerate the QuickJS dispatcher bundle so the guest runtime resolves `time.timeClose` against the host-supplied `Bar.closeTime`. The bundle inlines the built runtime, so this is required for the fix to reach a QuickJS host; the JSON boundary itself needed no change.
- Updated dependencies [72208bc]
- Updated dependencies [72208bc]
- Updated dependencies [72208bc]
  - @invinite-org/chartlang-runtime@1.13.0
  - @invinite-org/chartlang-core@1.13.0
  - @invinite-org/chartlang-host-worker@1.7.0

## 1.7.4

### Patch Changes

- Updated dependencies [3dd7b4e]
  - @invinite-org/chartlang-core@1.12.1
  - @invinite-org/chartlang-runtime@1.12.1

## 1.7.3

### Patch Changes

- Updated dependencies [917caf6]
  - @invinite-org/chartlang-host-worker@1.6.2

## 1.7.2

### Patch Changes

- 8fb0338: Enforce `Capabilities.inputs` at runtime with a new `unsupported-input-kind` diagnostic

  `Capabilities.inputs` has always been documented as a gate ("primitives outside
  the declared set become silent no-ops + diagnostic") but was enforced nowhere:
  it was the one capability axis with no runtime check. `resolveInputs` now
  resolves a manifest input whose `kind` is absent from the adapter's declared set
  to its descriptor default, ignores any host override for that key, and pushes
  one `unsupported-input-kind` warning per input key per mount.

  **This is observable behaviour change for adapters that under-declare
  `inputs`.** An adapter declaring an EMPTY set now gates every scalar input (one
  diagnostic each, per mount) and its scripts run on their defaults; a partial set
  gates exactly its complement. Neither is an error state — the script still runs.
  `external-series` is exempt: those feeds are host-callback-supplied and are not
  part of this capability subset. If your adapter can offer input controls, list
  their kinds in `Capabilities.inputs`.

  **Observing it needs a `history` push or an early drain.** Like the pre-existing
  `input-coercion-failed`, this diagnostic is raised while inputs resolve at MOUNT
  (hence `bar: null`), and the per-bar close path resets the emission queues before
  each compute step. A host that pushes `history` — or drains once before the first
  event — sees it; a host that streams bar-by-bar from mount and never re-seeds
  discards it. That is pre-existing runtime behaviour this change did not
  introduce, but it is the first time it matters for a NEW code, so it is stated
  here rather than left to be rediscovered. It is also why the `inputs-gated`
  conformance scenario runs in history-reseed mode.

  The dedup set is deliberately separate from the `input-coercion-failed` one, so
  neither diagnostic can suppress the other for the same key; a gated key never
  reaches type checking, so it emits `unsupported-input-kind` alone. Conformance
  gains an `inputs-gated` scenario proving the gate cross-adapter.

  `host-quickjs` is a patch because its generated dispatcher INLINES the runtime
  dist — the gate reaches QuickJS guests only once that bundle is rebuilt.

- Updated dependencies [8fb0338]
  - @invinite-org/chartlang-adapter-kit@1.11.0
  - @invinite-org/chartlang-runtime@1.12.0

## 1.7.1

### Patch Changes

- Updated dependencies [65491dc]
  - @invinite-org/chartlang-host-worker@1.6.1

## 1.7.0

### Minor Changes

- 3932418: Carry and validate the `orders` channel across the QuickJS membrane

  The regenerated dispatcher bundle carries the boolean `orders` capability into
  the guest realm on the `load` frame and the `orders` array back out on every
  `drain`, and host-side `validateDrain` partitions it like the other channels —
  a malformed order becomes a `malformed-emission` diagnostic stamped with its
  compiler-injected `slotId` rather than reaching an adapter.

  This is the half that matters to a server-side strategy evaluation: without it a
  script's `order.*` calls would run in the sandbox and their intents would never
  cross back.

### Patch Changes

- Updated dependencies [3932418]
- Updated dependencies [3932418]
- Updated dependencies [3932418]
- Updated dependencies [3932418]
  - @invinite-org/chartlang-adapter-kit@1.10.0
  - @invinite-org/chartlang-core@1.12.0
  - @invinite-org/chartlang-host-worker@1.6.0
  - @invinite-org/chartlang-runtime@1.11.0

## 1.6.0

### Minor Changes

- 160cfe6: Enforce a budget on `load()`, drain the guest job queue, and fail closed after an aborted step.

  **`load()` was not interruptible at all.** The interrupt handler only fired while a
  `push()` was in flight, and `maxLoadTimeoutMs` had no enforcement point anywhere —
  neither host-side nor in the dispatcher. A compiled module whose TOP LEVEL looped
  therefore ran unbounded: measured at 3063 ms with `maxStepMs: 1` and
  `maxLoadTimeoutMs: 50` both set, and unbounded for a genuine infinite loop. That is a
  blocked thread, so no `Promise.race` or timeout on the caller's side can recover it.
  The interrupt handler now reads an armed deadline carrying its own budget: `push()`
  arms `maxStepMs`, `load()` arms `maxLoadTimeoutMs`.

  **`executePendingJobs()` was called once and its result discarded.** It stops on the
  first exception with jobs still queued, and returns that exception. Dropping it strands
  the job that settles the reply promise, so the `await` in `resolveStringPromise` can
  never return — no error, no rejection, just a call that stands still. The queue is now
  pumped until empty and a stopped queue raises `QuickJsStepAbortedError`. (For a guest
  whose promises are settled by guest jobs alone, which is what this host installs, that
  is a complete guarantee; a host-resolved promise would still need a wall-clock
  deadline.)

  **BREAKING for callers that continue after an interrupted step.** An aborted step leaves
  `ta` state truncated, so the host is now poisoned: `drain()` / `exportSnapshot()` /
  `importSnapshot()` throw `QuickJsStepAbortedError` and further `push()`es report through
  `onHostError` and no-op. Previously the truncated state was served as if it were a
  result, producing silently wrong values on every later bar. Catch the error, `dispose()`,
  and build a new host. OOM is deliberately unchanged — the heap is exhausted, the
  computation is not cut short — and `dispose()` works on a poisoned host.

  Also fixes a QuickJS `list_empty(&rt->gc_obj_list)` assertion on teardown: guest runner
  disposal is async, so `dispose()` now drains the resulting job before freeing the runtime.

  New export: `QuickJsStepAbortedError`. `QuickJsRuntimeLike` gains an OPTIONAL
  `hasPendingJob?()`, so existing structural implementations stay valid.

### Patch Changes

- 472ec9a: Poison the host only when the interrupt actually fired, not whenever a step ran long.

  An aborted step poisons the host, because a computation cut mid-bar leaves `ta` state
  truncated and every later bar would be silently wrong. Classifying the abort by asking
  whether the deadline had passed was too broad: the budget is WALL-CLOCK, so a step that
  merely got descheduled — GC, a loaded machine, a noisy neighbour — overruns it while
  running perfectly ordinary code. Any error that step raised on its own (a script
  `throw`, a bad input, a guest `TypeError`) was then relabelled as an abort, and a host
  whose state was entirely intact refused every subsequent `drain()` /
  `exportSnapshot()` / `importSnapshot()` and no-op'd every subsequent `push()`.

  Only the interrupt truncates a computation, so only the interrupt now poisons: the
  interrupt handler records that it fired, and that flag — armed per call alongside the
  deadline — is what `asAbort` reads. Genuine aborts (`maxStepMs` in `compute`,
  `maxLoadTimeoutMs` at a module's top level, a stopped job queue) are unchanged, as is
  the `step overshoot` host error that still reports a slow-but-complete step.

## 1.5.0

### Minor Changes

- bc93986: QuickJS dispatcher implements the `exportSnapshot` / `importSnapshot` verbs

  `ScriptHost` is a type alias of host-worker's, so the two new methods arrive
  here by inheritance — but inheriting the type is not shipping the verb. This
  package's own output now carries all three pieces: the `exportSnapshot` /
  `importSnapshot` arms of `HostToQuickJs` (plus the `snapshot` /
  `snapshotImported` / `snapshotError` replies), the `createQuickJsHost` methods,
  and the regenerated dispatcher bundle. Both are synchronous host→guest calls
  like `drain`, and `createQuickJsHostOpts.stateStoreKey` rides the `load` frame
  so the guest can stamp exports and refuse a foreign snapshot on import.

  Semantics mirror host-worker exactly, refusal messages included: import only
  after `load`, only before the first push, only for a matching `StateStoreKey`;
  every refusal is a typed `snapshotError` frame rethrown as core's
  `SnapshotError`, never a `fatal`. The one deliberate divergence is that `load`
  carries no `persistence` descriptor — IndexedDB does not exist in this realm,
  so automatic persistence stays a host-worker affordance and callers here own
  their own storage.

- bc93986: Both hosts carry the exchange calendar on their `load` frame

  `CreateWorkerHostOpts.sessionCalendar` and `CreateQuickJsHostOpts.sessionCalendar`
  take `SessionCalendarDay[]` and forward them on the EXISTING `load` frame — no
  new frame kind; a calendar is mount data, not a verb. The worker boot and the
  QuickJS dispatcher pass the rows straight to `createScriptRunner`, which builds
  the `lookup()` guest-side, because a method does not survive `structuredClone`
  or a JSON membrane.

  For host-quickjs this is the half that actually matters to a server-side alert:
  the regenerated dispatcher bundle is what makes a guest script's
  `session.isOpen` shut at the real early close. Omit the option and every frame,
  and every emission, is byte-identical to before.

### Patch Changes

- Updated dependencies [bc93986]
- Updated dependencies [166222f]
- Updated dependencies [bc93986]
- Updated dependencies [bc93986]
- Updated dependencies [bc93986]
- Updated dependencies [bc93986]
- Updated dependencies [166222f]
- Updated dependencies [bc93986]
  - @invinite-org/chartlang-host-worker@1.5.0
  - @invinite-org/chartlang-core@1.11.0
  - @invinite-org/chartlang-runtime@1.10.0

## 1.4.4

### Patch Changes

- 795f544: Add a `default` condition to every `exports` entry and a `./package.json`
  subpath so CJS `require.resolve` no longer throws
  `ERR_PACKAGE_PATH_NOT_EXPORTED`. Hosts resolve the installed compiler to read
  its version through `require.resolve`; without a `require`/`default`-matching
  condition that resolution failed. ESM `import` resolution is unchanged.
- Updated dependencies [795f544]
  - @invinite-org/chartlang-core@1.10.1
  - @invinite-org/chartlang-adapter-kit@1.9.1
  - @invinite-org/chartlang-host-worker@1.4.3
  - @invinite-org/chartlang-runtime@1.9.1

## 1.4.3

### Patch Changes

- 89cac8e: feat: author-selectable `area` plot style

  `{ kind: "area", fillAlpha? }` is now a `PlotOptsStyle` arm — scripts can
  select the filled-area render (polyline stroked over a translucent fill down
  to the adapter's baseline) directly via `plot(value, { style: { kind:
"area" } })`. The runtime lowers it to the existing `area` wire kind
  (`lineWidth` / `lineStyle` from the sibling `PlotOpts` fields, `fillAlpha`
  defaulting to `0.2`), the compiler's ambient shim accepts the arm, and the
  host dispatcher bundles are rebuilt. The wire `PlotStyle`, validation, and
  plot-override semantics are unchanged — adapters that already render the
  `area` kind need no changes.

- Updated dependencies [89cac8e]
  - @invinite-org/chartlang-core@1.10.0
  - @invinite-org/chartlang-runtime@1.9.0
  - @invinite-org/chartlang-host-worker@1.4.2

## 1.4.2

### Patch Changes

- Updated dependencies [1039309]
- Updated dependencies [df3f5b2]
  - @invinite-org/chartlang-runtime@1.8.1
  - @invinite-org/chartlang-core@1.9.0

## 1.4.1

### Patch Changes

- 5266c46: Rebundle both hosts against the re-seed runtime so an overlapping `history`
  re-push into a non-fresh runner replays external-series feeds / plot overrides
  from bar 0 (instead of appending at `N..2N-1`); forward-continuation batches
  still append. No host code changes — both hosts forward
  `history` frames verbatim and inherit the runtime's `resetStateForHistoryReseed`
  semantics — but the committed bundles (`host-worker`'s `dist/worker-boot.js`,
  `host-quickjs`'s `dist/dispatcher.js` + `dispatcherSource.generated.ts`) are
  regenerated so the published packages carry the fix. Cross-host parity is pinned
  by new worker-boot + QuickJS integration tests and a `history-reseed-feed`
  conformance scenario.
- 5e2be68: Compiled bundles now carry the real manifest on their `default` export (no
  longer a stub), and a shared `buildBundleFromModule` loader merges `__manifest`
  and throws on a stub-shaped manifest instead of silently collapsing series
  capacity to 1.
- Updated dependencies [55ca8ff]
- Updated dependencies [55ca8ff]
- Updated dependencies [5266c46]
- Updated dependencies [5266c46]
- Updated dependencies [5e2be68]
- Updated dependencies [55ca8ff]
- Updated dependencies [f92d131]
- Updated dependencies [55ca8ff]
- Updated dependencies [55ca8ff]
- Updated dependencies [55ca8ff]
- Updated dependencies [5e2be68]
  - @invinite-org/chartlang-adapter-kit@1.9.0
  - @invinite-org/chartlang-core@1.8.0
  - @invinite-org/chartlang-host-worker@1.4.1
  - @invinite-org/chartlang-runtime@1.8.0

## 1.4.0

### Minor Changes

- fb6f60a: Resolve `input.externalSeries` descriptors to runtime numeric series, add runner external feed APIs, expose load-time/live external-series feeds through adapter-kit, worker host, and QuickJS host, and add conformance coverage for feed history plus live replacement.

### Patch Changes

- Updated dependencies [d542f99]
- Updated dependencies [d542f99]
- Updated dependencies [fb6f60a]
  - @invinite-org/chartlang-adapter-kit@1.8.0
  - @invinite-org/chartlang-core@1.7.0
  - @invinite-org/chartlang-runtime@1.7.0
  - @invinite-org/chartlang-host-worker@1.4.0

## 1.3.5

### Patch Changes

- Updated dependencies [bd0ef6e]
  - @invinite-org/chartlang-runtime@1.6.0

## 1.3.4

### Patch Changes

- Updated dependencies [f89117d]
- Updated dependencies [903f14a]
- Updated dependencies [903f14a]
- Updated dependencies [903f14a]
  - @invinite-org/chartlang-core@1.6.0
  - @invinite-org/chartlang-runtime@1.5.1

## 1.3.3

### Patch Changes

- Updated dependencies [70cb92f]
- Updated dependencies [70cb92f]
  - @invinite-org/chartlang-core@1.5.0
  - @invinite-org/chartlang-runtime@1.5.0

## 1.3.2

### Patch Changes

- 770e973: Make `createQuickJsHost` importable inside a Cloudflare Worker / Durable Object.
  The host no longer `readFileSync`s `dist/dispatcher.js` at module scope — the
  dispatcher bundle is inlined as a build-time `DISPATCHER_SOURCE` string constant
  (generated into `src/dispatcherSource.generated.ts` by `scripts/buildDispatcher.ts`,
  the same `bundleDispatcher()` source of truth as `dist/dispatcher.js`), so the
  runtime path has zero `node:fs` / `node:path` / `node:url` imports and loads in
  any runtime (DO, browser, Node). No public API change: `getQuickJS` stays the
  default `quickJsLike`, and the dispatcher contents are unchanged (byte-identical
  `dist/dispatcher.js`). The `dispatcherFreshness` gate now also asserts the
  generated constant matches `bundleDispatcher()`, and a new no-filesystem
  regression test locks in the DO-compat guarantee.

## 1.3.1

### Patch Changes

- Updated dependencies [3770236]
- Updated dependencies [382d1f1]
- Updated dependencies [382d1f1]
- Updated dependencies [48e8ebb]
- Updated dependencies [810125e]
- Updated dependencies [382d1f1]
- Updated dependencies [382d1f1]
- Updated dependencies [810125e]
- Updated dependencies [48e8ebb]
- Updated dependencies [810125e]
  - @invinite-org/chartlang-adapter-kit@1.7.0
  - @invinite-org/chartlang-core@1.4.0
  - @invinite-org/chartlang-runtime@1.4.0

## 1.3.0

### Minor Changes

- 1efb49c: Add multi-symbol support to `request.security`. `request.security({ symbol,
interval })` now reads a **different instrument** (not just a higher
  timeframe), e.g. `request.security({ symbol: "AMEX:SPY", interval: "1D" })`.
  `symbol` is optional (defaults to the chart symbol) and must be a compile-time
  literal (`input.symbol` / `input.enum` resolved). A new `multiSymbol` adapter
  capability gates non-chart-symbol requests: a different-symbol request against
  an adapter declaring `multiSymbol: false` degrades to an all-NaN
  bar/series with a single deduped `multi-symbol-not-supported` diagnostic,
  mirroring `multi-timeframe-not-supported` (the symbol gate precedes the
  timeframe gate, so a both-different request emits only the symbol diagnostic).
  The Pine converter now lowers `request.security("OTHER", tf, expr)`, and the
  `chartlang scaffold-adapter` template advertises `multiSymbol`.

### Patch Changes

- Updated dependencies [189493a]
- Updated dependencies [8bc628e]
- Updated dependencies [ab8b218]
- Updated dependencies [8bc628e]
- Updated dependencies [ab8b218]
- Updated dependencies [189493a]
- Updated dependencies [e620ba8]
- Updated dependencies [08cba38]
- Updated dependencies [1efb49c]
- Updated dependencies [1efb49c]
  - @invinite-org/chartlang-adapter-kit@1.6.0
  - @invinite-org/chartlang-core@1.3.0
  - @invinite-org/chartlang-runtime@1.3.0
  - @invinite-org/chartlang-host-worker@1.3.0

## 1.2.2

### Patch Changes

- Updated dependencies [24946e4]
  - @invinite-org/chartlang-adapter-kit@1.5.0

## 1.2.1

### Patch Changes

- Updated dependencies [03f59bf]
- Updated dependencies [03f59bf]
- Updated dependencies [03f59bf]
  - @invinite-org/chartlang-adapter-kit@1.4.0

## 1.2.0

### Minor Changes

- 073f41b: Add the higher-timeframe expression/callback overload to `request.security`.
  Alongside the existing data form `request.security({ interval })` →
  `SecurityBar`, scripts can now write `request.security({ interval }, (bar) =>
…)` → `Series<number>`, where the callback runs on the **higher-timeframe
  clock** — `request.security({ interval: "1W" }, (bar) => ta.ema(bar.close, 20))`
  is a true weekly EMA(20) (20 weekly bars), not 20 main bars of a weekly-stepped
  series. The result is aligned no-lookahead down to the main timeline.

  - **core** — the `SecurityExpr` callback type (re-exported from the package
    root), the second `security` overload, and the shared `statefulPrimitives`
    entry annotated as covering both arities.
  - **compiler** — records one `SecurityExpressionDescriptor { slotId, interval,
paramName }` per expression callsite in `manifest.securityExpressions`
    (sorted by `slotId`, omitted for the data-only form), and validates each
    callback against the allowed subset — its `bar` parameter and body locals,
    the ambient `ta` / `inputs`, safe `Math.*` globals, and literals — rejecting
    any captured outer binding with the new
    `request-security-expr-captures-local` diagnostic.
  - **runtime** — mounts one `SecurityExprRunner` per manifest entry: the
    callback is captured lazily on the first main compute, driven once per HTF bar
    close through a dedicated fold `StreamState` so `ta.*` accumulate on the HTF
    clock, and one sampled value per HTF bar feeds a per-slot output buffer that
    `request.security(opts, expr)` returns aligned no-lookahead to the main
    timeline. Capability / interval / stream fallbacks return an all-NaN series
    with a deduped diagnostic.
  - **host-worker / host-quickjs** — boot the expression form unchanged; the
    `__manifest` sidecar already carries `securityExpressions`.
  - **pine-converter** — Pine's `request.security(sym, "D", ta.ema(close, 9))`
    now lowers to the chartlang callback form
    `request.security({ interval: "1d" }, (bar) => ta.ema(bar.close, 9))` (a bare
    OHLCV third arg keeps lowering to the data form).
  - **conformance** — new scenarios prove the weekly expression value differs
    from a same-length main-timeframe EMA, plus the `multiTimeframe: false` NaN
    fallback.

### Patch Changes

- 850ae21: Fix single-script multi-timeframe loads dropping their secondary streams.
  Both host boots now adopt the compiler's object-form `__manifest` sidecar
  as the authoritative manifest for a single-script module
  (`buildBundleFromModule` in host-worker, the bundle builder in
  host-quickjs's `dispatcherCore`). The runtime `defineIndicator` stub zeroes
  compiler-derived fields (`requestedIntervals`, `outputs`, `plots`,
  `maxLookback`), so using `mod.default.manifest` left `requestedIntervals`
  empty — a `request.security` script never registered its secondary streams
  and every secondary candle was dropped with an `unknown-secondary-stream`
  warning. Single-object detection goes through a dedicated `isSingleManifest`
  guard (TS #17002: `Array.isArray` does not subtract a `ReadonlyArray` union
  member). Cross-host parity is preserved.
- Updated dependencies [850ae21]
- Updated dependencies [ca19e20]
- Updated dependencies [6235ad7]
- Updated dependencies [3bf391a]
- Updated dependencies [850ae21]
- Updated dependencies [8086003]
- Updated dependencies [850ae21]
- Updated dependencies [850ae21]
- Updated dependencies [073f41b]
- Updated dependencies [5a9c24d]
- Updated dependencies [08c536c]
  - @invinite-org/chartlang-core@1.2.0
  - @invinite-org/chartlang-runtime@1.2.0
  - @invinite-org/chartlang-adapter-kit@1.3.0
  - @invinite-org/chartlang-host-worker@1.2.0

## 1.1.1

### Patch Changes

- 71ea0a5: Inline original TypeScript sources into emitted `.js.map` files (`inlineSources: true`). Published sourcemaps no longer reference missing `../src/*.ts` files, fixing "points to missing source files" warnings in downstream bundlers (e.g. Vite).
- Updated dependencies [71ea0a5]
  - @invinite-org/chartlang-adapter-kit@1.2.1
  - @invinite-org/chartlang-core@1.1.1
  - @invinite-org/chartlang-host-worker@1.1.1
  - @invinite-org/chartlang-runtime@1.1.1

## 1.1.0

### Minor Changes

- 2123181: Hosts (`host-worker`, `host-quickjs`) detect the array-shape `__manifest`
  sidecar plus the new `__dependencies` export, mount the compiled
  `CompiledScriptBundle`, and round-trip the six `dep-*` diagnostic codes
  across both the postMessage wire and the QuickJS JSON membrane.
  `host-worker`'s `CompiledModuleExport` type widens to carry the optional
  `__manifest` / `__dependencies` sidecars; `host-quickjs`'s
  `moduleSourceToScript` rewrites every drawn named export onto a
  host-visible `globalThis.__chartlang_compiled_named` map and lowers
  `__dependencies` onto its own global slot. `adapter-kit`'s
  `validateEmission` confirmed (with explicit coverage) to accept every
  new code. canvas2d-adapter integration test renders sibling-prefixed
  plots, drops private-dep plots, and surfaces `dep-error` diagnostics
  through `Adapter.onEmissions`. The compiler now appends
  `export const __dependencies = [...]` to multi-export bundle output so
  the runtime can mount each private dep as a `DepRunner`; single-script
  bundles stay byte-identical (no `__dependencies` line).
- 2123181: Indicator composition (Phase 7 closeout): one chartlang indicator can
  read another indicator's titled plot output as a typed `Series<number>`.

  - Compose via local `const` binding plus `<binding>.output("title")` —
    no new public API beyond the chainable `.output` / `.withInputs`
    accessors on `CompiledScriptObject`.
  - A single `.chart.ts` MAY declare a default export plus any number of
    named exports plus any number of private `const` deps. Export form
    determines render policy: drawn exports render with the
    `export:<exportName>/` slot-id prefix; private `const` deps are data
    feeds only and their visuals are dropped.
  - Cross-file `import baseTrend from "./base-trend.chart"` resolves
    recursively; shared producers inline exactly once per consumer.
  - Additive within `apiVersion: 1.x`. The 172-entry
    `STATEFUL_PRIMITIVES` set is unchanged. `DiagnosticCode` widens to 32
    with the new `dep-*` codes (`dep-error`, `dep-cycle`,
    `dep-unknown-output`, `dep-invalid-input-override`, `dep-dynamic`,
    `dep-output-not-titled`).
  - Five conformance scenarios in `@invinite-org/chartlang-conformance`
    pin the runtime contract end-to-end (`dep-private-single-file`,
    `dep-multi-export`, `dep-cross-file`, `dep-diamond`,
    `dep-error-halts-parent`). `Scenario.additionalSources` lets
    cross-file scenarios ship producer + consumer side-by-side.
  - Two new example scripts in `examples/scripts/`:
    `base-trend.chart.ts` (producer) + `trend-confirmation.chart.ts`
    (multi-export consumer). React-demo gains a fifth catalogue entry
    exercising the feature end-to-end in the browser.
  - Docs: `docs/language/indicator-composition.md` narrative guide,
    `docs/spec/manifest.md` + `docs/spec/semantics.md` +
    `docs/spec/versioning.md` updates, five new glossary entries.

- 2123181: Light up the end-to-end cross-file dep path for indicator composition. The
  compiler's `rewriteDependencyAccessors` transformer now collapses
  `const <alias> = <root>.withInputs({...})...` chains to the bare root
  identifier so the runtime sentinel never fires at module load; the merged
  effective inputs flow through the `__dependencies[i].inputOverrides` slot
  into the runtime's `DepRunner`. Cross-file producers' `@invinite-org/chartlang-core`
  imports are hoisted above the inlined IIFE so esbuild dedupes them against
  the consumer's imports and pulls in every symbol the producer uses
  (`input.int`, `ta.ema`, …). The `__dependencies` export is now prepended
  pre-bundle so esbuild's tree-shaker keeps each alias binding alive. The
  `dep-cross-file` conformance scenario joins `ALL_SCENARIOS` and the suite
  runs 225 scenarios green.
- 4d77f4d: Apply host-supplied plot overrides at emit time and add a live `setPlotOverrides` channel. The runtime resolves an initial `plotOverrides` map at mount (`args.plotOverrides ?? args.resolvePlotOverrides?.(...)`), applies the matching `PlotOverride` to every `PlotEmission` by `slotId` via the new pure `applyPlotOverride` helper (visibility / color / line width / line style for line-family kinds; silent no-op otherwise), and exposes `ScriptRunner.setPlotOverrides(next)` for a recompute-free live swap. Both `host-worker` and `host-quickjs` forward an initial `plotOverrides` on the `load` frame (mirroring `inputOverrides`) and relay a new `setPlotOverrides` host→guest frame; `ScriptHost.setPlotOverrides(...)` is added for cross-host parity. Fully additive: with no overrides supplied, every emission is byte-identical to before (the `visible` field is omitted unless a slot is explicitly hidden).

### Patch Changes

- Updated dependencies [d6d1a1f]
- Updated dependencies [f0c8eb8]
- Updated dependencies [2123181]
- Updated dependencies [2123181]
- Updated dependencies [2123181]
- Updated dependencies [2123181]
- Updated dependencies [2123181]
- Updated dependencies [4d77f4d]
- Updated dependencies [4d77f4d]
- Updated dependencies [3b4952d]
- Updated dependencies [0427459]
- Updated dependencies [0427459]
  - @invinite-org/chartlang-core@1.1.0
  - @invinite-org/chartlang-adapter-kit@1.2.0
  - @invinite-org/chartlang-runtime@1.1.0
  - @invinite-org/chartlang-host-worker@1.1.0

## 1.0.2

### Patch Changes

- Updated dependencies [9f5d7cb]
  - @invinite-org/chartlang-runtime@1.0.2

## 1.0.1

### Patch Changes

- 98599b2: Extract the QuickJS dispatcher's pure logic into `dispatcherCore.ts` so the host-realm tests can exercise it directly while `dispatcher.ts` remains the thin guest-realm entry that hardens guest globals and wires `globalThis.__chartlang_*`. No observable behaviour change — the bundled `dist/dispatcher.js` still installs the same handlers and the integration / sandbox / conformance tests are unchanged.
- d1de692: Fix end-user-blocking bug where compiled scripts could not load in either sandbox host: `compile()` now emits a self-contained ESM bundle (`esbuild.build` with `bundle: true`) so the bare `@invinite-org/chartlang-core` import is inlined and tree-shaken, matching PLAN §5.2's "~5–50 KB ESM" contract. The host-worker `data:` URL load path now succeeds end-to-end. The host-quickjs `moduleSourceToScript` regex also accepts the `export { name as default };` form produced by `esbuild`'s bundled output (the previous regex only matched literal `export default <expr>;`, so every real compile output threw "compiled module did not declare an export default").
- d1de692: Fix end-user-blocking Node-ESM packaging bug. Every published `dist/index.js` previously failed to load under Node's strict ESM resolver because `tsc` had been configured with `moduleResolution: "Bundler"` and emitted relative specifiers verbatim, so `dist/index.js` carried `from "./api"` (extensionless) and Node rejected the resolution. Workspace consumers never saw this because tsx / vitest / Vite resolve loosely, but `npm install @invinite-org/chartlang-compiler` followed by `import` failed immediately for any Node consumer, and `examples/react-demo/vite.config.ts`'s server-side compile plugin broke at dev-config-load time.

  This release switches `tsconfig.base.json` to `module: "NodeNext"` / `moduleResolution: "NodeNext"`, and rewrites every relative import / export / dynamic-import / `typeof import("…")` specifier across all packages' source to carry an explicit `.js` (or `/index.js`) suffix. The new resolution mode also surfaces this bug class as a compile error rather than runtime breakage, so it cannot regress.

  No behavioural change for runtime consumers — the rewritten specifiers resolve to the same TypeScript sources at build time and the same `dist/<path>.js` files at consumer-load time.

- 4d44a9c: Three host-robustness fixes discovered during real end-user testing:

  - **`host-worker`**: `createWorkerHost().load(...)` no longer hangs forever when the underlying `Worker` fails to boot (module fetch fails, exception during construction, OS-level crash). The host now subscribes to the worker's `error` event and rejects any in-flight (or subsequent) `load()` call with `worker failed to boot: <message>`. A new `HostLimits.maxLoadTimeoutMs` (default `30_000`) bounds the wait independently — a silently-dead worker that never fires `error` also can't hang a consumer. `MessagePort`-backed `WorkerLike` test seams remain compatible: the `error` subscription is silently ignored by ports that don't deliver that event.
  - **`host-worker`**: Added a `./worker-boot` subpath export so Vite consumers can write `new Worker(new URL("@invinite-org/chartlang-host-worker/worker-boot", import.meta.url), { type: "module" })` instead of digging into `dist/`. The bundle is regenerated by `pnpm build` and now ships a minimal `.d.ts` next to it so NodeNext type-checking does not error on the bare specifier.
  - **`host-quickjs`**: Added an in-process freshness gate (`dispatcherFreshness.test.ts`) that rebundles `src/dispatcher.ts` in memory via the same `bundleDispatcher()` function `pnpm build:dispatcher` uses, hashes both sides, and fails with a "run `pnpm build`" hint when the committed `dist/dispatcher.js` is stale. Prevents the "source fix landed but tests still pass against the old dispatcher" failure mode.

- Updated dependencies [4d44a9c]
- Updated dependencies [98599b2]
- Updated dependencies [d1de692]
- Updated dependencies [4d44a9c]
- Updated dependencies [98599b2]
  - @invinite-org/chartlang-adapter-kit@1.1.0
  - @invinite-org/chartlang-runtime@1.0.1
  - @invinite-org/chartlang-core@1.0.1
  - @invinite-org/chartlang-host-worker@1.0.1

## 1.0.0

### Major Changes

- chartlang `1.0.0` -- the `apiVersion: 1` standard.

  - `apiVersion: 1` frozen: compiler accepts only the frozen language
    version; `STATEFUL_PRIMITIVES` locked at 172 entries by exact
    name-set; every shipping export `@stable`; pre-1.0 deprecations
    removed (`PHASE_1_SCENARIOS`).
  - Canonical language spec published (`docs/spec/`): grammar,
    semantics, manifest, emissions, versioning -- self-contained for
    alternate implementations. The `v1.0.0` tag is the frozen spec
    snapshot.
  - Public conformance reports: `pnpm conformance --report` emits
    `CONFORMANCE.md` + `conformance-report.json`; canvas2d reference
    report published and drift-gated.
  - Adapter-author path proven end-to-end: scaffolded adapters ship a
    wired conformance test; full writing-an-adapter tutorial +
    Lightweight Charts porting walkthrough.
  - Pine migration guide finalised with a pattern-coverage matrix
    audited against the top ~50 Pine scripts.

### Minor Changes

- d14a034: Add phase 5 server alerts, multi-timeframe request handling, runtime persistence, QuickJS hosting, expanded plot and table rendering, color helpers, alert conditions, and volume profile primitives.

### Patch Changes

- Pre-1.0 surface cleanup: remove the deprecated `PHASE_1_SCENARIOS`
  alias (use `ALL_SCENARIOS`) and promote every shipping export from
  `@experimental` to `@stable` ahead of the `apiVersion: 1` freeze.
- Updated dependencies [d14a034]
- Updated dependencies [3cfff10]
- Updated dependencies [3cfff10]
- Updated dependencies [3cfff10]
- Updated dependencies [3cfff10]
- Updated dependencies [3cfff10]
- Updated dependencies [3cfff10]
- Updated dependencies
- Updated dependencies
- Updated dependencies
  - @invinite-org/chartlang-adapter-kit@1.0.0
  - @invinite-org/chartlang-core@1.0.0
  - @invinite-org/chartlang-host-worker@1.0.0
  - @invinite-org/chartlang-runtime@1.0.0

## 0.5.0

### Phase 5

#### Minor Changes

- Implement the Phase 5 QuickJS-backed ScriptHost membrane with JSON-frame
  dispatch, hard QuickJS memory/interrupt configuration per PLAN §8.3, focused
  cross-host parity tests, and package invariants for the real implementation.
- Stand up the Phase 5 QuickJS host scaffold from PLAN §8.3 with the pinned
  `quickjs-emscripten` dependency, QuickJS-flavoured protocol/types, default
  limits, and the Task 7 membrane stub.

#### Patch Changes

- Add the Phase 5 QuickJS sandbox-escape regression suite and per-bar compute
  benchmarks for the untrusted/server host posture documented in PLAN §8.3 and
  §8.4.
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
  - @invinite-org/chartlang-core@0.5.0
  - @invinite-org/chartlang-adapter-kit@0.5.0
  - @invinite-org/chartlang-runtime@0.5.0
  - @invinite-org/chartlang-host-worker@0.5.0

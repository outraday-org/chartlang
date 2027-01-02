# packages/alert-runner/

`@invinite-org/chartlang-alert-runner` — headless alert evaluator over the
QuickJS host: warm-up / snapshot restore, bar close, pre-close, frequency
gate, bar aggregation. The generic half of what invinite's alert Durable
Objects ran (`worker/do/chartlang/*`); the invinite-only parts (Convex HTTP,
DO storage, the tentative-protocol tests, the pre-close persistence guard,
dependency-plan storage and ordering) stay out. The runner feeds
`input.externalSeries` inputs (`externalSeries.names`) and `createSeriesRunner`
returns plot slot values, so a host can run script chains itself.

## Invariants

- **Compute is unconditional, delivery is the frequency's.** Every bar is
  pushed whatever the frequency; `createFrequencyGate` only decides which
  emissions deliver. A gate placed before the push would make indicator state
  depend on when the alert notifies.
- **One bar fires once** under `once_per_bar` / `once_per_bar_close`: the
  gate keys on `kind:id` and the bar TIME, so a pre-close delivery and the
  same bar's close are one signal. A held emission records nothing.
- **`dedupeKey` is built on the bar time, never the runtime's bar index.**
  The index moves with the warm-up length; a key built on it would change
  after a cold rebuild and re-deliver downstream.
- **Pre-close pushes a CLOSE on a scratch COPY; the live host is never
  touched.** A tick revises the last committed bar (window one bar short); a
  close commits. `scratchCopy()` builds a fresh host and imports the live
  state (exact scripts) or replays the journal (lossy ones). A failure there
  (abort, failed copy) throws but never fails the runner.
- **Only the pre-close bar carries `forming: true`**, so the script sees
  `barstate.isrealtime` AND `isconfirmed` true. Journal replays and
  `onBarClose` send plain closes; never put the flag on the live host.
- **Snapshot fidelity is decided per script, conservatively.** The runtime
  snapshot carries `ta.sma` / `ta.ema` / `ta.rsi`,
  `ta.supportResistanceZones` and `ta.fixedRangeVolumeProfile` among the `ta.*` slots
  (`runtime/src/ta/persistence.ts`); everything else is re-initialised on
  import. With `securityFeeds`, a foreign feed or any expression call is lossy
  (`securityUseOf` reads the call from the module text: the manifest lists no
  expression on the own timeframe). `fidelity.ts` scans the compiler-injected callsite ids
  (`ns.name("path:line:col#n", …)`) against `STATEFUL_PRIMITIVES` and a
  `PERSISTED` set; any other slot-bearing callee, or a
  `manifest.securityExpressions` entry, makes the script `"lossy"`: no snapshot
  export or import, and a `journal` of every folded `CandleEvent` for pre-close
  replay. `fidelity.test.ts` pins the persisted `ta.*` kinds against a real
  snapshot — when the runtime persists more, grow `PERSISTED`.
- **Any budget abort fails the runner.** `push()` swallows the abort into
  `onHostError` and the next `drain()` throws `QuickJsStepAbortedError` with
  its `reason`; `step()` turns that into `AlertRunnerError("aborted")` and
  every later call into `"runner-failed"`. Truncated `ta` state is never
  served. An out-of-memory error inside `compute` is caught by the runtime
  (a diagnostic, the runner goes on); only a host-level `quickjs-oom` fails
  the runner.
- **The snapshot key carries every spec identity field** (`buildStateStoreKey`)
  plus `inputsHash` (which covers the roster when the script calls
  `request.security`); `capabilitiesHash` hashes `canonicalJson`, which branches
  `Set` / `Map` BEFORE plain objects (an `Object.entries` walk would make every
  capability set invisible). No `compilerVersion` ⇒ unkeyed: no export, every
  import refused (`"unkeyed"`).
- **`securityFeeds` replaces everything the manifest says about feeds**
  (`securityFeeds.ts`, `resolveFeeds`): streams, accepted keys, capability
  intervals, `multiSymbol`, fidelity. Absent = the manifest's
  `requestedIntervals`, byte for byte: same bag, same hash, same push order.
  The list of own spellings is made ONCE (ticker + `ownSymbols`) and handed to
  the runtime, so both sides decide "own or foreign" on the same strings.
- **Own higher timeframes are still fed before the main stream, another symbol's
  bars in time order with it.** The own order is wrong for a short lookback (the
  ring keeps only the newest bars, so most of the warm-up reads `NaN`), but
  changing it changes stored alerts: that is audit finding C-23, an owner
  decision. Do not "unify" the two loops.
- **Three things keep a foreign feed from being silently wrong.** Its ring holds
  `FOREIGN_FEED_BARS`, not the script's lookback (it may have more bars per main
  bar, and is fed ahead); `chunkEnd` cuts a main chunk in which it runs too far
  ahead; a finer foreign feed is refused (the finer rule reads the newest bar in
  the ring, which in a warm-up is the future). `warmUp` refuses a listed feed without bars, own intervals included.
- **A tick hands the expressions over** when more than a chunk of foreign bars
  lies before the first main bar; otherwise the first compute folds all of them
  in one guest call (measured 194 ms for 5,000 bars of Trend Wizard). The tick
  is in the journal like any event.
- **Warm-up is allowed only before the first bar and never after a restore**;
  the own symbol's secondary intervals are pushed before the main stream, `warmUpChunkBars`
  (default 1) bars per guest call so warm-up runs on the per-bar budget.
- **History is sized in one place, `requiredHistoryFor(manifest, floor,
  inputs)`.** `openRunner` calls it with the validated inputs, so a host that
  passes the same inputs loads exactly `runner.requiredHistory()` bars. The
  declared part is core's `resolveWarmup`; never re-derive it here. The default
  floor stays 1,000 even for `complete: true`: lowering it would change the
  results of stored alerts, so that is the caller's choice. Named
  exports (`manifest.siblings`) count with their default inputs: they run in the
  same sandbox and their alerts are delivered.
- **Declared warm-up must not move `capabilitiesHash`.** The default bag
  advertises `max(DEFAULT_ALERT_RUNNER_MAX_LOOKBACK, requiredHistory)`, and
  `resolveWarmup` stops at `MAX_WARMUP_BARS`. Both are 5,000 and
  `runner.test.ts` asserts it, plus the literal hash of one bag: a change there
  invalidates every stored snapshot. A stored module therefore keeps its
  snapshots across a runner upgrade. A script **recompiled** with a compiler
  that writes `warmup` does not: the module text embeds the manifest, so
  `scriptHash` (and `compilerVersion`) change, the old snapshot reports
  `"key-mismatch"` and the runner warms up again.
- **No `node:` imports in `src/`** (hashing is Web Crypto), so the package
  runs in a Worker, workerd or a browser. `workerThreads.test.ts` loads the
  BUILT `dist/` inside a real `Worker` — run `pnpm build` before the tests.
- Calls are serialized through one promise chain; `dispose()` is synchronous
  and always works.
- **External series are keyed by manifest ENTRY key, fed by descriptor
  NAME, one value per bar.** `externalSeries.names` are `inputs` keys; the
  runner maps them to `descriptor.name` (`validateAlertInputs` refuses two
  fed keys sharing one name, so the Data API's write check and the runner
  agree). After the one warm-up array it sends `{ values: [v], offset:
  nextBarIndex }` before each main bar — never the history — so the runtime
  reads by absolute index; `nextBarIndex` counts main bars only (secondary
  bars and watermark-skipped bars append nothing). Missing / non-finite =
  `NaN`. Every journal entry carries the window sent before it, and the
  pre-close copy re-sends each one before its event; a re-send of history
  would make a months-long runner O(history) per bar. Any unexpected host
  error on a feeding runner FAILS it (a 1.0 runner without feeds survives
  one): the event may have folded, so `nextBarIndex` could lag the runtime
  and every later window would read `NaN` silently. The warm-up array cap is
  `max(DEFAULT_ALERT_RUNNER_MAX_LOOKBACK, capabilities.maxLookback)`, not the
  runner's own lookback: a chain warms all runners on the same, longest
  window.
- **A runner that feeds external series is `"lossy"`, by decision.** The
  external rings are not in the runtime snapshot, so `snapshotFidelityOf(…,
  { externalSeries: true })` is `"lossy"`: no export, every start a warm-up.
  Snapshotting the rings is a later optimisation; until then do not let such
  a runner export.
- **`createSeriesRunner` and `createAlertRunner` share one core
  (`openRunner`).** Only the three evaluation wrappers differ; a slot value
  is the slot's FIRST plot emission of the bar (invinite's
  `pickPlotSlotValue`), `NaN` for nothing / `null` / non-finite. Warm-up
  positions come from `plot.bar - drained.fromBar` per chunk, so any
  `warmUpChunkBars` aligns.

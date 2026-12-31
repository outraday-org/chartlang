# @invinite-org/chartlang-alert-runner

## 1.5.0

### Minor Changes

- 780e52a: A script now sees `barstate.isrealtime` as `true` in the alert runner's `onPreClose`. **Scripts that check `isrealtime` can now fire before the close, where they were silent until now.** `barstate.isconfirmed` stays `true` there, so scripts guarded by it fire as before. Bar closes, history and ticks are unchanged.

  A `close` candle event takes the new optional `forming: true` for this: the bar is evaluated and committed like a close, but reported as still forming, and no automatic state snapshot is saved for it. Use it only on a throwaway copy of a runner, before the bar's real close.

### Patch Changes

- Updated dependencies [780e52a]
  - @invinite-org/chartlang-adapter-kit@1.15.0
  - @invinite-org/chartlang-core@1.21.1
  - @invinite-org/chartlang-host-quickjs@1.12.2

## 1.4.1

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
  - @invinite-org/chartlang-host-quickjs@1.12.1

## 1.4.0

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

- Updated dependencies [2b0c02a]
- Updated dependencies [2b0c02a]
- Updated dependencies [2b0c02a]
- Updated dependencies [2b0c02a]
  - @invinite-org/chartlang-host-quickjs@1.12.0
  - @invinite-org/chartlang-core@1.21.0

## 1.3.0

### Minor Changes

- cc7f59e: `requiredHistoryFor(manifest, floor, inputs?)` and `runner.requiredHistory()` now include the history a script declares in `manifest.warmup`, evaluated for the alert's inputs. A script using `ta.sma(bar.close, 1500)` asks for 1,500 bars instead of 1,000, so its first live bar has a value; with a floor of 0, `ta.sma(bar.close, 200)` asks for 200 instead of 1. Pass the same `inputs` to `requiredHistoryFor` as to the runner to get the same number.

  The default floor stays 1,000, and manifests without `warmup` keep their number. `capabilitiesHash` does not change, so snapshots of stored modules still restore. A script recompiled with a compiler that declares warmup gets a new `scriptHash` and warms up once.

- cc7f59e: Bars can carry the feed's own volume-weighted average price in the new optional `Bar.vwap`. `ta.vwap()` and `ta.anchoredVwap(anchor)` without a `source` now use it instead of `hlc3` for every bar where it is finite and positive, and fall back to `hlc3` otherwise. **Hosts that already send a `vwap` field on their bars get different values from these two calls.** An explicit `source`, `"hlc3"` included, is unaffected, and so are hosts that send no `vwap`. Scripts can read `bar.vwap`; the alert runner accepts it on `AlertBar`.

### Patch Changes

- Updated dependencies [cc7f59e]
- Updated dependencies [cc7f59e]
- Updated dependencies [cc7f59e]
- Updated dependencies [cc7f59e]
- Updated dependencies [cc7f59e]
  - @invinite-org/chartlang-core@1.20.0
  - @invinite-org/chartlang-adapter-kit@1.14.1
  - @invinite-org/chartlang-host-quickjs@1.11.2

## 1.2.5

### Patch Changes

- Updated dependencies [9aa216c]
  - @invinite-org/chartlang-core@1.19.1
  - @invinite-org/chartlang-host-quickjs@1.11.1

## 1.2.4

### Patch Changes

- Updated dependencies [f5fab88]
  - @invinite-org/chartlang-core@1.19.0
  - @invinite-org/chartlang-host-quickjs@1.11.0

## 1.2.3

### Patch Changes

- @invinite-org/chartlang-host-quickjs@1.10.3

## 1.2.2

### Patch Changes

- Updated dependencies
  - @invinite-org/chartlang-core@1.18.0
  - @invinite-org/chartlang-host-quickjs@1.10.2

## 1.2.1

### Patch Changes

- Updated dependencies [5512b35]
  - @invinite-org/chartlang-core@1.17.0
  - @invinite-org/chartlang-adapter-kit@1.14.0
  - @invinite-org/chartlang-host-quickjs@1.10.1

## 1.2.0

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
  - @invinite-org/chartlang-host-quickjs@1.10.0

## 1.1.0

### Minor Changes

- 929ce60: Script chains in the alert runner.

  - `createAlertRunner({ externalSeries: { names } })` feeds the listed
    `input.externalSeries` inputs, by manifest input entry key (translated to
    the descriptor `name`): `warmUp(bars, { externalSeries: { key: number[] } })`
    aligned to the warm-up bars, `onBarClose(bar, { externalSeries: { key: v } })`
    one value per bar (missing / non-finite = `NaN`, a watermark-skipped bar
    appends nothing) and `onPreClose(bar, offsetMs, { externalSeries })` for the
    forming bar (copy only; a lossy replay re-sends each bar's values). Values
    go in as one-value offset windows, never the history (flat cost per bar).
    Unlisted external-series inputs are still refused with the 1.0 text.
    `validateAlertInputs(manifest, inputs, { externalSeries })` applies the
    same rule (and refuses two fed keys sharing one descriptor name). A
    warm-up array may hold up to `max(5,000, capabilities.maxLookback)`
    values; an unexpected host error fails a runner that feeds external
    series.
  - `createSeriesRunner({ ...opts, plotSlots })` — a producer sharing the
    runner core: `warmUp` → `{ plots: { slotId: number[] } }`, `onBarClose` →
    `{ folded, events, plots: { slotId: number } }`, `onPreClose` → the
    pre-close result plus `plots`. Unknown / duplicate / empty slots throw
    `"invalid-argument"`.
  - A runner that feeds external series is `"lossy"`
    (`snapshotFidelityOf(compiled, { externalSeries: true })`): no snapshot
    export, rebuild by warm-up.

  `AlertRunner`'s 1.0 return types are unchanged.

### Patch Changes

- Updated dependencies [929ce60]
- Updated dependencies [929ce60]
  - @invinite-org/chartlang-core@1.15.0
  - @invinite-org/chartlang-host-quickjs@1.9.0

## 1.0.0

### Major Changes

- 7206272: New package `@invinite-org/chartlang-alert-runner` 1.0.0: a headless alert evaluator for compiled chartlang
  scripts. `createAlertRunner({ compiled, symInfo, interval, inputs, frequency, limits, snapshot })` runs the script in
  the QuickJS sandbox and offers `warmUp(history)`, `onBarClose(bar)` → alert events, `onSecondaryBarClose`,
  `onPreClose(bar, offsetMs)` (evaluates the forming bar on a copy of the state), and `exportSnapshot()` (a JSON
  document keyed on every spec persistent-store identity field plus the inputs). Frequencies `once`, `once_per_bar`,
  `once_per_bar_close` and `every_time` (+ `cooldownBars`); stable `dedupeKey`s built on the bar time; strict input
  validation; `requiredHistory()` from the manifest; a budget abort fails the runner closed. Scripts whose state a
  runtime snapshot cannot carry (`snapshotFidelityOf` → `"lossy"`, e.g. `ta.crossover`) never export a snapshot and
  evaluate pre-close by replay. Also `createBarAggregator` (ticks / 1m bars → interval bars), `createFrequencyGate`,
  `validateAlertInputs`, `alertRunnerCapabilities`. Runs inside `node:worker_threads`; see `docs/hosts/alert-runner.md`.

### Patch Changes

- Updated dependencies [7206272]
  - @invinite-org/chartlang-host-quickjs@1.8.0

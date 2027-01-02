# Alert runner

`@invinite-org/chartlang-alert-runner` turns a compiled chartlang script into
a headless alert evaluator: restore a stored snapshot (or warm up from
history), feed closed bars, and receive alert events filtered by an explicit
frequency. It runs the script in the [QuickJS host](./quickjs.md), so the
script is sandboxed, memory-capped and step-bounded, and it runs unchanged
inside `node:worker_threads`.

Use it when alerts fire on a server, for many users' scripts, with no chart
open. For a chart in a browser, use [the Worker host](./worker.md).

## Minimum-viable usage

```ts no-gate
import { compile } from "@invinite-org/chartlang-compiler";
import { createAlertRunner } from "@invinite-org/chartlang-alert-runner";

const compiled = await compile(source, { apiVersion: 1, sourcePath: "alert.chart.ts" });

const runner = await createAlertRunner({
    compiled,
    symInfo: { ticker: "AAPL" },
    interval: "1h",
    inputs: { length: 14 },
    frequency: "once_per_bar_close",
    limits: { maxHeapBytes: 32 * 1024 * 1024, maxStepMs: 250, maxSteps: 5_000_000 },
    snapshot: stored, // optional: a previous exportSnapshot(), parsed
});
if (runner.needsWarmUp()) {
    await runner.warmUp(await loadBars(runner.requiredHistory()));
}
for (const bar of closedBars) {
    for (const event of await runner.onBarClose(bar)) await deliver(event);
}
await store(await runner.exportSnapshot());
runner.dispose();
```

## API

| Member | Behaviour |
| --- | --- |
| `createAlertRunner(opts)` | Validates the options and the inputs, mints the snapshot key, loads the script into a fresh QuickJS host and restores `opts.snapshot` when it matches. |
| `requiredHistory()` | Bars of history to warm up with (see [Warm-up](#warm-up)). |
| `needsWarmUp()` | `true` when nothing was restored and no bar has been folded in. |
| `warmUp(bars, { secondary, externalSeries })` | Folds closed history in without delivering. Only before the first bar and never after a restore. |
| `onBarClose(bar, { externalSeries })` | Folds one closed bar in and returns the delivered `AlertRunnerEvent[]`. A bar at or before `lastBarTime` is ignored. |
| `onSecondaryBarClose(feed, bar)` | Folds one closed bar of a `request.security` interval or [feed](#other-symbols) in. Push it before the main bar that reads it. |
| `onPreClose(bar, offsetMs, { externalSeries, secondary })` | Evaluates the still-forming bar `offsetMs` before its close and rolls the state back (see [Pre-close](#pre-close)). |
| `exportSnapshot()` | The JSON document to store, or `null` for an unkeyed or lossy runner. |
| `dispose()` | Frees the QuickJS runtime. Always works, also on a failed runner. |
| `lastBarTime`, `lastSecondaryBarTime(feed)`, `exhausted`, `snapshotStatus`, `snapshotFidelity`, `key` | Read-only state. |

`createSeriesRunner(opts)` builds the same runner in producer mode (see
[Script chains](#script-chains)). Calls are serialized internally, so
concurrent calls run one after another.
Bars are plain `{ time, open, high, low, close, volume, vwap?, closeTime? }`; the
runner derives `hl2` / `hlc3` / `ohlc4` / `hlcc4`, `symbol` and `interval`.

## Events

```ts no-gate
type AlertRunnerEvent = {
    kind: "alert" | "condition";
    id: string;          // alert(): the callsite slotId; condition: the condition id
    title?: string;      // condition title
    message: string;     // alert message, or the condition's default message
    severity?: "info" | "warning" | "critical"; // alert() only
    meta: Record<string, JsonValue>;            // alert meta, or { description }
    bar: number;         // runtime bar index
    time: number;        // bar open time (UTC ms)
    dedupeKey: string;
    phase: "close" | "preClose";
};
```

A condition becomes an event only on `signal(id, true)`; `fired: false` is a
disarm. `dedupeKey` is `kind:id:time` — built on the bar TIME, not the bar
index, so it is stable across restarts, restores and warm-up lengths — with
`:pre:<offsetMs>` appended to an `every_time` pre-close delivery and `#n` to
the n-th repeat of one id within one evaluation. Deliver at-least-once and
dedupe on it.

## Frequencies

Compute is never gated: every bar is pushed, so indicator state is the same
under every frequency. Only delivery is.

| Frequency | Delivers |
| --- | --- |
| `every_time` | Every alert and fired condition of every evaluation, close and pre-close. On closes alone it equals the runtime's drain output (pinned by the conformance runner pass). |
| `once_per_bar` | At most once per id per bar. A pre-close delivery and the same bar's close are one signal. |
| `once_per_bar_close` | Only on bar close, at most once per id per bar. Pre-close evaluations report what they held back (`reason: "frequency"`). |
| `once` | The first evaluation that delivers anything delivers all its events; then `exhausted` is `true` and nothing is delivered again. |

`cooldownBars: n` additionally holds an id for `n × interval` after it
delivered, in every frequency. The gate's memory (last delivered bar per id,
`exhausted`) is part of the snapshot. `createFrequencyGate` exposes the gate
on its own.

## Warm-up

`requiredHistory()` is the largest of:

- the history the script declares in
  [`manifest.warmup`](../spec/manifest.md#warmup), evaluated for the runner's
  `inputs` and limited to 5,000 bars: `ta.sma(bar.close, 1500)` needs 1,500;
- `manifest.maxLookback + 1` (1,500 for a script with a session, anchored or
  fixed-range volume profile) and `manifest.maxBarsBack`;
- `manifest.seriesCapacities.dynamicFallback` (5,000 when the script indexes a
  series by a value the compiler cannot bound);
- the same three for each named export of a multi-export file, with its default
  inputs, because the runner delivers their alerts too. A named export cannot
  have an `input.externalSeries`: only the default export can be fed, so
  `validateAlertInputs` refuses such a file;
- `minWarmUpBars` (default `DEFAULT_MIN_WARM_UP_BARS`, 1,000).

A host that loads bars before it builds the runner gets the same number from
`requiredHistoryFor(manifest, floor, inputs)`, given the same floor and inputs:

```ts no-gate
requiredHistoryFor(manifest, 0, { length: 200 }); // 200 for ta.sma(bar.close, inputs.length)
```

It does not check the inputs; run `validateAlertInputs` first. With your own
`capabilities`, leave out inputs of a kind the bag does not list: the script
runs with their defaults, but the size would follow the value you passed.

The floor stays because the declaration can be missing (scripts compiled before
it existed) or only a lower bound (`complete: false`), and because recursive
averages such as `ta.ema` count their nominal length, not the bars until they
have converged. Lowering it can change an alert's results. Raise it for a script
that reads another script's `.output(...)` when the producer needs more than the
floor: lengths that come from the producer's inputs, and producers in other
files, are not part of the number. To see whether a
declaration is complete or was cut at the limit, call `resolveWarmup` from
`@invinite-org/chartlang-core`.

`warmUp` pushes the own symbol's secondary intervals first (an expression-form
`request.security` captures its stream on the first compute), then the main
bars, with another symbol's bars [in between](#other-symbols), `warmUpChunkBars` per guest call (default 1, so warm-up runs on the same
per-bar budget as live bars). Emissions during warm-up are dropped.

## Pre-close

`onPreClose(bar, offsetMs)` pushes the forming bar as a **close** — a tick
would revise the last committed bar and read a window one bar short — and a
close commits, so it runs on a **copy**: a fresh host that imports the live
state (an `"exact"` script) or replays every bar the runner folded in (a
`"lossy"` one, see [Snapshot fidelity](#snapshot-fidelity)). The live state is
never touched and `lastBarTime` does not move, so the real close of the same
bar arrives later as usual; a budget abort on the forming bar throws
`"aborted"` but does not fail the runner. The result carries the delivered
events, the held-back emissions with their reasons, the evaluated bar,
`offsetMs` and the emission count. A bar at or before `lastBarTime` throws
`stale-bar`. Each pre-close costs one script load (plus the replay for a lossy
script). External-series values for the forming bar go in the third argument
and reach only the copy; a lossy replay re-sends each folded bar's own
values with it. Forming bars of other feeds go there too, in `secondary`.

In a pre-close run the script sees `barstate.isrealtime` **and**
`barstate.isconfirmed` true: the bar is still forming, and it is evaluated as a
close. At the real close `isrealtime` is false. A script guarded by either one
can therefore fire before the close.

Warm-up bars are confirmed as well (`isconfirmed` is true, `isrealtime` false), so a
script that keeps state on confirmed bars only is warm when the first live bar
arrives. What a warm-up emits is never delivered.

Each call is one evaluation; the host decides when it happens. A script with its
own time window, such as
`time.timeClose(bar.time) - time.now() <= 4 * 60 * 1000 && barstate.isrealtime`,
needs a call inside that window: with a 4-minute window, a pre-close run 5
minutes before the close never fires, and neither does the bar close. The script
reads the real clock, so give the forming bar its `closeTime` and make the call
at the time `offsetMs` names; `offsetMs` itself does not move the clock.

## Other symbols

A `request.security` call may name another symbol, and its symbol and interval
may come from inputs. The compiled manifest knows only an input's default, so
the host resolves what the script reads with the alert's inputs and passes the
whole list:

```ts no-gate
import { createAlertRunner, feedKey } from "@invinite-org/chartlang-alert-runner";

const runner = await createAlertRunner({
    compiled,
    interval: "1D",
    frequency: "once_per_bar",
    symInfo: { ticker: "TQQQ" },
    inputs: { useOther: true, other: "NASDAQ:QQQ", timeframe: "" },
    securityFeeds: [{ symbol: "NASDAQ:QQQ", interval: "", barInterval: "1D" }],
    ownSymbols: ["NASDAQ:TQQQ", "Chart"],
});
const qqq = feedKey("NASDAQ:QQQ", "");
await runner.warmUp(tqqqHistory, { secondary: { [qqq]: qqqHistory } });

await runner.onSecondaryBarClose(qqq, qqqBar);
await runner.onBarClose(tqqqBar);

await runner.onPreClose(formingTqqq, 240_000, { secondary: { [qqq]: formingQqq } });
```

- `symbol` and `interval` are the strings the **script** uses, because they are
  the key; `barInterval` is the real interval of the bars. `interval: ""` is the
  alert's own timeframe.
- The list replaces the manifest's `requestedFeeds`, `requestedIntervals` and
  `securityExpressions`. It holds the higher timeframes of the own symbol too:
  `{ interval: "1W", barInterval: "1W" }`. Without the option nothing changes.
- `ownSymbols` are spellings that mean the alert's own instrument, besides the
  ticker and `""`. They are compared as written; only the host knows aliases. On
  the alert's own timeframe (`interval: ""`) they read the main bars and take no
  feed, in both forms. On any other interval they share one feed, `"1W"`. That
  includes the alert's interval written out: `"1D"` on a `"1D"` alert is a feed
  the host must send, forming bar included.
- **Which bar is read**: the one that opened at or before the main bar. So a
  forming bar of a market whose day opens after the main bar's is not read yet.
- **Missing data is the host's decision.** When a symbol did not trade, the last
  value holds. The runner cannot tell that from a bar that is late, so check
  `lastSecondaryBarTime(feed)` before the main bar. `warmUp` and `onPreClose`
  refuse to run when a listed feed is left out; pass `[]` or `null` when there is
  nothing, as for a higher timeframe before its close.
- **Failures are errors**: a call outside the list reads `NaN` and reports
  `multi-symbol-not-supported` or `unknown-secondary-stream`. Both have severity
  `"error"` and come once per call in the script, so usually in the warm-up: do
  not use the runner then. An error inside an expression is an error of the main bar that
  reads it, or of the first one after it; that bar then emits nothing after the
  call.
- Another symbol must not be finer than the alert's interval
  (`"invalid-argument"`): its bars would be read before their time in a warm-up.
- `warmUp` sends another symbol's bars in time order with the main bars, at most
  `warmUpChunkBars` per call. If many lie before the first main bar and the
  script uses the expression form, it first sends that bar once as a tick, so
  that the script hands its expressions over. The tick is undone; only a
  variable outside `compute` would count it.
- The runner keeps 5,000 bars per feed of another symbol, about 0.5 MiB each. A
  feed with more bars than the alert's own symbol (crypto under a stock) covers
  fewer of its bars: about 3,500 days back. A read further back is an error,
  `lookback-exceeded`.
- A runner with a feed of another symbol is `"lossy"`, and so is one with an
  expression on its own timeframe.

## External series

A script that declares `input.externalSeries(...)` reads a numeric series the
host supplies: another script's plot, an indicator, a bar field. The runner
feeds the inputs listed in `externalSeries.names` — manifest input **entry
keys** (the key space of `inputs`), not the descriptor `name`; the runner
translates to the descriptor name the runtime feeds by. Every other
external-series input is still refused (`"invalid-inputs"`), and so is a
listed key that is not an external-series input, a value for one in `inputs`,
or two listed keys whose descriptors share one `name`.

```ts no-gate
const runner = await createAlertRunner({ ...opts, externalSeries: { names: ["signal"] } });
await runner.warmUp(history, { externalSeries: { signal: signalHistory } });
for (const bar of closedBars) {
    await runner.onBarClose(bar, { externalSeries: { signal: valueFor(bar) } });
}
```

Alignment is by bar: the runtime reads the value at the bar's absolute index.

- `warmUp`: one array per key, index `i` = warm-up bar `i`. A shorter array
  leaves a `NaN` tail; an array longer than the bars, or than
  `max(5,000, capabilities.maxLookback)`, throws `"invalid-argument"`. The
  cap is never a consumer's smaller own lookback, so a chain can warm every
  runner on the bars of its longest `requiredHistory()`.
- `onBarClose`: exactly one value per listed key for that bar; a missing key
  or a non-finite value is `NaN`. A bar the watermark skips (at or before
  `lastBarTime`) appends nothing, so a replayed bar never shifts the series.
- `onPreClose`: the forming bar's values, fed to the throwaway copy only.
- An unknown key throws `"invalid-argument"`.
- An unexpected host error (anything but an abort or out-of-memory, which
  fail every runner) fails a runner that feeds external series
  (`"runner-failed"` afterwards): whether the bar folded is unknown, and a
  lagging bar index would read every later value as `NaN`. Rebuild it by
  warm-up.

The runner never re-sends history: after the warm-up array it sends one value
per bar as a window `{ values: [v], offset: barIndex }` (the runtime's
[offset feed](./writing-a-host.md#external-series-feeds)), so a bar close
costs the same on bar 100,000 as on bar 1 (measured: flat µs per bar over
5,000 warm-up + 100,000 live bars; re-sending the whole array instead costs
O(history) per bar). A runner that feeds external series is always `"lossy"`
(see [Snapshot fidelity](#snapshot-fidelity)).

## Script chains

`createSeriesRunner({ ...opts, plotSlots })` is a producer: the same runner
(sandbox, limits, snapshot and failure rules, `onSecondaryBarClose`, and its
own `externalSeries` for nested chains) that also returns the values of the
selected plot slots. `plotSlots` are `manifest.plots[].slotId` values; an
empty list, a duplicate or an unknown id throws `"invalid-argument"`. A
producer needs no alert; `frequency` defaults to `"every_time"`.

| Member | Returns |
| --- | --- |
| `warmUp(bars, opts)` | `{ plots: { [slotId]: number[] } }`, one value per main warm-up bar. |
| `onBarClose(bar, opts)` | `{ folded, events, plots: { [slotId]: number } }`; `folded: false` (all `NaN`) for a bar the watermark skipped. |
| `onPreClose(bar, offsetMs, opts)` | The pre-close result plus `plots` for the forming bar. |

A slot's value for a bar is its first plot emission of that bar; `NaN` when
it emitted nothing, `null` or a non-finite value. Run a chain on one symbol,
interval and bar sequence, producers first, in order, every bar:

```ts no-gate
const { plots } = await producer.warmUp(history);
await consumer.warmUp(history, { externalSeries: { signal: plots[slotId] } });
for (const bar of closedBars) {
    const p = await producer.onBarClose(bar);
    const events = await consumer.onBarClose(bar, { externalSeries: { signal: p.plots[slotId] } });
}
```

This equals the same pair on the plain QuickJS host with the whole feed array
re-sent before every bar (golden test in `series.test.ts`).

## Snapshot storage contract

`exportSnapshot()` returns a JSON-clean document:

| Field | Meaning |
| --- | --- |
| `format`, `version` | `"chartlang-alert-runner"`, `1`. |
| `key` | Every persistent-store identity field of [the spec](../spec/semantics.md#state-persistence): `scriptHash` (SHA-256 of `moduleSource`), `compilerVersion`, `apiVersion`, `capabilitiesHash` (SHA-256 of the canonical capability bag), `symbol` (`symInfo.ticker`), `mainInterval`, sorted `requestedIntervals`. |
| `inputsHash` | SHA-256 of the canonical user inputs, and of `securityFeeds` and `ownSymbols` when they are given and the script calls `request.security`. |
| `lastBarTime`, `secondaryLastBarTimes` | The replay watermarks. |
| `gate` | The frequency gate's memory. |
| `state` | The runtime snapshot (rings, `ta` accumulators, `state.*` slots). |

Store it as is and pass it back, parsed, as `snapshot`. The runner reports
what happened in `snapshotStatus`: `restored`, `key-mismatch` (another script,
compiler, symbol, interval, capability set or inputs), `invalid` (not a runner
snapshot, or the runtime refused the payload), `unkeyed`, `lossy`, or `none`. Anything
but `restored` means "warm up". After a restore, fetch bars after
`lastBarTime` and feed them through `onBarClose`; replayed bars at or before
the watermark are ignored. Restore plus replay produces byte-identical events
to a cold run over the same bars.

The compiled module contains its manifest, so recompiling a script with a newer
compiler changes `scriptHash` and `compilerVersion`: its old snapshot reports
`key-mismatch` and the script warms up once. A stored module that is not
recompiled keeps its identity.

A manifest without `compilerVersion` (pre-1.11 output) has no complete key:
the runner is unkeyed, `exportSnapshot()` returns `null`, and every start is
a warm-up.

### Snapshot fidelity

The runtime snapshot carries `state.*` slots, the OHLCV rings and the state of
`ta.sma`, `ta.ema`, `ta.rsi`, `ta.supportResistanceZones` and
`ta.fixedRangeVolumeProfile` — not that of the other `ta.*` primitives
(`ta.crossover`, `ta.atr`, …), `draw.*`, `request.lowerTf` or an
expression-form `request.security`, which an import silently re-initialises.
A restored EMA-cross script would miss crosses. `snapshotFidelityOf(compiled)`
classifies a script from its compiled callsites (conservatively) and
`runner.snapshotFidelity` reports it:

- `"exact"` — snapshots export and restore; restore + replay is byte-identical
  to a cold run.
- `"lossy"` — `exportSnapshot()` returns `null`, a passed snapshot is refused
  (`snapshotStatus: "lossy"`), every start is a warm-up, and pre-close replays
  the runner's journal of folded bars (memory and replay time grow with the
  bars the runner has seen).

A runner that feeds external series is always `"lossy"`
(`snapshotFidelityOf(compiled, { externalSeries: true })`): the
external-series rings are not part of the runtime snapshot, so a restore would
read `NaN` history. Rebuild such a runner by warm-up, feeding the producers'
warm-up arrays again. A producer without external series keeps its own
fidelity, so it can restore from a snapshot.

## Limits

| Field | Default | Meaning |
| --- | --- | --- |
| `maxSteps` | 5,000,000 | Deterministic budget per guest call (load, warm-up chunk, close, pre-close): QuickJS interrupt checkpoints, counted 10,000 per poll. The same script on the same bars aborts at the same place on any machine. |
| `maxStepMs` | 250 | Wall-clock backstop per guest call. |
| `maxHeapBytes` | 32 MiB | QuickJS heap cap. |
| `maxLoadTimeoutMs` | 30,000 | Wall-clock cap of a script load. |

A call that hits `maxSteps` or `maxStepMs` throws `AlertRunnerError` with
code `"aborted"` and `reason: "steps" | "time"`. The runner is then failed:
the script's state is truncated, so every later call throws
`"runner-failed"`. Dispose it and disable or rebuild the alert. An
out-of-memory error inside `compute` is a script error like any other — the
runtime drops that bar's emissions with a diagnostic and the runner goes on;
one that escapes the runtime fails the runner with `"out-of-memory"`.
`onDiagnostic` receives every runtime diagnostic and host message.

## Inputs and capabilities

`inputs` are checked against `manifest.inputs` strictly (`validateAlertInputs`):
unknown keys, wrong kinds, numbers outside `min` / `max` and enum values
outside `options` throw `"invalid-inputs"` with the list in `details`.
`external-series` inputs are refused unless listed in `externalSeries.names`
(see [External series](#external-series));
`validateAlertInputs(manifest, inputs, { externalSeries: names })` applies the
same rule without a runner.

The default capability bag (`alertRunnerCapabilities`) declares every alert
channel, alert conditions, every plot kind and input kind, all `symInfo`
fields, the alert interval plus `requestedIntervals` (multi-timeframe on,
multi-symbol off; with `securityFeeds` their intervals, and multi-symbol on when
one names another symbol); drawings, logs and orders are off. Pass `capabilities` to
replace it; it is part of the snapshot key.

## Bar aggregation

`createBarAggregator({ interval, bucketStart? })` rolls ticks
(`ingestTick(price, timeMs, size?)`) or finer bars (`ingestBar(bar)`, e.g. 1m)
into bars of the alert interval. `closed` is set on the sample that crosses
into a later bucket; `closeIfDue(nowMs)` closes a bar on the clock when no
sample arrives. `seedFromHistory(bars)` keeps a sample in the last history
bucket from re-opening it; `seedFormingBar(bar)` merges a provider's forming
candle forward only. The default bucket grid is wall-clock UTC; pass
`bucketStart` for session-aligned daily bars or calendar months.

## Worker threads and bundling

The runner has no `node:` imports and works in a `node:worker_threads`
`Worker` as is (tested on Node 22). By default every host calls
`getQuickJS()` from `quickjs-emscripten`, which compiles the WASM once per
thread. To avoid any runtime WASM compile — required on Cloudflare Workers
(workerd), and cheaper for a pool of Node workers — compile the module once
and hand it over:

```ts no-gate
// main thread
const wasm = await WebAssembly.compile(
    await readFile(require.resolve("@jitl/quickjs-wasmfile-release-sync/wasm")),
);
new Worker(new URL("./alert-worker.js", import.meta.url), { workerData: { wasm } });

// alert-worker.js
import variant from "@jitl/quickjs-wasmfile-release-sync";
import { newQuickJSWASMModuleFromVariant, newVariant } from "quickjs-emscripten-core";

const quickJs = newQuickJSWASMModuleFromVariant(newVariant(variant, { wasmModule: workerData.wasm }));
const runner = await createAlertRunner({ ...opts, quickJsLike: () => quickJs });
```

Create the QuickJS module once per thread and share it — `quickJsLike` is
called for every host the runner builds, including the rebuild after each
pre-close. Pin `@jitl/quickjs-wasmfile-release-sync` and
`quickjs-emscripten-core` to the `quickjs-emscripten` version
`@invinite-org/chartlang-host-quickjs` uses (0.31.x). On workerd, import the
`.wasm` file statically so the bundler emits a precompiled `WebAssembly.Module`
binding; workerd refuses to compile WASM bytes at runtime.

## Cross-links

- The sandbox it runs in: [QuickJS host](./quickjs.md).
- Alert surfaces in the language: [Alerts](../language/alerts.md).
- Snapshot identity: [Execution semantics § State persistence](../spec/semantics.md#state-persistence).

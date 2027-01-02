# Run server-side alerts

Fire chartlang alerts headless — on a server, with no browser open —
using the QuickJS host. Condensed from
[`docs/hosts/quickjs.md`](https://github.com/outraday-org/chartlang/blob/main/docs/hosts/quickjs.md)
and the invariants in
[`packages/host-quickjs/CLAUDE.md`](https://github.com/outraday-org/chartlang/blob/main/packages/host-quickjs/CLAUDE.md).

## Why QuickJS

`@invinite-org/chartlang-host-quickjs` is a QuickJS-WASM `ScriptHost` for
server-side and untrusted-script execution. It mirrors the Worker host's
`ScriptHost` shape but adds hard caps a Web Worker cannot offer:

- **Process isolation** — a JSON-string membrane between the host realm
  and the guest realm; no host I/O or live host object reaches the script.
- **Real CPU preemption** — a runaway script is interrupted instead of
  pinning a thread: `maxStepMs` bounds each `push`, `maxLoadTimeoutMs`
  bounds the module's top level during `load`.
- **Hard heap cap** — `maxHeapBytes` maps to QuickJS's memory limit; OOM
  aborts cleanly as a `quickjs-oom` host error without taking the host
  process down.
- **Headless alerts** — fire when no browser session exists.

For trusted browser embedders the Worker host is lighter; see
[`embed.md`](./embed.md).

## Compile, then run the bar feed

Compile the script server-side exactly as in [`embed.md`](./embed.md)
(the compiler is node-only), then feed bars through the QuickJS host and
drain alerts. `createQuickJsHost` (capital `J`, capital `S`) takes
`CreateQuickJsHostOpts` — the adapter's `capabilities` plus optional
`limits` and `sessionCalendar` (exchange-calendar rows; see
[Holidays and half days](#holidays-and-half-days)). `load` accepts the
compiler's `{ moduleSource, manifest }`;
`push` and `drain` are async:

```ts
import { compile } from "@invinite-org/chartlang-compiler";
import {
    DEFAULT_QUICKJS_LIMITS,
    createQuickJsHost,
} from "@invinite-org/chartlang-host-quickjs";
import type { Capabilities } from "@invinite-org/chartlang-adapter-kit";
import type { Bar } from "@invinite-org/chartlang-core";

declare const source: string;
declare const myCapabilities: Capabilities;
declare const liveBars: AsyncIterable<Bar>;
declare function notify(message: string): void;

const { moduleSource, manifest } = await compile(source, {
    apiVersion: 1,
    sourcePath: "alert.chart.ts",
});

const host = createQuickJsHost({
    capabilities: myCapabilities,
    limits: { maxHeapBytes: DEFAULT_QUICKJS_LIMITS.maxHeapBytes },
});
await host.load({ moduleSource, manifest });

for await (const bar of liveBars) {
    await host.push({ kind: "close", bar });
    const emissions = await host.drain();
    for (const alert of emissions.alerts) notify(alert.message);
}

host.dispose();
```

**A headless evaluator may decline `orders`.** A server that only needs
alerts declares `orders: false` in its capability bag and ignores
`emissions.orders` entirely — exactly as it already ignores `drawings`.
The runtime then drops each `order.*` call, skips its auto-markers, and
emits `unsupported-orders` once per slot per mount, so the diagnostic
channel stays quiet across a long backfill instead of carrying one
warning per order per bar. Declare `orders: true` only when something
downstream actually consumes `RunnerEmissions.orders` — and remember the
runtime tracks a *nominal* position only, so fills, slippage, commission
and equity remain yours to compute.

`createQuickJsHost` returns a frozen `ScriptHost`: `load` evaluates the
dispatcher and the module once, `push` forwards a candle event across the
JSON membrane, `drain` returns the queued `RunnerEmissions` (plots and
alerts are re-validated through `validateEmission` on the way out), and
`dispose` tears down the context and clears pending drains. Per-call
limit overrides go in `CreateQuickJsHostOpts.limits` as a partial
`QuickJsHostLimits` merged over `DEFAULT_QUICKJS_LIMITS`
(`maxHeapBytes` 64 MiB, `maxStepMs` 1 ms, `maxLoadTimeoutMs` 30 s). Raise
`maxStepMs` for scripts with a volume profile: a bar that recomputes a window of
1,500 bars takes a few milliseconds, and an expired budget poisons the host.

When a budget expires and the runtime **cuts the call short**, the host is
**done**: the interrupted step left the
script's `ta` state truncated, so `load` rejects with
`QuickJsStepAbortedError`, `drain` / `exportSnapshot` / `importSnapshot`
throw it, and further `push`es only report through `onHostError`. Catch it,
`dispose()`, and build a new host for the next symbol — never keep pushing,
or every later bar is computed on half-built state:

```ts
try {
    emissions = await host.drain();
} catch (err) {
    if (!(err instanceof QuickJsStepAbortedError)) throw err;
    host.dispose(); // rebuild before the next symbol
}
```

A step that overruns its budget but still **finishes** is not that case: the
budget is wall-clock, so a descheduled step overruns it while computing
correctly. That one reports a `step overshoot` host error and the host stays
usable — as does any error the script raised on its own, however slow the step
was. Only a truncated computation poisons.

OOM is different by design: the heap is exhausted, not the computation cut
short, so it stays a `quickjs-oom` host error and the host lives on.

**A deterministic budget for untrusted scripts.** `maxStepMs` is wall-clock,
so the same script can pass on a fast box and abort on a loaded one. Set
`limits.maxSteps` (default `Infinity`) to bound each `load` / `push` by
QuickJS interrupt checkpoints instead — counted
`QUICKJS_STEPS_PER_INTERRUPT_POLL` (10,000) per poll, so a script aborts at the
same place on every machine. The abort's `QuickJsStepAbortedError.reason` is
`"steps"` (or `"time"` for the wall clock).

## Or let the alert runner do all of this

`@invinite-org/chartlang-alert-runner` wraps the QuickJS host for hosted
alerts: `createAlertRunner({ compiled, symInfo, interval, inputs, frequency })`,
then `warmUp(history)` (or restore a stored `snapshot`), `onBarClose(bar)` →
delivered events, `onPreClose(bar, offsetMs)` for an evaluation before the
close (the script sees `barstate.isrealtime` and `isconfirmed` true),
`exportSnapshot()` to store. It validates inputs against the manifest, keys snapshots on every spec identity field, applies the `once` /
`once_per_bar` / `once_per_bar_close` / `every_time` frequency, fails closed on
a budget abort, and runs in `node:worker_threads`. For script chains it feeds
`input.externalSeries` inputs (`externalSeries: { names }`, one value per bar
by manifest entry key) and `createSeriesRunner({ ..., plotSlots })` returns a
producer's plot values per bar.

A script whose `request.security` names another symbol, or takes its symbol or
interval from an input, needs `securityFeeds`: every feed it reads with the
alert's inputs, as `{ symbol, interval, barInterval }` in the script's own
spelling, plus `ownSymbols` for spellings of the alert's own symbol. Feed the bars
under `feedKey(symbol, interval)`: `warmUp(history, { secondary })`,
`onSecondaryBarClose(feed, bar)` before the main bar, and the forming bar through
`onPreClose(bar, offsetMs, { secondary })`. Both want every listed feed; `[]` and
`null` say that there is nothing. A diagnostic with severity `"error"` is a failed
evaluation (`multi-symbol-not-supported`, `unknown-secondary-stream`,
`lookback-exceeded`). Check `lastSecondaryBarTime(feed)` yourself: the runner cannot
tell a late bar from a symbol that did not trade.

Load `runner.requiredHistory()` bars for `warmUp`, or
`requiredHistoryFor(manifest, floor, inputs)` when the bars are loaded before the
runner exists; the same floor and inputs give the same number. It covers the
history the script declares in `manifest.warmup` for those inputs (up to 5,000
bars) and never drops below the floor (`minWarmUpBars`, default 1,000). Named
exports count too, with their default inputs. Raise the floor for a script that
reads a producer whose length comes from an input or that lives in another file.
Recompiling a script changes its snapshot key, so it warms up once more. See
[`docs/hosts/alert-runner.md`](https://github.com/outraday-org/chartlang/blob/main/docs/hosts/alert-runner.md).

## Holidays and half days

An alert that gates on `session.isOpen` fires on a post-13:00 Black Friday tick
unless the host supplies an exchange calendar — chartlang ships no holiday data
and treats every weekday as a full session by default. Pass the rows once:

```ts
import type { SessionCalendarDay } from "@invinite-org/chartlang-core";

const sessionCalendar: ReadonlyArray<SessionCalendarDay> = [
    { dayKey: "2024-11-28", kind: "closed" },
    { dayKey: "2024-11-29", kind: "halfDay", closeMinutes: 13 * 60 },
];
```

`closeMinutes` is a **local exchange minute-of-day**, not UTC, and it truncates
the extended session too. A day the calendar does not mention behaves exactly
as it does without one. Bar aggregation stays yours — chartlang narrows the
session predicates only.

## Surviving an eviction without replaying history

A long-lived alert process that loses its host — a hibernating Durable
Object, a redeployed worker — otherwise has to replay the script's whole
lookback window to rebuild state. `exportSnapshot()` captures it instead
(OHLCV rings, `ta.*` accumulators, every `state.*` slot) as one JSON-clean
`HostSnapshot` envelope you store wherever you like, and
`importSnapshot(exported)` puts it back into a freshly loaded host, acking
with the last bar folded in so you fetch only bars after it.

Pass `CreateQuickJsHostOpts.stateStoreKey` and the envelope carries that
identity beside the payload, so a snapshot captured under a different script
hash, compiler version, symbol, or interval set is refused rather than
silently restored — exactly what you want after a recompile. Import is legal
only **after `load` and before the first `push`**; that, a key mismatch, and a
malformed payload all reject with `SnapshotError` from
`@invinite-org/chartlang-core`, never a fatal, so the fallback is the ordinary
full replay.

## The sandbox boundary

The bundle is process-isolated inside the QuickJS realm. Boundary values
are JSON strings — host functions and mutable host objects never cross,
so `globalThis` writes, host-object captures, and realm reflection stay
confined to the guest. `eval` and the `Function` constructor are deleted
from the guest before any compute runs; dynamic `import(...)` has no host
resolver and surfaces as a host error; infinite loops are bounded by the
interrupt handler and OOM by the heap cap. The full sandbox-escape suite
is `packages/host-quickjs/src/sandbox.test.ts`; the invariants behind
each defence are in
[`packages/host-quickjs/CLAUDE.md`](https://github.com/outraday-org/chartlang/blob/main/packages/host-quickjs/CLAUDE.md),
and the host docs are under
[`docs/hosts/`](https://github.com/outraday-org/chartlang/tree/main/docs/hosts).

## Parity

The QuickJS alert stream is **byte-identical** to the Worker host's for
the same input — the host is forbidden from intentionally diverging from
Worker emission semantics; a host-specific sandbox rule surfaces through
the error channel, never a different emission shape. Cross-host parity is
verified by the conformance suite's 220 scenarios (both hosts run every
fixture), and
[`parity-smoke.mts`](https://github.com/outraday-org/chartlang/blob/main/parity-smoke.mts)
runs the EMA-cross example through the in-process runner, the Worker
host, and the QuickJS host and asserts identical output. So you can
develop against the Worker host in the browser and switch to QuickJS in
production with a one-line constructor change.

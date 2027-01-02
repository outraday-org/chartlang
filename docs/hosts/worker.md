# Worker host

`@invinite-org/chartlang-host-worker` is the browser-default `ScriptHost`.
It boots a Web Worker, loads a compiled chartlang bundle into it, and
relays `CandleEvent` and `RunnerEmissions` between the main thread and
the worker through a structured-clone-safe postMessage protocol.

## When to use it

The worker host is the right default for any browser embedder. It runs
the script off the main thread, lets the runtime own its own event loop,
and keeps the postMessage boundary as the trust line for emission
validation.

For server-side execution, untrusted-script runs, and CI conformance,
use [`@invinite-org/chartlang-host-quickjs`](./quickjs.md) instead. The
two hosts implement the same `ScriptHost` interface; swap behind that
interface as needed.

## Minimum-viable usage

```ts
import { capabilities, defineAdapter } from "@invinite-org/chartlang-adapter-kit";
import type { Adapter } from "@invinite-org/chartlang-adapter-kit";
import { createWorkerHost } from "@invinite-org/chartlang-host-worker";
import type { HostCompiledScript } from "@invinite-org/chartlang-host-worker";

declare const adapter: Adapter;
declare const compiled: HostCompiledScript;

const host = createWorkerHost({ capabilities: adapter.capabilities });
await host.load(compiled);
await host.push({ kind: "history", bars: [] });
const emissions = await host.drain();
adapter.onEmissions(emissions);
host.dispose();
```

`createWorkerHost` returns a frozen `ScriptHost`. The lifecycle methods
are:

| Method | Purpose |
| --- | --- |
| `load(compiled)` | Send the compiled bundle plus the adapter's capabilities, resolved inputs, resolved plot overrides, and initial external-series feeds to the worker. Awaits the boot `loaded` reply or rejects after `maxLoadTimeoutMs` (default 30 s). |
| `push(event)` | Forward a `history`, `close`, or `tick` `CandleEvent` to the worker. Fire-and-forget. |
| `drain()` | Round-trip a request for the queued `RunnerEmissions` batch since the last drain. |
| `setPlotOverrides(overrides)` | Replace the live `slotId`-keyed [plot overrides](../adapters/contract.md#plot-overrides) — visibility / color / line cosmetics. Presentation-only, no recompute; the next `drain()` reflects it. Fire-and-forget. |
| `setExternalSeries(feeds)` | Replace the complete `input.externalSeries(...)` feed map. Omitted keys clear previous feeds and resolve to `NaN` on later computes. Fire-and-forget. |
| `exportSnapshot()` | Round-trip a capture of the runner's whole state — OHLCV rings, `ta.*` accumulators, every `state.*` slot family — as a `HostSnapshot` envelope bound to the host's `stateStoreKey`. Resolves `null` only when the capture fails validation. |
| `importSnapshot(exported)` | Restore an envelope into a freshly loaded worker and ack with the last bar folded in, so you resume at `barIndex + 1`. |
| `dispose()` | Terminate the worker and reject any pending drains. |

`host.limits` exposes the resolved `HostLimits` (`maxCpuMsPerStep: 50`,
`maxHeapBytes: 64 MiB`, `maxRingBufferBars: 5_000`,
`maxLoadTimeoutMs: 30_000`).

## History re-seed

`push({ kind: "history", bars })` into a runner that has already advanced
past bar 0 is a full **re-seed** when the batch **overlaps** already-processed
history (its first bar is not strictly newer than the last closed bar): the
runtime rebuilds runner state and replays `bars` from bar 0
(`emissions.fromBar === 0`), so re-pushed bars land at `0..N-1` instead of
`N..2N-1`. A forward-continuation batch (every bar strictly newer — the shape
a host emits when it chunks one history load) appends as before. The worker
forwards `history` frames verbatim, so it inherits the semantics with no
host-side change. The
re-seed **preserves** the latest `setExternalSeries` / `setPlotOverrides`
maps (it exists precisely to re-read them from bar 0) and **drops** any
undrained pre-re-seed emissions. See
[Execution semantics § History re-seed](../spec/semantics.md#history-re-seed).

Caveat — **secondary streams reset to empty** on a re-seed. If the script
uses `request.security` / `request.lowerTf`, re-push each secondary
`history` (by `streamKey`) after re-pushing the main `history`, or those
requests read warmup `NaN` until the next secondary event arrives.

## Wiring a real Worker

The worker host boots via `data:` URL on internal test runs; production
callers point a real `Worker` at the package's `worker-boot` subpath so
the bundler emits the file as a module Worker:

```ts
import { createWorkerHost } from "@invinite-org/chartlang-host-worker";

const workerUrl = new URL(
    "@invinite-org/chartlang-host-worker/worker-boot",
    import.meta.url,
);
const worker = new Worker(workerUrl, { type: "module" });

declare const capabilities: import("@invinite-org/chartlang-adapter-kit").Capabilities;
const host = createWorkerHost({ capabilities, workerLike: worker });
void host;
```

Vite, Webpack 5, Rspack, and Parcel all support the `new URL(..., import.meta.url)`
pattern for Worker boot files.

## Constructor options

`CreateWorkerHostOpts` lets the adapter pass:

- `capabilities` — required. The capability bag the runtime gates every
  emission against. The worker never falls back to a default capability
  bag; the host is the source of truth.
- `symInfo` — optional adapter-supplied per-mount symbol metadata for
  the runtime's `syminfo.*` view.
- `resolveInputs` — optional adapter callback. The host calls it during
  `load()` and forwards the plain override record to the worker.
- `resolvePlotOverrides` — optional adapter callback for the initial
  `slotId`-keyed [plot overrides](../adapters/contract.md#plot-overrides).
  The host calls it during `load()` and forwards the plain override record
  on the `load` frame; push live changes afterward via
  `host.setPlotOverrides(...)`.
- `resolveExternalSeries` — optional adapter callback for initial
  `input.externalSeries(...)` feeds. The host calls it during `load()` and
  forwards the plain feed map on the `load` frame. Push live whole-map
  replacements afterward via `host.setExternalSeries(...)`; omitted keys
  clear previous feeds.
- `sessionCalendar` — optional exchange-calendar rows (holidays and half
  days) for the mounted symbol. Sent once on the `load` frame; the runner
  builds the lookup inside the worker so a script's `session.isOpen` closes
  at the real early close. chartlang is data-source-neutral and ships no
  rows — see [Session calendar](#session-calendar).
- `securityRoster` — optional list of the `request.security` feeds as you
  resolved them from the inputs, instead of the ones in the compiled manifest
  (see [the spec](../spec/semantics.md#feeds-the-host-resolves)).
- `workerLike` — test seam. Tests supply a `MessageChannel` port; in
  production omit it and the host constructs a real `Worker`.
- `limits` — partial `HostLimits` overrides. Missing fields fall through
  to `DEFAULT_LIMITS`.
- `onStepOvershoot` — called with the worker's structured `step-overshoot`
  record when a single compute step exceeds `maxCpuMsPerStep`. Every record
  carries `eventKind`; a bulk `history` replay additionally carries the
  `barCount` it processed, so a slow replay is distinguishable from a slow
  live bar.
- `onWorkerError` — called when the worker posts `fatal`, and on browser
  `Worker` `error` events. Use it to surface diagnostics in the host UI.
  Overshoots have their own callback and never arrive here.
- `onScriptError` — called instead of `onWorkerError` when the script itself
  threw, with the line in its author's text. See
  [Script errors with a line](#script-errors-with-a-line).

## Script errors with a line

Compile with an external sourcemap, pass the map to `load()` and take the
error from `onScriptError`:

```ts
import type { Capabilities } from "@invinite-org/chartlang-adapter-kit";
import type { ScriptManifest } from "@invinite-org/chartlang-core";
import { createWorkerHost } from "@invinite-org/chartlang-host-worker";

declare const capabilities: Capabilities;
// From `compile(source, { apiVersion: 1, sourcePath, sourcemap: "external" })`.
declare const compiled: { moduleSource: string; manifest: ScriptManifest; sourcemap?: string };

const host = createWorkerHost({
    capabilities,
    onScriptError: ({ message, source, line, column }) => {
        console.error(line === undefined ? message : `${source}:${line}:${column} ${message}`);
    },
    onWorkerError: (message) => console.error(message),
});
await host.load(compiled);
```

- `line` and `column` count from 1, like a compile diagnostic. `source` is the
  script's `sourcePath`, or that of the `.chart` file it imports when the error
  is in there.
- A place that is not known is left out, never guessed: no sourcemap, a thrown
  value that is no `Error`, or an engine that names no frame of the script.
  The line is exact; engines differ in the column, and for a statement over
  several lines Firefox names its first.
- A script that throws while it loads (at the top of the file) rejects `load()`
  as before and is reported to `onScriptError` too.
- An event the host itself got wrong (a `close` without a bar, say) fails inside
  the same step and arrives here too, without a line.
- Without `onScriptError` every error goes to `onWorkerError`.
- `moduleSource` is the same text with and without a map, so a module compiled
  earlier can be given its map later by compiling the same source again with
  the same compiler version.
- The map holds the author's text. It stays on the page; the worker never gets
  it. Do not send it to somebody who may not read the script.

An error in the `compute` of a dependency or of a second export does not stop
the script. It arrives as a `dep-error` diagnostic on every bar. The first one
with a given message carries `sourcePosition: { source, line, column }` (up to
eight different messages per dependency or export).

### With a worker of your own

`readScriptErrorPositions(error, { lineOffset })` runs in the worker. It reads
the places in the compiled module from the error's stack, as V8, WebKit and
Firefox write it. The module has to be imported from a
`data:text/javascript` address. `lineOffset` is the number of lines your worker
puts in front of the module.

Pass it to `createScriptRunner` as `locateScriptError` too, and the diagnostics
of dependencies and second exports carry their `positions`:
`locateScriptError: (error) => readScriptErrorPositions(error, { lineOffset: 1 })`.
`createWorkerHost` turns them into `sourcePosition`.

`createScriptPositionMapper({ moduleSource, sourcemap })` runs on the page and
turns them into the author's line:

```ts
import {
    createScriptPositionMapper,
    readScriptErrorPositions,
} from "@invinite-org/chartlang-host-worker";

declare const compiled: { moduleSource: string; sourcemap?: string };
declare const error: unknown;

// In the worker, for a module wrapped in one line of its own:
const positions = readScriptErrorPositions(error, { lineOffset: 1 });
// On the page:
const place = createScriptPositionMapper(compiled)(positions);
void place; // { source, line, column } or null
```

If you rewrite the module, rewrite only what follows `export const __manifest`,
or keep the line breaks before it and pass the mapper the module as the compiler
wrote it. A module that does not fit its map gets no line instead of a wrong one.
Keep a script's map and module from the same compile: an edit that changes only
comments can give the same module with other lines.

## Session calendar

Without a calendar every weekday is a full session, so the ~13 US half days a
year (and every market holiday) read as normal trading days. Pass the rows and
both the host predicates and the script-facing `session.isOpen` narrow:

```ts
import { createWorkerHost } from "@invinite-org/chartlang-host-worker";
import type { SessionCalendarDay } from "@invinite-org/chartlang-core";

declare const capabilities: import("@invinite-org/chartlang-adapter-kit").Capabilities;

const sessionCalendar: ReadonlyArray<SessionCalendarDay> = [
    { dayKey: "2024-11-28", kind: "closed" }, // Thanksgiving
    { dayKey: "2024-11-29", kind: "halfDay", closeMinutes: 13 * 60 }, // 13:00 close
];

const host = createWorkerHost({ capabilities, sessionCalendar });
```

`dayKey` is the local `"YYYY-MM-DD"` day and `closeMinutes` is a **local
exchange minute-of-day**, not UTC — the runtime converts it through the same
wall-clock path that already handles DST. The early close truncates the
extended session too; chartlang does not invent an after-hours tail. An
unknown day behaves exactly as it does with no calendar at all, and a row for
a weekend is inert. A `halfDay` row without a valid `closeMinutes` is rejected
when the calendar is built, not silently ignored.

Bar aggregation stays yours: chartlang narrows the session predicates, it does
not re-bucket candles.

## Persistent state

`@invinite-org/chartlang-host-worker/idb` ships `idbStateStore(opts)`,
an IndexedDB-backed `PersistentStateStore` for browser warm starts. The
store persists one snapshot per `StateStoreKey` (compiler version,
script hash, capabilities hash, symbol, intervals, ...) and evicts the
oldest snapshot when writes exceed the configured cap (50 MiB default).

The warm-start guarantee is documented in
[Execution semantics § State Persistence](../spec/semantics.md#state-persistence):
a warm-started run followed by the replayed gap and live suffix
produces byte-identical emissions to a cold run over the full stream.

There are two ways to reach it, and they are independent.

**Automatic (browser).** Pass a `stateStoreKey` plus
`persistence: { kind: "idb" }` to `createWorkerHost`. The worker boot builds
the packaged store around that key — the store needs the key at construction
and only the `load` frame knows it — saves on the runtime's cadence, and warm
starts once on the first candle event carrying a bar time. Push only the gap:
a full-history push after a warm start re-seeds the runner and discards the
restore (harmlessly — same emissions, no speed-up).

**Manual (any storage).** `exportSnapshot()` / `importSnapshot(exported)` move
the same state through your own storage, which is what a server-side or
Durable-Object consumer wants:

```ts
import { createWorkerHost } from "@invinite-org/chartlang-host-worker";
import type { HostCompiledScript, HostSnapshot } from "@invinite-org/chartlang-host-worker";
import type { StateStoreKey } from "@invinite-org/chartlang-core";

declare const capabilities: import("@invinite-org/chartlang-adapter-kit").Capabilities;
declare const compiled: HostCompiledScript;
declare const stateStoreKey: StateStoreKey;
declare const stored: HostSnapshot;
declare function persist(value: HostSnapshot | null): void;

const host = createWorkerHost({ capabilities, stateStoreKey });
await host.load(compiled);

// Restore BEFORE the first push, then feed only bars after the ack.
const { barIndex } = await host.importSnapshot(stored);
void barIndex;

// ... later, before eviction:
persist(await host.exportSnapshot());
```

The envelope carries the `StateStoreKey` beside the payload, so a snapshot
captured under a different script hash, compiler version, symbol, or interval
set is refused on import instead of silently corrupting state. Import out of
order (before `load`, or after the first `push`), a key mismatch, and a
malformed payload all reject with `SnapshotError` from
`@invinite-org/chartlang-core` — never a fatal, so the fallback is simply a
full replay.

## Sandbox model

The worker host does **not** enforce a heap cap — no browser API
exposes one reliably per Worker. CPU watchdog is measurement-only: the
worker reports observed `step-overshoot` events but cannot preempt the
compute. The compiler's
[forbidden-constructs pass](../language/forbidden-constructs.md) is the
primary sandbox: it scrubs `Date`, `Math.random`, `fetch`, dynamic
`import()`, `eval`, and the rest from the bundle before it ever reaches
the worker.

Real CPU and memory enforcement live in the
[QuickJS host](./quickjs.md), which is what production server-side
deployments should reach for.

## Cross-links

- The other host: [QuickJS host](./quickjs.md).
- The author-side contract: [Writing a host](./writing-a-host.md).
- Adapter contract the host gates against: [Adapter contract](../adapters/contract.md).
- Emission wire shapes: [Emission payloads](../spec/emissions.md).

# QuickJS host

`@invinite-org/chartlang-host-quickjs` is the WASM-isolated `ScriptHost`
for server-side execution and untrusted-script runs. It mirrors
[`host-worker`](./worker.md)'s `ScriptHost` interface so consumers can
swap behind the same shape, but it adds **hard** runtime caps a Web
Worker cannot offer: real memory limits, real CPU preemption, and a
JSON-string membrane between the host realm and the guest realm.

## When to use it

Reach for QuickJS when:

- The script comes from an untrusted author and the host cannot rely on
  compiler enforcement alone.
- Alerts need to fire server-side without a browser session.
- CI conformance scenarios need a deterministic, isolated runtime.
- A Node deployment wants the same `ScriptHost` contract its browser
  client uses.

For trusted browser embedders, [the Worker host](./worker.md) is
lighter and reuses the host process.

## Minimum-viable usage

```ts
import type { Adapter } from "@invinite-org/chartlang-adapter-kit";
import {
    DEFAULT_QUICKJS_LIMITS,
    createQuickJsHost,
} from "@invinite-org/chartlang-host-quickjs";
import type { QuickJsCompiledScript } from "@invinite-org/chartlang-host-quickjs";

declare const adapter: Adapter;
declare const compiled: QuickJsCompiledScript;

const host = createQuickJsHost({
    capabilities: adapter.capabilities,
    limits: { maxHeapBytes: DEFAULT_QUICKJS_LIMITS.maxHeapBytes },
});
await host.load(compiled);
await host.push({ kind: "history", bars: [] });
const emissions = await host.drain();
adapter.onEmissions(emissions);
host.dispose();
```

`createQuickJsHost` returns a frozen `ScriptHost` whose methods
behave identically to the Worker host:

| Method | Behaviour |
| --- | --- |
| `load(compiled)` | Initialises the QuickJS runtime, evaluates the dispatcher once, then evaluates the compiled module source as an in-realm script. |
| `push(event)` | Forwards a candle event into the realm by JSON membrane. |
| `drain()` | Returns the queued `RunnerEmissions` batch since the last drain. Plot and alert emissions are revalidated through `validateEmission` on the way out. |
| `setPlotOverrides(overrides)` | Synchronously replaces the live plot override map inside the guest realm. |
| `setExternalSeries(feeds)` | Synchronously replaces the complete external-series feed map inside the guest realm. Omitted keys clear previous feeds and later compute reads become `NaN`. |
| `exportSnapshot()` | Captures the runner's whole state through the JSON membrane as a `HostSnapshot` envelope bound to the host's `stateStoreKey`. |
| `importSnapshot(exported)` | Restores an envelope into a freshly loaded guest and acks with the last bar folded in. |
| `dispose()` | Disposes the QuickJS context and runtime; clears pending drains. |

## Hard runtime caps

`DEFAULT_QUICKJS_LIMITS` is the frozen defaults bag:

| Field | Default | Meaning |
| --- | --- | --- |
| `maxHeapBytes` | 64 MiB | Mapped to `quickjs-emscripten`'s `runtime.setMemoryLimit(...)`. OOM is reported as a `quickjs-oom` host error. |
| `maxStepMs` | 1 ms | Drives the host-side interrupt handler. Step overshoots are reported via `onHostError`. |
| `maxLoadTimeoutMs` | 30 s | Wall-clock budget of `load()` (the module's top level). |
| `maxSteps` | `Infinity` | Deterministic budget per guest call (`load()` and each `push()`): QuickJS polls the interrupt handler once per `QUICKJS_STEPS_PER_INTERRUPT_POLL` (10,000) interrupt checkpoints — backward jumps and function calls — and each poll spends that many steps. Independent of machine speed: the same script on the same bars aborts at the same place everywhere. |

Per-call overrides land in `CreateQuickJsHostOpts.limits` as a partial
`QuickJsHostLimits` and are merged over the defaults.

Set a larger `maxStepMs` for scripts with a volume profile: a bar that recomputes
a window of 1,500 bars takes a few milliseconds. The alert runner uses 250 ms.

A call the interrupt cuts short throws (or, for `push`, reports and then
makes `drain` throw) `QuickJsStepAbortedError`, whose `reason` says which
budget fired: `"time"` (`maxStepMs` / `maxLoadTimeoutMs`) or `"steps"`
(`maxSteps`). The host is then poisoned — dispose and rebuild it. For
alerts, the [alert runner](./alert-runner.md) wraps all of this.

## Session calendar

`CreateQuickJsHostOpts.sessionCalendar` takes the same exchange-calendar rows
as [the Worker host](./worker.md#session-calendar) and rides the same `load`
frame. The dispatcher hands them to `createScriptRunner` inside the guest, so a
server-side alert script's `session.isOpen` shuts at the real early close
instead of treating a post-13:00 Black Friday tick as regular session.

## Feeds of `request.security`

`CreateQuickJsHostOpts.securityRoster` replaces the feeds in the compiled
manifest with the ones you resolved from the inputs, as in
[the Worker host](./worker.md) (see
[the spec](../spec/semantics.md#feeds-the-host-resolves)). The
[alert runner](./alert-runner.md#other-symbols) builds it from `securityFeeds`.

## History re-seed

Identical to [the Worker host](./worker.md#history-re-seed):
`push({ kind: "history", bars })` into a runner past bar 0 whose batch
**overlaps** already-processed history (first bar not strictly newer than the
last closed bar) is a full **re-seed**, replaying `bars` from bar 0
(`emissions.fromBar === 0`) with the latest `setExternalSeries` /
`setPlotOverrides` maps preserved and undrained pre-re-seed emissions dropped;
a forward-continuation batch appends as before. The dispatcher forwards `history` frames
through the JSON membrane unchanged, so the re-seed happens inside the guest
runtime — cross-host byte-identical with the Worker host (pinned by
`integration.test.ts`). **Secondary streams reset to empty**; re-push each
secondary `history` (by `streamKey`) after the main one for
`request.security` / `request.lowerTf` scripts. See
[Execution semantics § History re-seed](../spec/semantics.md#history-re-seed).

## Sandbox matrix

The QuickJS host enforces the following at the membrane (mirrored from
the package's invariants):

| Attack surface | Defence |
| --- | --- |
| `Function` constructor reach | `eval` and `Function` are deleted from the guest before any compute runs. |
| Direct `eval(...)` | Same hardened-globals path; the compiler also rejects it as `hostile-global`. |
| Dynamic `import(...)` | No host module resolver — surfaces as a host error. |
| `globalThis` writes | Confined to the QuickJS realm. Host globals are not reachable. |
| Host-object capture | The JSON-string membrane drops non-JSON members, including live external-series feed updates. |
| Infinite loops | Bounded by the interrupt handler at `maxStepMs`, and deterministically at `maxSteps`. |
| OOM attempts | Bounded by `maxHeapBytes`; reported as `quickjs-oom`. |
| Realm reflection | Stays in the QuickJS realm; host-only methods remain unavailable. |
| `Symbol.iterator` prototype hijacks | Emission serialisation does not iterate guest objects directly. |
| Revoked Proxies after emit | Already-serialised drain output is unaffected. |

The full sandbox-escape suite under `packages/host-quickjs/src/sandbox.test.ts`
asserts each row. Anything that breaks one of these invariants is
treated as a sandbox-escape regression, not as a behaviour change.

## Cross-host parity

The host is forbidden from intentionally diverging from
[`host-worker`](./worker.md)'s emission semantics. If QuickJS needs a
host-specific sandbox rule, the host surfaces it through the error
channel — not through a different emission shape. Cross-host emission
parity is verified by the conformance suite's 220 scenarios; both hosts
run every fixture and produce byte-identical drained emissions for
identical inputs.

## Cross-links

- The Worker host: [`host-worker`](./worker.md).
- Hosted alerts on top of this host: [Alert runner](./alert-runner.md).
- The author-side contract: [Writing a host](./writing-a-host.md).
- The wire shapes the QuickJS host re-validates on drain:
  [Emission payloads](../spec/emissions.md).
- Determinism contract: [Execution semantics § Determinism](../spec/semantics.md#determinism).

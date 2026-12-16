# @invinite-org/chartlang-runtime

`experimental`

Execution engine, Series ring buffers, primitive implementations, state slots,
views, inputs, request fallback, and emission buffering.

## Install

```bash
pnpm add @invinite-org/chartlang-runtime
```

## Public surface

- `createScriptRunner({ compiled, capabilities, stateStore?, symInfo?,
  inputOverrides? })` -> `ScriptRunner` with `onHistory`, `onBarClose`,
  `onBarTick`, `drain`, and `dispose`.
- Data structures: `RingBuffer<T>`, `Float64RingBuffer`,
  `makeSeriesView(buf)`, `createStreamState(...)`.
- State: `inMemoryStateStore()` plus runtime `state.*` slots with
  committed/tentative semantics; `state.tick.*` commits immediately during
  ticks.
- Views: per-step `barstate`, `timeframe`, and per-mount `syminfo` snapshots
  are wired into `ComputeContext`.
- Inputs: manifest input descriptors resolve through adapter/host overrides
  before `compute({ inputs })` runs.
- Request: `request.security({ interval })` returns a cached all-NaN
  `SecurityBar` when multi-timeframe support is unavailable and emits deduped
  capability diagnostics.
- Emissions: `plot`, `hline`, `alert`, `draw`, drawing handles, budget checks,
  and validation-backed diagnostic drops.
- Context: `ACTIVE_RUNTIME_CONTEXT` is set only around script steps.
- Composition (Phase 7): `createScriptRunner` accepts a `CompiledScriptBundle`
  in addition to a single `CompiledScriptObject`. Mounts one `DepRunner`
  per private dep and one `SiblingRunner` per drawn export; runs deps then
  siblings then primary each bar; filters emissions per export-status
  (private dep visuals dropped, sibling visuals forwarded with
  `export:<name>/` slot-id prefix). Dep halts drop the primary's bar.
- Internal subpath `@invinite-org/chartlang-runtime/internal`: exports
  `__chartlang_depOutput` for compiler-emitted bundles. Not a script-author
  surface.

## Minimum-viable API call

```ts
import { createScriptRunner, inMemoryStateStore } from "@invinite-org/chartlang-runtime";

const runner = createScriptRunner({
    compiled,
    capabilities,
    stateStore: inMemoryStateStore(),
});

await runner.onHistory(bars);
const emissions = runner.drain();
```

## Context-free support/resistance (unreleased)

The public `@invinite-org/chartlang-runtime/structures` subpath exports
`createSupportResistanceEngine`, `restoreSupportResistanceEngine`,
`replaySupportResistance`, option normalization and the shared limits/defaults.
It needs no compiler, active runtime context or host. Supply closed scalar OHLC
bars with safe-integer epoch-millisecond `time`; inspect each named push outcome
and `frame.status`. A ready empty side is not insufficient history.

This is the same engine as `ta.supportResistanceZones`, not a second detector.
See the generated [primitive contract](../../docs/primitives/ta/supportResistanceZones.md)
for settings, confirmation timing and historical selector fields, and the
[automatic drawing](../../docs/examples/support-resistance-zones.md) and
[guarded alerts](../../docs/examples/support-resistance-zone-alert.md) examples.

Save the engine’s checkpoint/suffix snapshot, not only its current bands. Restore
preserves generation and terminal continuity; corrections outside the retained
suffix require an explicit reset. Cold replay does not establish continuity.
Hosted TA snapshots also retain selector histories and reservations, refusing
missing/incompatible zone state before mutation. Draw-free primary-clock scripts
can be exact; drawings and external/secondary folds remain lossy. Regenerate both
host artifacts before testing an executable change; successful source tests do
not certify a venue’s unchanged CPU/memory budget or a published package.

## Docs

See [`docs/spec/semantics.md`](../../docs/spec/semantics.md).

## License

MIT

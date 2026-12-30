# Run every example

> **Status: TODO**

## Goal

One test compiles each of the 240 example scripts and runs it to the end on the
in-process runtime, over ordinary and over awkward bars, and checks what can be
checked without knowing the indicator: no errors, sane output, determinism.

## Prerequisites

Task 1.

## Current Behavior

`packages/cli/src/e2e.test.ts` compiles all 240 scripts in
`examples/scripts/*.chart.ts`, imports each module and checks the manifest. It
never calls `compute`. About a dozen examples are executed somewhere else, some
with hand-written compute bodies (`examples/canvas2d-adapter/src/integration.test.ts`).
(C-7)

## Desired Behavior

`packages/conformance/src/examplesRun.test.ts` runs every catalogue entry and
fails with the example's id and the first offending bar.

## Requirements

### 1. Harness

`packages/conformance/src/examplesRun.ts` (internal, not exported from the
package index):

```ts
export type ExampleRun = {
    readonly id: string;
    readonly plots: ReadonlyMap<string, Float64Array>;   // slot id -> one value per bar
    readonly drawings: readonly DrawingState[];          // final state
    readonly alerts: readonly { id: string; barTime: number }[];
    readonly diagnostics: readonly Diagnostic[];
};
export async function runExample(id: string, bars: readonly Bar[], opts?: RunOpts): Promise<ExampleRun>;
```

- Source list: `examples/catalogue.json` (reuse the reader in
  `examples/catalogue.ts`). The test asserts the count equals the number of
  `*.chart.ts` files, so a new example cannot be missed.
- Compile with `@invinite-org/chartlang-compiler` exactly as
  `packages/cli/src/e2e.test.ts` does, including the producer resolver for the
  cross-file examples. Extract that setup into a shared helper under
  `packages/conformance/src/__fixtures__/` rather than copying it; if the CLI
  test cannot import from conformance, move the helper to where both can
  (state the path in `packages/conformance/CLAUDE.md`).
- Run with `createScriptRunner` and capabilities that support everything
  (reuse the canvas2d capability bag the conformance runner already loads).
- Inputs: manifest defaults. Examples that need an `externalSeries` binding get
  the close series. Examples that call `request.security` get secondary streams
  derived from the main bars with `createBarAggregator`
  (`@invinite-org/chartlang-alert-runner`) for higher intervals, and the same
  bars for another symbol.

### 2. Bar sets

In `packages/conformance/src/__fixtures__/barSets.ts`, built from
`fixtures/goldenBars.json` so no new bulky fixture is committed:

| Set | Content |
|-----|---------|
| `daily-2000` | first 2,000 golden bars |
| `intraday-ny` | 3 weeks of 5m bars, 09:30-16:00 New York, spanning the March 2026 DST change, with `symInfo.timezone` and `session` |
| `short-3` | 3 bars |
| `flat` | 300 bars with open = high = low = close and volume 0 |
| `gappy` | `daily-2000` with every 37th bar removed and one 40% gap down |

### 3. Assertions per example and set

1. No diagnostic of severity `error`, no thrown exception. An example that is
   documented to raise one (search its header comment) is listed in an explicit
   table in the test with the expected code.
2. Every plot series has exactly one value per bar.
3. On `daily-2000` and `intraday-ny`: after `resolveWarmup(manifest, inputs)`
   bars, each plot series has at least one finite value in the remaining bars,
   unless the example is in an allow-list with a reason (for example a signal
   that never triggers on this data). The allow-list is in the test file and
   may not exceed 15 entries; more means the bar set is wrong.
4. No `Infinity` or `-Infinity` in any plot, on any set.
5. Drawing anchors: every anchor time is a bar time of the run or lies in the
   future extension the kind documents; every price is finite.
6. Determinism: a second run gives a byte-identical `JSON.stringify` of the
   result.
7. `short-3` and `flat`: only assertions 1, 2, 4, 6.

### 4. Golden summary

Write one hash per example for `daily-2000` into
`packages/conformance/fixtures/examplesRun.golden.json` (id → sha256 of plots,
final drawings and alerts, numbers through `toPrecision(12)`). The test compares
against it. A regeneration script flag (`UPDATE_GOLDENS=1`) follows the pattern
of the existing conformance report.

### 5. Fixing what it finds

Expect three kinds of failure:

- **The example is wrong** (bad formula, reads before warm-up): fix the example
  and run `pnpm examples:gate`, `pnpm examples:sync`.
- **The runtime or compiler is wrong**: fix there with a unit test next to the
  code, a `patch` changeset, and a `FINDINGS.md` row.
- **C-31**: the three templates that import `./base-trend.chart` must run here
  through the producer resolver. Whether they can also compile from one source
  text is a consumer limit; record the answer on the row and leave the
  examples unchanged if they run.

More than ~10 runtime/compiler defects: fix the first ten here, record the rest
as `confirmed` with the failing example pinned in the allow-list table, and
name task 9 or 11 as owner.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `packages/conformance/src/examplesRun.ts` | Create | Harness |
| `packages/conformance/src/examplesRun.test.ts` | Create | The test |
| `packages/conformance/src/__fixtures__/barSets.ts` | Create | Five bar sets |
| `packages/conformance/src/__fixtures__/compileExample.ts` | Create | Shared compile setup |
| `packages/conformance/fixtures/examplesRun.golden.json` | Create | Hash per example |
| `packages/cli/src/e2e.test.ts` | Modify | Use the shared compile helper |
| `packages/conformance/CLAUDE.md` | Modify | Describe the harness and bar sets |
| `examples/scripts/*.chart.ts` | Modify | Only where an example is wrong |

## Gates

`pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm conformance`,
`pnpm examples:gate`, `pnpm examples:sync`, `pnpm docs:check`.

## Changeset

`audit-examples-run.md`: `patch` for `@invinite-org/chartlang-examples` if any
example changes; `patch` for each package whose code is fixed.

## Acceptance Criteria

- The test runs 240 examples × 5 bar sets and passes in under 5 minutes locally
  (split into `describe.concurrent` groups if needed).
- Adding an example without re-pinning fails the test.
- The allow-list has a reason per entry and at most 15 entries.
- C-7 and C-31 are updated; every defect found has a row.
- Coverage of `packages/conformance` stays 100% (the harness is exercised by
  its own test; fixture files sit under `__fixtures__/`).

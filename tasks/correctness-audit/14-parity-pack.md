# Parity pack

> **Status: TODO**

## Goal

Ship one set of scripts, bars and expected results in
`@invinite-org/chartlang-conformance` that any consumer can run through its own
pipeline to prove it computes what chartlang computes.

## Prerequisites

Tasks 4 and 13 (hosts agree; runner agrees; primitives are checked).

## Current Behavior

invinite uses fixtures of the conformance package but does not run the suite
against its adapter. The Data API does not depend on the package. Each repo has
its own test scripts and bars; no value is shared across the three.

## Desired Behavior

```ts
import { parityPack } from "@invinite-org/chartlang-conformance/parity-pack";

for (const c of parityPack.cases) {
    // c.source, c.inputs, c.symInfo, c.streams, c.expected
}
```

A consumer compiles `c.source` itself, runs it its own way, and compares with
`c.expected` using a helper from the pack.

## Requirements

### 1. Shape

`packages/conformance/src/parityPack/`:

```ts
export type ParityCase = {
    readonly id: string;                       // stable, kebab-case
    readonly features: readonly ParityFeature[]; // what a consumer must support
    readonly source: string;                   // one self-contained .chart.ts text
    readonly inputs: Readonly<Record<string, unknown>>;
    readonly symInfo: { ticker?: string; timezone?: string; session?: string };
    readonly interval: string;
    readonly streams: {
        readonly main: readonly Bar[];
        readonly secondary?: readonly { symbol: string; interval: string; bars: readonly Bar[] }[];
        readonly external?: readonly { key: string; values: readonly number[] }[];
    };
    readonly expected: {
        readonly plots: readonly { slot: string; title: string; values: readonly (number | null)[] }[];
        readonly alerts: readonly { id: string; barTime: number }[];
        readonly drawings: readonly DrawingState[];   // final state
        readonly warmupBars: number;
    };
};
export type ParityFeature =
    | "drawings" | "alerts" | "secondary-interval" | "secondary-symbol"
    | "external-series" | "timezone" | "session-calendar" | "orders" | "lower-tf";
```

- `null` stands for `NaN` in `values`, so the pack is JSON.
- Every case is a single source text with no cross-file import (consumers
  compile from one text).
- Export under a subpath `./parity-pack` in `packages/conformance/package.json`
  so consumers do not pull the scenario runner. Types exported; JSDoc with
  `@example`, `@since`, stability `experimental`.

Helpers, same subpath:

```ts
export function compareParity(actual: ParityActual, expected: ParityCase["expected"],
    opts?: { rel?: number; from?: number }): ParityDiff[];   // empty = equal
export function casesFor(features: ReadonlySet<ParityFeature>): readonly ParityCase[];
```

`compareParity` defaults to 1e-9 relative, exact `NaN` positions, and reports
slot, bar index, bar time and both values. `casesFor` returns the cases a
consumer with the given features can run, so the Data API can skip drawings
without a hand-kept skip list.

### 2. Cases

About 40, chosen to cover the surface with few scripts. Each case's header
comment says what it is there to catch.

| Group | Cases |
|-------|-------|
| One per `ta.*` family | 8 scripts, each plotting 6-10 primitives of the family with non-default parameters (so a consumer that drops a parameter fails) |
| Stateful mix | `state.*` counters, `valuewhen`, `barssince`, a crossover alert |
| Multi-output indexing | `bb`, `donchian`, `macd` fields with `[1]`, `[5]` |
| Time | `time.*` and `session.isOpen` on 5m New York bars across the DST change; a half-day with a calendar |
| Day-anchored | `ta.vwap`, `ta.adr`, `pivotsStandard` on intraday bars with extended hours |
| Secondary interval | 5m main reading 1h and 1D, plain and expression form |
| Secondary symbol | two symbols, same interval, one with holes |
| External series | one bound series with `NaN` stretches |
| Alerts | every frequency-relevant pattern: fires on consecutive bars, on the first bar after warm-up, on the last bar |
| Drawings | one per family from task 10's kind table, plus a budget overflow |
| Composition | a single-file multi-export with a private dependency |
| Orders | buy, add, close, reverse |
| Degenerate | `flat`, `gappy`, `zeroVolume` sets with a 10-primitive script |
| Real data | Trend Wizard and MASM on the 3,000 TQQQ bars, expected from the existing oracle |

Bars: 600-2,000 per case. Reuse `fixtures/goldenBars.json`, the bar sets of
task 2 and the TQQQ fixture; store bars once and reference them by name from
cases so the package does not grow by 40 copies. State the added package size
in the PR (budget: under 3 MB unpacked; if over, drop bars to 600 per case).

### 3. Generation and self-check

- `packages/conformance/src/parityPack/generate.ts` (run by
  `pnpm --filter @invinite-org/chartlang-conformance parity:generate`)
  compiles each case, runs it in-process and writes
  `fixtures/parityPack/<id>.json`.
- `parityPack.test.ts` re-runs every case on the three venues of task 4 and on
  alert-runner (cases without `drawings`/`orders`), and compares with the
  committed files through `compareParity`. A drift fails with the instruction
  to regenerate and to add a changeset.
- For the 8 family cases, also compare the committed values with the reference
  formulas of tasks 5-8 where the runtime test fixtures are reachable; if the
  package boundary prevents it, state that the references are enforced in
  `packages/runtime` and the pack inherits them.
- `compareParity` gets its own unit tests (equal, value off by 2e-9, `NaN`
  mismatch, length mismatch, missing slot, extra slot).

### 4. Versioning rule

Expected values change only with a runtime change that alters output. Write in
`packages/conformance/CLAUDE.md`: a regenerated pack requires a changeset that
names the cases and the cause; consumers pin the conformance version together
with the runtime version.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `packages/conformance/src/parityPack/{index,types,compare,cases}.ts` | Create | Pack and helpers |
| `packages/conformance/src/parityPack/scripts/*.chart.ts` | Create | ~40 case sources |
| `packages/conformance/src/parityPack/generate.ts` | Create | Generator |
| `packages/conformance/src/parityPack/*.test.ts` | Create | Self-check, helper tests |
| `packages/conformance/fixtures/parityPack/*.json` | Create | Expected values |
| `packages/conformance/package.json`, `tsup` config | Modify | Subpath export, files |
| `packages/conformance/README.md` (≤ 100 lines), `CLAUDE.md` | Modify | Usage, versioning rule |
| `docs/` integrator page, `skills/chartlang-setup/` | Modify | How a host proves parity |

## Gates

`pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm conformance`,
`pnpm docs:check`, `pnpm readme:check`, `pnpm skills:gate`.

## Changeset

`parity-pack.md`: `minor` for `@invinite-org/chartlang-conformance`.

## Acceptance Criteria

- `import { parityPack } from "@invinite-org/chartlang-conformance/parity-pack"`
  works from the built package (checked by a test that imports from `dist`).
- ~40 cases, each self-contained, each with a stated purpose.
- All cases pass on in-process, worker, QuickJS and alert-runner.
- `casesFor` filters by feature; `compareParity` is unit-tested.
- Package size stated and within budget.

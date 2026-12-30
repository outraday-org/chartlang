# Reference formulas: harness, moving averages, utility

> **Status: TODO**

## Goal

Build the reference harness that tasks 6-8 reuse, and check the 13 moving
averages and 15 utility primitives against independently written formulas.

## Prerequisites

Task 1.

## Current Behavior

Each primitive's golden test pins a hash of its own output on
`syntheticBars(100, 42)`. Property tests compare incremental output with a full
recompute that often uses the same kernel from `packages/runtime/src/ta/lib/`
(`smaFloat64`, `emaFloat64`, `computeMa`, …). A formula error shared by both
passes. (C-11)

## Desired Behavior

For every primitive in this task there is a reference function that shares no
code with the implementation, and a test that compares the two bar by bar on
four bar sets.

## Requirements

### 1. Reference rules

Files: `packages/runtime/src/ta/__fixtures__/reference/<name>.ref.ts`
(excluded from coverage by the existing `src/**/__fixtures__/**` rule).

- Signature: `(bars: readonly Bar[], ...params) => number[]` (or an object of
  arrays for multi-output primitives), one value per bar, `NaN` where the
  primitive documents no value.
- **No import from `ta/lib/`, from the implementation, or from another
  reference** except the three shared helpers below. A lint-style test
  (`reference/imports.test.ts`) reads every `.ref.ts` and fails on any other
  relative import.
- Naive on purpose: recompute the whole window for every bar. No ring buffers,
  no running sums. Recursive averages (EMA, SMMA, KAMA, McGinley) iterate from
  bar 0 for each output bar or keep one plain loop variable; nothing cleverer.
- The first comment names the source of the formula: the primitive's `@formula`
  JSDoc **and** one public definition (the original author's publication or a
  widely used reference text). Where the two disagree, stop: that is a finding.
- Seeding and warm-up follow the primitive's `@warmup` JSDoc. If the JSDoc does
  not say enough to write the reference without reading the implementation,
  the JSDoc is incomplete: fix the JSDoc (and the generated docs page), then
  write the reference.

Shared helpers in `reference/_shared.ref.ts` (allowed imports): `trueRange`,
`typicalPrice`, `windowOf(values, i, len)`. Keep them under 40 lines.

### 2. Comparison harness

`packages/runtime/src/ta/__fixtures__/reference/compare.ts`:

```ts
export function expectMatchesReference(
    actual: readonly number[],
    expected: readonly number[],
    opts?: { rel?: number; abs?: number; from?: number },
): void;
```

- Defaults `rel = 1e-9`, `abs = 1e-12`.
- `NaN` must match `NaN` exactly, bar for bar. A finite value where the
  reference has `NaN` (or the reverse) is a failure: it means the warm-up
  boundary differs.
- On failure report primitive, parameter set, bar index, both values and the
  five bars before.

Run the implementation through the existing `harness` in
`packages/runtime/src/ta/__fixtures__/runPrimitive.ts`.

### 3. Bar sets

Add to `packages/runtime/src/ta/__fixtures__/syntheticBars.ts` (keep existing
exports and seeds unchanged, the goldens depend on them):

| Name | Content |
|------|---------|
| `syntheticBars(1500, 42)` | existing walk, longer |
| `trendingBars(1500, 7)` | strong drift, so one-sided branches run |
| `choppyBars(1500, 11)` | mean-reverting, many crossings |
| `realBars()` | the 3,000 TQQQ daily bars already in `packages/conformance/fixtures/tradingview-trend-masm/`; copy only if runtime cannot read from conformance, and then as a 500-bar slice |

### 4. Primitives in this task

Test files `packages/runtime/src/ta/_audit/reference.averages.test.ts` and
`reference.utility.test.ts`, table-driven: primitive × parameter sets × bar
sets.

**Moving averages (13):** `sma ema wma vwma hma smma dema tema kama alma lsma
mcginley maRibbon`.

Parameter sets per primitive: length 1, 2, the default, 50, 200, and a length
longer than the bar count (expect all `NaN`, or the documented behaviour). Each
`source` option the primitive accepts (close, hl2, hlc3, ohlc4, …) at the
default length. `offset` where supported (the pattern in
`_audit/optsOffsetAudit.test.ts`). `alma`: offset and sigma variations. `kama`:
fast/slow variations. `maRibbon`: every MA type it can select.

**Utility (15):** `crossover crossunder cross cum nz highest lowest highestbars
lowestbars change rising falling valuewhen barssince median`.

Extra cases: equality on the cross bar (a touch is not a cross, or is, per
JSDoc), ties in `highestbars` / `lowestbars` (which bar wins), `valuewhen` with
occurrence 0, 1, 5 and with no occurrence yet, `barssince` before the first
true, `cum` with `NaN` in the input, `nz` with `NaN` and `±Infinity`.

### 5. Fixing what it finds

- **Value differs**: decide which side is right from the public definition.
  If the implementation is wrong, fix it, re-pin its golden hash, add a unit
  test with three hand-computed bars, write a changeset that names the
  primitive and says from which bar the output changes. Output changes
  invalidate stored alert snapshots in the Data API for that primitive; say so
  in the changeset.
- **Warm-up boundary differs**: also compare with
  `packages/compiler/src/analysis/taWarmup.ts` and
  `packages/conformance/src/warmupAudit.test.ts`; all three must agree.
- **Definition is ambiguous** (several accepted variants, for example the EMA
  seed): the JSDoc must state the variant; the reference follows the JSDoc;
  record the choice as `refuted` with a note.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `packages/runtime/src/ta/__fixtures__/reference/*.ref.ts` | Create | 28 references + `_shared.ref.ts` |
| `packages/runtime/src/ta/__fixtures__/reference/compare.ts` | Create | Comparison |
| `packages/runtime/src/ta/__fixtures__/reference/imports.test.ts` | Create | Independence check |
| `packages/runtime/src/ta/__fixtures__/syntheticBars.ts` | Modify | Three bar sets |
| `packages/runtime/src/ta/_audit/reference.averages.test.ts` | Create | 13 primitives |
| `packages/runtime/src/ta/_audit/reference.utility.test.ts` | Create | 15 primitives |
| `packages/runtime/src/ta/<name>.ts` (+ golden) | Modify | Only for defects |
| `packages/runtime/CLAUDE.md`, `packages/runtime/src/ta/lib/CLAUDE.md` | Modify | Reference rules |

## Gates

`pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm docs:check`, `pnpm docs:gate`,
`pnpm skills:gate` (if JSDoc changes), `pnpm conformance`,
`pnpm --filter @invinite-org/chartlang-host-quickjs build:dispatcher` after any
runtime change.

## Changeset

`audit-ta-averages-utility.md`: `patch` for `@invinite-org/chartlang-runtime`
(and the two hosts) per fixed primitive. None if every primitive matches.

## Acceptance Criteria

- 28 primitives match their reference on four bar sets for every parameter set,
  within 1e-9 relative, with identical `NaN` positions.
- `imports.test.ts` proves no reference imports the implementation.
- Every JSDoc is sufficient to write its reference from.
- Each difference has a `FINDINGS.md` row; C-11 gets a progress note
  ("28 of 101").
- Coverage 100% in `packages/runtime`.

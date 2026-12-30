# Degenerate bars, history re-seed, snapshot resume

> **Status: TODO**

## Goal

All 101 `ta.*` primitives behave in a defined way on bad input, and give the
same answer whether the history arrives at once, in pieces, again, or after a
snapshot restore.

## Prerequisites

Task 8 (all references exist; `zeroDenominator.test.ts` covers three families).

## Current Behavior

- Golden bars have no zero-volume bars, gaps or `NaN`. (C-14)
- Cross-cutting tests exist: `packages/runtime/src/ta/nanTick.test.ts`,
  `nonFiniteBranches.test.ts`.
- `packages/runtime/src/ta/persistence.ts` persists `sma`, `ema`, `rsi` and
  support/resistance zones. Scripts using anything else are "lossy" in
  alert-runner and are re-warmed. Nothing proves that a restored exact script
  equals a replay beyond one EMA script in the Data API. (C-15)

## Desired Behavior

One table-driven audit per concern, each iterating the registry
(`packages/runtime/src/ta/registry.ts`) so a new primitive is included
automatically or the test fails.

## Requirements

### 1. Registry-driven table

`packages/runtime/src/ta/_audit/primitiveTable.ts` (test support, under
`_audit/`; if coverage counts it, move to `__fixtures__/`): one entry per
registry name with a call thunk using default parameters and a list of its
output fields. A test asserts the table's keys equal the registry's keys.
Reuse the list that `packages/conformance/src/warmupAudit.test.ts` already
maintains if it can be imported without a dependency cycle; do not keep two
lists.

### 2. Degenerate input (C-14)

`_audit/degenerateBars.test.ts`, all 101 × these sets:

| Set | Content | Rule |
|-----|---------|------|
| `flat` | O=H=L=C, volume 0, 300 bars | no `Infinity`; finite or `NaN` as in the policy table |
| `zeroVolume` | normal prices, volume 0 | same |
| `oneBar`, `twoBars` | 1 and 2 bars | no throw; `NaN` until warm-up |
| `nanClose` | one bar with `close = NaN` at index 150 | defined recovery: either `NaN` for a bounded number of bars then finite again, or documented "poisoned until re-seed"; **never silent garbage** |
| `nanVolume` | one bar with `volume = NaN` | same |
| `negativePrice` | prices crossing zero (futures spreads) | no throw; `log`-based primitives give `NaN`, not `-Infinity` |
| `hugePrice`, `tinyPrice` | × 1e9 and × 1e-9 | scale-invariant primitives stay within 1e-6 relative of the unscaled output; others finite |
| `duplicateTime` | two bars with the same time | whatever `createScriptRunner` documents: reject, replace, or accept; test through the runner |
| `outOfOrder` | one bar earlier than its predecessor | same |
| `badOhlc` | high < low on one bar | no throw, no `Infinity` |

For `nanClose`: a window primitive (`sma`) must be finite again after `len`
bars; a recursive one (`ema`, `rsi`, `obv`, `cum`) is where "poisoned forever"
hides. Decide per primitive from its JSDoc; if the JSDoc is silent, the rule is
the one Pine users expect: `NaN` input is skipped by cumulative primitives and
propagates through window primitives while it is in the window. Write the rule
into the JSDoc of each affected primitive and into
`packages/runtime/CLAUDE.md`. Changing a primitive from poisoned to recovering
is a behaviour change with a changeset.

Parameter abuse, through `createScriptRunner` with a compiled script: length 0,
negative, non-integer (14.5), `NaN`, larger than `maxLookback`. Each gives a
diagnostic with a stable code or a documented coercion; none hangs or throws an
untyped error.

### 3. Delivery order equivalence

`_audit/deliveryEquivalence.test.ts`, all 101 through `createScriptRunner`
with one generated script per primitive (plot every output field):

- `history(all)` = `history(first 400)` + `close` × rest
- = `history` in chunks of 1, 7, 250
- = `history(300)` then `history(all)` (re-seed)

Compare per plot slot as in task 4. A difference in re-seed is state that
survives a reset: fix in the primitive's state handling or in
`packages/runtime/src/stateStore.ts`.

Ticks are out of scope (X-1). Keep `nanTick.test.ts` as is.

### 4. Snapshot resume (C-15)

`_audit/snapshotResume.test.ts`:

- **Exact set** (`sma`, `ema`, `rsi`, `supportResistanceZones`, and `state.*`):
  for cut points 1, `len − 1`, `len`, `len + 1`, 500 and `n − 1`: run to the
  cut, snapshot, restore into a fresh runner, continue; the remainder must be
  bit-identical (not 1e-9) to an uninterrupted run. Parameter sets from task 5.
- **Snapshot hygiene**: a snapshot is plain data (`structuredClone` round trip
  and `JSON` round trip both restore, or the documented one does); restoring
  into a runner with different inputs, a different script hash, or different
  buffer capacity is refused with the documented `SnapshotError` code
  (`state-snapshot-capacity-mismatch` and the others in
  `packages/runtime/src/persistentStateStore.validate.ts`).
- **Lossy set** (everything else): `snapshotFidelityOf`
  (`@invinite-org/chartlang-alert-runner`) must report lossy for a script using
  each of the other 97 primitives. A primitive that is reported exact but is
  not in `persistence.ts` would resume with empty state: that is the defect
  this check exists for. Put this check in
  `packages/alert-runner/src/fidelity.test.ts`, iterating the registry.

### 5. Warm-up agreement

For each primitive: the first bar with a finite value on `syntheticBars`
(observed) ≤ `resolveWarmup` for a script using only it (declared), and the
reference of tasks 5-8 agrees with the observed bar. `warmupAudit.test.ts`
already compares declared and observed; extend it rather than adding a second
test, and add the "fully warm" check for recursive averages only where the
existing audit has none.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `packages/runtime/src/ta/_audit/primitiveTable.ts` | Create | One list of 101 |
| `packages/runtime/src/ta/_audit/degenerateBars.test.ts` | Create | Bad input |
| `packages/runtime/src/ta/_audit/deliveryEquivalence.test.ts` | Create | Event orders |
| `packages/runtime/src/ta/_audit/snapshotResume.test.ts` | Create | Resume = replay |
| `packages/runtime/src/ta/_audit/zeroDenominator.test.ts` | Modify | Now all 101, via the table |
| `packages/alert-runner/src/fidelity.test.ts` | Modify | Lossy for the other 97 |
| `packages/conformance/src/warmupAudit.test.ts` | Modify | Three-way agreement |
| `packages/runtime/src/ta/*.ts` (+ JSDoc, goldens) | Modify | NaN rule, defects |
| `packages/runtime/CLAUDE.md`, `packages/alert-runner/CLAUDE.md` | Modify | NaN rule, fidelity rule |
| `skills/chartlang-coding/SKILL.md` | Modify | NaN rule for authors, if it changes |

## Gates

`pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm conformance`,
`pnpm docs:check`, `pnpm docs:gate`, `pnpm skills:gate`, `pnpm bench:ci`,
`build:dispatcher`.

## Changeset

`audit-ta-degenerate-resume.md`: `minor` for `@invinite-org/chartlang-runtime`
if any primitive's `NaN` handling changes, else `patch`; `patch` for hosts and
alert-runner.

## Acceptance Criteria

- Four audits iterate the registry; adding a primitive without a table entry
  fails.
- No primitive returns `Infinity` or throws on any degenerate set.
- Every primitive has a written `NaN` rule and a test for it.
- Delivery orders agree for all 101.
- Exact-set resume is bit-identical at every cut; every other primitive is
  reported lossy.
- C-14, C-15 `fixed`.

# Reference formulas: oscillators

> **Status: TODO**

## Goal

Check the 22 momentum and oscillator primitives against independent reference
formulas, starting with the three that have the thinnest tests.

## Prerequisites

Task 5 (harness, rules, bar sets). Read its sections 1, 2 and 5; they apply
unchanged.

## Current Behavior

See task 5. In addition, `fisher`, `klinger` and `rvgi` have two property tests
each, and `klinger`'s only check finite-or-NaN and determinism. (C-12)

## Desired Behavior

All 22 primitives match a reference on four bar sets, every output field
included.

## Requirements

### 1. Primitives

Test file `packages/runtime/src/ta/_audit/reference.oscillators.test.ts`;
references in `packages/runtime/src/ta/__fixtures__/reference/`.

Order of work: `fisher`, `klinger`, `rvgi` first, then the rest.

| Primitive | Outputs to compare | Points that usually go wrong |
|-----------|--------------------|------------------------------|
| `rsi` | value | Wilder smoothing seed (SMA of first `len` changes); all-gain and all-loss windows (100 and 0, not NaN) |
| `stoch` | k, d | flat window: high = low (division by zero) |
| `stochRsi` | k, d | nested warm-up: RSI length + stoch length + smoothing |
| `macd` | macd, signal, histogram | signal EMA seeded from the first finite MACD bar |
| `ppo`, `pvo` (pvo is in task 8) | ppo, signal, hist | percent of the slow average; slow average 0 |
| `ao` | value | uses hl2, 5 and 34 |
| `cmo` | value | sum of gains = sum of losses = 0 |
| `momentum`, `roc` | value | `roc` with a zero base |
| `pmo` | pmo, signal | custom smoothing constant 2/len, scaling ×10 |
| `smi` | smi, signal | double smoothing, range 0 |
| `tsi` | tsi, signal | double EMA of change and of absolute change |
| `cci` | value | mean deviation, constant 0.015, zero deviation |
| `williamsR` | value | range 0 |
| `ultimateOsc` | value | three windows, weights 4/2/1, true range 0 |
| `coppock` | value | WMA of the sum of two ROCs |
| `dpo` | value | displacement `len/2 + 1` and which bar it lands on |
| `connorsRsi` | value | streak RSI, percent rank of ROC (strictly less vs less-or-equal) |
| `kst` | kst, signal | four ROC/SMA pairs, weights 1-4 |
| `fisher` | fisher, trigger | clamp to ±0.999, recursion on the previous value, window range 0 |
| `klinger` | kvo, signal | trend sign, cumulative measurement reset on trend change, volume 0 |
| `rvgi` | rvgi, signal | symmetric 4-bar weights (1,2,2,1)/6, range 0 |

For each: parameter sets as in task 5 (length 1 or the minimum the primitive
accepts, 2, default, a long one, longer than the data), every `source` option,
and every MA-type option where the primitive lets the user choose one.

### 2. Bounded outputs

Add property tests (fast-check, as the existing `*.property.test.ts` files do)
for the documented range, on arbitrary finite OHLCV with high ≥ max(open,
close) and low ≤ min(open, close):

- 0 ≤ `rsi`, `stoch.k`, `stoch.d`, `stochRsi.k`, `stochRsi.d`, `connorsRsi`,
  `ultimateOsc` ≤ 100
- −100 ≤ `williamsR` ≤ 0, −100 ≤ `cmo`, `tsi`, `smi` ≤ 100
- `fisher` is finite whenever the window has a non-zero range

Put each in the primitive's existing `.property.test.ts`. A violation by more
than 1e-9 is a defect; a violation within floating-point noise is fixed by a
clamp only if the public definition clamps.

### 3. `fisher`, `klinger`, `rvgi`

Bring each to at least five property tests, the level of the rest of the
family: incremental equals batch, scale behaviour (price × k leaves `fisher`
and `rvgi` unchanged; volume × k scales `klinger` by k), shift invariance where
it holds, determinism, `NaN` positions equal the documented warm-up.

Each gets one unit test with a hand-computed table of at least 8 bars in the
test file, the arithmetic written out in a comment.

### 4. Division by zero policy

List in `packages/runtime/CLAUDE.md` what each primitive in this family returns
when its denominator is 0 (flat window, zero volume). The list is generated
from the tests of this task, not from memory: one table-driven test
(`_audit/zeroDenominator.test.ts`) feeds `flatBars(300)` (open = high = low =
close, volume 0) to all 22 and snapshots finite / `NaN` / constant per output.
An `Infinity` anywhere is a defect. Task 9 extends this test to all 101.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `packages/runtime/src/ta/__fixtures__/reference/*.ref.ts` | Create | 22 references |
| `packages/runtime/src/ta/_audit/reference.oscillators.test.ts` | Create | Comparison |
| `packages/runtime/src/ta/_audit/zeroDenominator.test.ts` | Create | Flat-window policy |
| `packages/runtime/src/ta/{fisher,klinger,rvgi}.{test,property.test}.ts` | Modify | Stronger tests |
| `packages/runtime/src/ta/<bounded>.property.test.ts` | Modify | Range properties |
| `packages/runtime/src/ta/<name>.ts` (+ golden) | Modify | Only for defects |
| `packages/runtime/CLAUDE.md` | Modify | Zero-denominator table |

## Gates

As task 5.

## Changeset

`audit-ta-oscillators.md`: `patch` for `@invinite-org/chartlang-runtime` and
the hosts per fixed primitive; none if all match.

## Acceptance Criteria

- 22 primitives match their reference on four bar sets, all outputs, identical
  `NaN` positions.
- Range properties hold for the ten bounded outputs.
- `fisher`, `klinger`, `rvgi` each have ≥ 5 properties and a hand-computed
  table.
- No `Infinity` on flat bars; the policy table is in `CLAUDE.md`.
- C-12 `fixed`; C-11 note "50 of 101".

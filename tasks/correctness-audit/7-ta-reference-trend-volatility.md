# Reference formulas: trend, stops, volatility, bands

> **Status: TODO**

## Goal

Check the 13 trend/stop primitives and the 14 volatility/band primitives
against independent reference formulas.

## Prerequisites

Task 5. Its sections 1, 2 and 5 apply unchanged. Task 6's
`zeroDenominator.test.ts` is extended here.

## Current Behavior

See task 5. Stops (`psar`, `supertrend`, `chandelier`, `chandeKrollStop`,
`volatilityStop`) are state machines: their goldens pin the output but nothing
checks the flip rule itself.

## Desired Behavior

All 27 primitives match a reference; the stop primitives also satisfy
invariants that hold for any input.

## Requirements

### 1. Trend and stops (13)

Test file `packages/runtime/src/ta/_audit/reference.trend.test.ts`.

| Primitive | Outputs | Points that usually go wrong |
|-----------|---------|------------------------------|
| `aroon`, `aroonOsc` | up, down / osc | window is `len + 1` bars; ties pick the most recent or the oldest extreme |
| `adx`, `dmi` | adx, +di, −di | Wilder smoothing of TR and DM; when +DM = −DM both are 0; ADX seed is the mean of the first `len` DX; TR sum 0 |
| `trix` | trix, signal | triple EMA then 1-bar ROC ×100 (or ×10000, per JSDoc) |
| `vortex` | vi+, vi− | TR sum 0 |
| `trendStrengthIndex` | value | Pearson of close vs bar index; constant close |
| `ichimoku` | tenkan, kijun, spanA, spanB, chikou | displacement: which bar each span is plotted on; future bars |
| `psar` | value, direction | first-bar direction, acceleration cap, SAR may not enter the prior two bars' range, flip bar value |
| `supertrend` | value, direction | band ratchet, flip on close vs band (strict or not), ATR type |
| `chandelier` | long, short | highest high vs highest close option |
| `chandeKrollStop` | long, short | two-stage: p-bar stop then q-bar extreme of it |
| `volatilityStop` | value, direction | flip resets the extreme |

**Invariants** (property tests in each primitive's `.property.test.ts`, on
arbitrary well-formed OHLC):

- `supertrend`, `psar`, `volatilityStop`: in an up state the stop never
  decreases from one bar to the next; in a down state it never increases; a
  change against that rule happens only on a flip bar.
- In an up state the stop is ≤ the bar's low on every non-flip bar for `psar`;
  ≤ close for `supertrend` and `volatilityStop`. Mirror for down.
- `direction` takes only its two documented values after warm-up.
- 0 ≤ `aroon.up`, `aroon.down`, `adx`, `+di`, `−di` ≤ 100.

**`ichimoku` displacement** gets an explicit test: for a bar set with a known
single spike, assert the bar index at which the spike shows in each of the five
outputs. Also check how the leading spans reach the adapter (plot `xShift` /
offset) against the JSDoc.

### 2. Volatility and bands (14)

Test file `packages/runtime/src/ta/_audit/reference.volatility.test.ts`.

| Primitive | Outputs | Points that usually go wrong |
|-----------|---------|------------------------------|
| `stdev` | value | population vs sample (n vs n−1); must equal what `bb` uses |
| `bb`, `bbPercentB`, `bbw` | upper, basis, lower / value | zero width; `%B` with width 0; `bbw` divides by basis |
| `atr` | value | Wilder vs SMA option; first TR uses high − low |
| `adr` | value | day boundary: which bars form a day (see task 8, C-13) |
| `donchian` | upper, basis, lower | includes the current bar or not |
| `keltner` | upper, basis, lower | ATR vs range option, EMA basis |
| `envelope` | upper, basis, lower | percent of basis |
| `chop` | value | log10(sum TR / range) / log10(len); range 0 |
| `ulcerIndex` | value | drawdown from the window's running max, RMS |
| `historicalVolatility` | value | log returns, sample stdev, annualisation factor per interval |
| `rvi` | value | stdev split by direction, smoothing |
| `massIndex` | value | EMA ratio summed over 25; range 0 |

Band order invariant (property): `lower ≤ basis ≤ upper` for `bb`, `keltner`,
`donchian`, `envelope` whenever all three are finite.

`historicalVolatility`: test the annualisation factor on a daily and on a 5m
interval through `createScriptRunner` (the factor depends on the stream's
interval), not only through the bare primitive.

### 3. Rolling-sum drift

`stdev`, `bb` and others keep running sums. On `syntheticBars(20_000, 42)` with
prices near 1e6 and near 1e-4 (two scaled copies), compare the incremental
output at the last 100 bars with the naive reference. Tolerance stays 1e-9
relative for the 1e-4 set; for the 1e6 set record the measured error. If it
exceeds 1e-7, the rolling variance needs a compensated or periodically
recomputed sum: fix in `packages/runtime/src/ta/lib/rollingStddev.ts`, and
check the negative-variance clamp (a tiny negative under the square root must
give 0, not `NaN`).

### 4. Zero denominators

Extend `_audit/zeroDenominator.test.ts` with these 27 and add their rows to the
table in `packages/runtime/CLAUDE.md`.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `packages/runtime/src/ta/__fixtures__/reference/*.ref.ts` | Create | 27 references |
| `packages/runtime/src/ta/_audit/reference.trend.test.ts` | Create | 13 primitives |
| `packages/runtime/src/ta/_audit/reference.volatility.test.ts` | Create | 14 primitives |
| `packages/runtime/src/ta/_audit/rollingDrift.test.ts` | Create | Long-run drift |
| `packages/runtime/src/ta/_audit/zeroDenominator.test.ts` | Modify | 27 more |
| `packages/runtime/src/ta/<name>.property.test.ts` | Modify | Invariants |
| `packages/runtime/src/ta/<name>.ts`, `lib/rollingStddev.ts` (+ goldens) | Modify | Only for defects |
| `packages/runtime/CLAUDE.md` | Modify | Tables |

## Gates

As task 5, plus `pnpm bench:ci` if `lib/rollingStddev.ts` changes.

## Changeset

`audit-ta-trend-volatility.md`: `patch` for `@invinite-org/chartlang-runtime`
and the hosts per fixed primitive; none if all match.

## Acceptance Criteria

- 27 primitives match their reference on four bar sets, all outputs.
- Stop ratchet and band-order invariants hold.
- The `ichimoku` displacement test names the bar for each output.
- Rolling drift measured and within the stated bounds, or fixed.
- No `Infinity` on flat bars for these 27.
- C-11 note "77 of 101".

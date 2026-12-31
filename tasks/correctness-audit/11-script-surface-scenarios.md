# Script surface scenarios

> **Status: TODO**

## Goal

Every script-facing feature outside `ta.*` and `draw.*` has a conformance
scenario and edge-case tests: inputs, state, time accessors, plot styles,
colours, history indexing, the remaining namespaces.

## Prerequisites

Task 2.

## Current Behavior

Scenarios live in `packages/conformance/src/scenarios/*.scenario.ts` (270
files, 268 in `ALL_SCENARIOS`). By grep there is none for:

- **Inputs** float, bool, string, enum, color, source, symbol, session (C-17).
  13 kinds exist in `packages/core/src/input/input.ts`; resolution is in
  `packages/runtime/src/inputs/resolveInputs.ts`.
- **State** bool, string, color, boolSeries, stringSeries, tick.float,
  tick.bool, tick.string (C-18). Code in `packages/runtime/src/state/`.
- **Time** dayofmonth, minute, second, timestamp, now, timeClose (C-19). Code
  in `packages/runtime/src/time-accessors/`.
- **Plots** step-line, columns, area, filled-band; `label` only through order
  markers; the `barcolor()` helper; `color.*`; `maxBarsBack` (C-20).
  `plotKindCoverage.scenario.ts` claims area, filled-band and label have
  dedicated scenarios.
- `ta.supportResistanceZones` (C-21).

A consumer works around one more: `ta.donchian(...).upper[1]` is said not to
shift (C-22).

## Desired Behavior

A coverage test lists every public member of every script namespace and fails
when one has no scenario. The gaps above are closed.

## Requirements

### 1. Surface coverage test

`packages/conformance/src/surfaceCoverage.test.ts`:

- Enumerate the surface from core's type-level registries (input kinds, plot
  kinds, state kinds, time accessors, `math`, `str`, `color`, `barstate`,
  `syminfo`, `timeframe`, `order`, `runtime`, `request`). Where core has no
  runtime list, use the hover registry that `pnpm hover:check` validates, or
  the generated `skills/chartlang-coding/references/primitives.md`; do not
  write a new list by hand.
- For each member, require at least one scenario whose source mentions it
  (same grep the discovery used). An allow-list with a reason is permitted for
  members covered by a dedicated test elsewhere; each entry names that test.
- Fix the wrong claim in `plotKindCoverage.scenario.ts`.

### 2. Inputs (C-17)

One scenario per missing kind, each asserting the plotted value for the default
and for an override. Then, in
`packages/runtime/src/inputs/resolveInputs.test.ts`, for all 13 kinds:

| Case | Expected |
|------|----------|
| override of the wrong type (string for int) | documented: diagnostic and default, or refusal |
| int given 14.5; `NaN`; `Infinity` | documented coercion or refusal |
| below `min`, above `max` | the runtime does not clamp (decision in `tasks/old/X-timezones-and-warmup/README.md`); assert that, and that `resolveWarmup` uses the same value |
| enum value not in the options | refusal or default, per JSDoc |
| unknown input key | ignored with a diagnostic |
| `source` input for each allowed source | reads the right bar field |
| `session` string malformed | diagnostic |
| `symbol` / `interval` inputs used in `request.security` | appear in `manifest.requestedFeeds` (the blank-interval fix must stay) |
| `externalSeries` unbound, bound to a shorter series, bound with `NaN` | per JSDoc |

`validateAlertInputs` (`@invinite-org/chartlang-alert-runner`) must accept and
refuse the same values as `resolveInputs`: one table, run through both.

### 3. State (C-18)

Scenarios for the eight kinds. Then properties in
`packages/runtime/src/state/`:

- A `state.*` scalar written on bar `i` is read on bar `i+1`; a series kind
  returns the value of `n` bars ago for `[n]` up to its capacity and `NaN` /
  the documented default beyond.
- `state.tick.*` resets at each new bar and persists across ticks of one bar.
  (Tick delivery itself is X-1; test the store directly.)
- `state.array` / `state.map`: capacity limits, deletion, iteration order
  stable across a snapshot round trip.
- Slot identity: two `state.int(0)` calls on different lines are independent;
  the same line inside a bounded loop gets one slot per iteration, or the
  compile error the compiler documents.

### 4. Time (C-19)

Scenarios for the six accessors on `intraday-ny`, each asserting values around
the DST change and around midnight. `time.now()` needs an injected clock: check
how the runner takes it and that two hosts given the same clock agree.
`time.timeClose` for 1M and 1W bars and for a half-day session with a session
calendar (pattern: `createScriptRunner.sessionCalendar.test.ts`).

### 5. Plots and colours (C-20)

- Scenarios for step-line, columns, area, filled-band, label, `barcolor()`.
- For every plot kind: per-bar colour, `NaN` gaps (a gap is kept, not joined),
  `xShift` positive and negative, style overrides, a named pane, z-order
  relative to drawings. The emitted plot state is what is asserted; rendering
  belongs to adapters.
- `color.*`: every helper against hand values (rgb, hex with and without
  alpha, transparency 0 and 100, `color.new` on a named colour, gradient ends
  and midpoint, invalid hex).
- `maxBarsBack`: a script that reads `close[N]` with N from an input larger
  than the compiled bound gets the documented diagnostic, not a wrong value.

### 6. History indexing (C-22)

Reproduce in `packages/runtime/src/seriesView.test.ts` or a new compiled-script
test: `ta.donchian(20).upper[1]` vs `ta.highest(high, 20)[1]`, and the same for
one field of `bb`, `macd`, `ichimoku`, `supertrend`. If a field of a
multi-output primitive ignores the index or returns the current value, fix it
in the series view / compiler lowering, and check that `maxLookback` and
`warmup` count the index. If it works, mark C-22 `refuted` and tell the Data
API task (20) that its workaround can go.

Also: `series[0]` equals the series; `[n]` with n negative, non-integer, `NaN`,
beyond history; indexing a `request.security` result; indexing a dependency's
output.

### 7. Remaining namespaces

`math.*` and `str.*` were covered by earlier task folders; confirm with the
surface test and add only what it reports. `ta.supportResistanceZones` gets a
conformance scenario on `daily-2000` (C-21). `order.*`: one scenario per call
with position checks after each bar (buy, add, sell part, close, reverse),
asserting `order.position`.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `packages/conformance/src/surfaceCoverage.test.ts` | Create | No member without a scenario |
| `packages/conformance/src/scenarios/*.scenario.ts` | Create | ~35 scenarios; register in `ALL_SCENARIOS` |
| `packages/conformance/src/scenarios/plotKindCoverage.scenario.ts` | Modify | Correct the claim |
| `packages/runtime/src/inputs/resolveInputs.test.ts` | Modify | Input table |
| `packages/alert-runner/src/inputs.test.ts` | Modify | Same table |
| `packages/runtime/src/state/*.property.test.ts` | Create/modify | State properties |
| `packages/runtime/src/seriesView.test.ts` or compiled test | Modify | C-22 |
| `packages/conformance/report/` | Modify | Regenerated report |
| runtime / compiler sources, JSDoc, `CLAUDE.md`, skills | Modify | Only for defects |

Keep each scenario file small; group by feature (`inputFloat`, `stateBool`, …)
following the naming already in the folder.

## Gates

`pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm conformance`,
`pnpm conformance:check`, `pnpm docs:check`, `pnpm hover:check`,
`pnpm skills:gate`, `build:dispatcher`.

## Changeset

`audit-script-surface.md`: `patch` for `@invinite-org/chartlang-conformance`;
`patch` or `minor` for runtime / compiler per fix (a C-22 fix that changes
compiled output is `minor` for the compiler and gives recompiled scripts a new
hash; say so).

## Acceptance Criteria

- The surface test enumerates the namespaces from an existing registry and
  passes with an allow-list of named tests only.
- All gaps C-17 to C-21 have scenarios; the committed report shows the new
  count.
- Input validation is one table shared by runtime and alert-runner.
- C-22 `fixed` or `refuted` with the test named.
- Coverage 100% in touched packages.

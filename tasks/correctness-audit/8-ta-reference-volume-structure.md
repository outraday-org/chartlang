# Reference formulas: volume, volume profiles, pivots and structure

> **Status: TODO**

## Goal

Check the remaining 24 primitives: 15 volume, 4 volume profile, 5 pivot and
structure. Settle on which day `ta.vwap` and `ta.adr` reset.

## Prerequisites

Task 5 (sections 1, 2, 5 apply). Task 7 for `zeroDenominator.test.ts`.

## Current Behavior

See task 5. Additionally:

- `../invinite-data-api/docs/alerts.md` states that `ta.vwap` and `ta.adr`
  still reset on the UTC day. Since the timezone release, `time.*`,
  `session.isOpen` and `ta.sessionVolumeProfile` follow `syminfo.timezone`.
  (C-13)
- Volume-profile goldens are JSON fixtures whose expected values have no
  recorded origin.
- `ta.supportResistanceZones` has one property test.
- The runtime reads `bar.vwap ?? hlc3` for VWAP
  (`packages/runtime/src/request/streamBars.vwap.test.ts`); both consumers
  strip `bar.vwap`.

## Desired Behavior

All 24 match a reference. Day-anchored primitives reset on the exchange day
when a timezone is supplied and on the UTC day otherwise, and the JSDoc says
so.

## Requirements

### 1. Volume (15)

Test file `packages/runtime/src/ta/_audit/reference.volume.test.ts`.

| Primitive | Points that usually go wrong |
|-----------|------------------------------|
| `vol` | pass-through; colour by up/down if it emits one |
| `vwap` | reset boundary; bar price source (`bar.vwap` vs hlc3); bands if any; first bar of the day; zero volume day |
| `anchoredVwap` | anchor bar included; anchor before the first bar; anchor in a gap |
| `obv` | close unchanged adds 0; first bar value |
| `adl` | high = low (multiplier 0, not NaN) |
| `bop` | high = low |
| `cmf` | volume sum 0 |
| `chaikinOsc` | EMA 3/10 of ADL |
| `mfi` | typical price unchanged; negative flow 0 (100, not NaN) |
| `netVolume` | sign on equal close |
| `pvo` | volume EMA 0 |
| `pvt` | previous close 0 |
| `eom` | volume 0, range 0; the scale constant |
| `nvi`, `pvi` | start value (1 or 1000 per JSDoc); volume equal to the previous |

Every volume primitive also runs on `zeroVolumeBars` (normal prices, volume 0
throughout) and `sparseVolumeBars` (every third bar has volume 0): finite or
documented `NaN`, never `Infinity`. Add both to `zeroDenominator.test.ts`.

### 2. Day boundary (C-13)

Reproduce in `packages/runtime/src/ta/vwap.sessionDay.test.ts`: 5m bars for two
New York sessions with `symInfo.timezone = "America/New_York"`, including bars
between 19:00 and 20:00 ET (after 00:00 UTC in winter). Assert where `ta.vwap`
resets. Do the same for `ta.adr` and any other primitive that groups by day
(grep `dayStart`, `86400`, `86_400_000`, `utcDay` in `packages/runtime/src/ta`).

If the reset is on the UTC day while a timezone is set: fix it with the helper
that `ta.sessionVolumeProfile` uses since task 3 of
`tasks/old/X-timezones-and-warmup/` (look in `packages/runtime/src/time-accessors/`;
do not write a second day-start function). Without a timezone, behaviour stays
UTC. This changes output for US intraday scripts with extended-hours bars: say
so in the changeset, re-pin goldens, and note that Data API snapshots for
`vwap` scripts are lossy anyway (not in the persisted set).

Then decide the price source: with `bar.vwap` present the runtime uses it;
consumers strip it so chart, server and alerts agree. Keep the runtime as is
unless the reference comparison shows an error; record I-2 as the place where
the consumer side is checked (task 16).

### 3. Volume profiles (4)

`anchoredVolumeProfile`, `fixedRangeVolumeProfile`, `sessionVolumeProfile`,
`visibleRangeVolumeProfile`. Test file `reference.volumeProfile.test.ts`.

Reference: for each bar in the range, spread its volume over the price buckets
its high-low range touches, by the rule the JSDoc states (uniform over the
range, or all at close, or split up/down by bar direction). Check:

- sum of all bucket volumes equals the sum of bar volumes in the range
  (property test, relative 1e-9);
- point of control is the bucket with the largest volume, tie rule per JSDoc;
- value area: starts at the POC and grows until the stated share (70%) is
  reached, growth rule per JSDoc; value-area low ≤ POC ≤ value-area high;
- bucket edges: a bar whose high equals a bucket edge; a bar with high = low; a
  range with a single price (all bars flat);
- row count option at 1, 2, the default and the maximum.

Regenerate the JSON golden fixtures from the reference once the two agree, and
record in each fixture's header how it was produced.

### 4. Pivots and structure (5)

`williamsFractal zigZag pivotsHighLow pivotsStandard supportResistanceZones`.
Test file `reference.structure.test.ts`.

- **No look-ahead.** Property for all five: the output at bar `i` computed from
  bars `0..i` equals the output at bar `i` of a run over `0..n` for the values
  the primitive reports *as of bar i* (confirmed pivots appear `right` bars
  late, never earlier). A pivot that changes after confirmation is a defect,
  except the last unconfirmed `zigZag` leg, which must be flagged as such.
- `pivotsHighLow`: equal highs inside the window (which one is the pivot, or
  none); `left`/`right` of 1 and of 20.
- `pivotsStandard`: each type (classic, fibonacci, woodie, camarilla, DeMark if
  present) against its textbook formula; the period boundary (day/week/month)
  uses the exchange day (same rule as section 2).
- `zigZag`: deviation exactly at the threshold; depth 1.
- `supportResistanceZones`: bring to ≥ 4 properties (no look-ahead,
  determinism, zones do not overlap or overlap only as documented, zone bounds
  ordered low ≤ high, scale invariance under price × k). A naive reference is
  required only for the pivot-clustering core; state in the test header which
  options are covered by the reference and which by properties only.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `packages/runtime/src/ta/__fixtures__/reference/*.ref.ts` | Create | 24 references |
| `packages/runtime/src/ta/_audit/reference.{volume,volumeProfile,structure}.test.ts` | Create | Comparisons |
| `packages/runtime/src/ta/vwap.sessionDay.test.ts` | Create | Day boundary |
| `packages/runtime/src/ta/_audit/zeroDenominator.test.ts` | Modify | Volume cases |
| `packages/runtime/src/ta/lib/volume-profile/` fixtures | Modify | Regenerated, origin recorded |
| `packages/runtime/src/ta/{vwap,adr,…}.ts` (+ goldens, JSDoc) | Modify | Day boundary, defects |
| `packages/runtime/CLAUDE.md`, `docs/` generated primitive pages | Modify | Day rule |

## Gates

As task 5, plus `pnpm docs:gate` and `pnpm docs:committed:check` for changed
JSDoc.

## Changeset

`audit-ta-volume-structure.md`: `minor` for `@invinite-org/chartlang-runtime`
if the day boundary changes (behaviour change for intraday scripts), else
`patch`; `patch` for the hosts.

## Acceptance Criteria

- 24 primitives match their reference; volume conservation and value-area
  properties hold.
- `ta.vwap`, `ta.adr` and `pivotsStandard` reset on the exchange day when a
  timezone is set; a test with a 19:30 ET bar proves it.
- No structure primitive looks ahead.
- C-13 `fixed` or `refuted`; C-11 `fixed` ("101 of 101").

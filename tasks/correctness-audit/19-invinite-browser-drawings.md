# invinite: script output in the browser

> **Status: TODO**

> **Repo: `../invinite`.** `AD` =
> `src/components/trading-chart/chartlang-adapter`.

## Goal

A real browser shows script drawings and plots where they belong: every
drawing family, every plot kind, on linear and log panes, in sub-panes, after
pan, zoom and symbol change.

## Prerequisites

Task 17 (descriptor tables are right, so this task checks pixels only).

## Current Behavior

- `e2e/trading-chart/scripts.e2e.ts` is the chartlang browser suite: 32
  results in its last certificate, 13 fixture scripts in
  `e2e/trading-chart/fixtures/scripts/`. Script drawings have one test.
  `drawings-create.e2e.ts` and `drawings-edit.e2e.ts` cover drawings the user
  makes by hand. (I-14)
- Documented: circles are round only when the live zoom matches a nominal
  frame; `table` is laid out at paint time and truncated at a maximum cell
  count; with fewer than 2 candles no drawings appear. (I-15)
- The chart is a custom WebGL + Canvas2D renderer; overlays paint in
  `src/components/trading-chart/overlay/lane-overlay-painter.ts`.
- Open items from the earlier certification:
  `tasks-julian/todo-0/old/X-trading-chart-browser-certification/FOLLOW-UPS.md`
  (FU-9.x, FU-11.x), among them TC-F77 (instances beyond `min(cores, 8)` stay
  queued) and TC-F81 (50-plot script stalls the main thread ~150 ms).

## Desired Behavior

A browser test per drawing family and per plot kind that asserts position from
data, not from a screenshot alone.

## Requirements

### 1. How to assert position

Do not rely on full-page screenshots; they break on any style change. Use the
probe the existing e2e suite uses to read chart geometry (search
`scripts.e2e.ts` and the trading-chart e2e helpers for the test hook that
exposes price → y and time → x; if none exists, add a read-only hook behind the
existing e2e flag that returns, for the active lane: the price and time scale
functions, and the list of painted overlay primitives with their pixel
vertices). Then each test asserts:

```
|painted.x − timeToX(anchor.time)| ≤ 1 px
|painted.y − priceToY(anchor.price)| ≤ 1 px
```

One screenshot per family is attached to the report for humans, not compared.

### 2. Fixture scripts

Generate fixtures from chartlang's parity pack (drawing cases, one per family)
instead of writing new ones by hand: a small script under `e2e/trading-chart/`
writes each case's source into `fixtures/scripts/` and its expected final
drawings next to it. The e2e bars come from the suite's existing deterministic
candle fixture; expected anchors are therefore computed by running the script
in-process on those candles in the test's setup (Node side), not taken from
the pack's own bars.

### 3. Drawing families

One test per family (lines, boxes/shapes, curves, freehand, annotations,
channels, fibonacci, gann, pitchforks, harmonic patterns, elliott, cycles,
containers, table), each covering every kind of the family in one script:

1. Load the script; wait for the runner to settle.
2. Assert vertex positions as in section 1 for every kind.
3. Pan left by half a screen, zoom in 2×, zoom out 4×; re-assert. Anchors
   outside the viewport must clip, not vanish, when the shape still crosses the
   view (a long line with both ends off-screen).
4. Switch to a log pane; re-assert with the log scale.
5. Change the symbol and back; no drawing of the first symbol remains while the
   second is shown; after returning the set equals the first.
6. Remove the script; zero overlay primitives remain.

Specific checks from I-15:

- Circles and ellipses: at three zoom levels the painted radius in x and in y
  matches the anchors' data distance; if a circle is defined in pixels, it is
  round at all three. Fix the nominal-frame dependence or document which of the
  two the kind means.
- `table`: at the maximum cell count and one above; the truncation is reported
  through the diagnostic surface of task 17.
- A symbol with 1 candle and with 2 candles: drawings appear from 2; with 1 the
  script still runs and shows its plots.
- Text: a label at the right edge and at the top edge stays inside the lane.
- z-order between two overlapping filled drawings and a line, per the rule
  fixed in task 17.

### 4. Plot kinds

One test with a script that emits all 17 plot kinds across a main pane and a
sub-pane. Assert for each kind, at five bars: the painted y of the series
equals `priceToY(value)` within 1 px; a `NaN` gap paints nothing at that bar;
per-bar colour at two sampled bars (read from the overlay primitive list, not
from pixels); `xShift` moves the series by that many bar widths. Repeat on a
log pane for the kinds where task 17 implemented projection.

### 5. Load and limits

- TC-F77: open more script instances than `min(cores, 8)` in one layout; every
  instance eventually computes, or the ones that do not say why in the UI. A
  silent queue forever is the defect; check whether the colleague's change
  (slot limit removed, see `chartlang-live-bar-fixes/README.md`, "Why No Pool")
  is on this branch and re-test.
- TC-F81: a 50-plot script; measure the longest main-thread task while it
  loads (the suite's existing performance helper, or `PerformanceObserver`
  long-task entries). Record the number. Over 100 ms is a finding for the
  adapter; fix only if the cause is in `AD/` and small (batching layer
  registration), else record `deferred`.

### 6. Browsers

Chromium in the default run. One run of the family tests on WebKit
(`pnpm test:e2e:trading-chart:webkit`); differences are findings.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `e2e/trading-chart/script-drawings.e2e.ts` | Create | 14 family tests |
| `e2e/trading-chart/script-plots.e2e.ts` | Create | 17 plot kinds |
| `e2e/trading-chart/fixtures/scripts/` + generator | Create | From the parity pack |
| e2e helper / read-only geometry hook | Create or extend | Position assertions |
| `AD/chartlang-drawing-decompose.ts`, `overlay/lane-overlay-painter.ts` | Modify | Only for defects |
| `AD/CLAUDE.md` | Modify | Circle rule, table limit |
| `chartlang/tasks/correctness-audit/FINDINGS.md` | Modify | I-14, I-15, new rows |

## Gates

`pnpm run check`, `pnpm test:app`, `pnpm test:e2e:trading-chart`,
`pnpm test:e2e:trading-chart:webkit`.

## Acceptance Criteria

- All 63 drawing kinds are asserted by position in a browser, on linear and
  log panes, after pan, zoom and symbol change.
- All 17 plot kinds are asserted by position.
- Removing a script or changing the symbol leaves no stale drawing.
- Instance-limit and long-task results are recorded; any silent failure is
  fixed.
- I-14, I-15 closed.

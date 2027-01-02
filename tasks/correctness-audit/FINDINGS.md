# Findings register

One row per lead or defect. Tasks update the row they work on and append new
ones. Ids are never reused.

**Status:** `lead` (guess from reading code) · `confirmed` (a test fails for it)
· `refuted` (a test shows it does not happen) · `fixed` · `deferred` (reason and
follow-up named) · `planned elsewhere`.

**Evidence** names the test file once there is one. "read" means the row comes
from reading source on 2026-12-30 and nothing was run.

## chartlang

| Id | Lead | Where | Task | Status | Evidence |
|----|------|-------|------|--------|----------|
| C-1 | Root `pnpm test` enforces no coverage threshold; per-package 100% configs are not run in CI | `vitest.config.ts`, `.github/workflows/ci.yml:99` | 1 | lead | read; root config has no `thresholds` |
| C-2 | `coverage:report` merges nothing on a clean checkout and reports 100% | `scripts/coverage-merge.ts` | 1 | lead | read |
| C-3 | `pnpm conformance` exits 0 when the runner is missing and skips an adapter that fails to import | `scripts/run-conformance.ts:7,139,357` | 1 | lead | read |
| C-4 | `adapters:gate`, `compiler:version:gate`, `docs:snippets` run in `check:content` but not in CI | `.github/workflows/ci.yml` | 1 | lead | read |
| C-5 | Support/resistance test skips silently when the artifact is not built | `packages/alert-runner/src/supportResistanceZones.test.ts:39` | 1 | lead | read |
| C-6 | Seven examples have checked-in build output that may be stale | `examples/scripts/*.chart.js`, `.d.ts`, `.manifest.json` | 1 | lead | read |
| C-7 | No test executes all 240 examples | `packages/cli/src/e2e.test.ts` | 2 | lead | read |
| C-8 | QuickJS cannot load real multi-export and private-dependency bundles; five are pinned as failures | `packages/host-quickjs/src/moduleSourceToScript.ts`, alert-runner fixtures `dep-*` | 3 | lead | read |
| C-9 | QuickJS default of 1 ms per step truncates a replay without an error | `packages/host-quickjs/src/limits.ts` | 3 | lead | read in invinite workaround |
| C-10 | Host parity covers 3 of 101 `ta.*`, on hand-written modules | `packages/host-quickjs/src/integration.test.ts` | 4 | lead | read |
| C-11 | `ta.*` goldens pin own output; no independent reference | `packages/runtime/src/ta/*.golden.test.ts` | 5-8 | lead | read |
| C-12 | `fisher`, `klinger`, `rvgi` have the thinnest tests (2 properties each) | `packages/runtime/src/ta/` | 6 | lead | read |
| C-13 | `ta.vwap` and `ta.adr` reset on the UTC day, not the exchange day | `packages/runtime/src/ta/vwap.ts`, `adr.ts` | 8 | lead | stated in `../invinite-data-api/docs/alerts.md` |
| C-14 | Golden bars contain no zero-volume bars, gaps or NaN | `packages/conformance/fixtures/goldenBars.json` | 9 | lead | read |
| C-15 | Only `sma`, `ema`, `rsi`, zones persist in snapshots; equivalence of resume vs replay untested for the rest | `packages/runtime/src/ta/persistence.ts` | 9 | lead | read |
| C-16 | No per-kind property or golden test for 63 drawing kinds; `drawAll61` covers 61; `fill-between` missing from it | `packages/runtime/src/emit/draw/`, `packages/conformance/src/scenarios/drawAll61.scenario.ts` | 10 | lead | read |
| C-17 | No scenario: inputs float, bool, string, enum, color, source, symbol, session | `packages/conformance/src/scenarios/` | 11 | lead | grep |
| C-18 | No scenario: state bool, string, color, boolSeries, stringSeries, tick.float, tick.bool, tick.string | same | 11 | lead | grep |
| C-19 | No scenario: time dayofmonth, minute, second, timestamp, now, timeClose | same | 11 | lead | grep |
| C-20 | No scenario: plot styles step-line, columns, area, filled-band; `barcolor()`, `color.*`, `maxBarsBack`. `plotKindCoverage.scenario.ts` claims some exist | same | 11 | lead | grep |
| C-21 | `ta.supportResistanceZones` has no conformance scenario | same | 11 | lead | grep |
| C-22 | A history index on a field of a multi-output primitive does not shift (`ta.donchian(...).upper[1]`) | runtime series views | 11 | lead | workaround comment in `../invinite-data-api/src/alerts/indicators/invinite/conditionCodegen.ts` (~302) |
| C-23 | Warm-up feeds all secondary bars first; a higher-timeframe bar picked by open time is visible before it closed (look-ahead) | `packages/alert-runner/src/runner.ts` `warmUp`, `packages/runtime/src/request/alignHtfSeriesToLtf.ts` | 12 | lead | read |
| C-24 | Bench thresholds are loose (`ema`: 1,500 ms for 10,000 bars) | `packages/runtime/src/ta/*.bench.test.ts` | none | deferred | out of scope (performance) |
| C-25 | `request.security` compares symbols exactly; `NASDAQ:AAPL` vs `AAPL` yields NaN and a warning | `packages/runtime/src/request/requestNamespace.ts` | 12 | lead | read |
| C-26 | Snapshot key omits runtime version, timezone, session and calendar | `packages/alert-runner/src/snapshot.ts` `buildStateStoreKey` | 13 | lead | read |
| C-27 | `alert()` ids of named exports get the prefix `export:<name>/`; consumers list them without it | `packages/runtime/src/dep/emissionFilter.ts` | 13 | lead | read |
| C-28 | Alert ids are not in the manifest; consumers read them from compiled text by regex | manifest contract | 13 | lead | `../invinite-data-api/src/alerts/scripts/manifest.ts` |
| C-29 | "Step overshoot" has no structured signal; two consumers match the message text | host-quickjs / alert-runner diagnostics | 13 | lead | read in both consumers |
| C-30 | `alertRunner.test.ts` passes with only 5 compared scenarios | `packages/conformance/src/alertRunner.test.ts` | 13 | lead | read |
| C-31 | Three example templates import `./base-trend.chart` and cannot compile from a single source text | `examples/scripts/` | 2 | lead | invinite TC-F82 |

## invinite

| Id | Lead | Where | Task | Status | Evidence |
|----|------|-------|------|--------|----------|
| I-1 | Native plugins and their `ta.*` mapping are never compared by value | `src/components/trading-chart/indicators/`, `convex/chartConditionAlerts/indicatorChartlangLibrary.lib.ts` | 16 | lead | read |
| I-2 | Native `vwap` / `anchoredVwap` use the feed's bar VWAP; `chartCandleToBar` and `serverCandleToBar` drop it, so scripts use hlc3 | chartlang-adapter | 16 | lead | read |
| I-3 | Server mapping ignores PMO `length2` and SMI `emaLength` | `indicatorChartlangLibrary.lib.ts` | 16 | lead | code comment |
| I-4 | `installed-trend-masm-parity.test.ts` hard-codes eight package versions | `chartlang-editor/` | 16 | lead | read |
| I-5 | The conformance suite is not run against the trading-chart adapter | `chartlang-adapter/` | 17 | lead | read |
| I-6 | On a log pane `histogram` and `columns` stay linear; `fib-speed-fan` and `fib-wedge` labels leave their rays | `project-chartlang-layer.ts` | 17 | lead | adapter `CLAUDE.md` |
| I-7 | Filled drawings paint above stroke-only drawings regardless of `z` | `overlay/lane-overlay-painter.ts` | 17 | lead | adapter `CLAUDE.md` |
| I-8 | `horizontal-histogram` ignores bucket colour; `area` always solid; `step-line` ignores per-bar colour; `xShift` missing for four kinds | `route-plot-to-layer-descriptor.ts` | 17 | lead | adapter `CLAUDE.md` |
| I-9 | All named panes collapse into one sub-pane | adapter | 17 | lead | adapter `CLAUDE.md` |
| I-10 | The saved chart passes no `onLog` / `onDiagnostic`; budget overflow and `unsupported-*` are invisible | `use-chartlang-runner.ts` | 17 | lead | read |
| I-11 | `bar.symbol` and `bar.interval` are empty on the chart, filled on the server | adapter vs `chartlangServerHost.ts` | 18 | lead | read |
| I-12 | The chart passes no ticker, so `request.security` for the chart's own symbol opens an external feed; the server collapses it | `shared/chartlang/security-feed-plan.ts` | 18 | lead | read |
| I-13 | `diffCandleStream` compares only the first and last bars; a correction in the middle is missed | `diff-candle-stream.ts` | 18 | lead | read |
| I-14 | Script drawings have one browser test for 63 kinds | `e2e/trading-chart/scripts.e2e.ts` | 19 | lead | read |
| I-15 | Circles are round only at the nominal zoom; `table` truncates; fewer than 2 candles show no drawings | `chartlang-drawing-decompose.ts` | 19 | lead | adapter `CLAUDE.md` |

## invinite-data-api

| Id | Lead | Where | Task | Status | Evidence |
|----|------|-------|------|--------|----------|
| D-1 | `request.security` is never executed in a worker test | `src/alerts-app/script/worker.test.ts` | 20 | lead | grep |
| D-2 | A higher-timeframe bar can arrive after the lower-timeframe evaluation that a replay would give it (close sweep +8 s vs +10 s) | `src/alerts-app/script/scheduler.ts` | 20 | lead | read |
| D-3 | `barFeed` keeps 64 recent bars per interval; a `1D` script reading `1m` loses bars | `src/alerts-app/script/barFeed.ts` | 20 | lead | read |
| D-4 | No check for lower-timeframe requests | `src/alerts/scripts/manifest.ts` | 20 | lead | read |
| D-5 | Bars lying wholly inside a stream gap are never created or backfilled on a warm runner | `scheduler.ts` `markGap` | 21 | lead | read |
| D-6 | Live daily bars are rolled from extended-hours minutes; stored daily bars may close at 16:00 | `src/alerts-app/bars/provider.ts`, `barFeed.ts` | 21 | lead | read |
| D-7 | After an outage an exact script fires every bar since its watermark; a lossy one only the last 2 bars or 10 minutes | `worker.ts:545-548` | 21 | lead | read |
| D-8 | A split or corrected candle does not invalidate warm runners or snapshots | script pipeline | 21 | lead | read |
| D-9 | Scripts with a non-zero floor run on too little history without a `not-ready` signal | `worker.ts:538` | 21 | lead | read |
| D-10 | A script without any alert is accepted and never fires | `src/alerts/scripts/conditionCheck.ts` | 21 | lead | read |
| D-11 | Warnings (unsupported drawing, NaN fallback of `request.security`) leave no trace for the user | `worker.ts` | 21 | lead | read |
| D-12 | Seven Postgres integration files (38 tests) do not run in CI | `scripts/run-alerts-postgres-suites.ts` | 21 | lead | repo `CLAUDE.md` |
| D-13 | No test compares chart values with alert values on the same bars | — | 22 | lead | grep |

## Planned elsewhere

| Id | Defect | Folder in `../invinite/tasks-julian/todo-0/` | Status |
|----|--------|-----------------------------------------------|--------|
| X-1 | Live ticks differ from a reload (measured) | `chartlang-live-bar-fixes` | fixed there, released 01.01.2027 (runtime 1.22.0) |
| X-2 | `barstate.isconfirmed` false in history (measured) | `chartlang-live-bar-fixes` | fixed there, released 01.01.2027 (runtime 1.22.0) |
| X-3 | Runtime errors name no source line (measured) | `chartlang-live-bar-fixes` | fixed there, released 01.01.2027 (runtime 1.22.0) |
| X-4 | Worker ships an older runtime (measured on 1.8.2) | `chartlang-live-bar-fixes` | fixed there, released 01.01.2027 (runtime 1.22.0) |
| X-5 | `barstate.isrealtime` false before the close (measured) | `script-alert-pre-close-fixes` | planned elsewhere |
| X-6 | Unselected enum symbol refused by the Data API (measured) | `script-alert-pre-close-fixes` | planned elsewhere |
| X-7 | Alerts ignore chart settings and built-in parameters | `alert-chart-settings-link` | planned elsewhere |

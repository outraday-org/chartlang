# Correctness audit: every indicator, drawing and feature, in all three repos

One task list for three repos. It proves with tests that every `ta.*` primitive,
every `draw.*` kind and every script-facing feature computes the right answer,
and that the chart (invinite), the server evaluation (invinite) and the hosted
alerts (invinite-data-api) agree on it. Each task writes the missing tests and
fixes what they expose.

| Repo | Path | Tasks |
|------|------|-------|
| chartlang | `.` | 1-15 |
| invinite | `../invinite` | 16-19 |
| invinite-data-api | `../invinite-data-api` | 20-21 |
| all three | | 22 |

All task files live here, also those that change another repo (same rule as
`tasks/old/X-timezones-and-warmup/`).

## Current State

Found on 2026-12-30 by reading code; nothing below was reproduced unless marked
**measured**. Every lead has an id in [`FINDINGS.md`](./FINDINGS.md).

**chartlang**

- 101 `ta.*` primitives, each with unit, property, golden and bench tests. The
  goldens pin the primitive's own output on 100 synthetic bars; property tests
  compare against the repo's own kernels. The only independent numeric reference
  is the Trend Wizard / MASM oracle. A wrong formula would pass.
- 63 `draw.*` kinds with 6-9 unit cases each. Property, golden and bench tests
  exist only for the shared `pushDrawing`. `drawAll61.scenario.ts` covers 61.
- 240 example scripts are compiled and imported (`packages/cli/src/e2e.test.ts`)
  but only about a dozen are ever executed.
- Host parity (`packages/host-quickjs/src/integration.test.ts`) covers 3 of 101
  `ta.*` on hand-written modules with 10 bars.
- `packages/host-quickjs/src/moduleSourceToScript.ts` loads only a lone
  `export { x as default }`. Five composition bundles are pinned as load
  failures in alert-runner tests.
- No conformance scenario for 8 input kinds, 8 state kinds, 6 time accessors,
  4 plot styles, `barcolor()`, `color.*`, `maxBarsBack` and
  `ta.supportResistanceZones`.
- Gates: root `pnpm test` runs `vitest.config.ts`, which sets no coverage
  thresholds (**measured**: read on 2026-12-30); the 100% thresholds sit in
  per-package configs that CI does not run. `scripts/run-conformance.ts` exits 0
  when the runner is missing. `adapters:gate`, `compiler:version:gate` and
  `docs:snippets` are not in `.github/workflows/ci.yml`.
- The working tree carries uncommitted work (two changesets:
  `bundle-history-capacity`, `stateful-primitive-alias`). Task 1 starts from a
  tree where that work is committed or stashed by its owner.

**invinite** (working tree, branch `wip-2026-12-29-3`)

- 89 native TypeScript indicator plugins draw the chart; a separate mapping
  (`convex/chartConditionAlerts/indicatorChartlangLibrary.lib.ts`, 83 real
  entries) computes the same indicators with `ta.*` on the server. No test
  compares the two by value.
- The chartlang conformance suite is not run against the trading-chart adapter.
- Script drawings have one browser test; the 63 kinds are checked as geometry in
  unit tests only.

**invinite-data-api**

- `request.security` is never executed in a worker test (empty secondary
  streams everywhere).
- No test compares what a chart shows with what an alert computes.
- Seven Postgres integration files do not run in CI.

## Out of Scope: already planned elsewhere

These defects have their own task folders in
`../invinite/tasks-julian/todo-0/`. This audit does not fix them. Where a test
here would hit one, the test pins today's behaviour under the finding's id and
names the folder, so the pin flips when that folder lands.

| Finding | Folder |
|---------|--------|
| X-1 live ticks differ from a reload | `chartlang-live-bar-fixes` (tasks 3-4) |
| X-2 `barstate.isconfirmed` false in history | `chartlang-live-bar-fixes` (task 5) |
| X-3 runtime errors name no source line | `chartlang-live-bar-fixes` (task 6) |
| X-4 worker ships an older runtime | `chartlang-live-bar-fixes` (task 2) |
| X-5 `barstate.isrealtime` false before the close | `script-alert-pre-close-fixes` (task 1) |
| X-6 unselected enum symbol refused | `script-alert-pre-close-fixes` (task 2) |
| X-7 alert takes chart settings | `alert-chart-settings-link` |

## Target State

- Every `ta.*` primitive is checked against an independently written reference
  formula, on ordinary and on degenerate bars.
- Every `draw.*` kind has lifecycle, anchor and budget properties.
- Every example script runs to the end on the in-process runtime, the worker
  host and the QuickJS host, with identical output.
- Every script-facing feature has a conformance scenario.
- QuickJS loads every bundle shape the compiler emits.
- A parity pack (scripts, bars, expected plots and fires) ships in
  `@invinite-org/chartlang-conformance`; invinite's chart adapter, invinite's
  server evaluation and the Data API worker all reproduce it.
- invinite's native plugins and their `ta.*` mapping agree by value, for default
  and non-default parameters.
- The gates fail when they should: coverage, conformance, CI list.
- `FINDINGS.md` has no row left in `lead` or `confirmed`.

## Working Rules for Every Task

1. **Reproduce first.** A lead is a guess until a test fails for it. Write the
   failing test, then fix. If the lead does not reproduce, mark it `refuted` in
   `FINDINGS.md` with the test that shows it, and keep that test.
2. **Fix in the same task** when the fix keeps the public contract. A fix that
   changes a documented contract, a manifest shape, a snapshot key or compiled
   output is still made here, but gets its own changeset line and a row in the
   README's decision table of that task's PR description.
3. **Do not weaken a test to make it pass.** A tolerance is stated in the task
   and may be raised only with the reason written next to it.
4. **Numeric output changes re-pin goldens** in the same commit, and the
   changeset says which primitive changed and from which bar on.
5. **New findings** get the next free id in `FINDINGS.md`
   (`C-` chartlang, `I-` invinite, `D-` Data API). A finding too large for the
   task is recorded as `deferred` with a reason; task 22 turns every `deferred`
   row into a follow-up task file or closes it.
6. **Per-folder `CLAUDE.md` and `skills/`** are updated with any behaviour
   change (root `CLAUDE.md` rules). Never `biome check --write`. After touching
   `packages/runtime` or `packages/core`, re-run
   `pnpm --filter @invinite-org/chartlang-host-quickjs build:dispatcher`.
7. **Coverage stays at 100%** in every touched chartlang package (per-package
   config, enforced by task 1).

## Architecture Decisions

| Decision | Rationale |
|----------|-----------|
| **One folder, three repos** | Owner's decision. The parity work only makes sense end to end. |
| **Test and fix together** | Owner's decision. A separate fix phase would leave failing tests parked. |
| **Planned defects stay in their folders** | Owner's decision. Two plans for one defect drift apart. |
| **Two numeric references** | Owner's decision: naive reference formulas in chartlang for all 101 primitives, plus native plugin vs `ta.*` in invinite. Each covers what the other cannot. |
| **Reference formulas are naive and import nothing from `ta/lib`** | A reference sharing the kernel shares the bug. Each recomputes the whole window per bar. |
| **Reference code lives under `__fixtures__/`** | Already excluded from coverage in `packages/runtime/vitest.config.ts`; it is test data, not shipped code. |
| **Tolerance 1e-9 relative, 1e-12 absolute** | Looser than the 12-digit golden hash because summation order differs; tight enough to catch any formula error. |
| **Parity pack ships in `chartlang-conformance`** | invinite already depends on it. One copy of scripts, bars and expected values for three consumers. |
| **Expected values come from the in-process runtime, after tasks 5-13** | The pack is only a trustworthy reference once the primitives are. |
| **Consumers compile the pack's source themselves** | The compile path (invinite's Convex action, the Data API's compile worker) is part of what is audited. |
| **Gates first** | Later tasks rely on "coverage 100%" and "conformance green" meaning something. |
| **One release, shared if possible** | `chartlang-live-bar-fixes` and `script-alert-pre-close-fixes` want one release too; task 15 checks whether they are ready and joins them, or releases alone. |

## Dependency Graph

```
1 gates
|
2 run all examples (in-process)
|
3 QuickJS loads real bundles
|
4 host parity for all examples
|
5 -> 6 -> 7 -> 8   ta.* reference formulas, by family
|
9 degenerate bars, re-seed, snapshot resume
|
10 draw.*          11 script surface      (both need 2; run in number order)
|
12 request.security / lowerTf
|
13 alert-runner
|
14 parity pack
|
15 release chartlang
|
+--> 16 -> 17 -> 18 -> 19   invinite
|
+--> 20 -> 21               Data API
|
22 three-way parity, close-out
```

## Task Summary

| # | Title | Repo / package | Depends on | Complexity |
|---|-------|----------------|------------|------------|
| 1 | [Gates that gate](./1-gates-that-gate.md) | chartlang: root, scripts, CI | None | Medium |
| 2 | [Run every example](./2-run-every-example.md) | chartlang: conformance | 1 | Medium |
| 3 | [QuickJS loads real bundles](./3-quickjs-real-bundles.md) | chartlang: host-quickjs | 2 | High |
| 4 | [Host parity for every example](./4-host-parity-all-examples.md) | chartlang: conformance, hosts | 3 | Medium |
| 5 | [Reference formulas: harness, averages, utility](./5-ta-reference-averages-utility.md) | chartlang: runtime | 1 | High |
| 6 | [Reference formulas: oscillators](./6-ta-reference-oscillators.md) | chartlang: runtime | 5 | High |
| 7 | [Reference formulas: trend and volatility](./7-ta-reference-trend-volatility.md) | chartlang: runtime | 5 | High |
| 8 | [Reference formulas: volume, profiles, structure](./8-ta-reference-volume-structure.md) | chartlang: runtime | 5 | High |
| 9 | [Degenerate bars, re-seed, resume](./9-ta-degenerate-and-resume.md) | chartlang: runtime, hosts | 8 | High |
| 10 | [`draw.*` audit](./10-draw-audit.md) | chartlang: runtime, conformance | 2 | Medium |
| 11 | [Script surface scenarios](./11-script-surface-scenarios.md) | chartlang: conformance, runtime | 2 | Medium |
| 12 | [`request.security` and `request.lowerTf`](./12-request-security-audit.md) | chartlang: runtime, alert-runner | 9 | High |
| 13 | [alert-runner audit](./13-alert-runner-audit.md) | chartlang: alert-runner | 3, 12 | High |
| 14 | [Parity pack](./14-parity-pack.md) | chartlang: conformance | 4, 10, 13 | Medium |
| 15 | [Release chartlang](./15-release-chartlang.md) | chartlang | 1-14 | Low |
| 16 | [invinite: adopt, native plugins vs `ta.*`](./16-invinite-native-vs-ta.md) | invinite | 15 | High |
| 17 | [invinite: adapter against conformance](./17-invinite-adapter-conformance.md) | invinite | 16 | High |
| 18 | [invinite: chart vs server](./18-invinite-chart-vs-server.md) | invinite | 17 | Medium |
| 19 | [invinite: script drawings in the browser](./19-invinite-browser-drawings.md) | invinite | 17 | Medium |
| 20 | [Data API: adopt, secondary feeds](./20-data-api-secondary-feeds.md) | invinite-data-api | 15 | High |
| 21 | [Data API: gaps, daily bars, replay](./21-data-api-gaps-daily-replay.md) | invinite-data-api | 20 | High |
| 22 | [Three-way parity and close-out](./22-three-way-parity-closeout.md) | all | 16-21 | Medium |

## Code Reuse

| Need | Use | Path |
|------|-----|------|
| Seeded bars, hash | `syntheticBars`, `hashFloat64Array` | `packages/runtime/src/ta/__fixtures__/syntheticBars.ts` |
| Run one primitive bar by bar | `harness` | `packages/runtime/src/ta/__fixtures__/runPrimitive.ts` |
| 10,000 daily bars | `goldenBars.json` | `packages/conformance/fixtures/goldenBars.json` |
| Real bars + independent oracle | Trend/MASM oracle | `packages/conformance/fixtures/tradingview-trend-masm/oracle.json`, `packages/conformance/src/parityOracle.ts` |
| Scenario runner | `runConformanceSuite` | `packages/conformance/src/runConformanceSuite.ts` |
| Warm-up facts per primitive | warm-up audit | `packages/conformance/src/warmupAudit.test.ts`, `packages/compiler/src/analysis/taWarmup.ts` |
| Options/offset audit pattern | `optsOffsetAudit` | `packages/runtime/src/ta/_audit/optsOffsetAudit.test.ts` |
| NaN and tick cross-cuts | existing audits | `packages/runtime/src/ta/nanTick.test.ts`, `nonFiniteBranches.test.ts` |
| Three-host fixture loop | host parity loop | `packages/host-quickjs/src/integration.test.ts` |
| Compile all examples | CLI e2e | `packages/cli/src/e2e.test.ts` |
| Example list | catalogue | `examples/catalogue.json`, `packages/examples/src/catalogue.generated.ts` |
| Runner vs runtime alerts | existing comparison | `packages/conformance/src/alertRunner.test.ts` |
| History sizing | `requiredHistoryFor` | `packages/alert-runner/src/index.ts` |
| invinite server host setup | shared host | `../invinite/convex/shared/chartlangServerHost.ts` |
| invinite candle to bar | `chartCandleToBar`, `serverCandleToBar` | `../invinite/src/components/trading-chart/chartlang-adapter/` |
| Data API runner options | `runnerSpec` | `../invinite-data-api/src/alerts-app/script/runnerSpec.ts` |
| Data API test bars | `testBars`, `testSupport` | `../invinite-data-api/src/alerts-app/script/` |

## Provenance

No code is ported from `../invinite`. Task 16 reads invinite's native plugins as
a comparison target inside invinite; nothing is copied into chartlang. Reference
formulas in tasks 5-8 are written from each primitive's `@formula` JSDoc and the
indicator's public definition, and each file names its source in a comment.

## Deferred / Follow-Up Work

- The seven findings under "Out of Scope".
- Real TradingView exports as a reference (the account's plan blocks export).
- Pixel-level rendering checks of the five example adapters other than
  canvas2d.
- `packages/pine-converter` output correctness beyond what the examples
  exercise.
- Performance (bench thresholds are noted as loose in `FINDINGS.md` C-24 but
  not tightened here).
- Everything task 22 files from `deferred` rows.

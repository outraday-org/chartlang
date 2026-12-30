# invinite: adopt the release, native plugins vs `ta.*`

> **Status: TODO**

> **Repo: `../invinite`.** All paths are relative to it unless they start with
> `chartlang/`. Read `src/components/trading-chart/chartlang-adapter/CLAUDE.md`
> and `convex/chartConditionAlerts/CLAUDE.md` first.

## Goal

invinite runs the released packages, and every built-in indicator gives the
same numbers on the chart (native TypeScript plugin) and on the server (`ta.*`
through the mapping), for default and non-default parameters.

## Prerequisites

Task 15. The invinite checkout is on a branch with a clean tree; at authoring
time it was `wip-2026-12-29-3` with a large uncommitted diff, which must be
committed or stashed by its owner first.

## Current Behavior

- Chart: `src/components/trading-chart/indicators/registry.ts` registers 90
  plugins; 89 are native TypeScript, one is the `chartlang:script` host.
  139 test files check the native math.
- Server: `convex/chartConditionAlerts/indicatorChartlangLibrary.lib.ts` maps
  built-ins to `ta.*` calls (85 entries: 83 real plus synthetic `trendLine`
  and `rectangle`; 7 ids ineligible). `conditionCodegen.lib.ts` and
  `convex/finderLists/finderIndicatorCodegen.ts` generate scripts from it. The
  Data API carries a port of the mapping (task 20).
- No test compares the two by value. (I-1)
- Native `vwap` / `anchoredVwap` use the feed's per-bar VWAP;
  `chartCandleToBar` and `serverCandleToBar` drop that field, so `ta.vwap`
  uses hlc3. (I-2)
- The mapping ignores PMO `length2` and SMI `emaLength`. (I-3)
- `src/components/trading-chart/chartlang-editor/installed-trend-masm-parity.test.ts`
  hard-codes eight package versions in `RELEASED_VERSIONS`. (I-4)

## Desired Behavior

A user who sets an alert on "RSI(21) crosses 70" gets it when the chart's
RSI(21) line crosses 70. One test proves this for all 83 mapped indicators.

## Requirements

### 1. Adopt

Bump all `@invinite-org/chartlang-*` packages to the versions in
`chartlang/tasks/correctness-audit/README.md` ("Released versions"), in
`package.json`, lockfile and `pnpm-workspace.yaml` if a name is new. Work
through `chartlang/tasks/correctness-audit/RELEASE-NOTES.md`:

- Recompile and re-pin whatever tests pin compiled hashes or manifests
  (`pine-sample-fixtures.test.ts`, the template catalogue gate
  `chartlang:templates:gate`, `chartlang:skills:gate`).
- `shared/chartlang/compiled-manifest-rewrite.ts` rewrites the embedded
  manifest: check it preserves the new `alerts` field.
- Replace the `"step overshoot"` text match with the error code
  (`convex/shared/chartlangServerHost.ts` and wherever else grep finds it).
- If QuickJS now chunks history itself, remove the 250-bar chunking in
  `chartlangServerHost.ts` only if the parity test of section 3 stays green
  without it; otherwise keep it and say why.
- I-4: derive `RELEASED_VERSIONS` from `package.json` so a bump does not need a
  test edit, unless the test's purpose is to pin them (read its header).

Gates: `pnpm run check`, `pnpm test:app`.

### 2. Parity test, native vs `ta.*` (I-1)

`convex/chartConditionAlerts/nativeVsChartlang.parity.test.ts` (vitest; it
needs the native plugins from `src/` and the mapping from `convex/`. If the
import direction is forbidden by `check:imports`, place it under
`src/components/trading-chart/indicators/` and import the mapping, or under
`shared/`; follow the repo rule).

For each of the 83 real entries:

1. Bars: `daily-2000` and `intraday-ny` from
   `@invinite-org/chartlang-conformance` (parity-pack bar sets), converted to
   chart candles.
2. **Native side:** run the plugin's compute function exactly as the chart
   does (find the entry the registry exposes; do not re-implement its call).
3. **`ta.*` side:** generate the script with the same codegen the server uses,
   compile through `runChartlangCompile`'s underlying function, run on QuickJS
   through `chartlangServerHost.ts` (the real server path), with bars from
   `serverCandleToBar`.
4. Compare each output line the mapping exposes, bar by bar, with
   `compareParity` (1e-9 relative, same `NaN` positions).

Parameter sets: defaults, plus for each numeric parameter one non-default
value (default × 1.5 rounded, and the minimum), plus each enum option (MA type,
source). The mapping declares the parameters; derive the sets from it so a new
parameter is included automatically.

Assert coverage: the test's indicator list equals the mapping's keys minus the
synthetic two; the 7 ineligible ids are listed with their reason.

### 3. Deciding who is right

A difference has three possible owners:

| Owner | Sign | Action |
|-------|------|--------|
| Native plugin | chartlang matches its reference formula (tasks 5-8), plugin does not | fix the plugin and its test; the chart changes: note it for the changelog the app shows users, if any |
| Mapping | wrong `ta.*` call, dropped or misnamed parameter, wrong source, wrong output field | fix the mapping; the Data API port must get the same fix (record for task 20; the two files are kept byte-equal by a codegen parity test) |
| Definition differs | both are valid variants (EMA seed, population vs sample stdev, Wilder vs SMA ATR) | choose one variant for the product; prefer the chartlang one, because user scripts and alerts use it; change the native plugin; if the native variant must stay, the mapping needs an option in chartlang: record `deferred` with the indicator and the variant |

Known leads to settle here:

- **I-3**: PMO `length2`, SMI `emaLength`: pass them through if `ta.pmo` /
  `ta.smi` accept an equivalent; else make the alert dialog refuse non-default
  values for them instead of silently using the default.
- **I-2**: VWAP. Measure the difference between feed VWAP and hlc3 VWAP on real
  intraday candles for three liquid symbols (through the app's candle source in
  a script under `scripts/`, not in a unit test). Then choose one source for
  chart plugin, script `ta.vwap` and server: either pass `bar.vwap` through in
  both converters (and in the Data API, which strips it in `withoutVwap`), or
  make the native plugin use hlc3. Passing it through is more accurate but all
  three venues must do it; if candle history does not carry VWAP everywhere,
  use hlc3 everywhere. Record the decision and tell task 20.
- The day boundary change of `ta.vwap` / `ta.adr` (chartlang task 8): the
  native plugins must reset on the same boundary.

### 4. Screener and list feeds

`convex/finderLists/finderIndicatorCodegen.ts` and
`convex/companyListFeeds/evalActions.ts` use the same mapping: add each to the
parity test through its own codegen entry for 10 indicators, to prove the
three codegens agree. The screener passes no `symInfo` at all: for
day-anchored indicators that now matters; pass timezone and session there too
or exclude those indicators with a message.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `package.json`, `pnpm-lock.yaml` | Modify | Versions |
| `convex/chartConditionAlerts/nativeVsChartlang.parity.test.ts` | Create | 83 indicators |
| `convex/chartConditionAlerts/indicatorChartlangLibrary.lib.ts` | Modify | Mapping fixes |
| `src/components/trading-chart/indicators/*.ts` (+ tests) | Modify | Plugin fixes |
| `convex/shared/chartlangServerHost.ts` | Modify | Error codes, chunking |
| `shared/chartlang/compiled-manifest-rewrite.ts` (+ test) | Modify | Keep `alerts` |
| `src/components/trading-chart/chartlang-adapter/*candle*` | Modify | VWAP decision |
| `convex/chartConditionAlerts/CLAUDE.md`, adapter `CLAUDE.md` | Modify | Parity rule, VWAP |
| `chartlang/tasks/correctness-audit/FINDINGS.md` | Modify | I-1 to I-4, new rows |

## Gates

`pnpm run check`, `pnpm test:app`, `pnpm test:alerts:eval` (Convex suite, needs
a dev deployment), `pnpm test:e2e:trading-chart` for changed plugins.

## Changeset

invinite has no changesets. Commit message per indicator fixed; a list of
changed indicators in the PR description.

## Acceptance Criteria

- invinite builds and passes its gates on the released versions.
- 83 indicators agree between plugin and `ta.*` within 1e-9 for all parameter
  sets, or are listed as `deferred` with the variant that differs.
- No parameter the chart offers is dropped by the mapping without the alert
  dialog saying so.
- One VWAP source across chart, scripts and server, decided and documented.
- The three codegens agree for the sampled indicators.
- I-1 to I-4 closed.

# Data API: adopt the release, secondary feeds in the worker

> **Status: TODO**

> **Repo: `../invinite-data-api`.** `S` = `src/alerts-app/script`,
> `A` = `src/alerts`. Read the repo's `CLAUDE.md`, `docs/alerts.md` and
> `docs/alerts-capacity.md` first.

## Goal

The Data API runs the released packages, drops the workarounds the release
makes unnecessary, and a script alert that reads another timeframe computes the
same values live as on a replay.

## Prerequisites

Task 15. Task 16's mapping fixes (the Data API carries a port of invinite's
mapping and codegen that must stay byte-equal).

## Current Behavior

- Versions pinned exactly in `package.json` (alert-runner 1.3.0, compiler
  1.20.0, host-quickjs 1.11.2, runtime 1.19.0).
- Pipeline: upload → `A/scripts/compile.ts` → `A/scripts/compileWorker.ts`;
  evaluation `S/main.ts` → `S/jobs.ts` → `S/pool.ts` (4 threads) →
  `S/worker.ts` with `createAlertRunner` / `createSeriesRunner`; options from
  `S/runnerSpec.ts`; bars from `S/barFeed.ts`, `S/scheduler.ts`,
  `S/history.ts`.
- Every worker test passes empty secondary streams; `request.security` is
  checked only on manifests and generated source. (D-1)
- Bar close is detected when the last minute finalizes, else by a sweep at
  close + 4 s (1m), + 8 s (5m), + 10 s (others). A 5m evaluation can therefore
  run before the 1h bar that closed at the same instant exists. (D-2)
- `S/barFeed.ts` keeps 64 recent bars per interval. (D-3) No check refuses a
  lower-timeframe request. (D-4)
- Workarounds tied to chartlang: `EXCHANGE_TIME_MARK` in `S/fanout.ts` /
  `S/jobs.ts`; `"step overshoot"` text match at `S/worker.ts:183`;
  `ta.highest(...)[n]` instead of `donchian.upper[n]` in
  `A/indicators/invinite/conditionCodegen.ts` (~302); alert ids by regular
  expression in `A/scripts/manifest.ts`; `withoutVwap` in `S/worker.ts`;
  pre-1.20 warm-up fallback in `S/runnerSpec.ts`.
- Stored script versions are never recompiled, so production holds modules
  from older compilers.

## Desired Behavior

Worker tests execute real secondary feeds. Live and replay agree for
multi-timeframe scripts. Each workaround is removed or kept with a reason that
is still true.

## Requirements

### 1. Adopt

Bump the four direct packages to the released versions; add
`@invinite-org/chartlang-conformance` as a dev dependency (and to
`minimumReleaseAgeExclude` in `pnpm-workspace.yaml`). Work through
`chartlang/tasks/correctness-audit/RELEASE-NOTES.md`:

| Release change | Here |
|----------------|------|
| Snapshot key carries semantics version, timezone, session, calendar | remove `EXCHANGE_TIME_MARK`; a test proves a pre-upgrade snapshot is refused and the runner re-warms without a duplicate fire |
| Error codes for budget aborts | replace the text match in `S/worker.ts`; map each code to strike / no strike explicitly |
| Manifest `alerts` | `A/scripts/manifest.ts` reads ids from the manifest; the regular expression stays only as a fallback for stored modules without the field, with a test for both; `alert_ids` validation uses the emitted (prefixed) ids |
| `donchian.upper[1]` (C-22) | if fixed, the codegen workaround may go, **but** the codegen must stay byte-equal with invinite's: change both or neither, in step with task 16 |
| QuickJS loads all bundle shapes | single-file composition scripts can be accepted; decide whether `A/scripts/compileWorker.ts` still resolves producers to nothing; if composition stays restricted to `series_inputs`, keep it and say so in `docs/alerts.md` |
| Output changes per primitive, day boundary of `ta.vwap` / `ta.adr` | stored snapshots for affected scripts are refused by the new key; update `docs/alerts.md` (it says both reset on the UTC day) |
| VWAP decision of task 16 | apply the same in `withoutVwap` |
| `request.security` visibility rule | sections 3 and 4 |

Old stored modules: add a test that loads one module compiled by each compiler
version still in production (query the distinct compiler versions in
`alerts.script_versions`; keep three sample modules as fixtures) on the new
host and runs 100 bars. A module that no longer loads needs a recompile path:
recompile from the stored source at load, or a one-off backfill; choose and
implement.

Gates: `pnpm run check`, `pnpm test`.

### 2. Parity pack in the worker

`S/parityPack.test.ts`: for each case from
`casesFor(new Set(["alerts", "secondary-interval", "timezone", "session-calendar", "external-series"]))`:
compile through `A/scripts/compile.ts` (the real compile path, including its
import precheck), build the runner with `S/runnerSpec.ts`, feed bars the way
`S/jobs.ts` does (history via `historyBarOf`, then closes), and compare plots
(through `createSeriesRunner` where the case has plots) and alert fires with
`compareParity`.

A case the compile precheck refuses is either a wrong refusal (fix) or a
documented restriction (then the pack's feature flags must be able to express
it; if they cannot, add a flag in chartlang as a follow-up and skip by id with
the reason).

### 3. Secondary feeds, executed (D-1)

`S/secondaryFeeds.test.ts`, with real `request.security` scripts (plain and
expression form) and non-empty secondary streams, main 5m with 1h and 1D:

- cold start (warm-up from history) vs a long-running warm runner: same fires
  and same threshold values on every bar after the cut;
- restart in the middle of an hour and in the middle of a day;
- a symbol with a half-day and a holiday (reuse `S/sessionCalendar.test.ts`
  fixtures);
- `4h`, which is rolled up from `1h` in this service: values equal a 4h series
  aggregated by chartlang's `createBarAggregator`.

### 4. Late higher-timeframe bar (D-2)

Reproduce with the scheduler's fake clock (`S/scheduler.test.ts` pattern): no
trade in the last minute of the hour; the 5m close sweep fires at +8 s, the 1h
at +10 s. Show which 1h bar the 5m evaluation at xx:00 reads, against a
replay.

Fix by ordering, not by delay alone: an evaluation of a main bar closing at `T`
waits until every secondary interval the script requests has either delivered
its bar closing at `T` or passed its own sweep deadline. The computation knows
its secondary intervals from the manifest (`secondaryIntervalsOf`). If the
deadline passes without the bar, evaluate and count it with the missing-feed
diagnostic code from chartlang task 12 (not a strike). State the added latency
in `docs/alerts.md` (worst case +2 s for 5m alerts that read 1h or longer).

### 5. Lower timeframe (D-3, D-4)

Decide: support or refuse. `request.lowerTf` on a `1D` alert needs up to 390
one-minute bars per bar live, and thousands in warm-up. Unless there is a user
need, refuse at create time in `A/scripts/manifest.ts` with a clear message
(the manifest's `requestedFeeds` shows a lower interval), and test it. If a
`security` call names an interval lower than the alert's, same rule. Should
support be wanted instead: size the feed buffer from the manifest rather than
64, and add a parity-pack case with the `lower-tf` feature.

### 6. Symbol identity

With chartlang's exported feed-key comparison (task 12): `NASDAQ:AAPL` in a
script on an `AAPL` alert must resolve to the main stream or be refused at
create; it must not run and return `NaN`. Test both spellings through
`A/scripts/conditionCheck.ts` and the worker.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` | Modify | Versions, conformance |
| `S/parityPack.test.ts`, `S/secondaryFeeds.test.ts` | Create | Executed feeds |
| `S/worker.ts`, `S/fanout.ts`, `S/jobs.ts`, `S/runnerSpec.ts` | Modify | Codes, key, workarounds |
| `S/scheduler.ts` (+ test) | Modify | Wait for secondary closes |
| `A/scripts/manifest.ts`, `conditionCheck.ts` (+ tests) | Modify | Alert ids, lower TF, symbols |
| `A/indicators/invinite/*` | Modify | Only in step with invinite |
| `docs/alerts.md`, `docs/alerts-capacity.md`, `CLAUDE.md`, `openapi.json` if messages change | Modify | Behaviour as it now is |
| `chartlang/tasks/correctness-audit/FINDINGS.md` | Modify | D-1 to D-4 |

## Gates

`pnpm run check`, `pnpm test`, and the Postgres suites locally:
`tsx scripts/run-alerts-postgres-suites.ts`.

## Acceptance Criteria

- The service builds and passes on the released versions; each listed
  workaround is removed or justified in a comment that names the reason.
- Parity-pack cases match through the real compile and worker path.
- Multi-timeframe scripts give the same fires cold, warm and after a restart.
- A 5m evaluation never reads an older 1h bar than a replay would, or the bar
  is counted as missing.
- Lower-timeframe requests are refused at create (or supported and tested).
- D-1 to D-4 closed.

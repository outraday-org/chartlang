# Data API: adopt release, timezone, warmup

> **Status: DONE**

## Goal

Bring hosted script alerts in `../invinite-data-api` to the new release, give them
exchange time for US equities, and size warmup from each script and its inputs.

## Prerequisites

Task 7. Independent of tasks 8-12, but use the step 0 table of task 9 for the
timezone rule.

## Current Behavior

- `package.json` pins alert-runner 1.2.4, compiler 1.19.0, host-quickjs 1.11.0,
  runtime 1.18.0.
- `src/alerts-app/script/worker.ts` passes `symInfo: { ticker }` to
  `createAlertRunner` and `createSeriesRunner`, and no `sessionCalendar`.
- `alertRunnerCapabilities` already declares every `symInfo` field.
- `versions.ts` computes `requiredHistoryFor` once per script version, without
  inputs. Inputs belong to the alert. Readers of `required` and `exactRequired`
  are in `jobs.ts` only (near lines 305, 309 and 319).
- `protocol.ts::warmupFloorOf` is 1,000, or 0 for zone conditions
  (`exactWarmup`).
- Script versions are stored compiled, with `compiler_version`; the compiler pin
  is exact on purpose. `ensureSystemVersion`
  (`src/alerts/indicators/systemScripts.ts`) reuses a stored version by source
  hash whatever compiler built it.
- **A second path runs scripts:** `POST /v1/alerts/{id}:backtest-script`
  (`src/alerts/scriptBacktest.ts`, `scriptBacktestRead.ts`). It builds its own
  `RunnerSpec` without an asset class, calls
  `requiredHistoryFor(manifest, 1000)` without inputs, never sets
  `exactWarmup`, runs in the API process (which has no `SessionCalendar`) and
  refuses needs above `MAX_HISTORY = 2_000`.
- The session calendar is refreshed only while a pre-close computation exists
  (`main.ts`, near line 232). Other machines hold no rows.
- Worker threads have no database and an empty environment (`pool.ts`,
  `worker.ts`); everything they need crosses in a message.

The working tree was clean on `main` on 2026-12-30. Use a worktree anyway.

## Requirements

### 1. Upgrade

- Pin the released versions in `package.json` and the lockfile, **and** in
  `pnpm-workspace.yaml`: `minimumReleaseAgeExclude` lists seven exact chartlang
  versions (core, runtime, compiler, host-worker, host-quickjs, alert-runner,
  adapter-kit), and `minimumReleaseAge` is 4320 minutes. Without new entries a
  fresh release cannot be installed for three days.
- Stale version text: the comment in `script/protocol.ts` (near line 80) and
  `CLAUDE.md` (near line 2108, `^1.0.0` / `^1.8.0`). The OpenAPI conventions
  and the alert contract hold no chartlang versions.
- Stored scripts keep their compiled module and old manifest: no `warmup`, so
  sizing must equal today's. The runtime lives in the host, so the timezone fix
  applies to them at once.
- **VWAP changes with this upgrade.** The worker passes `bar.vwap`, but the
  installed alert-runner 1.2.4 drops it in `toRuntimeBar`; the new one forwards
  it. Stored history and re-read bars carry `vwap`; live tick bars do not
  (`intervals.ts`, pinned in `vwap.test.ts`). After the upgrade one session's
  `ta.vwap` would therefore mix true VWAP from history with `hlc3` from live
  bars, and the value would depend on when the runner last restarted.
  `ta.anchoredVwap` changes the same way; both are built-in `indicator`
  operands.
  - Compare three runs on recorded bars: warm, restarted mid-session, and
    all-history. `vwap.test.ts` asserts no VWAP value today; add that.
  - Default: strip `vwap` from the bars handed to the runner until live bars
    carry it, so the upgrade changes no alert. Put the measured difference and
    this choice in the pull request for the owner to confirm or reverse.
- **`ta.sessionVolumeProfile` changes too.** It is a built-in indicator
  (`indicatorCatalog.ts`). Once `session` and `timezone` are supplied
  (section 2), its session boundaries move for US stocks, stored versions
  included. Measure it like VWAP. `ta.vwap` and `ta.adr` still reset on the UTC
  day.
- **Snapshots.** The key holds script hash, the stored manifest's compiler
  version, API version, capabilities hash, symbol and intervals (task 6). The
  upgrade therefore does **not** invalidate snapshots of stored scripts, and
  adding `symInfo` fields or a calendar does not either. That is a risk: an
  exact script can hold `state.*` values built under UTC sessions and would
  resume with them under New York time. Discard `script_state` once, at deploy,
  for script versions whose source reads `time.`, `session.` or `syminfo.`,
  and for `sessionVolumeProfile` indicator alerts. If the owner prefers to keep
  them, document the mixed state instead.
- Estimate the re-warm load. `fly.alerts.toml` sets
  `ALERTS_CANDLE_READER = 'shadow'` with a sample of 1: the provider serves
  every read and the database repeats it. Estimate both, and check the
  deployed configuration, not only the file.

### 2. Timezone and session

- `RunnerSpec` needs the asset class. `computations.ts` knows it
  (`streamKeyOf(assetClass, symbol)`); carry it through `protocol.ts`. The
  classes are `us_stock`, `crypto` and `commodity`; ETFs are `us_stock`.
- One helper builds `symInfo`: `ticker` always, plus
  `timezone: "America/New_York"` and `session: "0930-1600"` for `us_stock`. Reuse
  the exported `NEW_YORK` constant from `sessionCalendar.ts`. Crypto and
  commodities keep `ticker` only.
- Apply it to the consumer runner, its chained producers **and** the backtest
  endpoint's spec (`scriptBacktest.ts`), through the same helper.
- Stock bars: `1d` starts at New York midnight, `1w` on Sunday 00:00, `1mo` on
  the 1st (`intervals.ts`); history uses the stored stamps unchanged.
  `calendarIntervals.test.ts` measures only `1w` and `1mo`; the daily evidence
  is in `src/alerts-app/bars/barKeys.test.ts`. Add a `1d` stock case, then the
  zone is safe on every interval. Weekly bars read as Sunday. If invinite had to
  restrict the zone to intraday, the chart and alerts differ for daily bars:
  document that rather than hiding it.
- **Computation identity:** the key (`src/alerts/scripts/computation.ts`)
  hashes version, symbol, interval, inputs, frequency, plan and pre-close, not
  the asset class. Do **not** add it: that would re-key partitions and
  `script_state`. Symbols cannot collide in practice (stocks and commodities
  are upper case, coins are slugs; `priceSubjects.ts`). Document the rule and
  pin it with a test.

### 3. Session calendar

`createAlertRunner` accepts `sessionCalendar`, and invinite's chart passes one, so
half days and holidays narrow `session.isOpen` there but not in alerts. This
repo's `SessionCalendar` holds US rows from the database.

- **Load it.** Refresh the calendar whenever a `us_stock` script computation
  exists, and keep the pre-close tick gated as it is. The gauge
  `alerts_script_session_calendar_ok` reads 0 by design on machines without a
  pre-close computation (`docs/alerts-capacity.md`); adjust its meaning and
  docs, and tell the owner that the `AlertsPreCloseCalendarDown` rule in the
  backend repo needs a review.
- **Carry it to the worker.** `SessionCalendar.rows` is private; add a read
  accessor. `ComputationJobsDeps` (`jobs.ts`) has no calendar; pass it from
  `main.ts`. Put the converted rows into `WarmMaterial` (`protocol.ts`), which
  is sent on a cold build only. That matches "fixed when the runner is built".
- **Convert** to `SessionCalendarDay` (`chartlang-core`,
  `time/sessionCalendar.ts`). `kind` is required:
  - both times null: `{ dayKey, kind: "closed" }`;
  - `endMs` set: `{ dayKey, kind: "halfDay", closeMinutes }`, with
    `closeMinutes` as **New York** minutes of the day, an integer in 0-1440
    (construction throws otherwise);
  - only `startMs` set: omit the row; it is a regular close.
- **US stocks only.** Never pass the calendar to crypto or commodities: it
  would close `session.isOpen` on US holidays.
- The table reaches from yesterday to a year ahead. Warmup bars on older holidays
  are therefore unaffected; that matters only for scripts accumulating session
  state over history. State this limit.
- Rows are fixed when the runner is built. A calendar refresh must not rebuild
  every runner; the refresh point is the next natural rebuild. Document it.
- If the calendar is unavailable, or the first read has not settled when a
  runner is built cold, omit it, as today, and do not guess.
- The backtest endpoint runs in the API process without a calendar. Leave it
  without one and document that backtests ignore half days and holidays.

### 4. Warmup

- One sizing helper, used by `jobs.ts` and by `scriptBacktestRead.ts`:
  `requiredHistoryFor(manifest, floor, inputs)` with the alert's inputs
  (`computation.inputs`; for a producer, `producer.inputs`). The version cache
  cannot hold one number per version any more: keep the manifest there and
  compute per computation and per producer node. Two nodes can share one
  version with different inputs.
- The history loader and the runner must use the same inputs. Only zone
  conditions are protected: the worker throws `InsufficientHistory` when
  `warmupFloorOf(spec) === 0` and no snapshot was restored. For every other
  script a mismatch passes silently and yields `NaN`. Add a test that the
  loader's count equals `runner.requiredHistory()`.
- **Chained producers.** Today one shared window is the maximum over consumer
  and producers, each already floored at 1,000, capped at 4,995, plus 5
  (`jobs.ts`, near line 301). Adding floored numbers would double every simple
  chain. New rule: when every manifest in the chain declares `warmup`, sum the
  **unfloored** needs along the longest dependency path, then apply the floor
  and the cap. When any manifest lacks `warmup`, keep today's maximum, so old
  chains keep their size.
- **Declared warmup reaches only newly compiled versions.** A stored version
  keeps its old manifest, and `ensureSystemVersion` reuses it by source hash.
  An uploaded `ta.sma(close, 1500)` script keeps its 1,000 bars until its owner
  uploads a new version. Do not recompile stored versions in this task; state
  the limit in the docs.
- Keep both floors. Zone conditions with `exactWarmup` run on exactly the declared
  history. The generator declares the largest single parameter
  (`conditionCodegen.ts`, `warmupDeclarationLines`); for the default zone that
  is an offset of 277 against the compiler's 276. With **filters** the compiler can
  exceed it, because it adds the stages of `trix`, `tsi`, the `macd` signal and
  similar. Test zone conditions with such filters and a small zone lookback.
  If the compiler's number is larger, results change: report it before
  changing anything.
- Only `resolveWarmup` is capped at 5,000; `maxLookback + 1` is not, and a
  runner loads `required + 5` bars. `request.security` history uses the same
  `required`, so a 1,500-bar need on `1h` also requests 1,500 daily bars.
  Measure the longest warmup against the job deadlines.
- **Backtest endpoint.** With inputs, a need above 1,995 bars returns
  `unsupported` (`MAX_HISTORY`), and the minute read is limited to 2,001
  minutes. Keep both limits; make the refusal name the declared need.

### 5. Documentation

`docs/alerts.md`, `docs/alerts-capacity.md` (calendar gauge), the `script`
section in `CLAUDE.md`, and public API text that describes warmup or session
behaviour. If the OpenAPI description changes, run `pnpm gen:openapi` and the
repo's checks. State that scripts naming a DST zone now evaluate in that zone,
that US stock scripts get New York time and the regular session by default,
that session volume profile boundaries moved, and that declared warmup applies
to versions compiled after the upgrade.

### 6. Tests

- US stock script with `session.isOpen(bar.time, "0930-1600")` fires only during
  the New York session in January and July, and stops at 13:00 on a half day.
- Crypto is unchanged.
- `ta.sma(close, 1500)` through a saved input fires; the same script with
  length 20 keeps the 1,000-bar floor.
- Old manifest: same history size as before, alone and in a chain.
- Chain with declared warmup: producer and consumer both long; two nodes on one
  version with different inputs.
- Loader count equals `runner.requiredHistory()`.
- Snapshot restore after the upgrade; state discarded for a script that reads
  `session.`.
- Calendar rows: closed day, half day, start-only row omitted; crypto gets
  none; a cold build before the first read gets none.
- Backtest endpoint: New York session for a US stock; declared warmup with the
  alert's inputs; refusal above the limit.
- `ta.vwap` gives the same value warm, restarted and from history.
- Zone condition with a long filter.

### 7. Rollout

Prepare the pull request and a short rollout note: expected re-warm load on
provider and database, the VWAP and session-volume-profile differences, the
snapshot decision, metrics to watch (`alerts_script_late_jobs_total`;
`alerts_script_session_calendar_ok` with its new meaning) and how to roll back.
Deployment needs the owner's go-ahead.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `package.json`, lockfile, `pnpm-workspace.yaml` | Modify | Versions |
| `src/alerts-app/script/{worker,protocol,versions,computations,jobs,main}.ts` + tests | Modify | symInfo, warmup, calendar wiring |
| `src/alerts-app/script/sessionCalendar.ts` + test | Modify | Row accessor, conversion |
| `src/alerts/{scriptBacktest,scriptBacktestRead}.ts` + tests | Modify | Same helpers on the backtest path |
| `src/alerts-app/script/{jobs,chain,zoneRuntime}.test.ts`, `zoneDurability.integration.test.ts` | Modify | `VersionInfo` and spec fixtures |
| `src/alerts-app/bars/barKeys.test.ts` or `calendarIntervals.test.ts` | Modify | `1d` stock stamp |
| `scripts/alerts-load/{scriptBench,chainBench,preCloseBench}.ts` | Modify | Build runners themselves |
| `docs/alerts.md`, `docs/alerts-capacity.md`, `CLAUDE.md` | Modify | Contract |

## Gates

`pnpm run check` (it runs `eslint --fix`, so review what it changed), targeted
`vitest run` for `src/alerts-app/script` and `src/alerts`,
`pnpm gen:alert-contract:check`, `pnpm reference:check`, `pnpm build`, and
`pnpm gen:openapi` with a clean diff if public text changed. At most 4 workers.

## Changeset

None in chartlang. Follow this repo's own versioning if the public text changes.

## Acceptance Criteria

- [x] US stock alerts evaluate sessions in New York time, half days included.
- [x] For versions compiled after the upgrade, history matches the alert's
      actual inputs, live and in the backtest endpoint.
- [x] Stored scripts keep working without recompilation, with unchanged history
      size.
- [x] VWAP, session volume profile and snapshot effects are measured and
      written down, and no alert changes value because of a `vwap` mix.
- [x] The calendar is loaded on every machine that runs US stock scripts and
      never reaches crypto.
- [x] Change and rollout note (`13-data-api-rollout.md`) ready for the pull request, uncommitted; production untouched.

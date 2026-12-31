# Timezones, declared warmup, and the consumers that need them

Closes the gaps found on 2026-12-30 between what the chartlang library offers
and what its consumers have to work around. Three repos are involved:

| Repo | Path | Role |
|------|------|------|
| chartlang | `.` | DST-correct time, warmup in the manifest, release |
| invinite | `../invinite` | chart, screener, list feeds, server backtest |
| invinite-data-api | `../invinite-data-api` | hosted script alerts (`chartlang-alert-runner`) |

Rule for what belongs here: chartlang owns what every host needs to compute the
same answer. Fills, fees, equity curves, screeners, AI authoring and data
sources stay in the consumer (`docs/rfcs/0002-order-namespace.md`, option D).

## Current State

- `packages/runtime/src/time-accessors/tzOffset.ts` resolves UTC and fixed
  offsets only. An IANA region resolves to UTC plus one `tz-dst-unsupported`
  warning. The shipped example `session-window-flag.chart.ts` asks for
  `"0930-1600"` in `America/New_York` and therefore marks 04:30-11:00 New York
  time in winter and 05:30-12:00 in summer.
- `ta.sessionVolumeProfile` adds the session's start minutes to the **UTC** day
  start and never reads `syminfo.timezone`.
- `manifest.maxLookback` counts explicit `series[N]` reads (plus a few special
  cases). `ta.donchian(252)` declares `0`. Consumers compensate: invinite's
  screener refuses the script and asks the author for
  `const warmupBars = bar.close[252];`, `chartlang-alert-runner` uses a blanket
  1,000-bar floor.
- invinite's chart passes no `symInfo`; its servers pass `ticker` only, except
  the screener, which passes none.
- invinite draws chartlang plots with `priceMode: "linear"`, so they are
  misplaced on a log pane.
- `input.externalSeries` in invinite can bind prices, built-in indicators and
  other scripts' outputs, but no company events.
- invinite's screener builder does not mention its limits: 500 listings per run
  for indicator rules, 3 scripts, default inputs only.

**Already fixed, do not redo:** a blank `input.interval` default on the chart
symbol. The compiler retains `{ interval: "" }` in `requestedFeeds`, and
invinite pins it in `pine-sample-fixtures.test.ts`. The two invinite documents
that described the old gap were corrected in task 8.

## Target State

- `time.*`, `session.isOpen` and `ta.sessionVolumeProfile` are DST-correct for a
  bundled set of exchange zones, byte-identical in all three hosts, without
  `Intl` or `Date`.
- Every compiled manifest carries an optional `warmup` declaration, and
  `resolveWarmup(manifest, inputs)` turns it into a bar count for the inputs in
  use.
- Hosts size history from it; the manual warmup line becomes unnecessary.
- invinite and the Data API supply `timezone` and `session` for US equities.
- chartlang plots and drawings sit correctly on log panes.
- Scripts can bind dividends, earnings calls and Form 4 filings as series.
- The screener explains its limits while a screen is built and names the cause
  when a run cannot finish.

## Architecture Decisions

| Decision | Rationale |
|----------|-----------|
| **Bundled transition table, no `Intl`** | `Intl` output follows the host's ICU version; browser, Node and QuickJS would disagree. |
| **Exchange zones only (55, plus 5 aliases), 1970-2050** | The table is inlined into the QuickJS dispatcher. All ~400 zones would cost size for zones no market uses. |
| **Unlisted zone keeps today's behaviour** | UTC plus the `tz-dst-unsupported` warning. The code name is public API and stays. |
| **Local-to-UTC: gap shifts forward, overlap takes the earlier instant** | Matches `Temporal`'s `compatible` rule, so `time.timestamp` always answers. |
| **New `warmup` field, `maxLookback` unchanged** | `maxLookback` sizes ring buffers. Raising it would cost memory in every script. (Either way a recompiled module gets a new hash, because it embeds the manifest.) |
| **`resolveWarmup` reads inputs like the runtime** | The runtime does not clamp to `min`/`max`; an in-type override is used as given. A second rule would size history for a value the script does not run with. |
| **`warmup` means fully warm, not first finite** | Some primitives emit early from a partial window. The audit in task 5 lists them. |
| **Any `state.*` slot except `state.array` is incomplete** | A script can build its own recursive average in a state slot; the compiler cannot bound it. |
| **`warmup` is a small expression, not a number** | Lengths often come from inputs. `ta.sma(close, inputs.len)` needs the user's value, not the default. |
| **Recursive averages count their nominal length** | `ta.ema(_, 200)` emits at bar 0, but that number is no EMA 200. invinite's `operandLookbackBars` uses the same rule. |
| **`complete: false` when the compiler cannot know** | An honest "unknown" lets a consumer keep its floor or refuse; a guess would yield silent `NaN`. |
| **No `ticker` on the invinite chart** | `symInfo` is a load-time option. A ticker would force a worker restart and replay on every symbol change. |
| **Fundamentals not bound yet, only dated events** | Revenue or EPS need the first-filed value and its filing time per bar; otherwise scripts see the future. |

## Dependency Graph

```
1 tz table --> 2 time/session --> 3 session volume profile --+
                                                             |
4 warmup contract --> 5 compiler pass --> 6 alert-runner ----+--> 7 release
                                                                    |
        +-------------------+-------------------+-------------------+
        v                   v                   v
  8 invinite upgrade   (8 before 9-12,14)   13 Data API upgrade
        |
        +--> 9 symInfo --> 10 warmup --> 11 log scale --> 12 event series
                                 |
                                 +--> 14 screener limits
```

Tasks 11 and 12 need no new chartlang version. They follow 8 only to avoid
parallel edits in the same adapter files. The chain 9 → 10 → 11 → 12 is an
execution order for the same reason; the real dependencies are in the table.

## Task Summary

| # | Title | Repo / package | Dependencies | Complexity |
|---|-------|----------------|--------------|------------|
| 1 | [Timezone transition table](./X-1-runtime-timezone-table.md) | chartlang / runtime, scripts, CI | None | High |
| 2 | [DST-correct `time.*` and `session.*`](./X-2-runtime-time-session-dst.md) | chartlang / runtime, conformance, host-quickjs test | 1 | Medium |
| 3 | [Session volume profile in exchange time](./X-3-runtime-session-volume-profile-tz.md) | chartlang / runtime, conformance test | 2 | Medium |
| 4 | [Warmup manifest contract](./X-4-core-warmup-contract.md) | chartlang / core | None | Medium |
| 5 | [Compiler warmup extraction](./X-5-compiler-warmup-extraction.md) | chartlang / compiler, conformance, runtime JSDoc | 4 | High |
| 6 | [Alert runner uses declared warmup](./X-6-alert-runner-warmup.md) | chartlang / alert-runner | 5 | Low |
| 7 | [Release chartlang](./X-7-release-chartlang.md) | chartlang | 3, 6 | Medium |
| 8 | [invinite: adopt the release](./X-8-invinite-adopt-release.md) | invinite | 7 | Medium |
| 9 | [invinite: supply timezone and session](./X-9-invinite-syminfo-timezone-session.md) | invinite | 8 | High |
| 10 | [invinite: size history from `warmup`](./X-10-invinite-declared-warmup.md) | invinite | 8 | High |
| 11 | [invinite: log scale for chartlang layers](./X-11-invinite-log-scale.md) | invinite | 8 | High |
| 12 | [invinite: company events as series](./X-12-invinite-event-series.md) | invinite | 11 | High |
| 13 | [Data API: adopt release, timezone, warmup](./X-13-data-api-adopt-release.md) | invinite-data-api | 7 | High |
| 14 | [invinite: explain screener limits](./X-14-invinite-screener-limits-ui.md) | invinite | 10 | High |

## Released versions

Published to npm on 2026-12-30 (tasks 1-6 plus the `bar.vwap` change from
`69f1b8a3`). All packages are under `@invinite-org/`. Tasks 8 and 13 pin these.

| Package | Before | Released |
|---------|--------|----------|
| `chartlang-core` | 1.19.1 | 1.20.0 |
| `chartlang-compiler` | 1.19.1 | 1.20.0 |
| `chartlang-runtime` | 1.18.1 | 1.19.0 |
| `chartlang-conformance` | 1.7.0 | 1.8.0 |
| `chartlang-alert-runner` | 1.2.5 | 1.3.0 |
| `chartlang-adapter-kit` | 1.14.0 | 1.14.1 |
| `chartlang-host-worker` | 1.8.2 | 1.8.3 |
| `chartlang-host-quickjs` | 1.11.1 | 1.11.2 |
| `chartlang-language-service` | 1.7.1 | 1.7.2 |
| `chartlang-editor` | 2.5.13 | 2.5.14 |

Not part of this release: `chartlang-examples` stays at 0.6.0, `chartlang-cli` at
1.4.1. No template sync was dispatched to invinite.

Dispatcher size (task 1, budget 40 KB for the table):
`dispatcherSource.generated.ts` went from 702,055 to 717,124 bytes with tasks 1-6.

## Code Reuse

| Need | Reuse |
|------|-------|
| Civil date math | `splitEpoch`, `daysFromCivil`, `civilFromDays` in `packages/runtime/src/time-accessors/civil.ts` |
| Deterministic bars for audits | `generateGoldenBars()` (10,000 daily bars, 2023-11-14 to 2051-03-31, all at 22:13:20 UTC) |
| Three-host parity | `packages/host-quickjs/src/integration.test.ts` (`FIXTURES`) |
| Input resolution rule | `packages/runtime/src/inputs/resolveInputs.ts` |
| Session spec parsing | `parseSessionWindowMinutes` in `time-accessors/sessionWindow.ts` (never fork the regex) |
| Once-per-zone warning | `buildTzDstReporter` in `time-accessors/tzDiagnostic.ts` |
| Callee and constant resolution | `resolveCalleeName`, `collectConstNumberEnv`, `unwrapParens` in `packages/compiler/src` |
| Primitive roster | `STATEFUL_PRIMITIVES` in `packages/core/src/statefulPrimitives.ts` |
| US calendar and zone (invinite) | `marketCalendarForAssetType`, `exchangeDayKey` and the regular-session minute constants in `shared/market-calendar/us-market-calendar.ts` |
| Earnings call day (invinite) | `conferenceDateMs`, `isDateOnlyConferenceInstant`, `earningsCallDayOf` in `shared/market-calendar/earnings-call-day.ts`; `stillScheduledCallsOnly` in `shared/data-read-core/earnings/earnings-layout.ts` |
| New York zone (Data API) | `NEW_YORK` in `src/alerts-app/script/sessionCalendar.ts` |
| Log projection (invinite) | `priceToWorldY` in `src/components/trading-chart/lib/price-scale.ts` |
| Chart event queries (invinite) | hooks used by `grid/EventBubblePublisher.tsx` |

## Working Rules

- Several sessions share this machine: at most 4 test workers, no full suite
  next to another session's, heavy runs under `nice`, at most 5 GB per process.
  Run package-scoped tests while working and one full gate at the end.
- Check `git status` before starting in any repo. On 2026-12-30 invinite had
  uncommitted work and another session was editing
  `route-plot-to-layer-descriptor.ts`; invinite-data-api was clean. Use a
  separate worktree; never stage, stash or revert files the task did not touch.
- A second task folder, `../invinite/tasks-julian/todo-0/chartlang-live-bar-fixes/`,
  changes the same runtime, plans its own chartlang release and its own invinite
  adoption in the same runner files. Tasks 7, 8 and 9 say how to coordinate.
- Line numbers in the task files were read on 2026-12-30 and are hints. Find
  the symbol, not the line.
- Behaviour changes update the folder's `CLAUDE.md` in the same commit.
- In chartlang never run `biome check --write` repo-wide. After touching
  `packages/runtime` or `packages/core`, rebuild and run
  `pnpm --filter @invinite-org/chartlang-host-quickjs build:dispatcher`.
- The chartlang release is approved by the owner (2026-12-30). That approval does
  not cover production deploys of invinite or the Data API: prepare those up to
  the pull request and ask.

## Provenance

No code is ported from invinite. The rule that recursive averages count their
nominal length matches `convex/lib/indicatorOperandRef.ts::operandLookbackBars`
at `25f96f1cc8e`; only the rule is taken, not the code.

## Deferred / Follow-Up Work

- **Fundamentals as series** (revenue, EPS, P/E): needs a point-in-time read of
  the first-filed value with its filing time.
- **`ta.vwap`, `ta.adr`, `ta.pivotsStandard` in exchange time**: they still reset
  on the UTC day (`utcDayStart`). Their JSDoc promises a move to
  `syminfo.session`; it changes goldens and is its own task.
- **Exclusive session start in `ta.sessionVolumeProfile`**: the bar stamped at
  the session start is excluded, unlike invinite's original and
  `anchoredVolumeProfile`. Task 3 keeps it and reports it.
- **Overnight sessions and the calendar**: `session.isOpen("1800-1700")` applies
  holidays per local calendar day, not per trading day.
- **Narrower `state.*` rule for warmup**: task 5 marks every script with a state
  slot as incomplete.
- **Recompiling stored Data API script versions**, so that old uploads gain
  declared warmup.
- **Chart history from `warmup`**: invinite's `ChartlangScriptHost.tsx` sizes
  chart history from `maxLookback` and `maxBarsBack` only.
- **Histograms on log panes** (invinite): chartlang and built-in histograms both
  stay in linear space.
- **Daily dividend bubbles one bar early** (invinite): `bucketChartEvents` parses
  zone-less dates in the viewer's zone.
- **Insider buy/sell amounts**: the chart loads Form 4 filings, not parsed
  transactions. Task 12 offers a filing count only.
- **`syminfo.ticker`, `mintick`, `currency`, `exchange` on the invinite chart**:
  needs a live `symInfo` setter in the host or an accepted restart per symbol.
- **Expression form of `request.security` with a blank `input.interval`
  default**: the compiler emits no expression descriptor for it. Whether a later
  override then behaves correctly was not verified.
- **2h and 4h candles in invinite**: neither chart nor screener serves them; both
  would have to build them from 1h candles.
- **`chartlang-lab`**: pinned to 1.17 with a vendored adapter; upgrade when it is
  next worked on.
- **Limit, stop and bracket orders**: still an RFC 0002 non-goal.

## Closed on 2026-12-31, with these items open

Closed by the owner. chartlang is released (compiler 1.21.1, core 1.21.0, runtime 1.20.1, alert-runner 1.4.1,
host-quickjs 1.12.1, host-worker 1.8.5, language-service 1.7.4, editor 2.5.16). invinite uses these versions on the local
branch `wip-2026-12-29-3`, together with the quality fixes.

- **Data API:** its `main` pins 1.20.0 and contains this work; nothing of it is deployed. Next: once 21.4.0 (company
  history) is live, move it to the versions above, run the script database suites, repeat the measurements, then ask the
  owner for the deploy. See `13-data-api-rollout.md`.
- **invinite:** no production deploy yet; clear the value caches with it (below). No tests or browser check ran after
  the last version bump and no full typecheck ran (owner's decisions). The signed-in browser check before the bump passed
  for tasks 8, 9, 10, 11, 12 and 14, except `ta.sessionVolumeProfile`: compiler 1.20.0 gave it one bar of history, 1.21.0
  and later 1,500.
- **invinite, scripts saved before the bump** keep the old compiled result in the browser until they are edited and saved, a
  screener reads them, or 30 days pass. The owner accepted this.
- **invinite list feeds** read at most one candle page (1,000 daily bars); a generated condition over a longer length
  gets no value.
- **`ta.fixedRangeVolumeProfile`** forgets its frozen profile on a snapshot restore and answers `NaN` when the range is
  older than the buffer.

### Clear cached values after the invinite deploy

One call handles ONE page (at most 200 rows, scanned before the filter), so a single call per interval leaves most rows
behind. Run it for each of `1m`, `5m`, `15m`, `30m`, `1h`, `1w`, `1mo`; repeat with `"cursor"` set to the returned
`continueCursor` until `isDone` is true. Without `"dryRun":false` it only counts. The CLI writes to the deployment
that `CONVEX_DEPLOYMENT` names: check it first.

```bash
npx convex run migrations/drainRowsWhere:drainRowsWhere \
  '{"tableName":"finderIndicatorValueCache","fieldPath":"interval","match":{"kind":"equals","value":"1h"},"action":"delete","numItems":200}' \
  --codegen disable --typecheck disable
```

The second cache, `marketTechnicalValueCache` (task 8 calls it `marketTechnicalValues`), stays as it is: its operands are
moving averages, RSI, ATR and beta on `1d` and `1w`, and none of them reads a time, a session or a volume profile.

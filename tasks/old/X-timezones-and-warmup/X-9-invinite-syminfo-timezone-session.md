# invinite: supply timezone and session

> **Status: IMPLEMENTED (intraday only); browser check done 2026-12-31; open: cache clearing after deploy (README)**

## Goal

Pass the exchange's timezone and regular session to every chartlang host in
invinite, so `session.isOpen(bar.time, "0930-1600")` and
`ta.sessionVolumeProfile()` are right for US equities without extra arguments, and
the chart and servers agree.

## Prerequisites

Task 8. Do not start earlier: with the old runtime, a supplied `session` would
give the session volume profile wrong boundaries.

`tasks-julian/todo-0/chartlang-live-bar-fixes/` in invinite also changes
`use-chartlang-runner.ts`. Whoever edits the runner second rebases; see task 8.

## Current Behavior

- **Chart:** `chartlang-adapter/capabilities.ts` declares `symInfoFields` empty;
  `use-chartlang-runner.ts` calls `createWorkerHost` without `symInfo`.
- **Servers:** `convex/shared/chartlangServerHost.ts::serverSymInfo(symbol)`
  returns `{ ticker }`; `SERVER_EVAL_CAPABILITIES` declares `["ticker"]`. The list
  feeds and backtest use it. The screener passes no `symInfo`, because a ticker
  would rebuild its VM for every symbol.
- Zone and calendar already exist in
  `shared/market-calendar/us-market-calendar.ts`: `marketCalendarForAssetType`
  returns the US calendar with `timeZone` for `us_stock` and `etf`, else `null`.

## Step 0: measure candle timestamps first

`syminfo.timezone` is also the default for `time.dayofweek`, `time.month` and the
like. If a daily candle is stamped at **00:00 UTC**, New York reads it as 19:00 or
20:00 on the **previous** day, and every weekday filter shifts by one.

The code is not conclusive. `convex/externalBackend/lib/candleParity.ts` calls the
daily stamp `exchange-calendar-day-start-utc`, while fixtures in
`convex/candleReadPersistence.test.ts` use `T00:00:00.000Z`.

What the code says (read 2026-12-30, not measured):

- The backend writer stamps `1d`, `1w` and `1mo` at New York midnight of the
  session, the Sunday and the 1st
  (`../backend/src/lib/candles/utils/aggregates_to_candles.py`).
  `preparedTechnicalValues.lib.ts` and `candleParity.test.ts` (`04:00Z`) agree.
- The same writer documents keys at **`02:00Z`** from 2026-12-07, with a repair
  script (`scripts/repair_candles_calendar.py --mode session-keys`). In New
  York `02:00Z` is the previous day. Whether the repair ran in production is
  unknown.
- `positionMtmEngine.lib.ts` and the fixtures above say UTC midnight.
- The live forming bar reuses the last stored bar's time for daily and longer.
- There is no provider gap fill any more (`shared/no-massive.guard.test.ts`).
  Sources are `db`, `archive`, `combined` and `empty`, and the archive holds
  intraday only.
- Crypto and commodities are stamped in UTC.

Record real `time` values for `1d`, `1w` and `1mo` for one US stock and one ETF,
in January and July, on every path: stored candles (`db`), the live forming
bar, and the server evaluators. Also query the stored daily candles for any
row stamped `02:00Z` or `00:00Z`; a sample of one symbol is not enough. Then
apply this rule:

| Finding | Action |
|---------|--------|
| All paths stamp exchange midnight, and no `02:00Z` or `00:00Z` row exists | Supply the zone on every interval |
| Any row or path stamps `02:00Z` or UTC midnight | Supply zone and session on **intraday intervals only**; daily and longer keep today's UTC behaviour |
| Paths disagree with each other | Apply the intraday-only rule and report the disagreement as its own defect |
| The stored candles cannot be queried | Apply the intraday-only rule |

New York midnight falls on the same UTC date, so with correct stamps weekday
and month filters give the same answer with or without the zone. The
intraday-only rule therefore loses nothing on daily charts and is the safe
default.

Write the measurement into the pull request and
`chartlang-adapter/CLAUDE.md`.

## Requirements

### 1. One source of truth

In `shared/market-calendar/us-market-calendar.ts` add `regularSession:
"0930-1600"` to `ExchangeMarketCalendar`, and:

```ts
export function sessionSymInfoForAssetType(
    assetType: AssetType | string | undefined,
    interval: string,
): Readonly<{ timezone: string; session: string }> | undefined;
```

It returns `undefined` when there is no calendar and applies the rule from step 0
for the interval. Return reference-stable frozen objects.

- The module forbids new runtime imports (comment near line 17), and the token
  helpers live in `convex/lib/chartlangIntervalTokens.lib.ts`. Do not import
  them. Decide "intraday" with a local, **case-sensitive** set:
  `1m 5m 15m 30m 1h`. These five are spelled the same in both forms in use;
  lowercasing would turn `1M` (month) into `1m` (minute). Test every interval
  the chart and the servers can send, in both spellings.
- The file already holds the regular session as minute constants (near lines
  428 and 431). Derive `regularSession` from them, or pin the two with a test.

Crypto, commodities and custom assets get nothing and keep UTC.

### 2. Chart

- Add `timezone` and `session` to `symInfoFields` and rewrite the comment above
  it, which explains why the set was empty.
- In `swapHost`, spread `symInfo` into `createWorkerHost` next to
  `sessionCalendar`, read from refs.
- `symInfo` is a load-time option. Extend the re-seed effect keyed on
  `sessionCalendarKey` with the zone/session identity, so stock to crypto, and
  daily to intraday when the intraday-only rule applies, rebuild the host. A symbol
  change **within** one asset class must not.
- An interval change must not cause two rebuilds. Today an interval change has
  no effect of its own: the new candles arrive as a `history` event, which
  swaps the host, and two swaps in one React commit build one host. When the
  new interval's candles are not cached, the candles are empty first; the key
  effect would then build a host on nothing and the arriving data a second
  one. Skip the key effect while `candlesRef.current` is empty and let the
  candle reset do the swap. Pin the number of `createWorkerHost` calls for both
  cases (cached and uncached); `use-chartlang-runner.secondary-feeds.test.ts`
  already counts hosts.
- `PreviewScriptBridge` passes `assetType` and the interval.
  `backtest/use-backtest-runner.ts` passes the interval but **deliberately not**
  `assetType` (comment near line 316: a late resolution would swap the host
  mid-run). The server backtest does pass a calendar, so the two differ
  already. Resolve the asset type before the run starts, freeze it for the run
  and pass it. Without this the chart backtest gets neither zone nor session
  and the "agree" criterion below fails. Test that a late asset-type resolution
  does not swap the host of a running backtest.
- Do not pass `ticker`, and do not start passing `primarySymbol`. The two must
  move together (`chartlang-adapter/CLAUDE.md`, "TRAP").

### 3. Servers

- `serverSymInfo` takes `{ symbol, assetType, interval }` and merges ticker, zone
  and session. The `ticker`/`primarySymbol` pairing rule stays.
- Extend `SERVER_EVAL_CAPABILITIES.symInfoFields`; the backtest inherits it.
- Update `companyListFeeds/evalActions.ts` and
  `chartlangBacktest/chartlangBacktestActions.ts`.
- **Screener** (`finderIndicatorEvalActions.ts`): pass zone and session but
  still no ticker. Both depend on asset class and interval only. Include them
  in the VM reuse key beside the calendar identity, so the VM is not rebuilt
  per symbol. Update the docblock that calls "NO `symInfo`" a decision.
  `marketColumns/technicalComputeActions.ts` uses the same evaluator and
  inherits the change; name it in the test.
- `filterCoherenceOracle.lib.ts` (test only) has no asset identity. Give it an
  explicit optional `symInfo` parameter that its callers set to what the
  screener passes for the same asset class and interval.
- **Value caches.** `finderIndicatorValueCache` and `marketTechnicalValues`
  have no `symInfo` in their key. Values computed before this change are served
  for the rest of the current bar. Treat them as in task 8, section 5.
- Update `chartlangServerHost.guard.test.ts`, which pins the field list, the
  construction sites and the pairing.

### 4. Skill

`SKILL.md` section 8 ("Compiles vs renders in invinite", near line 784) says
`syminfo.*` is unpopulated on the chart, and
`chartlang-coding-skill-claims.test.ts` (near line 334) requires the exact
string `` `syminfo.*` is UNPOPULATED `` if and only if the chart's field set is
empty. Rewrite both together: zone and session are filled for US stocks and
ETFs (with the interval rule); ticker only on list feeds and backtests;
everything else is empty. Replace the test's string check with a comparison of
the documented fields against `symInfoFields`. Keep the advice to pass a
timezone explicitly for crypto and, under the intraday-only rule, for daily
charts. Run `pnpm chartlang:skills:sync`.

### 5. Tests

- `sessionSymInfoForAssetType`: every asset type, every interval, both spellings.
- Runner: AAPL to MSFT creates no new host; AAPL to BTC creates one; the
  interval cases above.
- Real QuickJS host: `session.isOpen(bar.time, "0930-1600")` without a zone, in
  both seasons and on a half day.
- Chart backtest: zone and session reach the host; a late asset type causes no
  swap.
- `time.dayofweek(bar.time)` on real-shaped daily candles returns the trading day.
- Chart and server capabilities give the same plots for one script.

### 6. Browser check

Session Volume Profile and Session Window Flag on an intraday US stock; Weekday
Close Filter on a daily chart shows no missing Fridays or extra Sundays; BTC is
unchanged; no extra delay when changing symbol or timeframe. Weekly bars are
keyed on the Sunday, so that filter is blank on weekly charts before and after
this task; do not report it as a regression.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `shared/market-calendar/us-market-calendar.ts` + test | Modify | Source of truth |
| `chartlang-adapter/{capabilities,use-chartlang-runner}.ts` + tests | Modify | Chart |
| `backtest/use-backtest-runner.ts` + test | Modify | Frozen asset type |
| `convex/finderLists/filterCoherenceOracle.lib.ts` | Modify | Optional `symInfo` |
| `convex/shared/chartlangServerHost.ts` + guard test | Modify | Servers |
| `convex/{companyListFeeds,finderLists,chartlangBacktest}/…` | Modify | Venues |
| Skill copies, claims test, `chartlang-adapter/CLAUDE.md`, `convex/shared/CLAUDE.md` | Modify | Contract |

## Gates

Targeted tests, `pnpm chartlang:skills:gate`, `pnpm run check`.

## Changeset

None.

## Acceptance Criteria

- [ ] Candle stamps measured, `02:00Z` rows included, and the matching rule
      applied.
- [ ] No weekday shift on daily, weekly or monthly candles.
- [ ] Symbol changes within US equities create no new worker.
- [ ] The screener still reuses one VM per asset class.
- [ ] Chart, screener, feeds and backtest agree on session membership.

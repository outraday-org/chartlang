# invinite: the same script on the chart and on the server

> **Status: TODO**

> **Repo: `../invinite`.** `AD` =
> `src/components/trading-chart/chartlang-adapter`.

## Goal

One script with one set of inputs gives the same values in every place invinite
runs it: chart worker, server backtest, company-list feeds, screener. The
differences in what each venue supplies are removed or made explicit.

## Prerequisites

Task 17.

## Current Behavior

| Venue | Host | File | Supplies |
|-------|------|------|----------|
| Chart, editor preview, browser backtest | worker | `AD/use-chartlang-runner.ts` | timezone, session (US stocks/ETFs intraday only); no ticker; `bar.symbol` and `bar.interval` empty |
| Server backtest | QuickJS | `convex/chartlangBacktest/chartlangBacktestActions.ts` | plus ticker; symbol and interval filled |
| Company-list feeds | QuickJS | `convex/companyListFeeds/evalActions.ts` | ticker |
| Screener | QuickJS | `convex/finderLists/finderIndicatorEvalActions.ts` | no `symInfo` |

- Shared server setup: `convex/shared/chartlangServerHost.ts`. Feed planning:
  `shared/chartlang/security-feed-plan.ts`.
- The chart requests its own symbol through `request.security` as an external
  feed; the server collapses it onto the main stream. (I-12)
- `bar.symbol` / `bar.interval`. (I-11)
- `AD/diff-candle-stream.ts` compares only the first and last few bars to
  decide between a patch and a full history push. (I-13)
- Daily and longer intervals stay on UTC on the chart.
- Event series (dividends, earnings calls, Form 4) bind on the chart only
  (`AD/company-event-series.ts`).

## Desired Behavior

A venue matrix test runs the parity pack through each venue's real setup code
and compares. Each remaining difference is a named capability, not an accident.

## Requirements

### 1. Venue matrix

`shared/chartlang/venue-parity.test.ts` (or under `convex/shared/` if the
import rules require). For each venue, build the host options with the venue's
own function, not a copy: export a small `buildHostOptions`-style function from
each action file where the options are built inline today, without changing
behaviour, and call it from the action and from the test.

Run every parity-pack case the venue's features allow (`casesFor`) and compare
plots and alerts with the pack. Then compare venues with each other on five
extra scripts that read what venues supply differently:

```ts
plot(syminfo.ticker === "" ? 0 : 1);          // ticker
plot(bar.symbol === "" ? 0 : 1);              // I-11
plot(time.hour(bar.time));                    // timezone
plot(session.isOpen("0930-1600") ? 1 : 0);    // session
plot(request.security({ symbol: syminfo.ticker, interval: "1D" }).close); // I-12
```

Record the result as a table in `AD/CLAUDE.md`: venue × field → value.

### 2. Close the differences

- **I-11**: fill `bar.symbol` and `bar.interval` on the chart in
  `chartCandleToBar`'s caller, if it does not force a worker restart per
  symbol change (the reason no ticker is passed, see
  `chartlang/tasks/old/X-timezones-and-warmup/README.md`, decision "No `ticker` on
  the invinite chart"). Bars are per-push data, so this should be free; verify
  with the existing symbol-change tests.
- **Ticker**: the decision above stands. Then a script that branches on
  `syminfo.ticker` differs between chart and server by design. Make it
  visible: the chart's capability bag does not declare `ticker`, so check that
  the runtime raises a diagnostic when a script reads it, and that task 17's
  wiring shows it. If no diagnostic exists for reading an unsupplied `syminfo`
  field, that is a chartlang finding (`C-` row, `deferred` to a follow-up).
- **I-12**: own-symbol `request.security`. With the chart's symbol known to the
  feed planner (it is: the chart knows what it shows), plan the own-symbol feed
  as the main stream on the chart too, in `security-feed-plan.ts`, so both
  venues take the same path. Same interval → main series; other interval →
  aggregated from the main stream if the chart's candles allow it, else a feed
  of the same symbol. Test both.
- **Screener `symInfo`**: pass timezone and session like the other server
  venues (also needed by task 16, section 4).
- **Daily bars on UTC**: check `time.dayofweek` and `time.timeClose` for a
  daily bar on the chart against the server, where exchange-day bars carry
  `closeTime`. If they differ, supply timezone for daily intervals too, or
  document why not.
- **Event series on the server**: out of scope; a script that binds one is
  refused for alerts and screens today. Confirm with a test that the refusal
  names the series.

### 3. `diffCandleStream` (I-13)

Reproduce in `AD/diff-candle-stream.test.ts`: change one candle in the middle
of a 2,000-bar history (a split adjustment or a vendor correction) and show
that the diff reports "no change" or a tail patch. If so:

- compare a cheap checksum of the whole candle array (sum of closes and
  volumes, or the array's identity/version if the candle store provides one)
  before choosing the patch path;
- on mismatch, send a full history push.

Measure the cost on 5,000 candles; it must stay under 1 ms per call, since the
function runs on every tick. Property test: for any two candle arrays, applying
the emitted events to a model runner yields the second array.

The events this function emits for the forming bar are X-1; do not change their
shape here.

### 4. Server replay shape

`pushBaseHistoryAndClose` sends history plus one final `close`. With X-2 open,
`barstate.isconfirmed` is false for all history bars there. Add one labelled
pin test for a script that counts confirmed bars, pointing to
`chartlang-live-bar-fixes`, so the server suites are re-pinned when it lands.

Check the `*.disabled.ts` real-host suites
(`convex/alertsTests/conditionEvalSuite.disabled.ts` and siblings): find out
why they are disabled and whether they still run somewhere. If they are dead,
either revive the ones that cover script evaluation or delete them; record
which in the PR.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `shared/chartlang/venue-parity.test.ts` | Create | Venue matrix |
| `convex/chartlangBacktest/chartlangBacktestActions.ts`, `convex/companyListFeeds/evalActions.ts`, `convex/finderLists/finderIndicatorEvalActions.ts`, `AD/use-chartlang-runner.ts` | Modify | Export option builders; screener `symInfo` |
| `shared/chartlang/security-feed-plan.ts` (+ test) | Modify | Own-symbol feed |
| `AD/diff-candle-stream.ts` (+ tests) | Modify | Mid-history correction |
| candle converters in `AD/` | Modify | `bar.symbol`, `bar.interval` |
| `convex/alertsTests/*.disabled.ts` | Revive or delete | Dead suites |
| `AD/CLAUDE.md`, `convex/shared/` docs | Modify | Venue table |
| `chartlang/tasks/correctness-audit/FINDINGS.md` | Modify | I-11 to I-13 |

## Gates

`pnpm run check`, `pnpm test:app`, `pnpm test:alerts:eval`,
`pnpm test:e2e:trading-chart`.

## Acceptance Criteria

- Parity-pack cases match on all four venues, each built from its real option
  builder.
- The venue × field table is in `AD/CLAUDE.md`; every remaining difference has
  a reason.
- Own-symbol `request.security` gives the same values on chart and server.
- A mid-history candle correction triggers a full push; the check costs under
  1 ms on 5,000 candles.
- Disabled suites are revived or removed.
- I-11 to I-13 closed.

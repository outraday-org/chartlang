# Data API: stream gaps, daily bars, replay after an outage

> **Status: TODO**

> **Repo: `../invinite-data-api`.** `S` = `src/alerts-app/script`,
> `A` = `src/alerts`.

## Goal

A script alert sees the same bars live as its history would give it: no holes
after a stream gap, the same daily bar, a defined result after an outage, a
split or a correction. What cannot be computed is reported, not skipped.

## Prerequisites

Task 20.

## Current Behavior

All read from code on 2026-12-30, none reproduced.

- **Gap (D-5):** `S/scheduler.ts` `markGap` marks open bars incomplete. Bars
  wholly inside the gap are never created or backfilled; the watermark moves
  past them. The cached history has the same hole for up to 10 minutes.
- **Daily bar (D-6):** live stock day bars run from New York midnight to 20:00
  ET and are rolled from extended-hours minutes, so their close is the last
  trade before 20:00. History comes from the candle provider
  (`src/alerts-app/bars/provider.ts`; `fly.alerts.toml` sets the reader to
  `shadow`: Massive serves, Postgres is compared). If stored daily bars close
  at 16:00, warm-up and live disagree.
- **Outage replay (D-7):** a restored exact script fires for every bar since
  its watermark (`S/worker.ts:545-548`); a lossy script only for the last 2
  bars or 10 minutes.
- **Splits and corrections (D-8):** nothing invalidates warm runners or
  snapshots when history is re-adjusted.
- **Short history (D-9):** `not-ready` is returned only when the floor is 0
  (`S/worker.ts:538`, zone scripts). Other scripts run on short history
  silently.
- **No alert in the script (D-10):** accepted, never fires.
- **Warnings (D-11):** unsupported drawings and `NaN` fallbacks leave no trace.
- **CI (D-12):** seven Postgres integration files (38 tests) are skipped
  without a database URL; CI has none.

## Desired Behavior

For every bar a runner computes, the bar equals what history returns for that
time. When that cannot be guaranteed, the runner is rebuilt from history.

## Requirements

### 1. One invariant, one test harness

`S/liveEqualsHistory.test.ts`: a harness that drives the real scheduler,
bar feed and worker with a scripted minute stream and a fake history provider
holding the "true" bars, then asserts for a probe script
(`plot(close); plot(volume); plot(ta.ema(close, 20))` plus an alert on a
crossover) that every value the runner produced equals a cold replay over the
true bars. Sections 2-5 are scenarios in this harness.

### 2. Gap (D-5)

Scenarios: a 3-minute gap inside a 5m bar; a 12-minute gap covering two whole
5m bars; a gap across the session close; a gap longer than the history cache's
lifetime; two gaps close together.

Fix: when a gap ends, every runner whose interval had at least one bar touched
by the gap is rebuilt from history from the last bar before the gap (restore
the snapshot taken before the gap if one exists, else re-warm), and the history
cache entries overlapping the gap are dropped first. Fires for bars inside the
gap follow the outage rule of section 4. A runner must never advance its
watermark over a bar it did not compute.

### 3. Daily bar (D-6)

First measure, do not guess: for five US stocks and ten recent days compare
the daily bar from the history provider with one rolled from the minute
history the same way the live path rolls it (a script under `scripts/`,
output attached to the PR). Compare open, high, low, close, volume and bar
time.

If they differ, choose one definition and make both paths use it:

- **Regular session (09:30-16:00) daily bars** match what charts and
  TradingView scripts assume and what stored daily candles usually are; live
  roll-up then uses session minutes only and the daily bar closes at 16:00
  (the alert fires at 16:00 + sweep, not 20:00).
- **Extended-day bars** keep today's live behaviour; history must then be
  rolled from minutes too, which costs warm-up time for long lookbacks.

Prefer the first unless the measurement shows stored bars are extended. The
choice changes when daily alerts fire: put it in `docs/alerts.md` and the
release notes of this repo. Weekly and monthly bars follow the daily
definition. invinite's chart must draw the same daily candle: check its candle
source against the decision and record a finding for task 22 if it differs.

Add the scenario: warm-up from history for 300 daily bars, then one live day
through the minute stream; the live bar equals the history bar for that day
once history has it.

### 4. Replay after an outage (D-7)

Write the rule, then make exact and lossy scripts follow the same one:

- Signals older than a cut-off are not delivered (a "crossed above" from three
  hours ago is harmful as a notification). Cut-off: bars that closed more than
  `max(2 bars, 10 minutes)` before recovery, i.e. today's lossy rule, for both
  kinds.
- State is still advanced through every missed bar, so the next live bar is
  right.
- Each suppressed fire is recorded as an event with status `missed` (if the
  events table has such a status; else add it) so the user can see it in the
  pull feed, and is not sent to webhooks.

If the owner prefers delivering late fires, the code path is the same with the
cut-off set to infinity; make the cut-off a named constant. Scenarios: outage
of 30 minutes on a 1m script, of one day on a 1h script, across a weekend.

### 5. Splits and corrections (D-8)

Find how the candle provider signals an adjustment (a split event feed, a
changed adjustment factor, or nothing). Scenario: a 2:1 split between two
sessions; the warm runner holds unadjusted state, history now returns adjusted
bars.

Fix with the cheapest reliable signal: on the first bar of each session,
compare the previous session's last close from history with the value the
runner holds (the bar feed keeps recent bars); on mismatch beyond rounding,
discard snapshot and runner and re-warm. Same check after a history re-read of
a partly seen bar. Record the cost (one history read per computation per
session start).

### 6. Signals to the user (D-9, D-10, D-11)

- **D-9:** apply the `not-ready` check to every script: history shorter than
  `requiredHistoryFor` → no evaluation, status visible on the alert (not a
  strike). Newly listed symbols are the common case; test with 50 bars of
  history and a 200-bar script, and that the alert starts by itself once
  enough bars exist.
- **D-10:** reproduce; with the manifest's `alerts` list (task 13) refuse at
  create a script whose list is empty and complete; warn when it is incomplete
  (`alertsComplete: false`).
- **D-11:** count diagnostics by code per computation; expose the last
  diagnostic codes on the alert's status in the API (check `openapi.json` for
  an existing field before adding one). A missing-feed code that repeats for N
  bars becomes a strike; an unsupported-drawing code never does.

### 7. Postgres suites in CI (D-12)

Add a CI job with a Postgres service container that runs
`scripts/run-alerts-postgres-suites.ts`. If CI minutes are the concern, run it
on changes under `src/alerts*` only.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `S/liveEqualsHistory.test.ts` (+ harness in `S/testSupport.ts`) | Create | Invariant |
| `S/scheduler.ts`, `S/barFeed.ts`, `S/history.ts`, `S/jobs.ts`, `S/worker.ts`, `S/fanout.ts` | Modify | Gap, daily bar, replay, split check |
| `S/intervals.ts`, `S/sessionCalendar.ts` | Modify | Daily definition |
| `A/scripts/conditionCheck.ts`, alert status code | Modify | D-9 to D-11 |
| `scripts/compare-daily-bars.ts` | Create | Measurement |
| `.github/workflows/` | Modify | Postgres job |
| `docs/alerts.md`, `docs/alerts-capacity.md`, `CLAUDE.md`, `openapi.json` | Modify | Rules |
| `chartlang/tasks/correctness-audit/FINDINGS.md` | Modify | D-5 to D-12 |

If the work exceeds one session, split after section 3 (gap and daily bar
first; replay, splits, signals and CI as `21b`).

## Gates

`pnpm run check`, `pnpm test`, `tsx scripts/run-alerts-postgres-suites.ts`.

## Acceptance Criteria

- The harness proves live equals history for gaps, daily bars, outages and a
  split.
- No runner advances over a bar it did not compute.
- Daily bars have one definition for live and history, measured and
  documented.
- Exact and lossy scripts follow one replay rule; suppressed fires are visible.
- Short history, alert-less scripts and repeated missing feeds are reported.
- Postgres suites run in CI.
- D-5 to D-12 closed.

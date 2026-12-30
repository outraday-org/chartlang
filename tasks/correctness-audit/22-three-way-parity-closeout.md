# Three-way parity and close-out

> **Status: TODO**

> **Repos: all three.**

## Goal

Prove end to end that a value on the invinite chart, the same value in
invinite's server evaluation and the fire of a Data API alert agree for one
script on one set of real candles; then close every row of `FINDINGS.md`.

## Prerequisites

Tasks 16-21.

## Current Behavior

After tasks 16-21 each consumer reproduces the parity pack on synthetic bars
through its own pipeline. Nothing yet runs the three on the **same real
candles from each consumer's own data source**, which is where differences in
candle data (daily bar definition, VWAP, adjustments, extended hours) show.
(D-13)

invinite has a cross-repo harness: `pnpm test:alerts-automations:cross-repo`
(`../invinite/harness/alerts-automations/run.ts`).

## Desired Behavior

One command produces a table: script × symbol × interval → chart value, server
value, alert value, equal or not.

## Requirements

### 1. Candle parity first

Before any script: for 5 symbols (three liquid US stocks, one ETF, one thinly
traded stock) and intervals 5m, 1h, 1D over the last 30 sessions, fetch
candles the way each venue does:

| Venue | Source |
|-------|--------|
| invinite chart | the chart's candle loader (the function behind the trading chart's history request) |
| invinite server | what `convex/shared/chartlangServerHost.ts` callers fetch |
| Data API | `src/alerts-app/script/history.ts` through the bars provider |

Compare bar times, OHLC and volume. Differences here explain every later
difference; list them in `tasks/correctness-audit/three-way-report.md`. A
difference in definition (session vs extended, adjusted vs raw, bar time at
open vs close, timezone of daily bars) is a defect in whichever venue departs
from the decision of task 21, section 3. Fix it in that repo.

### 2. Script parity

Extend invinite's cross-repo harness (or add
`harness/chartlang-parity/run.ts` next to it, following its structure) to run,
for each symbol and interval above, these scripts with non-default inputs:

- 6 built-in indicator conditions through the mapping (RSI, MACD, Bollinger
  %B, Supertrend, VWAP, Donchian);
- 4 user scripts from the parity pack (stateful mix, time/session, secondary
  interval, day-anchored);
- the owner's two real scripts if available as fixtures (Trend Wizard, MASM).

For each: values of every plot at the last 200 bars from the chart path
(worker host + adapter accumulation, headless) and the server path (QuickJS),
and from the Data API the fires and, where the script plots, the series values
through its backtest or series endpoint against a local instance. Compare with
`compareParity`.

Where the Data API cannot return series values for a script, compare fires
only: the set of bar times on which the alert condition is true on the chart
must equal the set of fires.

The harness needs credentials and local services; it is not a CI gate. Write
its prerequisites at the top of the file and make it exit with a clear message
when one is missing.

### 3. Live spot check

Once, by hand, during US market hours: one alert on a 1m script and one on a 5m
script with a 1h secondary feed, on a liquid symbol, for 30 minutes. Record
chart values at each bar close (read from the chart's data, not by eye) and the
alert's fires. Attach the table to the report. This is the only part that
exercises the real stream; note that the chart's forming bar is X-1 and only
closed bars are compared.

### 4. Close the register

Walk `FINDINGS.md` top to bottom:

- No row may stay `lead` or `confirmed`.
- Each `fixed` row names the test that fails without the fix.
- Each `refuted` row names the test that shows it.
- Each `deferred` row becomes either a task file in a new folder
  `tasks/correctness-audit-follow-ups/` (written to the same template, small)
  or is closed with a reason the owner accepted. Ask the owner once with the
  full list rather than row by row.
- The `planned elsewhere` rows: check each folder's status; if it has landed,
  flip the pins this audit left (search the ids `X-1` … `X-7` in test titles
  across the three repos) and delete the pin tests that only recorded old
  behaviour.

### 5. Keep it true

So the audit does not rot:

- chartlang: `packages/conformance/CLAUDE.md` and `CONTRIBUTING.md` state that
  a new `ta.*` primitive needs a reference file, a kind-table or
  primitive-table entry, and a parity-pack mention; the registry-driven tests
  from tasks 9 and 10 already fail otherwise. Add the reference file to the
  §22.10 list wherever that list is written (CONTRIBUTING.md, the
  code-implementer agent description under `.claude/agents/`).
- invinite and Data API: their `CLAUDE.md` files say that a chartlang version
  bump runs the parity-pack tests and, before a production deploy, the
  cross-repo harness.
- Rename finished task files to `X-<n>-…` and add a short "Outcome" section to
  this folder's README: number of findings by status, the list of output
  changes, the versions.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `tasks/correctness-audit/three-way-report.md` | Create | Candle and script tables, live spot check |
| `../invinite/harness/chartlang-parity/run.ts` | Create | Cross-repo run |
| `../invinite/package.json` | Modify | Script entry `test:chartlang-parity:cross-repo` |
| candle loaders in either consumer | Modify | Only for defects |
| `tasks/correctness-audit/FINDINGS.md`, `README.md` | Modify | Closed register, outcome |
| `tasks/correctness-audit-follow-ups/*.md` | Create | From `deferred` rows |
| `CONTRIBUTING.md`, `.claude/agents/*.md`, `packages/conformance/CLAUDE.md`, consumer `CLAUDE.md` files | Modify | Standing rules |

## Gates

chartlang: `pnpm check`. invinite: `pnpm run check`, `pnpm test:app`.
Data API: `pnpm run check`, `pnpm test`. The cross-repo harness run, attached.

## Changeset

None, unless a chartlang defect is found here; then a `patch` and a second
small release following task 15's procedure.

## Acceptance Criteria

- Candles agree across the three venues for the sampled symbols and intervals,
  or each difference is fixed.
- The script table shows equal values on chart and server, and equal fire sets
  on the Data API, for every script, symbol and interval sampled.
- The live spot check table is attached.
- `FINDINGS.md` has only `fixed`, `refuted`, `deferred` (with a follow-up file
  or an accepted reason) and `planned elsewhere` rows.
- Standing rules are written into the three repos' agent docs.

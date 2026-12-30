# `request.security` and `request.lowerTf`

> **Status: TODO**

## Goal

A script that reads another timeframe or symbol never sees a value before it
existed, and computes the same thing during warm-up, on a reload and bar by
bar. Symbol matching is defined.

## Prerequisites

Task 9 (delivery equivalence harness). Task 3 (QuickJS loads all bundles).

## Current Behavior

- Code: `packages/runtime/src/request/` (`security.ts`, `lowerTf.ts`,
  `alignHtfSeriesToLtf.ts`, `bucketLtfBarsByMainContainment.ts`,
  `securityExprRunner.ts`, `requestNamespace.ts`, `streamBars.ts`). Read
  `packages/runtime/src/request/CLAUDE.md` first.
- `alignHtfSeriesToLtf` picks the higher-timeframe bar by open time.
- `packages/alert-runner/src/runner.ts` `warmUp` feeds all secondary bars
  before any main bar. Live, the Data API feeds a secondary bar only once it
  has closed. A warm-up bar at 10:05 on 5m could therefore read the finished
  10:00-11:00 bar; live it reads the 09:00 bar. (C-23, read not run)
- `requestNamespace.ts` compares symbols exactly. The Data API accepts
  `NASDAQ:AAPL` for `AAPL`; the result would be `NaN` plus a warning. (C-25)
- invinite's chart supplies no ticker, so the chart's own symbol requested
  through `request.security` becomes an external feed; its server collapses it
  onto the main stream (I-12, task 18).

## Desired Behavior

One written rule for which secondary bar a main bar may see, enforced in the
runtime (not left to the order in which a host happens to push), and proven by
an equivalence test across delivery patterns.

## Requirements

### 1. Write the rule down

In `packages/runtime/src/request/CLAUDE.md` and `docs/spec/semantics.md`:

- **Higher timeframe:** a main bar with close time `T` sees the latest
  secondary bar whose close time is ≤ `T`. A secondary bar that is still
  forming at `T` is not visible, unless the script opts in (if a
  `lookahead` / `gaps` style option exists in `security.ts`, state its exact
  effect; if none exists, do not add one here).
- **Same timeframe, other symbol:** the bar with the same open time, or the
  latest earlier one; a missing bar gives the previous value or `NaN` per the
  documented gaps option.
- **Lower timeframe (`request.lowerTf`):** the array of secondary bars whose
  interval lies inside the main bar.
- Close time comes from the bar's `closeTime` when present (month and
  exchange-day bars), else open time + interval.

If today's documented rule differs, do not silently change it: record the
difference in `FINDINGS.md`, and choose the rule above only if today's rule
allows look-ahead. A rule change is a `minor` with a changeset that says
"values of `request.security` on a higher timeframe change for bars inside an
unfinished higher bar".

### 2. Reproduce C-23

`packages/alert-runner/src/securityWarmup.test.ts`: main 5m, secondary 1h, a
script that plots `request.security({ interval: "1h" }).close` and alerts when
it changes. Compare, per main bar:

| Pattern | Events |
|---------|--------|
| A | alert-runner `warmUp` with all history, then nothing |
| B | warm-up with the first half, then live: each secondary bar pushed only after its close, then the main bars |
| C | in-process `createScriptRunner`, one `history` with all streams |
| D | as B, but the secondary bar that closes at `T` arrives after the main bar that closes at `T` (the Data API's late bar, D-2) |

A, B and C must agree on every bar. D is allowed to differ only on the one
main bar whose secondary bar was late, and only if the runtime cannot know;
then the runner must expose that the bar was computed without it (see section
5). Repeat with the expression form (`securityExprRunner.ts`), with `[1]` on
the result, and with a `ta.ema` over the secondary series inside the
expression (accumulated state is where a warm-up difference persists).

### 3. Enforce in the runtime

If A differs from B: make visibility depend on close times, not on push order.
`alignHtfSeriesToLtf` (and its cache, `alignHtfSeriesCache.ts`) must return,
for main close `T`, the last secondary bar with close ≤ `T` even when later
secondary bars are already in the buffer. Then `warmUp`'s feeding order stops
mattering. Update the existing unit, property and golden tests of
`alignHtfSeriesToLtf`; add the property: *for any prefix of the secondary
stream that contains all bars closed by `T`, the value at `T` is the same.*

Check `bucketLtfBarsByMainContainment` for the mirror problem: a lower-timeframe
bar that belongs to the next main bar must not be counted early, and one that
arrives late must be counted on a re-seed.

### 4. Alignment cases

Table-driven in `packages/runtime/src/request/security.test.ts`:

- 1m→5m, 5m→1h, 1h→1D, 1D→1W, 1D→1M; a main interval that does not divide the
  secondary (15m main, 1h secondary starting at :30 for a 09:30 session).
- Exchange-day bars in New York across both DST changes; a half-day; a holiday
  inside a week bar (with and without a session calendar).
- Secondary stream starts later than the main stream; ends earlier; has a hole.
- Secondary history shorter than the script's lookback on it (warm-up of the
  secondary series: `resolveWarmup` and `requiredHistoryFor` must size it).
- Higher interval requested that is *lower* than the main one through
  `security` (documented diagnostic), and the reverse for `lowerTf`.
- Two requests for the same feed share one stream; the same feed with
  different expressions does not share state.

### 5. Missing and late feeds

Define and test what a script sees, and what the host is told, when a
requested feed has no data for a bar: value `NaN`, one diagnostic with a stable
code per feed (not per bar), and the code is listed in the manifest docs. The
Data API currently has no trace of this (D-11); it needs the code to count.

### 6. Symbol identity (C-25)

Reproduce: request `NASDAQ:AAPL` with a feed registered as `AAPL` and the
reverse. Decide in the runtime docs: the runtime compares the strings the host
registered, and normalisation is the host's job (preferred: the runtime cannot
know exchange aliases). Then make it hard to get wrong: when a requested symbol
has no registered feed, the diagnostic names the requested string and the
registered ones. Export the comparison the runtime uses (or a
`normaliseFeedKey` helper if one exists) so both consumers key their feeds the
same way. Requesting the main symbol itself on the main interval returns the
main series without a feed; test it with and without `symInfo.ticker`.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `packages/alert-runner/src/securityWarmup.test.ts` | Create | Patterns A-D |
| `packages/runtime/src/request/alignHtfSeriesToLtf.ts` (+ unit/property/golden/bench) | Modify | Close-time visibility |
| `packages/runtime/src/request/bucketLtfBarsByMainContainment.ts` (+ tests) | Modify | Mirror rule |
| `packages/runtime/src/request/security.test.ts`, `requestNamespace.test.ts` | Modify | Alignment, symbols, missing feeds |
| `packages/alert-runner/src/runner.ts` (+ tests) | Modify | Only if still needed after the runtime fix |
| `packages/host-quickjs/src/securityExprWarmup.test.ts` | Modify | Same patterns on QuickJS |
| `packages/conformance/src/scenarios/` | Create | 2-3 scenarios for the rule |
| `docs/spec/semantics.md`, `docs/language/`, `packages/runtime/src/request/CLAUDE.md`, `packages/alert-runner/CLAUDE.md`, skills | Modify | The rule |

## Gates

`pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm conformance`,
`pnpm conformance:check`, `pnpm docs:check`, `pnpm docs:snippets`,
`pnpm skills:gate`, `pnpm bench:ci`, `build:dispatcher`.

## Changeset

`request-security-visibility.md`: `minor` for `@invinite-org/chartlang-runtime`
if visibility changes, else `patch`; `patch` for alert-runner and the hosts.

## Acceptance Criteria

- The visibility rule is written in the spec and in the package `CLAUDE.md`.
- Patterns A, B, C agree on every bar, for the plain and the expression form,
  on in-process and QuickJS.
- The prefix property holds for `alignHtfSeriesToLtf`.
- A missing feed yields one coded diagnostic; a late secondary bar is
  detectable by the host.
- Symbol comparison is documented and its helper exported.
- C-23, C-25 `fixed` or `refuted`.

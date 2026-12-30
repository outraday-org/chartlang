# alert-runner audit

> **Status: TODO**

## Goal

`@invinite-org/chartlang-alert-runner` fires exactly the alerts the runtime
would show on a chart, for every example that alerts, across restarts, and
tells its host in data (not message text) what happened.

## Prerequisites

Tasks 3 and 12.

## Current Behavior

- Public API (`packages/alert-runner/src/index.ts`): `createAlertRunner`,
  `createSeriesRunner`, `createBarAggregator`, `createFrequencyGate`,
  `requiredHistoryFor`, `snapshotFidelityOf`, `alertRunnerCapabilities`,
  `validateAlertInputs`, `intervalMs`, `AlertRunnerError`.
- `packages/conformance/src/alertRunner.test.ts` compares runner and runtime
  alerts over 200 golden bars and passes with as few as 5 compared scenarios.
  (C-30)
- `buildStateStoreKey` (`src/snapshot.ts`) has no runtime version, timezone,
  session or calendar in it. The Data API marks and discards old state itself
  (`EXCHANGE_TIME_MARK`). (C-26)
- The runtime prefixes `alert()` ids of named exports with `export:<name>/`
  (`packages/runtime/src/dep/emissionFilter.ts`). (C-27)
- Alert ids are not in the manifest; the Data API reads them from compiled
  text with a regular expression. (C-28)
- Both consumers detect a step overshoot by matching the message
  `"step overshoot"`. (C-29)
- Invariants to keep (from `packages/alert-runner/CLAUDE.md`): every bar is
  computed, frequency gates delivery only; one fire per bar under
  `once_per_bar*`, dedupe key on bar time; pre-close runs on a scratch copy;
  lossy scripts are never snapshotted; a budget abort fails the runner for
  good; warm-up only before the first bar; history sizing only in
  `requiredHistoryFor`.

## Desired Behavior

Runner equals runtime for every alerting example; snapshots cannot be resumed
under changed semantics; alert ids and budget aborts are part of the contract.

## Requirements

### 1. Runner vs runtime, all examples (C-30)

Extend `packages/conformance/src/alertRunner.test.ts`:

- Every example whose manifest declares an alert or alert condition (derive
  the list from the catalogue; assert the count so the test cannot shrink).
- Bars: `daily-2000` and `intraday-ny` from task 2.
- Reference: in-process `createScriptRunner`, one `history`; collect alerts
  with bar time.
- Runner: `warmUp` with `requiredHistoryFor(...)` bars, then `onBarClose` for
  the rest. Alerts on bars after warm-up must equal the reference's alerts on
  the same bars: id, bar time, message, payload.
- Repeat with warm-up ending at five different cut points. A fire that depends
  on the cut point means the history was too short: `requiredHistoryFor` (or
  the manifest's `warmup`) under-declares. Fix there.
- Frequencies: for each mode `createFrequencyGate` supports, the delivered set
  is the reference set filtered by that mode's rule, computed by a 10-line
  model in the test.

Pre-close runs: assert only that a pre-close evaluation leaves the live runner
untouched (the next `onBarClose` gives the same result as without it). The
`barstate` values inside a pre-close run are X-5.

### 2. Restart equivalence

For each exact script (per `snapshotFidelityOf`): run N bars, snapshot, build a
new runner, restore, continue; fires equal an uninterrupted run, with no
duplicate and no missing fire at the cut. For each lossy script: a new runner
re-warms and its fires from the cut on equal the uninterrupted run. Cut points:
on a firing bar, the bar before, the bar after.

### 3. Snapshot key (C-26)

Reproduce: snapshot a `session.isOpen` script with one timezone, restore with
another; show it resumes. Then add to the key (or to a validated header inside
the snapshot, whichever `packages/runtime/src/persistentStateStore.validate.ts`
already supports): the runtime's snapshot-semantics version, `symInfo.timezone`,
`symInfo.session`, and a hash of the session calendar when one is supplied.

- Introduce one constant in the runtime, `SNAPSHOT_SEMANTICS_VERSION`, bumped
  by hand whenever a change alters what restored state means; a test in
  `packages/runtime` pins the golden hashes of a small fixed set of snapshots
  and tells the developer to bump the constant when they change.
- A mismatch is refused with a `SnapshotError` code; the host replays. This
  invalidates every stored snapshot once on upgrade: say so in the changeset.
- The Data API can then drop `EXCHANGE_TIME_MARK` (task 20).

### 4. Alert ids (C-27, C-28)

- Reproduce C-27: a file with a default and a named export that both call
  `alert("x")`; list the ids the runner emits.
- Add the declared alert ids to the manifest: `alerts: { id: string; export?:
  string }[]`, with the id exactly as emitted (prefix included) and the bare id
  alongside. The compiler knows every call site now that aliases are a compile
  error (`stateful-primitive-alias`). Dynamic ids (`alert(someVar)`) make the
  list incomplete: the manifest says `alertsComplete: false`.
- This is a manifest contract change: update `docs/spec/manifest.md`,
  `packages/core` types (JSDoc, `@since`), `packages/compiler/CLAUDE.md`, the
  integrator skill. Optional field, so old modules stay valid.
- `alert_ids` filtering in a host can then use the manifest; add a helper in
  alert-runner if the filter belongs there, else document the format.

### 5. Structured aborts (C-29)

Give budget and overshoot outcomes a stable code on the error or diagnostic
(`AlertRunnerError.code` exists; check what the hosts pass through). Consumers
must be able to tell: step budget exceeded (retry later may work), memory
exceeded, time exceeded, script threw. Add the codes to `errors.ts` with JSDoc
and tests; keep the message text unchanged so existing string matches keep
working until the consumers switch.

### 6. Aggregation and intervals

`createBarAggregator` and `intervalMs`, table-driven: 1m into 5m, 15m, 30m, 1h,
4h, 1D, 1W, 1M; a session that starts at :30; a missing minute inside a bar; a
bar with no minutes at all (emit nothing, or an empty bar, per JSDoc); DST
days (23 h and 25 h) for 1D in New York; the first week of a year; volume sums
and OHLC of the result against a naive grouping. Month and week bars carry
`closeTime`.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `packages/conformance/src/alertRunner.test.ts` | Modify | All alerting examples |
| `packages/alert-runner/src/restart.test.ts` | Create | Restart equivalence |
| `packages/alert-runner/src/snapshot.ts` (+ test) | Modify | Key / header |
| `packages/runtime/src/persistentStateStore*.ts` (+ tests) | Modify | Semantics version |
| `packages/core/src/` manifest types, `packages/compiler/src/analysis/` | Modify | `alerts` in the manifest |
| `packages/alert-runner/src/errors.ts`, `runner.ts` (+ tests) | Modify | Codes |
| `packages/alert-runner/src/aggregate.test.ts`, `interval.test.ts` | Modify | Tables |
| `docs/spec/manifest.md`, package `CLAUDE.md` files, `skills/chartlang-setup/` | Modify | Contract |

If this spec's work exceeds one session, split at section 4: sections 1-3 and
5-6 first, the manifest change as `13b`, and renumber nothing else (13b runs
before 14).

## Gates

`pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm conformance`,
`pnpm docs:check`, `pnpm docs:gate`, `pnpm skills:gate`,
`pnpm compiler:version:gate`, `build:dispatcher`.

## Changeset

`alert-runner-audit.md`: `minor` for `@invinite-org/chartlang-alert-runner`
(codes, snapshot refusal), `minor` for `@invinite-org/chartlang-core` and
`@invinite-org/chartlang-compiler` (manifest `alerts`), `minor` for
`@invinite-org/chartlang-runtime` (semantics version), `patch` for the hosts.

## Acceptance Criteria

- Runner fires equal runtime fires for every alerting example, at five warm-up
  cut points, in every frequency mode.
- Restart never duplicates or drops a fire.
- A snapshot taken under another timezone, session, calendar or semantics
  version is refused.
- The manifest lists alert ids as emitted; a multi-export file shows the
  prefix.
- Budget outcomes have codes; tests cover each.
- C-26 to C-30 `fixed`.

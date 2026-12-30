# Alert runner uses declared warmup

> **Status: TODO**

## Goal

Let `chartlang-alert-runner` ask for the history a script declares, evaluated for
the alert's actual inputs.

## Prerequisites

Task 5.

## Current Behavior

`packages/alert-runner/src/runner.ts::requiredHistoryFor(manifest, minWarmUp)`
returns the largest of `maxLookback + 1`, `maxBarsBack`, the dynamic fallback and
the floor (1,000 by default). A script using `ta.sma(close, 1500)` gets 1,000
bars and stays `NaN` for its first 500 live bars. A caller that lowers the
floor to 0 gets one bar for `ta.sma(close, 200)`.

## Desired Behavior

```ts
requiredHistoryFor(manifest, 0, { length: 200 }) // 200 for ta.sma(close, inputs.length)
```

## Requirements

### 1. `requiredHistoryFor`

```ts
export function requiredHistoryFor(
    manifest: CreateAlertRunnerOpts["compiled"]["manifest"],
    minWarmUp: number,
    inputs?: Readonly<Record<string, unknown>>,
): number;
```

- Add `resolveWarmup(manifest, inputs)?.bars ?? 0` to the existing `Math.max`.
- The third parameter is optional, so existing callers compile and behave as
  before for manifests without `warmup`.
- The floor stays 1,000 by default. Lowering it for scripts with
  `complete: true` would change stored alerts' results and is the caller's choice.

### 2. Runner and series runner

- The call to change is in `openRunner` (`runner.ts`, near line 275), which
  both `createAlertRunner` and `createSeriesRunner` use. Pass the validated
  `inputs` it already holds, so `runner.requiredHistory()` matches what the
  caller computed with the same inputs.
- `series.ts::createSeriesRunner` has no sizing of its own; it needs a test, not
  a code change.
- The alert runner's input validation rejects out-of-range values, so
  `resolveWarmup` sees only values the script will run with.
- `resolveWarmup` comes from `@invinite-org/chartlang-core`. Add the dependency
  to `packages/alert-runner/package.json` if the package does not import core
  at run time yet.
- `resolveWarmup` caps at 5,000 bars. Confirm that
  `DEFAULT_ALERT_RUNNER_MAX_LOOKBACK` has the same value and assert it in a test,
  so the two constants cannot drift apart.

### 3. Snapshot compatibility

The snapshot key (`snapshot.ts`) holds `scriptHash`, `compilerVersion`,
`apiVersion`, `capabilitiesHash`, symbol and intervals.

- `capabilitiesHash`: `alertRunnerCapabilities` includes
  `maxLookback: max(5000, requiredHistory)`. With the cap in place the value
  does not change. Pin the hash for one manifest before and after the change.
- `scriptHash` is a hash of the compiled module, which embeds the manifest.
  A script **recompiled** with the task 5 compiler gets a new `scriptHash` and
  `compilerVersion`, so its old snapshot no longer matches and it warms up
  again. A stored module that is not recompiled keeps its identity.

Document both in `packages/alert-runner/CLAUDE.md`. Task 13 relies on it.

### 4. Tests

- A script needing 1,500 bars reports 1,500 and produces a finite value on the
  first live bar after warmup.
- The same through `createSeriesRunner`.
- A really compiled manifest with `maxBarsBack: 300` still reports 300
  (`runner.test.ts` pins it).
- Floor 0 with `sma(200)` reports 200.
- An input override raises and lowers the result.
- A manifest without `warmup` gives the same number as before.
- `complete: false` still uses the lower bound and the floor.
- `DEFAULT_MIN_WARM_UP_BARS` documentation no longer claims that `ta.*` needs are
  invisible.

### 5. Docs

`docs/hosts/alert-runner.md` (near line 102), `packages/alert-runner/CLAUDE.md`
and README (near line 32), `skills/chartlang-setup/references/server-alerts.md`
(near line 128), and the JSDoc in `runner.ts` and `types.ts` that describes
history sizing.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `packages/alert-runner/src/runner.ts` + tests | Modify | Sizing |
| `packages/alert-runner/src/series.test.ts` | Modify | Same rule through the series runner |
| `packages/alert-runner/src/types.ts`, `package.json` | Modify | JSDoc, core dependency if missing |
| Docs and skill above | Modify | Contract |

## Gates

`pnpm typecheck`, `pnpm lint`, alert-runner tests at 100% coverage,
`pnpm docs:check`, `pnpm readme:check`.

## Changeset

`.changeset/alert-runner-declared-warmup.md`: alert-runner minor.

## Acceptance Criteria

- [ ] Scripts needing more than 1,000 bars receive them.
- [ ] Caller and runner compute the same number.
- [ ] `capabilitiesHash` is unchanged, stored modules restore their snapshots,
      and the re-warm of recompiled scripts is documented.

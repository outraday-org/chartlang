# Gates that gate

> **Status: TODO**

## Goal

Make the gates this audit relies on fail when they should: coverage,
conformance, the CI step list, silent skips. Record the baseline of every gate
before any audit test is added.

## Prerequisites

None. The uncommitted work in the tree (`.changeset/bundle-history-capacity.md`,
`.changeset/stateful-primitive-alias.md` and their files) is committed or
stashed by its owner before this task starts; do not fold it into this task's
commits.

## Current Behavior

- `pnpm test` is `vitest run --coverage` with the root `vitest.config.ts`. That
  file has no `coverage.thresholds`. The 100% thresholds are in
  `packages/*/vitest.config.ts`, which CI does not run (C-1).
- `scripts/coverage-merge.ts` reads `packages/*/coverage/*`. The root run does
  not write those; missing files warn, `pct(0, 0)` is 100 (C-2).
- `scripts/run-conformance.ts` sets exit code 0 when the runner is missing
  (line 139) and prints `skip … not built` for an adapter that is not built
  (line 357) (C-3).
- CI (`.github/workflows/ci.yml`, lines 94-118) lacks `adapters:gate`,
  `compiler:version:gate`, `docs:snippets` (C-4).
- `packages/alert-runner/src/supportResistanceZones.test.ts:39` skips on
  `!artifactReady` without failing (C-5).
- Seven examples have committed `.chart.js` / `.d.ts` / `.manifest.json` next to
  the source in `examples/scripts/` (C-6).

## Desired Behavior

- A package below 100% coverage fails `pnpm test` in CI.
- `coverage:report` fails when it has nothing to merge.
- `pnpm conformance` fails when the runner or any listed adapter is missing.
- CI runs every step `check:content` runs.
- No test can skip silently because a build artifact is missing.
- Committed example build output is either gone or checked for staleness.

## Requirements

### 1. Baseline

Run and save the result of each gate before changing anything, in
`tasks/correctness-audit/baseline.md` (command, exit code, duration, failures
verbatim):

```
pnpm build && pnpm typecheck && pnpm lint && pnpm format:check && pnpm test
pnpm conformance && pnpm conformance:check && pnpm bench:ci
pnpm docs:check && pnpm docs:gate && pnpm examples:gate && pnpm examples:coverage
pnpm examples:idioms && pnpm examples:sync && pnpm hover:check && pnpm skills:gate
pnpm tz:gate && pnpm converter:docs:check && pnpm readme:check
pnpm adapters:gate && pnpm compiler:version:gate && pnpm docs:snippets
```

Also run each package's own `pnpm --filter <pkg> test` once and record the
coverage it reports. Any package below 100% becomes a finding (`C-` id) and is
brought to 100% in this task if it needs under ~50 lines of tests; otherwise it
is fixed in the task that owns the package (2-13) and the row says which.

**Authoring run, 2026-12-30, dirty tree (measured):** `pnpm typecheck` green.
`pnpm test`: 1,293 files, 12,372 tests, 436 s; 1 failed, 1 skipped. The failure
is `packages/compiler/src/analysis/producerHistory.test.ts` › "history of a
cross-file producer › comes from the producer's compiled manifest": timeout
after 5,000 ms. That file is part of the uncommitted work, and the run shared
the machine with other jobs, so it may be load. Re-run it alone; if it needs
more than 5 s by nature, give that test an explicit timeout, otherwise find the
cause. Name the one skipped test in `baseline.md`.

`packages/compiler/src/analysis/resolveIndexBound.property.test.ts` took about
256 s in the same run. Record its time; do not shorten it here.

### 2. Coverage (C-1, C-2)

Reproduce first: delete one test in a scratch branch, confirm `pnpm test` stays
green, then discard the branch.

Pick the smaller of these two and state the choice in the PR:

- **A.** Root `test` becomes `pnpm -r --workspace-concurrency=1 test` (each
  package's own config, thresholds included) plus the root-only test files
  (`examples/catalogue.test.ts`, adapters under `examples/*`) through a second
  vitest project.
- **B.** Keep the single root run and add `coverage.thresholds` with per-glob
  entries (`"packages/runtime/src/**": { 100 … }`) mirroring every per-package
  config, including each package's `exclude` list.

Whichever is chosen, per-package `exclude` lists stay the single source: do not
copy them by hand into two places without a test in `scripts/` that compares
them.

`scripts/coverage-merge.ts`: exit 1 when zero input files are found, and when a
package listed in `pnpm-workspace.yaml` under `packages/*` has no coverage
file. `pct(0, 0)` must not be reported as 100 for a missing package. Tests in
`scripts/` (run by `pnpm test:scripts`).

### 3. Conformance runner (C-3)

`scripts/run-conformance.ts`: a missing runner and an adapter that is not built
or fails to import are failures (exit 1) by default. Keep a flag
`--allow-missing` for local use and name it in `scripts/CLAUDE.md`. CI does not
pass it. Update the header comment at line 7. Tests in `scripts/`.

### 4. CI list (C-4)

Add `pnpm adapters:gate`, `pnpm compiler:version:gate`, `pnpm docs:snippets`
and `pnpm test:scripts` to the `test` job. Add a test in `scripts/` that parses
`package.json`'s `check:content` and `.github/workflows/ci.yml` and fails when a
`check:content` step has no CI line (allow-list with a reason for steps that
write, such as `format`).

### 5. Silent skips (C-5)

`packages/alert-runner/src/supportResistanceZones.test.ts`: follow the pattern
of `packages/host-quickjs/src/supportResistanceZones.test.ts` (fails on a
missing artifact unless `CHARTLANG_ALLOW_MISSING_HOST_ARTIFACTS=1`). Grep all
`skipIf` / `runIf` in `packages/*/src` and apply the same rule to each, except
`externalSeries.measure.test.ts` (opt-in measurement, keep).

### 6. Committed example output (C-6)

For each of the seven examples: compile the source and compare with the
committed files. If nothing imports the committed files, delete them and add
the patterns to `.gitignore`. If something does, add a staleness check to
`pnpm examples:sync` and regenerate.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `tasks/correctness-audit/baseline.md` | Create | Gate results before the audit |
| `package.json`, `vitest.config.ts` | Modify | Enforced thresholds |
| `scripts/coverage-merge.ts` (+ test) | Modify | Fail on empty input |
| `scripts/run-conformance.ts` (+ test) | Modify | Fail on missing runner/adapter |
| `scripts/ci-steps.test.ts` | Create | CI list equals `check:content` |
| `.github/workflows/ci.yml` | Modify | Four added steps |
| `packages/alert-runner/src/supportResistanceZones.test.ts` | Modify | No silent skip |
| `examples/scripts/*.chart.js` etc. | Delete or gate | C-6 |
| `scripts/CLAUDE.md`, `.github/CLAUDE.md`, `CONTRIBUTING.md` | Modify | Describe the gates as they now are |
| `tasks/correctness-audit/FINDINGS.md` | Modify | C-1 to C-6 |

## Gates

`pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`,
`pnpm test:scripts`, `pnpm conformance`, `pnpm conformance:check`,
`pnpm readme:check`.

## Changeset

None if only root tooling changes. If a package's source gains tests only, also
none. If a package's shipped code changes to reach 100%, a `patch` changeset
`audit-coverage-<package>.md` for that package.

## Acceptance Criteria

- `baseline.md` exists and lists every gate with its result.
- Removing a test from any package makes CI's test step fail (shown once, in the
  PR description).
- `pnpm coverage:report` on a tree without coverage files exits 1.
- `pnpm conformance` with `examples/canvas2d-adapter/dist` removed exits 1.
- CI runs every non-writing step of `check:content`; the new test guards it.
- No `skipIf` on a build artifact remains without the env override.
- C-1 to C-6 are `fixed` or `refuted` in `FINDINGS.md`.

# Release chartlang

> **Status: TODO**

## Goal

Publish tasks 1-6 to npm and record the exact versions for the consumers.

## Prerequisites

Tasks 1-6 merged or on one branch, each with its changeset. The owner approved
this release on 2026-12-30.

## Current Behavior

Published before this work: core 1.19.1, compiler 1.19.1, runtime 1.18.1,
adapter-kit 1.14.0, host-worker 1.8.2, host-quickjs 1.11.1, examples 0.6.0,
language-service 1.7.1, conformance 1.7.0, alert-runner 1.2.5, editor 2.5.13,
cli 1.4.1. `main` also holds the unreleased
commit `69f1b8a3` (`ta.vwap` uses `bar.vwap ?? hlc3`), and `.changeset/` was empty
on 2026-12-30.

## Requirements

### 1. Check the unreleased VWAP change

`69f1b8a3` changes runtime behaviour but carries neither a changeset nor a version
bump. Add a changeset covering the packages it touched (runtime, core, compiler
shim, alert-runner, host-quickjs), because this release ships it either way. invinite-data-api's worker already mentions the runtime release
that reads `bar.vwap`; name the change in the release notes.

`pnpm changeset status --since=origin/main` cannot find this gap: the commit is
already on `origin/main`. Write the changeset by hand.

### 1a. Coordinate with the live-bar-fixes release

`../invinite/tasks-julian/todo-0/chartlang-live-bar-fixes/` is a second task
folder that plans its own chartlang release (`7-release-chartlang.md`) and an
invinite adoption that edits the same runner files as tasks 9-12. Before
releasing, find out whether that work is on `main`, on a branch, or not
started. Publish one release that contains whatever is merged; do not publish
two competing versions. If its state is unclear, ask the owner.

### 2. Changeset completeness

- Run `pnpm changeset status --since=origin/main`.
- host-worker must be listed by hand. It depends on the runtime with
  `workspace:^`, so a runtime minor does not bump it, yet it inlines the runtime
  into `dist/worker-boot.js`. Its 1.8.2 release was such a manual "rebuild"
  entry.
- host-quickjs (`workspace:*`) and alert-runner are bumped automatically when
  the runtime is; their changelogs show it. Listing them is still fine, and
  host-quickjs's committed dispatcher must be rebuilt in any case.
- The language service and editor embed hover text and the compiler. Include them
  if `pnpm hover:check` or the build changed their output.

### 3. Full gate

Run once, with nothing else heavy on the machine:

```bash
pnpm install --frozen-lockfile
nice pnpm check:content
git status --short        # generated files must be committed
pnpm check:committed
nice pnpm check:site      # its own rule decides whether e2e is needed
```

Cap Vitest at 4 workers. Fix failures; do not skip a gate. CI does not run
`compiler:version:gate`, `adapters:gate` or `docs:snippets`, so this local run
is the only check of those three.

### 4. Review, then merge

- Branch, push, open the pull request with a summary of the behaviour change:
  scripts that name a bundled DST zone now return different results.
- Let the CI matrix (Ubuntu and macOS, Node 20 and 22) finish. The timezone gate
  must pass on both Node versions.
- Merge to `main`.

### 5. Publish

The `release` job in `.github/workflows/ci.yml` runs `changesets/action`:

1. The push to `main` opens or updates the version pull request from
   `changeset-release/main`.
2. Review it. Internal dependency ranges, `compiler:version:generate` output and
   the changelogs must agree.
3. Merge it. The next `main` run publishes to npm.

`pnpm publish:release` from a maintainer machine is the documented fallback. Use
it only if the job fails for reasons unrelated to the code.

### 6. Verify what was published

- `npm view @invinite-org/chartlang-<pkg> version` for every bumped package.
- In an empty directory under the session scratchpad, install compiler, runtime
  and host-quickjs from npm. Compile and run a script that plots
  `session.isOpen(bar.time, "0930-1600", "America/New_York")` over January and
  July bars, and print `resolveWarmup(manifest)` for `ta.donchian(252)`.
  Expected: correct sessions in both seasons and 252 bars.
- If the examples package was published, the job dispatches to invinite, which
  opens a template-sync pull request there. Coordinate with task 8 so the bump
  does not happen twice.

### 7. Record

Add a "Released versions" table to this folder's `README.md`, with every
published package, alert-runner and editor included. Tasks 8 and 13 pin those
exact versions; task 13 also needs them for its `minimumReleaseAgeExclude` list.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `.changeset/*.md` | Create where missing | Versioning |
| `CHANGELOG.md`, package versions | Generated | Version pull request |
| `tasks/timezones-and-warmup/README.md` | Modify | Released versions |

## Gates

`pnpm check` and `pnpm check:site`, plus the CI matrix.

## Changeset

None of its own beyond gaps found in section 2.

## Acceptance Criteria

- [ ] All bumped packages are on npm at the versions in the README.
- [ ] The clean install shows DST-correct sessions and 252 bars.
- [ ] The VWAP change is mentioned in a changelog.
- [ ] `main` is green after publishing.

# Release chartlang

> **Status: TODO**

## Goal

Publish the packages changed by tasks 1-14 in one release, with release notes
that tell each consumer what changes for it.

## Prerequisites

Tasks 1-14 merged; every chartlang row in `FINDINGS.md` is `fixed`, `refuted`
or `deferred`.

## Current Behavior

Releases go through changesets: a merged PR opens a "Version Packages" PR
(`.github/workflows/ci.yml`, release job); merging that publishes. Manual
fallback: `pnpm publish:release`. Previous run of this procedure:
`tasks/old/X-timezones-and-warmup/X-7-release-chartlang.md`.

Two invinite folders also end in a chartlang release and prefer to share one:
`../invinite/tasks-julian/todo-0/chartlang-live-bar-fixes` (task 7) and
`script-alert-pre-close-fixes` (task 3).

## Desired Behavior

One published set of versions; a written list of behaviour changes per
consumer; the versions recorded in this folder's README.

## Requirements

### 1. Join or go alone

> **Decided 01.01.2027: nothing left to join.** Both invinite folders released before this audit had a fix to ship.
> `script-alert-pre-close-fixes` went out on 31.12.2026 (runtime 1.21.0). `chartlang-live-bar-fixes` (its Task 8, not 7) went out on
> 01.01.2027: runtime 1.22.0, adapter-kit 1.16.0, compiler 1.22.0, host-worker 1.9.0, pine-converter 0.11.0, core 1.21.2,
> host-quickjs 1.12.3, alert-runner 1.5.1, conformance 1.8.2, cli 1.4.2, language-service 1.7.6, editor 2.5.18, examples 0.6.1.
> This audit releases alone, on top of these. Rows X-1 to X-4 of `FINDINGS.md` are fixed there, and C-15 for
> `ta.fixedRangeVolumeProfile` only. host-worker now asks for the exact runtime, and `pnpm worker-boot:gate` checks the built
> worker, so the host-worker point in section 2 needs no change by hand any more.

Check the status of the two invinite folders. If their chartlang tasks are
merged on `main` here, release together and say so in the notes. If not, do
not wait: release this audit alone. Either way, record the decision in the
README of this folder.

### 2. Pre-release checks

On `main`, clean tree:

```
pnpm install --frozen-lockfile && pnpm build && pnpm check
pnpm --filter chartlang-site e2e
```

`pnpm check` is `check:content` + `check:committed`. Then:

- Every changeset under `.changeset/` names the right packages and bump. A
  package whose `dist` changes without a changeset is a miss: compare
  `git diff <last release tag> -- packages/*/src` against the changeset list.
- `host-worker` depends on the runtime as `workspace:^` (X-4): confirm that the
  version PR bumps `host-worker` whenever the runtime is bumped, and that
  `packages/host-worker/dist/worker-boot.js` built from this tree contains the
  runtime of this release (grep a symbol added in this audit). If X-4's fix has
  not landed, add `@invinite-org/chartlang-host-worker: patch` by hand.
- `host-quickjs`: `dispatcherFreshness.test.ts` green after the final build.
- `pnpm compiler:version:gate` green (compiled output changed in tasks 11/13).

### 3. Behaviour-change list

Write `tasks/correctness-audit/RELEASE-NOTES.md` from the changesets, grouped
by what a consumer must do:

| Group | Content |
|-------|---------|
| Output changes | each primitive whose values changed, from which bar, why |
| Day boundary | `ta.vwap`, `ta.adr`, `pivotsStandard` with a timezone |
| `request.security` | visibility rule; which scripts see other values |
| Snapshots | stored snapshots refused once; which codes |
| Manifest | new optional `alerts` field; recompiled scripts get a new hash |
| Hosts | QuickJS loads all bundle shapes; truncated pushes; error codes |
| New | parity pack subpath |
| Compile errors | any script that compiled before and no longer does |

For each item: affected consumers (invinite chart / invinite server / Data
API), and the task in this folder that handles it (16-21).

### 4. Publish

Merge the version PR. After the publish job: verify each package on the
registry at the new version (`npm view <pkg> version`), and install them into a
scratch project to import `@invinite-org/chartlang-conformance/parity-pack`.

Both consumers have a minimum-release-age rule with the chartlang packages on
its exclude list (`pnpm-workspace.yaml`, `minimumReleaseAgeExclude`); new
packages or subpaths need no change there, a new package name would.

### 5. Record

Append a "Released versions" table to this folder's `README.md` (package →
version), as `tasks/old/X-timezones-and-warmup/README.md` does. Rename finished task
files to `X-<n>-…` per the folder convention.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `tasks/correctness-audit/RELEASE-NOTES.md` | Create | Per-consumer changes |
| `tasks/correctness-audit/README.md` | Modify | Released versions, join decision |
| `.changeset/*.md` | Modify | Only to correct a wrong bump |
| `CHANGELOG.md`, `packages/*/CHANGELOG.md` | Generated | By the version PR |

## Gates

`pnpm check`, `pnpm --filter chartlang-site e2e`, the CI run of the version PR.

## Changeset

None of its own.

## Acceptance Criteria

- All changed packages are published; versions verified on the registry.
- The shipped worker bundle contains this release's runtime.
- `RELEASE-NOTES.md` lists every behaviour change with affected consumers.
- The parity-pack subpath imports from the published package.
- README carries the version table and the join decision.

# invinite: adopt the chartlang release

> **Status: IMPLEMENTED; browser check done 2026-12-31; open: cache clearing after deploy (README)**

## Goal

Move `../invinite` to the versions published in task 7, sync templates and
skills, and remove statements that the release made false.

## Prerequisites

Task 7, with exact versions recorded in this folder's `README.md`.

## Current Behavior

`package.json` pins adapter-kit 1.14.0, compiler 1.19.1, core 1.19.1, editor
2.5.13, examples 0.6.0, host-quickjs 1.11.1, host-worker 1.8.2, language-service
1.7.1, runtime 1.18.1, pine-converter `^0.10.1`, and conformance `^1.7.0` as a dev
dependency. The working branch on 2026-12-30 was `wip-2026-12-29-3`. Its
uncommitted files were `convex/_generated/api.d.ts` and `todo-0` documents; none
of the files named in tasks 8-12 was dirty.

`tasks-julian/todo-0/chartlang-live-bar-fixes/` in invinite is a second plan that adopts a chartlang release in invinite
(`8-invinite-adopt.md`) and edits `chartlang-adapter` runner files. Read
its README before starting and agree the order with the owner, so the version
bump and the runner edits happen once (see task 7, section 1a).

## Requirements

### 1. Isolated branch

Work in a new worktree from the branch the owner currently integrates on. Do not
touch the existing worktree's uncommitted files.

### 2. Upgrade

- Set the exact released versions for every package that changed. Commit
  `bd3c4f3104b` is the precedent: it updated `package.json`, `pnpm-lock.yaml`,
  `THIRD_PARTY_NOTICES.md` and `shared/docs/web/legal/third-party-notices.md`.
- Check that one version of core and runtime resolves
  (`pnpm why @invinite-org/chartlang-core`). The worker boot script, the browser
  host and `agent-sandbox` must not mix versions.
- If the release job already opened a template-sync pull request, fold its change
  into this branch and close it with a note.

### 3. Templates and skills

- `pnpm chartlang:templates:sync`, then `pnpm chartlang:templates:gate`.
- Copy the regenerated `references/primitives.md` from chartlang into
  `.claude/skills/chartlang-coding/references/`, update the timezone passages in
  `SKILL.md` (section 7, near line 568, "v1 resolves UTC + fixed-offset only"),
  then run `pnpm chartlang:skills:sync` and `pnpm chartlang:skills:gate`.
- Keep invinite-specific passages. `check-chartlang-skills-parity.mjs` compares
  only the reference files; `SKILL.md` is excluded there
  (`UPSTREAM_SUPERSEDED_FILES`). Compare `SKILL.md` with the chartlang copy by
  hand.
- The skill grows the coding agent's prompt. If a prompt budget test fails,
  shorten the new wording before raising a budget.

### 4. Correct stale documentation

In `src/components/trading-chart/chartlang-adapter/CLAUDE.md` (about line 498) the
"RESIDUAL" paragraph says the compiler records no descriptor for a chart-symbol
`request.security` with a blank `input.interval` default, and that the fix belongs
upstream. That is fixed: `pine-sample-fixtures.test.ts` ("retains the
blank-default input interval declaration on the CHART symbol") expects
`{ interval: "" }`. Replace the paragraph with the current behaviour, and correct
the comment near line 695 of that test, which still points at the residual.

The public docs repeat the old statement: `shared/docs/web/markets/chartlang.md`
(near line 165) says a blank default on the chart's own symbol "is compiled
away". Correct it and run `pnpm gen:docs-corpus` for the generated copy in
`shared/docs/corpus/`.

### 5. Expected behaviour changes

Saved scripts that name a bundled DST zone now give different, correct results on
the chart, in the screener, in list feeds and in server backtests.

- **Compiled artifacts.** Read from code on 2026-12-30; confirm with one test
  each:
  - Cached modules hold the script and inlined `chartlang-core` code, not the
    runtime. Core's `time.*` only throws; the real functions come from the
    host's runtime. The timezone fix therefore applies at once, without
    recompiling.
  - Only the `hash:<source>:<apiVersion>:<compilerVersion>` key includes the
    compiler version (`convex/lib/chartlangArtifactKey.ts`). Old rows are still
    served to: the browser (newest row of any compiler version, up to 30 days),
    saved scripts in the screener (`script:<id>`, until the script is saved
    again), list feeds (`chartcond:`, no expiry) and pinned alerts (by design).
  - So `manifest.warmup` does **not** appear for those readers until a
    recompile. Task 10 fixes the `script:` reader. Do not change keys here.
- **Value caches.** `finderIndicatorValueCache` and `marketTechnicalValues`
  key on operand, symbol and exact bar time, with no runtime version. A value
  computed by the old runtime is served until the bar changes: minutes on
  intraday, up to a week on `1w` and a month on `1mo`. Clear both tables'
  rows for `1w` and `1mo` once with the deploy, or state in the pull request
  why waiting is acceptable. Only operands that use `time.*`, `session.*` or
  `ta.sessionVolumeProfile` can differ.
- The runtime change `bar.vwap ?? hlc3` has no effect here: both bar converters
  (`diff-candle-stream.ts`, `chartlangServerHost.ts`) drop `vwap`. Pin that with
  an assertion in an existing converter test, so a later change is noticed.

### 6. Tests

- Extend an existing real-host test: a script with
  `session.isOpen(bar.time, "0930-1600", "America/New_York")` over intraday bars in
  January and July, run through `createQuickJsHost` with the server capabilities.
- Run the adapter, editor, finder, backtest and `convex/shared` chartlang tests.

### 7. Browser check

On an intraday chart, add the "Session Window Flag" template and confirm that the
line covers 09:30-16:00 New York time in both seasons. Check that switching
timeframes stays as fast as before.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `package.json`, `pnpm-lock.yaml`, third-party notices | Modify | Versions |
| `chartlang-editor/templates/catalogue.ts` | Regenerate | Templates |
| `.claude/skills/chartlang-coding/**` and the vendored copy | Modify / sync | Skill |
| `chartlang-adapter/CLAUDE.md`, `pine-sample-fixtures.test.ts` | Modify | Stale text |
| `shared/docs/web/markets/chartlang.md` + corpus copy | Modify / regenerate | Stale text |
| Bar converter tests | Modify | `vwap` stays off the bars |

## Gates

Targeted Vitest runs (at most 4 workers), `pnpm chartlang:templates:gate`,
`pnpm chartlang:skills:gate`, then one `pnpm run check`. Its typecheck is
configured for a large heap (`--max-old-space-size=28672`), above the 5 GB limit
other sessions asked for, so run it alone or leave it to CI.

## Changeset

None; invinite does not use changesets.

## Acceptance Criteria

- [ ] One resolved version per chartlang package.
- [ ] Session template correct in both seasons in the browser.
- [ ] Each cache statement in section 5 is backed by a test or a measurement.
- [ ] Weekly and monthly cached values are cleared, or the delay is accepted in
      writing.
- [ ] No document claims that the blank-interval gap or the DST limit exists.

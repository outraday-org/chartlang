# invinite: size history from `warmup`

> **Status: IMPLEMENTED; open: disabled DB suite needs a preview deployment**

## Goal

Let the screener, list feeds, market columns and server backtest read how much
history a script needs, so authors no longer add
`const warmupBars = bar.close[252];`.

## Prerequisites

Task 8. Order after task 9 only avoids conflicting edits in the same venues.

## Current Behavior

- `convex/finderLists/finderIndicatorReplayWindow.lib.ts`:
  `declaredManifestLookback` returns `maxLookback` or `undefined`;
  `manifestLookback` falls back to 250; `replayBarBudget` adds one.
- `finderRuleResolution.lib.ts` refuses a saved script that declares nothing
  (`inactiveReasonForUndeclaredWarmup`).
- `companyListFeeds/evalActions.ts` uses `max(64, maxLookback)`. Feeds run only
  generated conditions, which carry the declaration line, so this is not a
  live defect; the change there is hardening.
- `ChartlangScriptHost.tsx` (near line 538) sizes chart history from
  `maxLookback` and `maxBarsBack`. It is out of scope here; see the README's
  follow-up list.
- `marketColumns/technicalComputeActions.ts` and the backtest's
  `resolveBacktestWarmupBars` use `manifestLookback`.
- Generated scripts emit the declaration line through
  `convex/lib/indicatorOperandRef.ts::warmupDeclarationLines`.

## Desired Behavior

A saved script with `ta.donchian(252)` runs in the screener unchanged, over 252
bars. A script whose need cannot be determined is still refused, with a sentence
that says so.

## Requirements

### 1. One reader

Change `declaredManifestLookback(candidate, inputs?)`:

1. If `resolveWarmup` (from `@invinite-org/chartlang-core`) answers with
   `complete: true`, return `bars - 1`. This includes `0`, for a script that
   needs only the current bar.
2. Otherwise, if `maxLookback > 0`, return the larger of it and the incomplete
   lower bound. This keeps every script that works today working, including those
   with the manual line.
3. Otherwise return `undefined`.

- The function takes `unknown`. Narrow to the needed fields; `resolveWarmup`
  returns `null` for malformed data.
- `0` is now a valid declaration. The only check that loses a `0` today is
  `value > 0` inside the reader itself. Its callers compare with `undefined`
  (`finderScriptOperands.ts`, `finderRuleResolution.lib.ts`,
  `finderIndicatorStageActions.ts`, `finderIndicatorEvalActions.ts`,
  `technicalComputeActions.ts`, `chartlangBacktestWindow.lib.ts`), and
  `replayBarBudget` / `candleFetchChunkSize` turn `0` into the 250 floor, which
  is right. Pin each with a test.
- The module must stay free of `"use node"`. Non-Node Convex code already
  value-imports core (`shared/chartlang/security-feed-plan.ts`), and
  `httpIsolateGraph.guard.test.ts` allows it.

### 2. Inputs

All these venues run with `resolveInputs: () => ({})`, so defaults apply and no
inputs are passed. State this at the call sites. If one passes values, hand the
same values to `resolveWarmup`.

### 3. Venues

- **Screener:** keep the 250-bar floor. A need above 250 widens the candle fetch
  by `CANDLE_LOOKBACK_CALENDAR_SLACK`; `candleFetchChunkSize` already shrinks
  batches. Decide what happens for very large needs: a script needing 5,000 daily
  bars across the whole universe is expensive. Existing budgets:
  `MAX_OPERAND_LOOKBACK_BARS` is 5,000, a call covers 500 symbols and 40,000
  rows, so 5,000 bars means 2 symbols per call. Refuse by name above a stated
  limit chosen from these, and never truncate silently. Task 14 gives this
  refusal a translated text; keep the needed and the allowed bar count
  available as numbers, not only inside the sentence.
- **List feeds:** use the shared reader and keep 64 as the floor.
  `alertWarmupDeclaration.test.ts` (near line 104) reads `evalActions.ts` from
  disk and requires the literal
  `Math.max(MIN_LOOKBACK_BARS, Math.floor(manifest.maxLookback))`. Update that
  expectation together with the code.
- **Market columns** (`technicalComputeActions.ts`) run only generated scripts
  and go through `manifestLookback`; they need a test, not a code change.
- **Backtest:** `windowTooLarge` now names real needs. A strategy with
  `ta.sma(close, 400)` correctly loses window size; check the message.
- **`minCapacity`:** the ring-buffer override stays. `warmup` does not size
  buffers.
- **`request.security`:** secondary feeds keep their own sizing.

### 4. Compiled-artifact cache

Artifacts cached by the old compiler have no `warmup`, so such scripts would still
be refused after the upgrade. The screener reads `script:<id>` rows, and
`ensureCompiledForSourceInner`
(`convex/chartlangAlertTemplates/compile.ts`, near line 148) returns any
existing row without looking at its compiler version. Changing
`chartlangArtifactKey.ts` would not help.

- In `ensureCompiledForSourceInner`, for `script:` keys only: when
  `existing.compilerVersion` differs from `getChartlangCompilerVersion()`,
  recompile and store. Rows already hold that field.
  - Never recompile `pinned:` rows.
  - If either version is `"unknown"`, there is nothing to compare: keep the
    row, so an unresolvable version cannot cause a recompile on every read.
  - If the recompile fails, keep and return the old row.
  - `chartcond:` rows cannot be rebuilt from their hash. They may stay old:
    their source carries the manual line.
- The save path reads the cached row directly (`finderScriptOperands.ts`, near
  line 151) inside a mutation, which cannot compile. A stale row would still be
  refused there. Treat a compiler-version mismatch as "not compiled yet" (the
  branch near line 215 already skips that case), so the action recompiles
  later.
- State what a recompile on demand costs for one screener run with many saved
  scripts, and whether it needs a concurrency limit.

Tests: a manifest without `warmup` behaves exactly as before; an old `script:`
row is recompiled once and then reused; a `pinned:` row is never touched; a
failed recompile keeps the old row.

### 5. Refusal text and agent guidance

- Rewrite `inactiveReasonForUndeclaredWarmup`: the history need could not be
  determined, usually because a length is computed at run time or the script reads
  another script's output. Keep the one-line remedy, which still works.
- Update rule 3 of the screener reference. The file
  `agent-sandbox/src/runtime/worker-invinite/skills/research/screener-reference.ts`
  is generated: edit `scripts/lib/screener-reference-builder.ts` (near line
  1567) and run `pnpm gen:screener-skill`. Its description is capped at 500
  characters.
- Other text telling authors to always add the line
  (`git grep "warmupBars = bar.close"`):
  `shared/docs/web/markets/finder.md` (near line 118) with its corpus copy
  (`pnpm gen:docs-corpus`), `convex/finderLists/CLAUDE.md` (near line 243), and
  the comments in `finderIndicatorReplayWindow.lib.ts` and
  `finderRuleResolution.lib.ts`.
- Pinned wording to update with it: `finderScriptOperand.test.ts` (near line
  219) and the `reasonFragment` "declares no warmup window" in
  `indicatorStageSuite.disabled.ts`.

### 6. Generated scripts keep their line

Leave `warmupDeclarationLines` and both generators alone. Their number includes
rules the compiler does not know, such as transition bars, and
`alertWarmupDeclaration.test.ts` pins them. Removing the line would change source
hashes and cached artifacts for no benefit.

### 7. Tests

- Saved scripts: `donchian(252)`, chained `sma(rsi)`, a length from an input, an
  incomplete one, one with the manual line, one from the old compiler.
- End to end on a real QuickJS host: `donchian(252)` over exactly the computed
  budget gives a finite last value; one bar fewer gives `NaN`.
- Feeds: `sma(200)` is finite.
- The `*.disabled.ts` DB suites cover the refusal
  (`indicatorStageSuite.disabled.ts`, `undeclaredWarmupScriptSource`). Its script
  may now be accepted; change it to one that really is undeterminable and follow
  the documented rename-and-run protocol.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `convex/finderLists/finderIndicatorReplayWindow.lib.ts` + tests | Modify | Reader |
| `convex/finderLists/{finderRuleResolution.lib,finderScriptOperands,finderIndicatorStageActions}.ts` | Modify | Screener |
| `convex/companyListFeeds/evalActions.ts`, `alertWarmupDeclaration.test.ts` | Modify | Feeds and their pin |
| `convex/chartlangBacktest/chartlangBacktestWindow.lib.ts` + tests | Modify | Backtest |
| `convex/chartlangAlertTemplates/compile.ts` + tests | Modify | Recompile stale `script:` rows |
| `scripts/lib/screener-reference-builder.ts`, generated `screener-reference.ts` | Modify / regenerate | Agent guidance |
| `shared/docs/web/markets/finder.md` + corpus copy, folder `CLAUDE.md` files, skills | Modify | Guidance |
| `convex/finderListsTests/indicatorStageSuite.disabled.ts`, `finderScriptOperand.test.ts` | Modify | Pinned wording |

## Gates

Targeted tests, `pnpm chartlang:skills:gate`, `pnpm run check`.
`pnpm test:convex` contains no finder, list-feed or backtest suite. The
refusal is covered by the disabled DB suite; run it by the protocol in
`convex/finderListsTests/CLAUDE.md`: preview deployment only, rename **both**
`indicatorStageSuite` and `testMutations`, run with `--push`, rename back,
publish again.

## Changeset

None.

## Acceptance Criteria

- [ ] A plain `ta.donchian(252)` script screens without a manual line.
- [ ] Undeterminable scripts are refused with a true reason.
- [ ] Every script that worked before still works.
- [ ] A saved script compiled before the upgrade is recompiled once and then
      screens without a manual line.
- [ ] Large needs hit a named limit, not a silent cut.

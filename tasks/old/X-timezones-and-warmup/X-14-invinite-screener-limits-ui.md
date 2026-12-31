# invinite: explain screener limits while building a screen

> **Status: IMPLEMENTED; browser check done 2026-12-31, whole market included; open: production deploy**

## Goal

Tell the person what a script or indicator rule can and cannot do **before** they
run the screen, and name the exact cause when a run cannot finish.

## Prerequisites

Task 10, which rewrites the history refusal this task presents. No new chartlang
version is needed.

## Current Behavior

Read from code at `8dac6571ffe`; not yet checked in the browser. Line numbers
below are hints from 2026-12-30; find the symbol, not the line.

| Limit | Shown today |
|-------|-------------|
| Eight timeframes (`FINDER_INDICATOR_INTERVALS`) | Good: only valid ones are offered |
| Script does not compile, or has no titled output | Good: `ChartlangScriptOperandConfig.tsx` explains each state |
| History need unknown | Only after the rule is set up, as technical English text |
| 3 distinct scripts (`MAX_SCRIPT_OPERAND_SCRIPTS`) | Only as a refusal |
| 500 listings per run (`MAX_INDICATOR_SYMBOLS`) | Generic: "Use fewer or narrower rules, or try again" |
| Script runs with its default inputs | Not shown |

The 500 limit applies to **every** indicator rule, not only to scripts. The
matcher (`finderBooleanMatcher.lib.ts`) counts the undecided listings and hands
them to the indicator reader, `createFinderBooleanIndicatorReader` in
`finderIndicatorStageActions.ts`. The stage spends its rate-limit token, cuts to
the first 500 (`capCandidates`), compiles scripts, debits
(`debitScreenerEvaluation`) and then reads candles. The rest stay `unknown`, so
`matchFinderBoolean` returns
`{ kind: "incomplete", reasons: [...] }` with `unresolvedLeaves`
(the other reasons are `candidateRead` and `candidateLimit`).
`finderListActions.ts` logs the reasons, drops them and throws one fixed message
through `refuseIncompleteFinderScreen` (`convex/finderLists/types.ts`).
"Try again" cannot help in that case, and the run has been charged.

Further facts the requirements build on:

- Result caps: 1,000 for saved lists and 8,000 (`SCREENER_MAX_MATCHES`) for
  preview and ad-hoc runs; the candidate read fetches the cap plus one.
- Three doors (`finderListActions.ts`, near lines 440, 849 and 950) spend their
  own rate-limit token before the matcher runs.
- The preview runs in `authoring` mode. Inactive rules are **thrown** there
  (`refuseInactiveFinderRules`, code `finder_rules_inactive`, joined English
  message only), and `previewFinderListAction` returns no `inactiveRules`.
- `finderIndicatorLimits.ts` has no imports and the client already imports it.
- Neither limit is enforced or shown in the builder today.

## Requirements

### 1. Carry the cause

- Extend the `incomplete` result in `finderBooleanMatcher.lib.ts` with a reason
  `indicatorLimit` and
  `{ undecided: number; limit: number; atLeast: boolean }`.
- `undecided` is the number of listings that reached the indicator stage. It
  counts listings, so share classes, ETFs and coins count separately. Set
  `atLeast: true` when the candidate read was not exhausted, because the real
  number is then higher.
- **Report the limit only when it is the cause.** A failed SQL, metric, price or
  team read is swallowed by `apply` / `applyPartial`; every candidate then stays
  `unknown` and would be counted as undecided, and a retry *does* help there.
  Report `indicatorLimit` only if no earlier read failed or left unknowns, and
  at least one indicator leaf is runnable (an unavailable script leaf also
  keeps listings undecided). Otherwise keep `unresolvedLeaves`.
- Do not report the limit when 500 or fewer were sent and some could not be
  read.
- **Second cause: `candidateLimit`.** The matcher already returns it when the
  candidate read was not exhausted. Pass it through in the error data with
  `{ candidatesRead: number }`. A retry cannot help there either. When both
  causes apply, report `indicatorLimit` first; it names the more useful number.
- **Source-list runs.** Add `sourceList: boolean` to the `indicatorLimit`
  details: true when the candidates come from a source list. The server adds
  sibling share classes to a source roster (`expandSourceListIdentifiers`), so
  a list of at most 500 items can still exceed the limit. Section 4 uses the
  flag to pick the sentence.
- `refuseIncompleteFinderScreen` takes the details and puts them into the
  `ConvexError` data (today `{ severity, code, message }`). The code
  `finder_evaluation_incomplete` stays. Its consumers:

  | Consumer | Change |
  |----------|--------|
  | `convex/invApi/dataScreen.ts`, `invApi/listSmartList.ts`, `workbookData/workbookDataCore.lib.ts` | Specific text; see the next point |
  | `convex/spaceAutomations/automationActions.ts` (near line 9978), run-log text in `finderListRefConditions.ts` | Specific text in the run log |
  | `src/components/finder/FinderEmptyResultsState.tsx` | Section 4 |
  | `convex/agent/http/screenerAgentHttp.ts`, `convex/cli/cliRestGateway.ts` | Pass the server message on; the new English message is enough |
  | `ChartScreenerArm.tsx`, `DocumentEmbedLiveBlockBodies.tsx`, the toast in `FinderListViewer.tsx` | Use the shared sentence from section 4, or German users see English |

- **Typed public API.** These doors map the error to `read_failed`: status 503,
  retry `same`, remedy "Send the same call again"
  (`inv-api/src/contract/refusals-boards.ts`, `refusal-categories.ts`). A
  specific text under that remedy would contradict itself. Add a variant with
  retry `never` and a remedy that says to narrow the screen, then run
  `pnpm gen:inv-api`.
- Parse the data defensively in the client; a stored or older error has none.

### 2. Do not charge for a run that cannot finish

Stop **in the matcher**, before it calls the indicator reader. Only the matcher
knows the undecided count together with the result cap, and it knows both
before the stage's token, the debit and the candle reads.

- **Overflow exception.** With the 8,000 cap it cannot occur: all 8,001
  candidates would have to match while more than 500 are unknown. With the
  1,000 cap of saved lists it can, for example an OR rule with 1,001 matches
  sorted before the 501st undecided listing. An "already decided prefix" is
  not the test, because indicator answers for the first 500 can complete the
  prefix. The exact test: among the candidates **before the 501st undecided
  one**, are at least `cap + 1` not a `miss`? If yes, run the stage as today.
  If the plain rules alone already certify overflow, return it without the
  stage.
- The reader test in `finderBooleanReaders.test.ts` ("keeps the existing
  500-listing budget shared by every indicator alternative") calls the reader
  directly and stays as it is. Add matcher tests instead.
- **`candidateLimit`.** Exhaustion is known before the stage. A non-exhausted
  run can end only as `overflow` or `incomplete`, never complete, so the stage
  is worth running only when it could still prove overflow. Apply the same
  test: run the stage only if the non-misses plus the undecided listings the
  stage would read (at most 500) can reach `cap + 1`. Otherwise stop before
  the stage with `candidateLimit`.
- "Costs nothing" means: no stage token, no debit, no candle read. The doors'
  own rate-limit token (see "Current Behavior") is still spent; do not move it.
- `runIndicatorStage` keeps its behaviour. It serves automation inline
  conditions and market operands and `conditionalFieldSet/marketApply.ts`.
  Automations that reference a saved smart list go through the matcher and
  **do** change; say so in the pull request.

### 3. Hints in the builder

Show them where the choice is made, as short muted text, not as a dialog.

- **As soon as an indicator or script rule exists** in `FilterPopoverContent`:

  > Indicator rules check up to 500 assets. Narrow the search first, for example
  > by sector or market cap.

  Hide it when the search is limited to a source list: a list holds at most
  500 items on every plan, and "narrow by sector" is the wrong advice for
  someone screening their own list. A list near 500 can still exceed the limit
  through sibling share classes; the source-list sentence in section 4 covers
  that rare case. Do not add a request for the list size.
- **In `ChartlangScriptOperandConfig`** and on a chosen script rule:

  > Uses the script's default settings, not the settings on your chart.
- **Third script chosen:** say that three scripts are the maximum. For a fourth,
  disable picking a new script and explain that one script can plot several
  values; scripts already used stay selectable. The server refusal stays.
  - Count distinct script ids over the whole tree with
    `collectScriptOperandRefs` (`indicatorRules.ts`), which walks groups and is
    client-safe. Do not import `distinctScriptOperandIds`: its file holds an
    `internalQuery`.
  - Exclude the operand being edited from the count, or a person with three
    scripts cannot swap one for another.
  - The pick happens in `OperandSide` (`chart-condition/ConditionRow.tsx`), then
    `IndicatorSelectDialog`, then `IndicatorCatalogue`, which hard-codes
    `disabled={false}` for script rows. Thread the state through
    `FilterRuleRow.tsx`.
- An OR rule does not narrow an indicator rule. If the only plain rules are OR
  siblings of the indicator rule, the text must not suggest they help.

Read numbers from the shared constants, never from text:
`MAX_INDICATOR_SYMBOLS` and `MAX_SCRIPT_OPERAND_SCRIPTS` in
`convex/finderLists/finderIndicatorLimits.ts` (importable from the client;
`browserImportsNoFunctionModules.guard.test.ts` guards the boundary).

Gate every hint on `allowScriptOperands`. Exactly three mounts pass it:
`FinderListForm`, `SmartFilterImportDialog`, `RemoveBySmartFilterDialog`. The
alert builder shares `OperandSide`, and automations and conditional field sets
mount `IndicatorRuleRow` without the flag; they have other limits and must not
show the hints. `src/components/finder/CLAUDE.md` says "all five finder mounts"
pass the flag; correct it to three.

### 4. Clear failure

Replace the generic sentence when details are present:

> Too many assets for the indicator rules: 2,340 of at most 500. Add a rule that
> every result must match, for example sector or market cap.

- With `atLeast`, write "more than {undecided}". The count is of the candidates
  read, not of the cap: a non-exhausted run can have 2,340 undecided.
- With `sourceList`, the remedy "sector or market cap" does not fit someone
  screening their own list:

  > This list covers 512 assets including other share classes; at most 500 can
  > be checked. Remove some assets, or add a rule that every result must match.
- For `candidateLimit`:

  > The search covers more than 8,000 assets and cannot finish. Add a rule that
  > every result must match.

  Take the number from `candidatesRead`, not from text.
- No "Try again" button for `indicatorLimit` and `candidateLimit`, only "Edit
  filters". Real read failures keep the retry. `FinderFailedSearchState` (in
  `FinderEmptyResultsState.tsx`) shows both buttons always today.
- Use one shared function for the sentence, in `FinderFailedSearchState`, the
  preview and the three surfaces named in section 1.
- **Preview:** today a failure goes to `handleLimitError` or a toast
  (`use-smart-filter-preview.ts`), and the hook returns no error. Return the
  error and show it in the footer of `FinderListForm`, where the match count
  normally stands. Plan-limit errors stay on `handleLimitError`, which offers
  the upgrade. Do not also show a toast for the two limit causes.
- The two dialogs have no footer count. They render a result block only when
  `previewResult` exists; show the error in that block's place.
- `FinderListForm`'s `isRefused` does not cover a failed preview, so such a list can
  be saved and then fail on its page. Block saving for `indicatorLimit` and
  `candidateLimit`. Keep saving possible after a temporary read failure.
- **Pending preview.** `isSearching` turns true only when the request starts,
  after a 700 ms debounce for indicator rules; until then `previewResult` is
  null and Save is enabled. Block saving while a preview for the current
  criteria is pending as well.
- Clear the error as soon as the criteria change.

### 5. History refusal in plain words

Refusal texts are built on the server in English
(`finderRuleResolution.lib.ts`) and contain raw ids such as `chartlang:<id>`.
An entry is `{ kind, fieldId, seriesKey?, reason }`. For script refusals add a
stable, optional `reasonCode` and let the client show a translated sentence.
Keep the English `reason` for agents and API callers, and as fallback for unknown
codes. Cover: history unknown, history need above the limit (the refusal task 10
adds; carry the needed and allowed bars), too many scripts, script missing,
does not compile, output missing, timeframe not served, malformed operand, and
an intraday-only indicator on a daily interval.

The code must reach the builder, which it would not today:

- **Preview and save throw.** Put the structured entries into the data of the
  `finder_rules_inactive` error and parse them in the preview. Returning
  `inactiveRules` from `previewFinderListAction` is not enough, because
  authoring mode never gets that far.
- `vFinderInactiveRule` is a strict `v.object`: add the new fields as optional.
  Entries are stored in `screenerMatchSets` (a five-minute memo), so older rows
  lack them.
- `parseInactiveRules` (`company-list-table/lib/inactive-rules.ts`) rebuilds
  each entry from a fixed key list and would drop `reasonCode` silently. Extend
  it and the `InactiveRule` type. Unknown or missing codes must still show the
  rule as inactive.
- `InactiveRuleNotice.tsx` prints `reason` verbatim and already translates one
  reason by comparing the string. Replace that comparison with the code.
- **Script name.** Resolve it in the client with `useTeamChartlangScriptNames`
  (used in `ConditionRow.tsx`). Do not thread it through the server: the
  operand facts carry no name, they are part of the memo key, so a rename would
  miss the memo, and a foreign script must stay indistinguishable from a
  missing one.
- **Published REST answer.** `shapeScreenerResultsPage`
  (`finderResultsPage.lib.ts`) passes entries through whole, while the
  published schema lists only `kind`, `fieldId`, `seriesKey` and `reason`
  (`shared/api/endpoints/companies-and-lists.ts`). Strip the new fields there
  and pin it with a test.

### 6. Text, docs and agent

- All new text through Lingui, with `<Plural one=… other=… />` and
  `formatNumber` from `@/lib/locale/format-number`. German entries go into
  `src/integrations/internationalization/locales/de/messages.po`; then
  `pnpm lingui:compile`. The repo's guidance conflicts on `pnpm lingui:extract`
  (the `add-translation` skill says run it, `de-empty-msgstr.guard.test.ts`
  says entries are added by hand): follow the guard test. `pnpm run check` has
  no Lingui step, so run the two German guard tests by name.
- User documentation in `shared/docs/web/markets/finder.md`. It already states
  the 500 listings (near line 240) and the three scripts (near line 130). Add
  the eight timeframes (`1m 5m 15m 30m 1h 1d 1w 1mo`), the note that 2h and 4h
  are not available, the default-inputs note and the new failure message. Then
  run `pnpm gen:docs-corpus`. Tests pin phrases of that page:
  `shared/api/statement-honesty.test.ts`,
  `shared/docs/lists-into-imagine-docs.test.ts`, `docs-assistant.test.ts`.
- The agent's screener reference states the 500 limit (builder near line 1539).
  Add that a refused run now reports the number, and that scripts use their
  default inputs. The file `screener-reference.ts` is generated: edit
  `scripts/lib/screener-reference-builder.ts` and run `pnpm gen:screener-skill`.
  The skill body is about 26,420 characters against a hard cap of 26,500
  (`MAX_SKILL_CHARS`), and task 10 edits it too: shorten existing text to make
  room; raise the cap only with a stated reason.
- `scripts/lib/indicators-reference-builder.ts` (near line 776) tells the agent
  that a screen above 500 is "TRUNCATED, not refused". That is wrong today and
  stays wrong: correct it and run `pnpm gen:indicators-skill`.

### 7. Tests

- Matcher: 500 and 501 undecided; AND narrowing below 500; OR sibling not
  narrowing; non-exhausted candidates; a read failure with fewer than 500; a
  failed plain read with more than 500 unknown reports `unresolvedLeaves`, not
  the limit; every indicator leaf unavailable; overflow with the 1,000 cap
  still runs the stage, and cannot occur with the 8,000 cap.
- `candidateLimit`: non-exhausted with 500 or fewer undecided stops before the
  stage; the same run that can still reach `cap + 1` runs it and reports
  overflow; both causes at once report `indicatorLimit`.
- Source list of 498 items that expands past 500: `sourceList: true` and the
  list sentence.
- No stage token, no charge and no candle read above the limit.
- Error data survives the action boundary, and all consumers in section 1 use
  it; the typed API answers with retry `never`.
- Builder: each hint, hidden cases, third and fourth script, groups counted,
  swapping one of three scripts allowed.
- Form: failure in the footer, saving blocked, also while a preview is pending,
  cleared on edit, allowed after a read failure.
- Inactive rules: the code reaches the preview through the thrown error; an
  entry without a code still shows as inactive; the REST answer has no new
  field.
- Alert builder shows none of the hints.
- An old error without details shows the existing generic sentence.

### 8. Browser check

Build a screen over all US stocks with a script rule: the hint appears, the
preview names the number, saving is blocked. Add a sector rule until fewer than
500 remain: it runs. Repeat in German and at a narrow window width.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `convex/finderLists/{finderBooleanMatcher.lib,types,finderListActions}.ts` + tests | Modify | Cause, no charge |
| `convex/finderLists/{finderRuleResolution.lib,finderResultsPage.lib}.ts` + tests | Modify | Reason codes, REST strip |
| `convex/invApi/{dataScreen,listSmartList}.ts`, `convex/workbookData/workbookDataCore.lib.ts` | Modify | Specific text |
| `inv-api/src/contract/{refusals-boards,refusal-categories}.ts` + generated output | Modify, then `pnpm gen:inv-api` | Retry `never` variant |
| `convex/spaceAutomations/{automationActions,finderListRefConditions}.ts` | Modify | Run-log text |
| `src/components/company-list-table/{FilterPopoverContent,IndicatorRuleRow,FilterRuleRow,InactiveRuleNotice}.tsx`, `lib/inactive-rules.ts` | Modify | Hints, reason codes |
| `src/components/chart-condition/{ChartlangScriptOperandConfig,ConditionRow}.tsx`, `IndicatorSelectDialog`, `IndicatorCatalogue` | Modify | Default inputs, fourth-script lock |
| `src/components/company-list-table/hooks/use-smart-filter-preview.ts` and the two dialogs | Modify | Preview error |
| `src/components/finder/{FinderListForm,FinderEmptyResultsState,FinderListViewer}.tsx`, `ChartScreenerArm.tsx`, `DocumentEmbedLiveBlockBodies.tsx` | Modify | Failure text |
| `shared/docs/web/markets/finder.md`, `scripts/lib/{screener,indicators}-reference-builder.ts` | Modify, then regenerate | Docs and agent |
| `locales/de/messages.po`, `src/components/finder/CLAUDE.md`, `convex/finderLists/CLAUDE.md` | Modify | Translations, contract |

If the reason codes in section 5 make this too large for one session, land
sections 1-4 first.

## Gates

Targeted tests with at most 4 workers (the two German guard tests and the
`finder.md` phrase tests included), `pnpm gen:docs-corpus`,
`pnpm gen:screener-skill`, `pnpm gen:indicators-skill` and `pnpm gen:inv-api`
with their outputs committed, then `pnpm run check`.

## Changeset

None.

## Acceptance Criteria

- [ ] The 500 limit and default inputs are visible before the first run.
- [ ] A run over the limit names the number and the remedy, and spends no stage
      token, debit or candle read.
- [ ] A search over more than the candidate cap says so, without "Try again".
- [ ] A source list that expands past 500 gets the list sentence.
- [ ] A read failure is never reported as "too many assets".
- [ ] A saved list that would overflow still reports overflow.
- [ ] A screen known to exceed the limit cannot be saved.
- [ ] The typed API no longer tells callers to repeat a call that cannot finish.
- [ ] Translated refusal reasons appear in the builder's preview.
- [ ] Every text exists in German.
- [ ] Alert screens are unchanged.

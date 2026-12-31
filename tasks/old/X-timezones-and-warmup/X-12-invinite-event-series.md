# invinite: company events as series

> **Status: IMPLEMENTED; browser check done 2026-12-31; open: production deploy**

## Goal

Let a script bind `input.externalSeries` to dated company events, so authors can
mark dividends, earnings calls and insider filings or react to them in `compute`.

## Prerequisites

Task 11, because both edit the lane's chartlang wiring. No library change:
`input.externalSeries` already accepts any aligned number series.

## Current Behavior

- `chartlang-external-series-registry.ts` offers three binding kinds: `ohlc`,
  `builtinIndicator`, `chartlangOutput`.
- `grid/EventBubblePublisher.tsx` loads filings, earnings calls, news and
  dividends for the lane, but only when event bubbles are enabled.
- Alerts refuse unknown binding kinds by name
  (`convex/alerts/alertInputSupport.lib.ts`, `"unsupportedKind"`).

## Desired Behavior

The input's source picker has a "Company events" group:

| Series key | Value on a bar |
|------------|----------------|
| `dividendAmount` | Sum of dividends with their ex-date on this bar, in the payout currency, split-adjusted |
| `earningsCall` | `1` if an earnings call falls on this bar |
| `insiderFilings` | Number of Form 4 and 4/A filings on this bar |

```ts
const div = inputs.dividends.current; // NaN, 0 or the amount
```

The documented example must mark dividends with a per-bar **plot** (marker,
label or shape style), not with `draw.marker`: drawing ids restart on every
bar, so one call site keeps one handle and only the latest dividend would be
marked.

## Requirements

### 1. No look-ahead

This is the core requirement. A bar may only carry what was knowable by then.

| Event | Date known as | Placed on |
|-------|---------------|-----------|
| Dividend ex-date | Date, announced earlier | The bar covering that exchange day (intraday: its first bar) |
| Earnings call with a time | Instant `conferenceDate` | First bar **opening** at or after the instant, on every interval |
| Earnings call, date only | Exchange day | First bar opening after that exchange day |
| Form 4 | `filingDate`, a date without a time | First bar opening **after** that exchange day; daily: the next bar |

- "The daily bar containing the instant" would leak: a 16:30 New York call
  would sit on a bar that closed at 16:00. Hence "first bar opening at or after"
  for daily and longer too.
- **Dates carry no zone.** `filingDate` and `exDividendDate` are Postgres
  `timestamp` strings without a zone, and `bucketChartEvents` parses them with
  `Date.parse`, which reads them in the viewer's zone. Never turn them into
  instants. Compare `YYYY-MM-DD` day keys: the event's date against each bar's
  exchange day from `exchangeDayKey(timeMs, timeZone)`
  (`shared/market-calendar/us-market-calendar.ts`). The holiday table there
  covers 2024-2028 only, less than five years of dividends, so derive "next
  day" from the bars themselves, not from the calendar.
- `company_filings` has no acceptance-time column, so the one-day delay stays.
- Date-only calls: reuse `conferenceDateMs`, `isDateOnlyConferenceInstant` and
  `earningsCallDayOf` from `shared/market-calendar/earnings-call-day.ts`; do not
  write a second midnight test. A real 20:00 New York summer call is also
  stored at `00:00Z`; only the view's `call_date` tells them apart.
- `bucketChartEvents` uses `findIndexAtTime`, which puts an event on the bar **at
  or before** it. That suits a marker but can leak the future into a script.
  Do not reuse that placement; write a separate function.
- An event in a gap (weekend, holiday, pre-market) goes to the next bar.
- Cancelled or postponed calls are ignored. The list hook does not deliver
  this today: `listEarningsCallEventsAction`
  (`convex/externalBackend/earningsBackend/earningsEvents.ts`) neither selects
  nor returns `standing` and filters on `event_type` only, so cancelled rows are
  included. Extend the action to return the status, or apply
  `stillScheduledCallsOnly()` from
  `shared/data-read-core/earnings/earnings-layout.ts`, and test it.
- Future events produce nothing.
- **Split adjustment.** `cashAmount` is split-adjusted; the pre-split
  `originalCashAmount` is not returned. A later split therefore changes past
  values. This is the one accepted exception to the look-ahead rule; state it in
  the skill and exclude it from the property test.

### 2. Zero versus unknown

- `0`: the bar lies inside the period the query covers and has no event.
- `NaN`: unknown. Bars before the covered start are `NaN`, never `0`.
  - Dividends: the action's default five years **and** 200 rows; compare
    `totalCount` with the rows returned.
  - Filings: the row limit; `total` / `nextOffset` show whether it was hit.
  - Earnings calls: the list has no stated start. Coverage starts at the oldest
    returned call.
- If a row cap is reached, coverage starts after the oldest returned day,
  because that day may be incomplete.
- A dividend row with a missing amount is coerced to `0` by `dividendTypes.ts`,
  and `currency` can be `null`. A missing amount makes the bar `NaN`, not `0`.
- While loading, the binding is `warming`; on error every bar is `NaN` and the
  settings panel says so. Never show `0` for a failed read.
- Assets without such data (crypto, commodities) do not offer the group.

### 3. Binding and registry

```ts
| { readonly kind: "companyEvent"; readonly seriesKey: CompanyEventSeriesKey }
```

- It carries no symbol: it means the lane's own company and follows a symbol
  change.
- Extend `bindingOptionId`, `resolve`, `availability` and option building. The
  registry builder stays pure; pass resolved series in through its context.
- `availability` can return `warming` only for `chartlangOutput` today; add it
  for the new kind.
- Places that switch on the kind and need a change:
  `ChartlangSettingsInputsTab.tsx` (option grouping near line 634 and its
  `groupLabel`; unknown groups fall into "Chartlang scripts"),
  `chartlang-editor/settings/use-chartlang-instance-settings.ts` (near line
  156, builds the registry behind the settings dropdown),
  `chartlang-editor/PreviewScriptBridge.tsx` (near line 254, the preview
  registry), `use-chartlang-external-series-registry.ts`,
  `chartlang-external-series-feeds.ts`, the cycle guard,
  `collab/chart-debug-window.ts` and `alerts/chartlang-producers.ts`. Find the
  rest with `git grep '"chartlangOutput"'`.
- No change, but a test each: `grid/chartlang-lane-identity.ts` passes other
  kinds through (a copied lane keeps the binding);
  `chartlang-instance-settings-params.ts` has no kind switch.
- Stored chart settings are `params: v.any()`
  (`convex/tradingChartLayoutTemplates/types.lib.ts`,
  `tradingChartIndicatorTemplates/types.ts`), so a saved binding survives a
  reload without a validator change. **Do not** add the kind to the alert-side
  validators (`vExternalSeriesAlertBindings`, `platformMapping.ts`,
  `shared/api/endpoints/tracking-and-alerts.ts`); see section 6.

### 4. Loading

- Create one hook, `use-company-event-series.ts`. For earnings calls and
  dividends use the same query hooks and arguments as `EventBubblePublisher`,
  so React Query shares the cache.
- Filings need their own arguments. The publisher asks for the newest 200
  filings of **all** forms; the server applies `formTypes` before the limit
  (`convex/externalBackend/backend/filings.ts`, `listCompanyFilings`). Pass
  `formTypes: ["4", "4/A"]` and a limit of up to 500. This is a separate cache
  entry, which is intended.
- The publisher is not mounted for viewers and loads only enabled bubble
  types; the hook must not depend on it.
- Fetch only event types some script on the lane is bound to. A lane without such a
  binding makes no new request, and hiding bubbles does not disable the series.
- Use no placeholder data across symbol changes: the old company's events must not
  appear on the new chart.
- Aligned arrays are memoised by candle identity. A live tick on the last bar must
  not rebuild them.

### 5. Restart and performance

A resolved query changes the feed. The external-series effect in
`use-chartlang-runner.ts` is keyed on a structural key; include a data version for
event series so a late result re-seeds the script once. The key already covers
"binding resolves or not", so the first result re-seeds without it; the data
version is needed when resolved data changes later.

The `warming` handover exists only in `swapHost` (near line 1257). The live
re-seed effect (about lines 1511-1553) and ordinary candle pushes ignore it, so
a symbol change, where the binding goes from ready to loading, would replay
history with `NaN` and flash. Add the guard to the re-seed effect: while a
bound event series is `warming`, keep the previous output and re-seed once when
it is ready. A timeframe change must not cause an additional visible flash.

### 6. Alerts

Alerts cannot evaluate this kind. Server evaluation is follow-up work.

- The public alert mutations use the closed `vExternalSeriesAlertBindings`
  validator, and `alertInputSupport.lib.ts` returns `"unsupportedKind"` as its
  fallback. Keep both closed and pin the refusal with a test.
- The create dialog does not copy the chart's root bindings, so today the user
  would only see an unbound input and "Pick a source for every same-chart
  series input" (`CreateIndicatorAlertDialog.tsx`, near line 1414). Add a hint
  there that company events work on the chart only.
- For a script that reads an upstream script bound to company events,
  `resolveProducerBinding` returns `null` and the picker shows "reads a source
  that has left the chart", which would be false. Add a new
  `AlertChartlangProducerBlock` reason with its own text
  (`ExternalSeriesSourcePicker.tsx`, `renderProducerBlockReason`).

### 7. Text and skill

- New labels go through Lingui, with German translations.
- `chartlang-coding` skill: list the three series, the `NaN` rule, and that they
  are chart-only. Sync the vendored copy.
- `chartlang-adapter/CLAUDE.md`: placement and coverage rules.

### 8. Tests

- Placement, table-driven: daily, weekly, 1h and 5m bars; weekend; half day; event
  before the first and after the last bar; several events on one bar; both DST
  switches; a call at 16:30 New York on a daily chart lands on the next bar; a
  date-only call; a viewer zone east and west of New York gives the same
  result.
- Cancelled calls; a dividend without an amount; the filing query's
  `formTypes`.
- **Look-ahead property:** for random events and bars, truncating the event list to
  what was known at bar `i` never changes values at or before `i`.
- Coverage start, row cap, loading, error, symbol change.
- Alert refusal for the new kind.
- No request is made without a binding.

### 9. Browser check

A dividend payer on daily and 1h charts: compare the values with the dividend
table of the company page by date, not with the event bubbles. The bubbles use
viewer-local `Date.parse` and can sit one bar early on daily charts; report
that as its own defect, do not copy it. Change symbol and timeframe (no `NaN`
flash); copy the lane; reload.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `chartlang-adapter/company-event-series.ts` + tests | Create | Placement |
| `chartlang-adapter/use-company-event-series.ts` + test | Create | Loading |
| `chartlang-adapter/{chartlang-external-series-registry,use-chartlang-external-series-registry}.ts` + tests | Modify | Binding |
| Consumers named in section 3 | Modify | New kind |
| `chartlang-adapter/use-chartlang-runner.ts` + test | Modify | Data version, `warming` guard |
| `convex/externalBackend/earningsBackend/earningsEvents.ts` + test | Modify | Call status |
| `convex/alerts/alertInputSupport.lib.ts` test | Modify | Pinned refusal |
| `alerts/{CreateIndicatorAlertDialog,ExternalSeriesSourcePicker}.tsx` + tests | Modify | Hint and block reason |
| Skill copies, translations, `CLAUDE.md` | Modify | Contract |

## Gates

Targeted tests, `pnpm chartlang:skills:gate`, `pnpm run check`.

## Changeset

None.

## Acceptance Criteria

- [ ] No value depends on information later than its bar, split adjustment of
      dividends excepted and documented.
- [ ] Results do not depend on the viewer's timezone.
- [ ] Unknown periods are `NaN`, never `0`.
- [ ] Lanes without a binding load nothing new.
- [ ] Alerts refuse the binding with a clear reason.
- [ ] Saved bindings survive reload, copy and symbol change.

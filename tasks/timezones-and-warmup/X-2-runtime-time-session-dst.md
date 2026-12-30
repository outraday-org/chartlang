# DST-correct `time.*` and `session.*`

> **Status: DONE**

## Goal

Make every `time.*` accessor and `session.isOpen` use the exchange-zone offset at
the instant in question, and update the documentation that calls this
unsupported.

## Prerequisites

Task 1.

## Current Behavior

- `timeAccessors.ts::createTimeNamespace` calls `resolveOffsetMinutes(resolved)`
  once per read, without the instant.
- `sessionAccessors.ts::createSessionNamespace` does the same, then compares the
  minute of day with the spec and with `sessionCalendar`. Calendar rows hold
  **local** close minutes, so half days are also wrong for a DST zone today.
- Both raise `tz-dst-unsupported` for every IANA region.

## Desired Behavior

```ts
session.isOpen(bar.time, "0930-1600", "America/New_York")
```

is true from 14:30 to 21:00 UTC in January and from 13:30 to 20:00 UTC in July.
No diagnostic is raised for a bundled zone.

## Requirements

### 1. `timeAccessors.ts`

- `field(...)` and `dayofweek`: use `offsetMinutesAt(resolved, t)`.
- `timestamp(...)`: keep the existing validation, compute the local epoch from
  `daysFromCivil`, then return `localToUtcMs(resolved, localMs)`. Fixed offsets
  must give the same result as today.
- `timeClose(...)`: the result does not depend on the zone. Keep the
  unsupported-zone report for consistency, nothing else changes.
- Non-finite `t` still returns `NaN` and never throws. Preserve today's rule for
  whether the diagnostic fires in that case. Today `time.*` reports an
  unsupported zone **before** the finite check (and `timestamp` before it
  validates its fields), while `session.isOpen` does not report for a
  non-finite `t`. Only the session case is pinned
  (`sessionAccessors.test.ts`); add tests for the `time.*` cases first.
- Update the header and doc comments in `tzOffset.ts` that still describe the
  module as fixed-offset only.

### 2. `sessionAccessors.ts`

- Replace the lookup with `offsetMinutesAt(resolved, t)`.
- The calendar day key keeps coming from the same `splitEpoch` call as the
  minute of day. Never use `core/time`'s `nyDayKey`, which uses `Intl`.
- Half-open windows and midnight wrap are unchanged.

### 3. `tzDiagnostic.ts`

Keep the code `tz-dst-unsupported` and the once-per-zone rule. New message:

```
Timezone `X` is not in this build's timezone table; calendar fields used UTC.
```

Update the matching doc comments in `packages/adapter-kit/src/types.ts` and
`packages/runtime/src/runtimeContext.ts`.

### 4. Tests

- **Unit:** replace expectations that a real region warns. Use an unlisted name
  such as `Antarctica/Troll` for the warning path.
- `session.isOpen` for New York in January and July at 09:29, 09:30, 15:59 and
  16:00 local, and on both 2026 transition days.
- Half day: 2026-11-27 with `closeMinutes: 780` is open at 12:59 and closed at
  13:00 New York time. Closed day: 2026-12-25.
- An overnight window `"1800-1700"` across a transition.
- `time.timestamp` round trip, gap and overlap.
- `time.dayofweek` for a bar at 02:00 UTC on a Monday is Sunday in New York.
- Default zone taken from `syminfo.timezone`, with an explicit argument winning.
- **Property:** for any bundled zone and instant, rebuilding a timestamp from its
  fields returns the instant outside overlaps, at second precision.
- The test "non-finite `t` raises no report" in `sessionAccessors.test.ts`
  must use an unlisted zone, or it no longer proves anything.
- **Host parity:** the same script gives identical emissions in-process, in the
  worker host and in QuickJS. `packages/host-quickjs/src/integration.test.ts`
  compares QuickJS with the worker today. Add a time/session entry to its
  `FIXTURES` and a third run through `createScriptRunner`; do not add a new
  harness. `makeCapabilities()` there declares no `symInfoFields`, so pass the
  zone as an explicit argument in the fixture script.

### 5. Conformance

Add `packages/conformance/src/scenarios/calendarSessionDst.scenario.ts`, modelled
on `calendarSession.scenario.ts`:

- The golden bars are daily and share one time of day (22:13:20 UTC). In New York
  that is 17:13 in winter and 18:13 in summer. Plot `time.hour(t,
  "America/New_York")` and a session test with window `"1800-1900"`, so both
  outputs change with DST. The golden bars run from 2023-11-14 to 2051-03-31
  and cover both seasons. A scenario cannot bring its own primary bars
  (`Scenario` offers only `candleLimit`, a prefix of the golden bars), and none
  are needed.
- Set `candleLimit: 400`. That includes the transitions of 2024-03-10 and
  2024-11-03 and keeps the hash independent of the table's 2050 end.
- Pin both plot hashes and assert `tz-dst-unsupported` is absent.
- Register it in `scenarios/index.ts` (import, re-export, `ALL_SCENARIOS`) and
  add the named re-export in `packages/conformance/src/index.ts`, next to
  `calendarSession`. Run `pnpm conformance:report`, which rewrites
  `examples/canvas2d-adapter/CONFORMANCE.md` and `conformance-report.json`;
  commit both.
- The existing UTC scenario's hashes must not move.

### 6. Documentation and skill

Remove "UTC + fixed-offset only" and describe the bundled zones, the gap/overlap
rule, the 2050 limit and the unlisted-zone fallback in:

- `docs/language/time-and-sessions.md` (sections "v1 is UTC + fixed-offset only"
  and "Deferred"). The sentence there that `ta.sessionVolumeProfile` does
  UTC-only session math stays true until task 3; leave it for that task.
- `docs/spec/versioning.md`, `docs/spec/emissions.md`
- `docs/converter/supported.md`, the "Determinism is UTC + fixed-offset only"
  sentence. The page is hand-written; `scripts/gen-converter-docs.ts` generates
  only `diagnostics.md`.
- `packages/runtime/src/primitives.ts` ("UTC/fixed-offset calendar namespaces")
- `packages/conformance/src/scenarios/calendarSession.scenario.ts`, the comments
  that call DST a deferred path (comments only; its hashes must not move)
- `skills/chartlang-coding/SKILL.md`, the `time.*` / `session.*` bullet
- JSDoc in `packages/core/src/time-accessors/*.ts` where it states the old limit,
  then `pnpm gen-hover-registry` and `pnpm skills:generate`
- `packages/runtime/CLAUDE.md`, `packages/conformance/CLAUDE.md`

`docs/spec/pine-migration.md` does not state the limit; its New York example
uses the separate `Intl`-based `/time` subpath. Leave it alone. Find anything
else with `git grep -n "fixed-offset\|tz-dst-unsupported"`; history notes in
`packages/adapter-kit/CLAUDE.md` and `docs/rfcs/` stay.

The committed bundles `examples/scripts/*.chart.js` inline core JSDoc. After
the core edit run `pnpm examples:generate`; if bundles change, commit them and
add the examples package to the changeset.

State in `docs/spec/versioning.md` that a tzdata update is a runtime minor and
may change results for dates whose rules changed.

### 7. Example

`examples/scripts/session-window-flag.chart.ts` is correct once the runtime is.
Run it over intraday bars in January and July and confirm. Leave the source
unchanged unless a comment has become false; if it changes, run
`pnpm examples:generate` and add the examples package to the changeset.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `packages/runtime/src/time-accessors/{timeAccessors,sessionAccessors,tzDiagnostic}.ts` + tests | Modify | Behaviour |
| `packages/conformance/src/scenarios/calendarSessionDst.scenario.ts` | Create | Scenario |
| `packages/conformance/src/scenarios/index.ts`, `packages/conformance/src/index.ts` | Modify | Register |
| `examples/canvas2d-adapter/{CONFORMANCE.md,conformance-report.json}` | Regenerate | Report |
| `packages/host-quickjs/src/integration.test.ts` | Modify | Three-host parity |
| `packages/runtime/src/{primitives.ts,time-accessors/tzOffset.ts}`, `packages/core/src/time-accessors/*.ts`, `packages/adapter-kit/src/types.ts`, `packages/runtime/src/runtimeContext.ts` | Modify | Comments and JSDoc |
| `packages/host-quickjs/src/dispatcherSource.generated.ts` | Regenerate | Bundle |
| Docs, skill, `CLAUDE.md` files above | Modify | Contract |

## Gates

`pnpm typecheck`, `pnpm lint`, `pnpm format:check`, runtime, host and conformance
tests at 100% coverage, `pnpm conformance`, `pnpm conformance:check`,
`pnpm docs:check`, `pnpm docs:gate`, `pnpm skills:gate`, `pnpm hover:check`,
`pnpm examples:gate`, `pnpm converter:docs:check`, `pnpm bench:ci`.

## Changeset

`.changeset/dst-correct-time-and-session.md`: runtime minor; core, adapter-kit,
host-quickjs, host-worker and conformance patch, each only if its published
content changed. Say plainly that scripts naming a bundled DST zone now return
different, correct results.

## Acceptance Criteria

- [x] New York session membership is right in January, July and on both
      transition days.
- [x] Half days and holidays apply in exchange time.
- [x] UTC and fixed-offset outputs are byte-identical to before.
- [x] All three hosts agree.
- [x] No document still claims DST zones are unsupported.

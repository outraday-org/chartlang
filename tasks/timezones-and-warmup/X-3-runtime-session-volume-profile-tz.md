# Session volume profile in exchange time

> **Status: DONE**

## Goal

Make `ta.sessionVolumeProfile` start each session at the exchange's local session
start, so a host can safely supply `syminfo.session` and `syminfo.timezone`.

## Prerequisites

Task 2.

## Current Behavior

`packages/runtime/src/ta/sessionVolumeProfile.ts::sessionBoundaryFromDescriptor`
computes `utcDayStart(time) + startMinutes`. With `session: "0930-1600"` the
session begins at 09:30 UTC, which is 04:30 or 05:30 in New York. Two further
facts matter:

- `collectBars` skips bars with `time <= sessionStart`, and the caller returns no
  bars while `bar.time <= sessionStart`. The bar that opens exactly at the start
  is therefore excluded.
- Bars after the session's end still count until the next start. The end of the
  window is parsed but unused.

## Desired Behavior

With `timezone: "America/New_York"` and `session: "0930-1600"`, the profile
resets at 09:30 New York time all year. Without a timezone, output stays
byte-identical to today.

## Requirements

### 1. Boundary in exchange time

Replace the helper with one that takes the zone:

```ts
function sessionBoundaryFromDescriptor(
    time: number,
    session: string,
    tz: string,
): number | null;
```

- Convert `time` to local time with `offsetMinutesAt`, take the local day, add
  `startMinutes`, convert back with `localToUtcMs`.
- If the result is after `time`, use the previous **local calendar day** and
  convert again. Do not subtract 24 hours: the day before a transition is 23 or
  25 hours long.
- `tz` is `ctx.views.syminfo.timezone`; an empty value means UTC. The view already
  yields `""` when the capability is not declared.
- Report an unlisted zone through `buildTzDstReporter(ctx)`, so a script using
  both this primitive and `time.*` warns once.
- A fixed-offset zone such as `"+05:30"` now moves the boundary as well. That is
  intended; name it in the changeset.
- The boundary ignores the trading calendar, as today: a Monday bar before the
  session start belongs to a session that started on **Sunday**, not Friday.

### 2. Fallback day

When `syminfo.session` is missing or malformed, keep the UTC-day fallback and the
`session-info-missing` diagnostic exactly as they are. Do not switch the fallback
to a local day: that would change output for hosts that supply only a timezone.

### 3. Leave inclusion rules alone

Do not change the exclusive start or add the session end. Both affect existing
goldens and are separate decisions. If the exclusive start looks wrong after
inspection of invinite's original
(`src/components/trading-chart/indicators/session-volume-profile.ts` at
`3234c8c0c3f9880d9d1e3a3ee63ebd55ddd535f4`), report it in the pull request.

`opts.sessionStart` keeps overriding everything.

### 4. JSDoc

Update `@anchors` and `@warmup` to name `syminfo.timezone` in the runtime file.
In `packages/core/src/ta/ta.ts` the `sessionVolumeProfile` member has no JSDoc;
the text to change is the block above `SessionVolumeProfileOpts` ("UTC-day
fallback boundaries otherwise"). Then regenerate the primitive page, hover
registry and skill reference, and correct the sentence in
`docs/language/time-and-sessions.md` that says `ta.sessionVolumeProfile` does
UTC-only session math.

### 5. Tests

- **Unit:** extend `sessionVolumeProfile.test.ts`. `enableSession` sets only
  `session`; add a variant that also sets `timezone`.
  - One-minute bars around 09:30 New York in January and in July: the reset
    happens at 14:30 and 13:30 UTC. Because the start is exclusive, "reset"
    means the bar stamped exactly at the start yields `NaN` and the first
    finite value comes one minute later, without the opening bar's volume.
    Assert exactly that.
  - A bar before 09:30 local belongs to the previous local day's session.
  - The Friday-to-Monday stretch across 2026-03-08 and 2026-11-01. Monday
    before 09:30 belongs to Sunday's session (see section 1).
  - A fixed offset (`"+05:30"`) shifts the boundary.
  - A session starting at 18:00 local (futures style).
  - No timezone: results equal the current golden values.
  - An unlisted zone warns once and behaves as UTC.
- **Property:** for every bundled zone, the boundary is never after `time` and
  is less than 25 hours before it (no listed zone moves back by more than 60
  minutes).
- **Golden:** existing goldens must not move.
- **Conformance:** no registered scenario. `symInfo` comes only from the
  adapter (`runConformanceSuite.ts` forwards `adapter.symInfo`),
  `capabilitiesOverride` cannot supply values, and every example adapter sends
  `timezone: "Etc/UTC"` with `session: "regular"`, which is no window. Do not
  widen the harness. Instead extend
  `packages/conformance/src/scenarios/taSessionVolumeProfile.scenario.test.ts`,
  which already builds its own adapter, with a New York case that pins the
  output hash in January and July, and add one case to the three-host parity
  test from task 2 with `symInfoFields` and `symInfo` set.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `packages/runtime/src/ta/sessionVolumeProfile.ts` + test | Modify | Boundary |
| `packages/core/src/ta/ta.ts` | Modify | JSDoc |
| `packages/conformance/src/scenarios/taSessionVolumeProfile.scenario.test.ts` | Modify | New York case with its own adapter |
| `packages/host-quickjs/src/integration.test.ts` | Modify | Host parity |
| `docs/language/time-and-sessions.md` | Modify | Stale sentence |
| `docs/primitives/ta/`, skill reference, hover registry | Regenerate | Docs |
| `packages/runtime/CLAUDE.md`, `packages/runtime/src/ta/CLAUDE.md` | Modify | Invariant |
| `packages/host-quickjs/src/dispatcherSource.generated.ts` | Regenerate | Bundle |

## Gates

`pnpm typecheck`, `pnpm lint`, runtime tests at 100% coverage,
`pnpm conformance`, `pnpm conformance:check`, `pnpm docs:check`,
`pnpm docs:gate`, `pnpm skills:gate`, `pnpm hover:check`, `pnpm bench:ci`.

## Changeset

`.changeset/session-volume-profile-timezone.md`: runtime minor, core patch,
host-quickjs patch (its dispatcher inlines the runtime). State that hosts which
supply a parseable `session` together with a timezone, bundled or fixed-offset,
get different session boundaries.

## Acceptance Criteria

- [x] The profile resets at local session start in both seasons.
- [x] Output without a timezone is byte-identical.
- [x] No 24-hour subtraction remains in the boundary code.
- [x] The provenance header is kept.
- [x] The three hosts agree on a New York profile.

# Timezone transition table

> **Status: DONE**

## Goal

Give the runtime a small, pinned table of UTC-offset transitions for exchange
timezones and two pure lookups over it, so later tasks can convert between UTC
and exchange time identically on every host.

## Prerequisites

None.

## Current Behavior

`packages/runtime/src/time-accessors/tzOffset.ts::resolveOffsetMinutes(tz)`
parses UTC aliases, `±HH:MM`, `UTC±H` and `Etc/GMT±H`. Everything else returns
`{ offsetMin: 0, dstUnsupported: true }`. It takes no instant, so it cannot
express DST.

## Desired Behavior

`offsetMinutesAt("America/New_York", t)` answers `-300` in winter and `-240` in
summer. `localToUtcMs(...)` is its inverse. Nothing user-visible changes yet;
task 2 wires it in.

## Requirements

### 1. Generator: `scripts/gen-timezone-table.ts`

- Follow the other generators (`scripts/gen-compiler-version.ts`): MIT header,
  default mode writes, `--check` verifies.
- Constants: `TZDATA_VERSION = "2026e"`, `FIRST_YEAR = 1970`, `LAST_YEAR = 2050`
  and the zone list below. `2026e` is what Node 22.23.5 ships, the newest
  release of the `.nvmrc` major (22) on this machine; generate with that Node.
  (Measured 2026-12-30: Node 20.20.2 has 2025c, 22.22.3 has 2026a, 24.19.0 has
  2026b.) If a newer Node 22 with newer tzdata is installed when the task runs,
  pin that version and name the Node release in `scripts/CLAUDE.md`.
- Generation may use `Intl.DateTimeFormat` with an explicit `timeZone`; this is
  tooling, not script-path code. Refuse to write unless
  `process.versions.tz === TZDATA_VERSION`, naming both versions.
- Find transitions by sampling offsets and bisecting to the exact minute. Use a
  sampling step of at most 7 days: the shortest gap between two transitions in
  the list is about 21 days (`Africa/Cairo`), and Morocco-like double changes
  inside one year must not be skipped.
- Fail if any offset is not a whole minute.
- Zones with identical tables share one entry through an alias map.
- `--check` must work on any Node version, because CI runs Node 20 and 22 with
  different tzdata. It therefore verifies the file's embedded content hash,
  version constant and zone list, and re-derives the table only when the local
  tzdata version matches. The CI matrix may never have the pinned tzdata, so a
  green gate proves the file is untampered, not that the table is right. The
  `Intl` comparison in section 5 is the correctness proof; say so in
  `scripts/CLAUDE.md`.
- Add `tz:generate` and `tz:gate` to root `package.json`, and put `tz:gate` in
  `check:content` directly after `compiler:version:gate`.
- Add `- run: pnpm tz:gate` to the `test` job in `.github/workflows/ci.yml`,
  after `pnpm skills:gate`. Do this even though `compiler:version:gate` is not
  listed there: without the step nothing runs the gate on Node 20 and 22.

### 2. Zone list

```
America/New_York America/Chicago America/Denver America/Los_Angeles
America/Toronto America/Vancouver America/Halifax America/Mexico_City
America/Sao_Paulo America/Argentina/Buenos_Aires America/Santiago
America/Bogota America/Lima
Europe/London Europe/Dublin Europe/Lisbon Europe/Paris Europe/Brussels
Europe/Amsterdam Europe/Berlin Europe/Zurich Europe/Vienna Europe/Madrid
Europe/Rome Europe/Stockholm Europe/Oslo Europe/Copenhagen Europe/Helsinki
Europe/Warsaw Europe/Prague Europe/Budapest Europe/Athens Europe/Istanbul
Europe/Moscow
Asia/Tokyo Asia/Hong_Kong Asia/Shanghai Asia/Singapore Asia/Seoul Asia/Taipei
Asia/Kolkata Asia/Karachi Asia/Bangkok Asia/Jakarta Asia/Kuala_Lumpur
Asia/Manila Asia/Ho_Chi_Minh Asia/Dubai Asia/Riyadh Asia/Qatar Asia/Jerusalem
Australia/Sydney Pacific/Auckland Africa/Johannesburg Africa/Cairo
```

Also accept `US/Eastern`, `US/Central`, `US/Mountain`, `US/Pacific` and
`Asia/Calcutta` as aliases.

### 3. Generated file: `packages/runtime/src/time-accessors/tzTable.generated.ts`

- Header: generated-file notice, tzdata version, content hash.
- The file holds constants only. The decoder lives in `tzOffset.ts`, so the
  runtime's 100% coverage gate needs no exclusion (its `vitest.config.ts` has
  none for generated files).
- `scripts/docs-check.ts` skips directories named `generated`, not
  `*.generated.ts` files. Every export of the file therefore needs JSDoc with
  `@since`, a stability marker and `@example`; the generator writes it.
- `biome.json` ignores generated files per package and has no entry for
  runtime. Emit output that already passes `pnpm format:check` and `pnpm lint`,
  as `gen-compiler-version.ts` does. Add an ignore entry only if long encoded
  strings cannot be made to pass.
- Store compactly, for example one string per zone with delta-encoded minutes in
  base 36. Decode lazily per zone and cache the decoded typed arrays.
- Record the size change of
  `packages/host-quickjs/src/dispatcherSource.generated.ts` (702 KB before this
  work) in the pull request. Budget: 40 KB. If exceeded, improve the encoding
  before dropping zones. A plain "delta plus new offset per transition" string
  measured about 36.5 KB for the 48 distinct tables, before decoder code, so
  plan a denser form from the start: most zones alternate between two offsets,
  so store the two offsets once and only the deltas.

### 4. Lookups: `packages/runtime/src/time-accessors/tzOffset.ts`

Keep `resolveOffsetMinutes` exported and unchanged. Add:

```ts
/** `dstUnsupported` = the name is neither a fixed offset nor in the table. */
export function offsetMinutesAt(tz: string, utcMs: number): ResolvedOffset;

/** Local wall clock -> UTC ms. */
export function localToUtcMs(tz: string, localMs: number):
    Readonly<{ utcMs: number; dstUnsupported: boolean }>;
```

- Names match case-insensitively after trimming, as today.
- Fixed offsets delegate to `resolveOffsetMinutes`.
- Binary-search transitions. A last-hit cache per zone is allowed if it cannot
  change results.
- Before the first transition use the first offset; after the last, the last
  offset. Document that dates after 2050 have no DST changes.
- A non-finite `utcMs` or `localMs` never throws. `localToUtcMs` returns `NaN`.
- **Gap** (spring): 02:30 New York on 2026-03-08 resolves to 03:30 EDT.
- **Overlap** (autumn): 01:30 New York on 2026-11-01 resolves to the first 01:30
  (EDT).
- No `Date`, no `Intl`. Export both from `time-accessors/index.ts`.
- JSDoc on every export: `@since` (next runtime minor), `@stable`, `@example`.

### 5. Tests

- **Unit:** the exact minute before and after both 2026 New York transitions;
  London; Sydney (southern hemisphere); Kolkata (+330, no DST); New York 2006
  versus 2007, when the US rule changed; Moscow 2011 and 2014; aliases; unknown
  name; non-finite input; before 1970; after 2050; Singapore's 30-minute jump
  on 1981-12-31; `America/Vancouver` after its last transition in the pinned
  tzdata (it stays on UTC-7 from 2026-03-08).
- **Property (fast-check):** for random instants from 1970 on, round trip
  `utc -> local -> utc` is the identity outside overlaps. Compare to `Intl` for
  every zone over 2007-2024 only, so a tzdata difference between Node versions
  cannot make CI flaky (all four Node versions above agree on that window).
  The runtime's fast-check setup runs 25 cases with a fixed seed
  (`packages/runtime/vitest.setup.ts`), which does not reach every zone. Loop
  over all zones explicitly, with a fixed grid of instants, in addition to the
  random ones.
- **Generator** (`scripts/gen-timezone-table.test.ts`): version mismatch refuses
  to write; a tampered file fails `--check`.
- **Bench:** extend `timeAccessors.bench.ts` with a lookup over 10,000 bars,
  and its threshold test `timeAccessors.bench.test.ts`.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `scripts/gen-timezone-table.ts` + test | Create | Generator and gate |
| `packages/runtime/src/time-accessors/tzTable.generated.ts` | Create | Table |
| `packages/runtime/src/time-accessors/tzOffset.ts` + test | Modify | Lookups |
| `packages/runtime/src/time-accessors/tzOffset.property.test.ts` | Create | Properties |
| `packages/runtime/src/time-accessors/index.ts` | Modify | Exports |
| `packages/runtime/src/time-accessors/timeAccessors.bench{,.test}.ts` | Modify | Bench |
| `package.json`, `.github/workflows/ci.yml` | Modify | Gate |
| `scripts/CLAUDE.md`, `packages/runtime/CLAUDE.md`, `.github/CLAUDE.md` | Modify | Docs |
| `packages/host-quickjs/src/dispatcherSource.generated.ts` | Regenerate | Bundle, size measurement |

## Gates

`pnpm typecheck`, `pnpm lint`, `pnpm format:check`, runtime tests at 100%
coverage, `pnpm test:scripts`, `pnpm docs:check`, `pnpm bench:ci`,
`pnpm tz:gate`.

## Changeset

`.changeset/runtime-timezone-table.md`: `@invinite-org/chartlang-runtime` minor.

## Acceptance Criteria

- [x] New York, London and Sydney transitions are exact to the minute.
- [x] Gap and overlap follow the documented rule.
- [x] No `Date` or `Intl` in any runtime source file touched.
- [x] `pnpm tz:gate` runs in CI and passes on Node 20 and 22.
- [x] `pnpm docs:check`, `pnpm lint` and `pnpm format:check` pass with the
      generated file in place.
- [x] Dispatcher growth measured and within budget.
- [x] Existing goldens and conformance hashes unchanged.

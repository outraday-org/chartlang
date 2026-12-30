# Host parity for every example

> **Status: TODO**

## Goal

Every example script gives byte-identical output on the in-process runtime, the
worker host and the QuickJS host, for a plain history run and for the event
orders that consumers send without ticks.

## Prerequisites

Tasks 2 and 3.

## Current Behavior

`packages/host-quickjs/src/integration.test.ts` compares the three venues on a
dozen fixtures, mostly hand-written modules with 10 bars; 3 of 101 `ta.*`
appear. The worker side is an in-process `MessageChannel` shim.
`parity-smoke.mts` at the root is manual. (C-10)

## Desired Behavior

`packages/conformance/src/hostParity.test.ts` runs all 240 examples on the
three venues and compares against the hashes of task 2.

## Requirements

### 1. Venues

| Venue | How |
|-------|-----|
| in-process | `runExample` from task 2 |
| worker | `createWorkerHost` with the real `worker-boot` bundle from `packages/host-worker/dist`, in a Node `worker_threads` worker (pattern: `packages/alert-runner/src/workerThreads.test.ts`). Not the `MessageChannel` shim. |
| quickjs | `createQuickJsHost` with limits high enough for the run; a truncated push fails the test (task 3) |

`packages/conformance` gains dev dependencies on both hosts if it lacks them.
Check the dependency direction first: if a host depends on conformance, put the
test in `packages/host-quickjs/src/` instead and say so in both `CLAUDE.md`
files.

The test needs built `dist` folders. It fails with a clear message when one is
missing (no silent skip, task 1 rule).

### 2. Event orders

For each example, on `daily-2000` (first 600 bars are enough for the worker and
QuickJS venues; keep 2,000 for 20 heavier examples chosen by plot count):

| Order | Events |
|-------|--------|
| `history` | one `history` push of all bars |
| `history+close` | `history` of all but the last 50, then 50 `close` events |
| `chunked` | `history` in chunks of 250 (invinite's server pattern) |
| `reseed` | `history` of 300, then a new `history` of all bars |

All four must give the same final plots, drawings and alerts as `history`, on
all three venues. This is the event-order contract consumers rely on today
(invinite server: `pushBaseHistoryAndClose`; Data API: `warmUp` then
`onBarClose`).

**Ticks are excluded.** Tick orders differ from a reload today (X-1) and are
fixed in `../invinite/tasks-julian/todo-0/chartlang-live-bar-fixes`. Add one
test that pins the measured X-1 table from that README (history of 4 with ticks
on the last bar → bar index 4, counter 5) with the id in its title, so it flips
when that work lands.

### 3. Comparison

- Same serialisation as task 2 (`toPrecision(12)`), compared as strings per
  plot slot so a failure names the slot and the first differing bar.
- `NaN` vs missing vs `null` must not be conflated: structured clone and JSON
  across the QuickJS boundary are the likely place for a difference. Compare
  typed arrays, not JSON, where the host API returns them.
- Drawings: compare kind, id, anchors, style; order by id.
- Diagnostics: same codes in the same order; message text may differ only in
  the venue name.

### 4. Capabilities

Run the three venues with the same capability bag. Then run 20 examples that
use drawings again with drawings switched off (the alert-runner bag from
`packages/alert-runner/src/capabilities.ts`) and assert that plots and alerts
are unchanged: gating a capability must not change computed values.

### 5. Fixing what it finds

A difference is a defect in a host or in serialisation, never "expected".
Fix it in the host with a unit test there. The dispatcher bundle rule applies
(`build:dispatcher`). If a difference comes from the worker bundle containing
an older runtime, that is X-4: pin with the id and stop.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `packages/conformance/src/hostParity.test.ts` | Create | 240 examples × 3 venues × 4 orders |
| `packages/conformance/src/__fixtures__/hostVenues.ts` | Create | Venue adapters with one `run(source, events)` shape |
| `packages/conformance/package.json` | Modify | Dev dependencies on the hosts |
| `packages/host-quickjs/src/integration.test.ts` | Modify | Drop cases now covered; keep host-specific ones |
| `parity-smoke.mts` | Delete | Replaced; remove from `vitest.config.ts` exclude |
| `packages/conformance/CLAUDE.md`, `packages/host-*/CLAUDE.md` | Modify | Where parity is proven |
| host sources | Modify | Only for defects found |

## Gates

`pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm conformance`,
`pnpm bench:ci`.

## Changeset

`audit-host-parity.md`: `patch` per host whose code changes. None if only tests
are added.

## Acceptance Criteria

- 240 examples match on three venues for `history`, and for the other three
  orders.
- The worker venue uses the shipped `worker-boot` bundle.
- Gating drawings off does not change plots or alerts for the 20 sampled
  examples.
- The X-1 pin exists, is labelled, and is the only tick-order test here.
- Runtime under 10 minutes in CI; if over, the 600-bar cut applies to all but
  the 20 heavy examples and the reason is in the test header.
- C-10 `fixed`; every difference found has a row.

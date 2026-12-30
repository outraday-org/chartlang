# `draw.*` audit

> **Status: TODO**

## Goal

Every one of the 63 drawing kinds is checked for what it emits over its whole
life: creation, update, deletion, budget, bad anchors, re-seed. The all-kinds
scenario covers all 63.

## Prerequisites

Task 2 (bar sets, example runner). Task 9's delivery orders are reused.

## Current Behavior

- Kinds: `packages/core/src/draw/drawingKind.ts` (63). State types:
  `packages/core/src/draw/drawingState.ts`. Runtime:
  `packages/runtime/src/emit/draw/<family>/<kind>.ts`, families `lines boxes
  curves annotations channels fibA fibB gann pitchforks patterns elliott cycles
  containers table` plus freehand kinds.
- Each kind has a unit test with 6-9 cases. Property, golden and bench tests
  exist only for `emit/draw/pushDrawing.*`; its golden is a line-only batch.
- `packages/conformance/src/scenarios/drawAll61.scenario.ts` covers 61 kinds;
  `fill-between` is not in it.
- Cross-host parity covers `draw.line`, plus rectangles and labels through the
  support/resistance test. (C-16)

## Desired Behavior

A registry-driven audit over all 63 kinds, and an all-kinds scenario whose name
and content match the kind list.

## Requirements

### 1. Kind table

`packages/runtime/src/emit/draw/__fixtures__/kindTable.ts`: one entry per kind
with a factory that builds a valid call from `(bars, i)` (anchors on real bar
times and prices), the number of anchors, and whether the kind is filled, has
text, has levels (fib, gann), or is a container. A test asserts the table's
keys equal `DRAWING_KINDS` from core, so kind 64 cannot be added without an
entry.

### 2. Lifecycle properties (all 63)

`packages/runtime/src/emit/draw/_audit/lifecycle.property.test.ts`, fast-check
over sequences of operations on one runner (`create`, `update` anchors,
`update` style, `delete`, `clear`), through the public `draw.*` namespace and
the handle (`emit/draw/handle.ts`):

1. After any sequence the drained drawing set equals a model kept by the test
   (a `Map` of id → last state).
2. Ids are stable: the same call site on the same bar gives the same id in two
   runs; different call sites never collide (`subIdAllocator.ts`), including
   in a bounded loop that creates N drawings from one site.
3. A handle used after `delete` does nothing or raises the documented
   diagnostic; it never resurrects the drawing.
4. `update` with unchanged values emits nothing new (no churn for the adapter).
5. Determinism: two runs give identical emissions.

### 3. Anchors and values (all 63)

`_audit/anchors.test.ts`, table-driven:

- An anchor price of `NaN` or `±Infinity`: the drawing is not emitted, with a
  diagnostic, or emitted and flagged, as the JSDoc states. The same rule for
  all kinds; a kind that differs is a defect or needs its JSDoc to say why.
- An anchor time that is not a bar time, before the first bar, in the future.
- Two identical anchors (zero-length line, zero-area box, degenerate triangle).
- Anchors in reversed order (right before left, bottom before top): the emitted
  state is normalised or kept as given, per JSDoc; the same rule within a
  family.
- Level-based kinds (10 fibonacci, 4 gann, pitchforks): the emitted level
  prices equal a hand formula for the standard ratios; custom levels; an empty
  level list.
- Text kinds: empty string, 10,000 characters, newline, emoji; the state
  carries the text unchanged.
- `table`: 0 rows, 0 columns, a cell outside the declared size, the maximum
  size.
- `group` and the other container: a member that is deleted; nesting.
- `fill-between`: either referenced plot missing or all `NaN`.

Every case is serialisable: `structuredClone(state)` equals `state` (the
worker boundary) and `JSON.parse(JSON.stringify(state))` equals `state` after
the documented `NaN` encoding (the QuickJS boundary).

### 4. Budgets and capability gating

- For each budget class the adapter can declare (lines, labels, boxes,
  polylines, other): create budget + 5 drawings. Assert which ones survive
  (oldest dropped or newest refused, per the adapter-kit contract), that one
  diagnostic of the documented code is raised, and that plots are unaffected.
- With a kind missing from the capability set: silent no-op plus the
  `unsupported-*` diagnostic, for all 63 (today `drawUnsupportedKind` covers
  this once, from a unit test). Plots and alerts of the same script are
  byte-identical with and without the capability.
- Map each kind to its budget class in one place and test that every kind has
  exactly one class. If `packages/adapter-kit` has that map, reuse it.

### 5. Delivery orders and hosts

Using the kind table, generate one script per family that creates, updates and
deletes drawings on a schedule (create on bar 50, move every 10 bars, delete on
bar 300, recreate on bar 320). Run it through the four delivery orders of task
4 on the three venues of task 4. A re-seed must not leave drawings from the
first history behind.

### 6. Scenario and golden

- Rename `drawAll61.scenario.ts` to `drawAllKinds.scenario.ts`, build it from
  the kind list so it cannot go stale, include `fill-between`, and re-pin its
  hash. Update `ALL_SCENARIOS` and the committed canvas2d report
  (`pnpm conformance:report`).
- Add `pushDrawing.golden.test.ts` cases for one kind per family, so the golden
  is no longer line-only.
- Bench: extend `pushDrawing.bench.ts` with a mixed-kind batch; threshold from a
  measured run with 3× headroom.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `packages/runtime/src/emit/draw/__fixtures__/kindTable.ts` | Create | 63 entries |
| `packages/runtime/src/emit/draw/_audit/{lifecycle.property,anchors,budget,gating}.test.ts` | Create | Audits |
| `packages/runtime/src/emit/draw/pushDrawing.{golden.test,bench}.ts` | Modify | Mixed kinds |
| `packages/conformance/src/scenarios/drawAllKinds.scenario.ts` | Rename/modify | 63 kinds |
| `packages/conformance/src/hostParity.test.ts` | Modify | Family scripts |
| `packages/runtime/src/emit/draw/**/<kind>.ts` (+ JSDoc) | Modify | Only for defects |
| `packages/runtime/CLAUDE.md`, `packages/adapter-kit/CLAUDE.md` | Modify | Anchor and budget rules |
| `skills/chartlang-coding/` | Modify | If a rule for authors changes |

## Gates

`pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm conformance`,
`pnpm conformance:check`, `pnpm docs:check`, `pnpm docs:gate`,
`pnpm skills:gate`, `pnpm bench:ci`, `build:dispatcher`.

## Changeset

`audit-draw.md`: `patch` for `@invinite-org/chartlang-runtime`,
`@invinite-org/chartlang-conformance` and the hosts; `minor` for runtime if an
anchor rule changes what is emitted.

## Acceptance Criteria

- The kind table equals `DRAWING_KINDS`; all audits iterate it.
- Lifecycle model holds for all 63 under random operation sequences.
- One written rule each for non-finite anchors, reversed anchors and budget
  overflow; every kind follows it.
- All-kinds scenario covers 63, including `fill-between`.
- Family scripts agree across four delivery orders and three venues.
- C-16 `fixed`.

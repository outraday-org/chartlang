# invinite: the chart adapter against conformance

> **Status: TODO**

> **Repo: `../invinite`.** `AD` =
> `src/components/trading-chart/chartlang-adapter`, `TC` =
> `src/components/trading-chart`. Read `AD/CLAUDE.md` first.

## Goal

The trading-chart adapter turns every chartlang emission into the right layer:
all 17 plot kinds, all 63 drawing kinds, on linear and log panes. The
conformance scenarios and the parity pack run against it in unit tests.

## Prerequisites

Task 16.

## Current Behavior

- Adapter: `AD/trading-chart-adapter.ts` (accumulates emissions, registers
  layers), `AD/route-plot-to-layer-descriptor.ts` (plots),
  `AD/chartlang-drawing-decompose.ts` (drawings),
  `AD/project-chartlang-layer.ts` (log scale),
  `AD/chartlang-bar-color-store.ts`, painting in
  `TC/overlay/lane-overlay-painter.ts`. Capabilities in `AD/capabilities.ts`:
  17 plot kinds, 63 drawing kinds, budgets lines 64 / labels 32 / boxes 8 /
  polylines 32 / other 16.
- 39 test files (~404 cases) in `AD`. The conformance suite is not run against
  the adapter; only its fixtures are used. (I-5)
- Documented limits: histogram and columns stay linear on a log pane;
  `fib-speed-fan` and `fib-wedge` labels leave their rays (I-6). Filled
  drawings paint above stroke-only ones regardless of `z` (I-7).
  `horizontal-histogram` ignores bucket colour, `area` is always solid,
  `step-line` ignores per-bar colour, `xShift` is missing for candle, ohlc-bar,
  horizontal-line, horizontal-histogram (I-8). All named panes collapse into
  one sub-pane (I-9). The saved chart passes no `onLog` / `onDiagnostic`
  (I-10).

## Desired Behavior

Each limit above is either fixed or stated as an `unsupported` capability so
the runtime reports it; nothing is silently drawn wrong.

## Requirements

### 1. Run conformance against the adapter (I-5)

`AD/conformance.test.ts`: run `runConformanceSuite` from
`@invinite-org/chartlang-conformance` with `AD/capabilities.ts` and the real
adapter instance on a fake layer registry (the adapter tests already have one;
reuse it). Every scenario must pass or be skipped by capability, as the six
example adapters do in chartlang. Commit the report as the example adapters do
if the suite supports an external report path; else assert the pass count.

### 2. Descriptor tables

Two table-driven tests, driven by chartlang's lists so they cannot go stale:

- `AD/plot-kinds.table.test.ts`: for each plot kind in the capability set, one
  emission with per-bar colour, a `NaN` gap, `xShift` ±3, a style override and
  a named pane. Assert the layer descriptor: geometry type, value array equal
  to the emitted values (same length, `NaN` kept as a gap), colour array,
  shift, pane. A property the adapter ignores must be absent from the
  capability bag's supported options, or the test fails.
- `AD/drawing-kinds.table.test.ts`: for each of the 63 kinds, the final state
  from the parity pack's drawing cases. Assert the decomposition: number and
  type of primitives (segments, polygons, texts), every vertex equals the
  anchor it derives from (time → bar index, price), level lines of fib/gann
  kinds at the expected prices, text content. `group` produces nothing by
  contract; `table` produces its cells.

### 3. Fix or declare (I-6 to I-9)

For each documented limit decide by cost:

| Limit | Preferred outcome |
|-------|-------------------|
| histogram / columns on a log pane | project the bar tops and the base through the pane's scale; a base ≤ 0 on a log pane clamps to the pane floor |
| fib-speed-fan / fib-wedge labels on log | place labels from the projected ray |
| fill above stroke regardless of `z` | sort by `z` across both groups; if the two-pass painter makes that expensive, document `z` as "within fills / within strokes" in the capability notes and make chartlang's docs for this adapter say so |
| horizontal-histogram bucket colour, area style, step-line per-bar colour | implement; these are data the script set on purpose |
| `xShift` for candle, ohlc-bar, horizontal-line, horizontal-histogram | implement for candle and ohlc-bar; for the two horizontal kinds a shift has no meaning: drop it from their declared options |
| named panes collapse | keep, but raise the diagnostic on the saved chart too (section 4) |

Whatever stays unsupported is removed from the capability bag (so the runtime
emits `unsupported-*`) or listed under a "partial" note that the editor shows.

### 4. Diagnostics on the saved chart (I-10)

`AD/use-chartlang-runner.ts` is created without `onLog` / `onDiagnostic`
outside the editor preview. Wire both for the saved chart to the existing
indicator status surface (the place a script error already shows): budget
overflow, `unsupported-*`, missing feed (the new code from chartlang task 12),
collapsed panes. Once per script instance and code, not per bar.

### 5. Parity pack through the adapter

`AD/parity-pack.test.ts`: for each case from
`casesFor(<the chart's features>)`: compile through the app's compile function,
run on the worker host with the app's `worker-boot` (as
`use-chartlang-runner.ts` builds it; in vitest use the Node worker pattern or
the in-process host with the same options, and say which), feed bars through
`chartCandleToBar`, collect what the adapter registered, compare plot values
and final drawings with `compareParity`. Alerts through the adapter's log /
toast channel.

The chart feeds a forming bar with ticks (`AD/diff-candle-stream.ts`). That
path is X-1; here feed closed bars only, and add one labelled pin of the
current tick behaviour that points to `chartlang-live-bar-fixes`.

### 6. Log pane

`AD/project-chartlang-layer.test.ts`: for line, area, filled-band, histogram,
columns, horizontal-line and three drawing kinds (line, rectangle, fib
retracement): the projected y of a value `v` equals the pane's own price → y
function at `v`, for 20 values across three decades, including values ≤ 0
(clipped, not `NaN` pixels).

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `AD/conformance.test.ts` | Create | Suite against the adapter |
| `AD/plot-kinds.table.test.ts`, `AD/drawing-kinds.table.test.ts` | Create | Descriptor tables |
| `AD/parity-pack.test.ts` | Create | Pack through the adapter |
| `AD/route-plot-to-layer-descriptor.ts`, `chartlang-drawing-decompose.ts`, `project-chartlang-layer.ts`, `capabilities.ts` | Modify | Fix or declare |
| `TC/overlay/lane-overlay-painter.ts` | Modify | z-order |
| `AD/use-chartlang-runner.ts`, `TC/grid/LaneChartlangHosts.tsx` | Modify | Diagnostics |
| `AD/CLAUDE.md`, `shared/docs/web/markets/chartlang.md` | Modify | Limits as they now are |
| `chartlang/tasks/correctness-audit/FINDINGS.md` | Modify | I-5 to I-10 |

## Gates

`pnpm run check`, `pnpm test:app`, `pnpm test:e2e:trading-chart`.

## Acceptance Criteria

- The conformance suite passes against the adapter with its capability bag.
- Every plot kind and all 63 drawing kinds have a descriptor assertion driven
  by chartlang's lists.
- Each limit I-6 to I-9 is fixed or declared in capabilities and docs; none is
  silent.
- A budget overflow on a saved chart is visible to the user.
- Parity-pack cases match through the adapter.

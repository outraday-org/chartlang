# invinite: log scale for chartlang layers

> **Status: DONE**

## Goal

Draw chartlang plots and line drawings at the correct height when a pane uses the
log scale.

## Prerequisites

Task 8, to avoid parallel edits. No new chartlang feature is needed.

## Current Behavior

The renderer expects world-Y values already converted with
`priceToWorldY(price, priceMode)` (`src/components/trading-chart/lib/price-scale.ts`).
Built-in indicators do that. The chartlang adapter does not:

- `route-plot-to-layer-descriptor.ts` never passes `priceMode` to
  `buildIndicatorLineDescriptor` and `buildOhlcBarsDescriptor`, and passes
  `"linear"` to `buildPriceLineDescriptors`.
- `webgl/builders/chartlang-drawing-line-builder.ts` packs the raw price.
- `paintChartlangDrawingShapes` projects through the pane's price scale and is
  already correct. When any primitive of a drawing has a fill, the whole
  drawing, borders included, goes to that Canvas2D painter. A script can
  therefore show a filled drawing in the right place and an unfilled one (a
  plain line) in the wrong one.
- `draw.fillBetween` is the exception among fills: it becomes a WebGL
  `filled-band` with raw prices (`buildFillBetweenDescriptor`) and is misplaced.
- Marker, shape and arrow plots (`paintIndicatorShapeMarkers`) and label and
  character plots (`paintIndicatorTextLabels`) are Canvas2D and call
  `priceScale.priceToY(raw)`. They are correct today.

`chartlang-adapter/CLAUDE.md` (lines 601-616) documents this and requires both
routes to be fixed together, without touching the correct painter.

**Readers of descriptor Y values.** Registered chartlang descriptors are also
read as raw prices in three places, all of which break if descriptors start to
hold log values:

- autoscale: `grid/collect-descriptor-y-range.ts`, whose result
  `use-sub-pane.ts` unions with raw candle ranges (near lines 1892 and 1938);
- hit testing and the selection halo: `use-sub-pane.ts` (about lines 5809-5930)
  copies `points[p + 1]` into `series`, and `overlay/LaneOverlayCanvas.tsx`
  applies `priceToY` to it;
- the drawing magnet: `tools/lib/magnet-helpers.ts` snaps to the same entries
  and would commit a wrong drawing price.

Another session had uncommitted edits in `route-plot-to-layer-descriptor.ts`
and `ChartlangSettingsInputsTab.tsx` on 2026-12-30. Check `git status` and
rebase on that work before starting.

## Desired Behavior

`plot(bar.close)` lies exactly on the candle closes in both modes, and line
drawings line up with filled drawings.

## Requirements

### 0. Choose the conversion point first

Two designs fix the gap. Decide before writing code and state the choice in the
pull request.

- **A. Convert when the pane consumes the layers.** Registry descriptors stay in
  raw prices. The `chartlangLayers` memo in `use-sub-pane.ts` (near line 4060)
  already knows the pane's `yViewport.priceMode` and converts there. Autoscale,
  hit testing and the magnet keep reading raw values, and a mode toggle needs
  no adapter rebuild (sections 4 and 5 shrink to tests). Cost: a conversion of
  every packed point whenever the registry version changes on a log pane, so
  the converted arrays must be cached per descriptor identity and mode.
- **B. Convert in the builders**, as built-in indicators do. Then all three
  readers listed under "Current Behavior" must invert with `worldYToPrice`,
  and the layers must be rebuilt on a toggle (section 4).

Prefer A if every chartlang descriptor kind can be converted from its packed
data without re-running a builder and the cached conversion shows no
measurable cost in the decompose bench; otherwise B. Sections 1-5 are written
for B and say where A differs.

### 1. Where the mode comes from

- A script can draw on the main pane and on a sub-pane, and each pane has its own
  mode. Resolve the mode **per target pane**, not per script.
- `mainPanePriceMode(laneId)` is a stable callback that reads a ref
  (`use-trading-chart-grid.tsx`, near line 2328), and `yViewport` lives inside
  `useSubPane`. Neither re-renders `ChartlangScriptHost` on a toggle. For the
  trigger use `subPanes[].priceMode`, which `LaneChartlangHosts` already
  receives, or `usePaneMode` / `getPaneMode` (`grid/use-pane-mode.ts`). Find a
  script's sub-pane through `scriptInstanceId` or `companionOf`.
- (B) Add an **optional**
  `getPriceMode?: (pane: AdapterLayerPaneTarget) => PriceScaleMode` to
  `TradingChartAdapterArgs`, read through a ref so the adapter's `useMemo` does
  not rebuild on a mode change. `backtest/use-backtest-runner.ts` also builds
  this adapter and passes none; absent means `"linear"`.
- The only modes are `linear` and `log`. Percent is a label format over linear.
- The editor preview and standalone chart use their pane's mode or `"linear"`.

### 2. Plots

Pass `priceMode` through `routePlotSeriesToLayerDescriptors` to every arm:

| Arm | Treatment |
|-----|-----------|
| line, step-line | `priceMode` on the line builder |
| area | `priceMode` on the price-line builder; `fillBaselineWorldY` must be passed already converted |
| candle | `priceMode` on `buildCandleBodiesDescriptor` and `buildCandleWicksDescriptor` |
| ohlc-bar | `priceMode` on the OHLC builder |
| filled-band | `buildFilledBandDescriptor` takes no mode: convert both edges in the router |
| histogram, columns | **Leave unconverted**, like the built-in histograms (`macd`, `ppo`, `pvo`, `ao`): `buildMacdHistogramBarsDescriptor` has no mode, and the shader anchors bars at world Y 0 with the height as an offset. Document this limit in `chartlang-adapter/CLAUDE.md` |
| horizontal-histogram | The builder takes no mode: convert `edgeLow` / `edgeHigh` in the router. `price - half` can be `<= 0`; it then takes the `1e-9` floor, so clamp the lower edge to the pane's visible minimum instead |
| marker, label, shape, character, arrow | Canvas2D painters that already project raw prices. **Do not convert** |
| `hline` | `buildHorizontalThresholdDescriptor({ yValue })` takes no mode: convert `yValue` in the router |
| bg-color, bar-color | No price; unchanged |

The comments "Callers pre-log" in `webgl/layer-descriptor.ts` (near lines 595
and 639) contradict the two Canvas2D painters. Correct the comments.

Convert exactly once. A value converted by a builder must not be converted again
by the composer or renderer. Published outputs (`chartlang-output-series-store`)
stay in raw prices because other scripts read them.

### 3. Drawings

- `buildChartlangDrawingLineDescriptor` gains `priceMode` and applies
  `priceToWorldY`.
- **Straight lines:** the chart's own drawings convert the anchor points and are
  then straight on screen (`webgl/builders/drawings-builder.ts`, from line
  171). Match that. Sampled arcs convert per sample.
- **Rays and extended lines.** The decomposer extends them in **linear** space
  by `2 * max(pxWidth, pxHeight)`. Converting only the extended endpoint gives
  a line that misses the second anchor, and an extended price `<= 0` collapses
  to the `1e-9` floor. Convert the two anchors first and extend in the
  converted space, as the native drawings do. Test that the rendered line
  passes through both anchors on a log pane.
- `±DRAWING_Y_SENTINEL` (1e9, near line 118) is used only for vertical lines
  with equal X and becomes about ±9 in log space. No clamp is needed; pin it
  with a test.
- `draw.fillBetween`: convert both edges before the column resampling in
  `buildFillBetweenDescriptor`, so each edge is straight on screen.
- `buildDrawingViewport` stays in linear world space.

### 4. Re-registration on toggle

(Design B only. With design A the memo's dependency on the mode is enough.)

Layers are built when emissions arrive. Switching linear/log emits nothing, so the
old layers would stay in the wrong space. On a mode change, rebuild descriptors
from the accumulated state (`plotSeriesBySlot`, `drawingStateByHandle`) without
restarting the worker. Add an adapter method for this and call it from
`ChartlangScriptHost`.

- `applyDrawingsPipeline` and the plot registration live inside `onEmissions`.
  Split the layer-building part out, so a rebuild does not send logs, alerts,
  orders or published outputs a second time. Test that.
- `registerLayer` replaces the entry and bumps the registry version
  (`grid/use-lane-layer-registry.ts`), so ids stay the same and no cache key
  changes. The `priceMode` rule in `webgl/CLAUDE.md` concerns slots shared
  across panes and does not apply to these per-instance ids.
- A rebuild driven by an effect can show one frame of old layers under the new
  projection. Do it in the same commit as the mode change (layout effect or
  during the toggle handler) and check in the browser.

### 5. Autoscale and hit testing

(Design B only. With design A these readers stay untouched; add the tests.)

- **Autoscale:** `collectDescriptorYRange` must invert with `worldYToPrice`
  before its result is unioned with raw candle ranges. Skip points at the
  `1e-9` floor, or the range stretches down to it. Vertical bars call
  `consider(0)`; since histograms stay unconverted, keep that value raw.
- **Hit testing and selection halo:** invert where `use-sub-pane.ts` copies
  `points[p + 1]` into `series`.
- **Magnet:** the same entries feed `magnet-helpers.ts`; a snapped drawing must
  commit the raw price.
- Displayed values stay raw prices everywhere.

### 6. Tests

- Router: every arm, both modes; linear output byte-identical to today;
  histogram and the Canvas2D arms identical in both modes.
- Drawing builder: both modes, sentinels, zero and negative prices; a ray and
  an extended line through both anchors; `fillBetween`.
- Adapter: toggling the mode updates layers without a new host, keeps ids and
  re-sends no log, alert, order or published output.
- A script on the main pane (log) and a sub-pane (linear) at once.
- An unfilled line drawing and a filled drawing from one script agree within
  one pixel after projection. (Border and fill of one filled drawing already
  agree today; that is no proof.)
- Autoscale on a log pane with a chartlang plot gives the same raw range as on
  a linear pane; a plot containing `0` does not stretch it.
- Hit test and magnet on a log pane return raw prices.

### 7. Browser check

A stock with a large price range on a log pane: EMA template next to the built-in
EMA of the same length, Bollinger bands, support/resistance zones, Heikin-Ashi
candles, a Fibonacci drawing. Toggle repeatedly and switch timeframes. Capture
before and after.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `chartlang-adapter/route-plot-to-layer-descriptor.ts` + tests | Modify | Plots |
| `chartlang-adapter/{trading-chart-adapter,chartlang-drawing-decompose}.ts` + tests | Modify | Mode, rebuild |
| `chartlang-adapter/ChartlangScriptHost.tsx`, `grid/LaneChartlangHosts.tsx` | Modify | Wiring |
| `webgl/builders/chartlang-drawing-line-builder.ts` + test | Modify | Conversion |
| `grid/use-sub-pane.ts`, `grid/collect-descriptor-y-range.ts` + tests | Modify | Conversion point (A) or inversion (B) |
| `tools/lib/magnet-helpers.ts` test | Modify | Raw snap price |
| `backtest/use-backtest-runner.ts` | Check | Optional `getPriceMode` |
| `webgl/layer-descriptor.ts` | Modify | Wrong "pre-log" comments |
| `chartlang-adapter/CLAUDE.md` | Modify | Remove the gap and trap text |

## Gates

Targeted tests including the drawing decompose bench test, then `pnpm run check`.

## Changeset

None.

## Acceptance Criteria

- [x] `plot(bar.close)` coincides with the candles on a log pane.
- [x] Built-in and chartlang EMA overlap.
- [x] Line drawings, rays and `fillBetween` match filled drawings.
- [x] Autoscale, hit testing and the magnet work in raw prices on a log pane.
- [x] Histogram behaviour on log panes is documented.
- [x] Toggling does not restart the script worker.
- [x] Linear rendering is unchanged.

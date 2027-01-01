# Write a chart adapter

Teach a new chart library how to render chartlang emissions. The
`@invinite-org/chartlang-adapter-kit` contract is small — declare what
you support, feed candles, translate emissions — and a 220-scenario
conformance suite tells you when the implementation is correct.
Condensed from
[`docs/getting-started/write-your-first-adapter.md`](https://github.com/outraday-org/chartlang/blob/main/docs/getting-started/write-your-first-adapter.md).
The worked reference is
[`examples/canvas2d-adapter/src/`](https://github.com/outraday-org/chartlang/tree/main/examples/canvas2d-adapter/src)
(`capabilities.ts`, `createCanvas2dAdapter.ts`, `defaultAdapter.ts`).

## Scaffold a starter (optional)

The CLI generates a complete starter package — source, smoke test,
conformance test, and a report script:

```bash
pnpm dlx @invinite-org/chartlang-cli scaffold-adapter my-trading-chart
cd my-trading-chart && pnpm install
```

The scaffold is `"private": true` (adapter packages live in consumer
repos and publish under the owner's scope). Re-running against a
non-empty directory refuses to overwrite — there is no `--force`. See
`chartlang scaffold-adapter <name> [--target <dir>]` in
[`packages/cli/`](https://github.com/outraday-org/chartlang/tree/main/packages/cli)
help.

## Declare capabilities honestly

The capability surface is the source of truth. Anything you do not
declare is a **silent runtime no-op** — scripts that emit an unsupported
plot kind, drawing kind, or alert kind drop the emission and log a
diagnostic instead of crashing the renderer.

`inputs` gates the same way, on the input side of the mount: a manifest
input whose kind is not in the set resolves to its declared default, any
override you pass for that key is ignored, and the runtime emits
`unsupported-input-kind` once per key per mount. Declare exactly the kinds
your settings UI can render — `external-series` is exempt, since that feed
arrives through your candle/feed callback rather than this set.

```ts
import { capabilities } from "@invinite-org/chartlang-adapter-kit";
import type { Capabilities } from "@invinite-org/chartlang-adapter-kit";

export const myCapabilities: Capabilities = {
    plots: capabilities.union(capabilities.line(), capabilities.area()),
    drawings: new Set(["line", "horizontal-line"]),
    alerts: new Set(["toast"]),
    alertConditions: false,
    logs: true,
    orders: true,
    inputs: new Set(["int", "float", "bool", "color", "source"]),
    intervals: [{ value: "1D", label: "1 day", group: "daily" }],
    multiTimeframe: false,
    multiSymbol: false,
    subPanes: 1,
    symInfoFields: new Set(["ticker", "mintick", "timezone"]),
    maxDrawingsPerScript: { lines: 100, labels: 0, boxes: 0, polylines: 0, other: 0 },
    maxLookback: 5000,
    maxTickHz: 10,
};
```

Rules of honesty: do not declare a plot kind until the renderer can both
create AND update its series; do not declare a drawing kind until you
implement both the create-or-update branch and the remove branch; do not
declare `multiTimeframe` unless `candles({ interval })` can supply
secondary streams for every entry in `intervals`; do not declare
`multiSymbol` unless it can supply a stream for a *different* symbol.

A `Bar` may carry the feed's own `vwap`. `ta.vwap()` and `ta.anchoredVwap(anchor)`
use it instead of `hlc3` when the script passes no `source`; omit it (or send
`null`) when the feed has none.

`symInfo.timezone` and `symInfo.session` work as a pair: with
`timezone: "America/New_York"` and `session: "0930-1600"`,
`ta.sessionVolumeProfile` resets at 09:30 New York time all year. A session
without a timezone is read as UTC. List both fields in `symInfoFields`; an
undeclared field reaches the script empty.

### `orders` — the cheapest capability to honour

`orders: true` costs you **no rendering code**. A script's `order.buy` /
`order.sell` / `order.close` calls arrive on `RunnerEmissions.orders`,
and the runtime additionally auto-renders each one as an `arrow` (plus,
when the call carried a `label`, a `label`) plot — so any adapter whose
`plots` set contains those two kinds already draws entry and exit
markers. The marker plots are pre-gated **silently**: an adapter without
`arrow` / `label` gets no marker and no diagnostic.

`orders: false` is equally supported. The runtime then drops the call,
skips the markers, and emits `unsupported-orders` once per slot per
mount — the same "decline and be diagnosed" posture as drawings.

To hand the intents to the embedding app, expose an optional `onOrder`
factory option and forward each emission after your own validation. The
bundled example adapters all do exactly this:

```ts
export type CreateMyAdapterOpts = Readonly<{
    // ...
    /** Sink for the structured `orders` channel. Renders nothing — the
     *  markers ride the plot pipeline; this is the door to the intents. */
    onOrder?: (order: OrderEmission) => void;
}>;

// inside onEmissions, after the plot / drawing / alert loops:
if (opts.onOrder !== undefined) {
    for (const order of emissions.orders) opts.onOrder(order);
}
```

An app switches on `order.action` (`"buy" | "sell" | "close"`), reads
`order.bar` directly instead of round-tripping a timestamp, and uses
`order.dedupeKey` for idempotency on async delivery. **Do not simulate
fills in the adapter** — chartlang emits intents and tracks a nominal
position only; slippage, commission, and equity belong to whatever
consumes the channel.

## Implement the adapter

An adapter is a single object built with `defineAdapter` — it exposes
`capabilities`, an async `candles` generator, an `onEmissions` handler,
and a `dispose` cleanup:

```ts
import { defineAdapter, mockCandleSource } from "@invinite-org/chartlang-adapter-kit";
import type {
    Adapter,
    CandleEvent,
    RunnerEmissions,
} from "@invinite-org/chartlang-adapter-kit";

import { myCapabilities } from "./capabilities";

async function* candles(opts: { interval: string }): AsyncIterable<CandleEvent> {
    void opts;
    yield { kind: "history", bars: [] };
    // for await (const { bar, isFinal } of livePriceStream())
    //     yield { kind: isFinal ? "close" : "tick", bar };
    // Every event of a bar carries the bar's start time. History that ends with the
    // still-open bar: { kind: "history", bars, lastBarForming: true }.
}

function onEmissions(emissions: RunnerEmissions): void {
    for (const plot of emissions.plots) {
        void plot; // hand off to your chart library's series API
    }
    for (const drawing of emissions.drawings) {
        const pane = drawing.pane ?? "overlay";
        if (drawing.op === "remove") {
            // remove from your renderer
        } else {
            // create or update in `pane`
        }
        void drawing;
        void pane;
    }
    for (const alert of emissions.alerts) {
        void alert; // hand off to your toast / notification surface
    }
}

export const adapter: Adapter = defineAdapter({
    id: "my-trading-chart",
    name: "My Trading Chart",
    capabilities: myCapabilities,
    candles,
    onEmissions,
    dispose: () => {},
});
export default adapter;
```

The full contract — every `CandleEvent` kind, every `PlotEmission` /
`DrawingEmission` / `AlertEmission` shape, the adapter-facing `symInfo`,
and the `dispose` cleanup contract — is in the
[adapter author guide](https://github.com/outraday-org/chartlang/blob/main/docs/adapters/writing-an-adapter.md).
The
[`examples/canvas2d-adapter`](https://github.com/outraday-org/chartlang/tree/main/examples/canvas2d-adapter)
package is the reference implementation worth copying from.

## Render drawings via the shared geometry layer

The 63 drawing kinds (lines, boxes, curves, Fibonacci, Gann, pitchforks,
harmonic patterns, Elliott waves, cycles, containers, `table`) carry
expensive per-kind geometry (fib levels, Gann fans, pitchfork forks, Bézier
sampling). **Do not re-derive it per adapter.** `adapter-kit` ships a
renderer-agnostic geometry layer so every adapter shares one implementation:

```ts
import { decomposeDrawing } from "@invinite-org/chartlang-adapter-kit";
import type { DrawPrimitive, Viewport } from "@invinite-org/chartlang-adapter-kit";

// view: build a linear Viewport from your chart's time→x / price→y mapping.
declare const view: Viewport;
declare const drawing: import("@invinite-org/chartlang-adapter-kit").DrawingEmission;

const primitives: ReadonlyArray<DrawPrimitive> = decomposeDrawing(drawing, view);
```

`decomposeDrawing(emission, viewport)` is **pure and exhaustive over all 63
`DrawingKind`s** — no `ctx`, no library types. Each drawing reduces to a flat
list of four `DrawPrimitive` shapes: `polyline` | `arc` | `text` | `marker`,
each with `StrokeStyle` / `FillStyle`. The recommended authoring pattern is
**decompose once, then map each primitive to your library** — you only write
the four-primitive mapping, never the drawing math.

Build the `Viewport` from `drawing.pane ?? "overlay"`, not unconditionally
from the price pane. Runtime-produced drawings carry the resolved script pane;
the fallback exists for older/custom producers. This keeps text and labels
inside `overlay: false` oscillator panes while preserving their authored
`(time, price)` coordinates.

**Pan / zoom for self-scaled adapters.** If your library has no built-in
zoom/pan (e.g. a canvas or scene-graph renderer where you compute the
`Viewport` yourself), `adapter-kit` ships a library-agnostic controller so you
don't hand-roll the math:

```ts
import { createViewController, attachInteraction, yRangeInWindow }
  from "@invinite-org/chartlang-adapter-kit";

const view = createViewController();
// Per frame: resolve the x-window (full data range until the user interacts,
// then their held window) and auto-fit y to what's visible.
const win = view.resolveXWindow(dataXMin, dataXMax);
const y = yRangeInWindow(bars.map((b) => ({ x: b.time, lo: b.low, hi: b.high })), win);

// Once, on a real DOM element: wheel→zoom, drag→pan, dblclick→reset.
const detach = attachInteraction(canvasEl, {
  controller: view,
  pxToWorldX: (px) => /* invert your time→x */ 0,
  worldXPerPx: () => /* world units per pixel */ 1,
  dataBounds: () => ({ xMin: dataXMin, xMax: dataXMax }),
  requestRender: () => renderFrame(), // re-render on interaction
});
```

Libraries with native zoom (uPlot, ECharts, lightweight-charts) don't need the
controller for the gestures — but watch the **stomp trap**: if you rebuild the
whole chart every frame, persist the user's window (a `userInteracted` flag, or
read the native zoom back) so streaming data doesn't snap the view back.

There are **two integration strategies** for the mapping step:

1. **Canvas / ctx adapters reuse the shared painter.** If your library hands
   you a `CanvasRenderingContext2D` (or you self-scale to a canvas), import
   the canvas sink from the `/canvas` sub-path and paint each primitive
   directly — no per-primitive mapping code at all:

   ```ts
   import { paintPrimitive } from "@invinite-org/chartlang-adapter-kit/canvas";
   import type { RenderCtx } from "@invinite-org/chartlang-adapter-kit/canvas";

   declare const ctx: RenderCtx; // your CanvasRenderingContext2D
   for (const prim of primitives) paintPrimitive(ctx, prim);
   ```

   `RenderCtx` is the structural canvas type the painter needs;
   `MockCanvasContext` (same sub-path) records calls for hashed, headless
   tests. `canvas2d`, `lightweight-charts` (series-primitive overlay), and
   `uplot` (draw hook) all paint through `paintPrimitive`.

   **HiDPI trap (self-scaled canvas only).** If you back the canvas at
   `cssWidth * devicePixelRatio` for retina crispness, also apply one ambient
   `ctx.setTransform(dpr, 0, 0, dpr, 0, 0)` per frame and project in **CSS
   pixels** — otherwise a `lineWidth = 1` is `1` *backing* px = `0.5` CSS px on
   a 2× display, i.e. a thin, edgy hairline. The transform scales every absolute
   size (line widths, fonts) to the backing store automatically. With the
   transform on, the viewport is CSS-px, so your pointer→world mapping needs no
   `dpr` factor. (`RenderCtx` exposes `setTransform`; `dpr === 1` can skip it for
   a byte-identical 1× path. This is exactly how the `canvas2d` reference adapter
   does it.)

   **Smooth plain `line` plots.** The reference adapters render a plain `line`
   plot (e.g. a moving average) as a smooth curve so it doesn't read as a
   faceted polyline at dense bar spacing — keep `step-line` and area edges
   straight. A self-scaled canvas adapter strokes a monotone-cubic curve
   (`RenderCtx.bezierCurveTo`; the canvas2d reference's `monotoneCubicSegments`
   passes through every point with no overshoot). Library adapters use their
   native smoothing — konva `tension`, echarts `smooth`, uPlot `paths.spline()`,
   lightweight-charts `lineType: Curved`.

2. **Scene-graph / declarative adapters map the IR to nodes/options.** If
   your library has no `ctx` — Konva (a retained scene graph) and ECharts (a
   declarative option tree) — write a small `primitive → node/element`
   mapper instead of calling `paintPrimitive`. Konva maps each
   `DrawPrimitive` to a `Line` / `Arc` / `Path` / `Text` node; ECharts maps
   it to a `graphic` element (`polyline` / `polygon` / `arc` / `text` /
   `circle`). You still call `decomposeDrawing` for the geometry — only the
   sink differs.

The repo ships five worked example adapters that demonstrate both
strategies — copy the one closest to your library:

| Example | Library | License | Drawing sink |
| --- | --- | --- | --- |
| `examples/canvas2d-adapter/` | HTML Canvas 2D | MIT | `paintPrimitive` (reference) |
| `examples/lightweight-charts-adapter/` | TradingView lightweight-charts | Apache-2.0 | `paintPrimitive` via a series primitive |
| `examples/uplot-adapter/` | uPlot | MIT | `paintPrimitive` in a draw hook |
| `examples/echarts-adapter/` | Apache ECharts | Apache-2.0 | `graphic` elements (declarative) |
| `examples/konva-adapter/` | Konva | MIT | scene-graph nodes |

All five declare the full surface (every plot kind + all 63 drawing kinds)
and are conformance-green via the same suite. The ctx-family adapters reuse
the shared painter + mock; the scene/option adapters map the primitive IR.
No adapter owns a copy of the drawing geometry — to change a drawing's
shape, edit the `decomposeDrawing` decomposers in `adapter-kit`, never a
per-adapter renderer.

## Validate with the conformance harness

`@invinite-org/chartlang-conformance` ships a scenario suite covering
every plot kind, drawing kind, alert kind, multi-timeframe flows,
drawing-budget overflow, and unsupported-capability gating (`ALL_SCENARIOS`
is the roster; the generated `CONFORMANCE.md` reports the count for the
version you install). Each
scenario is **gated by capability** — your adapter only runs the
scenarios matching what you declared, so a minimal "lines and toasts"
adapter sees a focused subset.

```bash
pnpm test                      # unit + conformance via vitest (scaffolded package)
pnpm conformance:report        # writes CONFORMANCE.md + conformance-report.json
```

The committed `CONFORMANCE.md` is human-readable and diff-friendly; the
JSON sibling powers tooling. The reference adapter ships a green
[`examples/canvas2d-adapter/CONFORMANCE.md`](https://github.com/outraday-org/chartlang/blob/main/examples/canvas2d-adapter/CONFORMANCE.md)
to diff against — from the repo root, `pnpm conformance` runs the suite
in
[`packages/conformance/`](https://github.com/outraday-org/chartlang/tree/main/packages/conformance)
against that reference adapter.

## Next steps

- [Adapter contract](https://github.com/outraday-org/chartlang/blob/main/docs/adapters/contract.md) — type-level reference for `Adapter`, `Capabilities`, `CandleEvent`, every emission shape.
- [Conformance](https://github.com/outraday-org/chartlang/blob/main/docs/adapters/conformance.md) — the suite, report format, and capability-gated scenarios.

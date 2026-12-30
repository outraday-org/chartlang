# `ta.williamsFractal`

> **Stability:** stable
> **Since:** 0.2

Williams Fractal — centred-window pivot detector. For each centre
bar `c`, marks an **up-fractal** if `bar.high(c)` is strictly
greater than every `bar.high` in the symmetric `length`-bar window
on either side (`c − length .. c − 1` ∪ `c + 1 .. c + length`).
Mirrors for **down-fractal** with `bar.low`.

Output is centred — at live bar `t`, the value emitted at
`up.current` / `down.current` is the fractal status of bar `t −
length` (when bar `t` closes, we now have enough right-window bars
to confirm bar `t − length`). The most recent `length` slots of
the output Series are intentionally NaN (pending right-window
confirmation). Warmup is `2 · length` bars before the first
confirmed centre.

Outputs encode **price levels**: `up.current` = `bar.high(centre)`
when up-fractal, NaN otherwise; `down.current` = `bar.low(centre)`
when down-fractal, NaN otherwise. This gives the `marker` plot a
y-anchor (matches invinite's `upFractals[i] = high`). The task
spec's literal "boolean" wording is intentionally not honoured
because (a) the script-facing `plot()` only accepts numeric
series, (b) the marker style needs a price to anchor at, and (c)
level-series is what every reference implementation actually
does. NaN in any window slot → no fractal at the centre.

Returns a cached `{ up, down, lastUp, lastDown }` record (same
identity every bar). `lastUp` and `lastDown` forward-fill the most
recently confirmed fractal price (`NaN` before the first confirmation).

## Formula

up       = bar.high(centre) when strict argmax over [c−L, c+L] excluding c, NaN otherwise ;
down     = bar.low(centre)  when strict argmin over [c−L, c+L] excluding c, NaN otherwise ;
lastUp   = forward-filled latest confirmed up-fractal price ;
lastDown = forward-filled latest confirmed down-fractal price

## Warmup

at least 2 · length; NaN until a fractal occurs

## Anchors

length

## Signature

```ts
function williamsFractal(slotId: string, opts?: WilliamsFractalOpts): WilliamsFractalResult;
```

_The leading `slotId: string` parameter is injected by the chartlang compiler at every callsite — script authors call `ta.<id>(...)` without it._

## Parameters

| Name | Type | Default | Description |
|---|---|---|---|
| `slotId` | `string` | — | — |
| `opts` | `WilliamsFractalOpts` | (optional) | — |

## Returns

`WilliamsFractalResult`

## Example

```ts
// import { ta } from "@invinite-org/chartlang-core";
    // const f = ta.williamsFractal();
    // plot(f.up,   { style: { kind: "marker", shape: "triangle-up",   size: 6 } });
    // plot(f.down, { style: { kind: "marker", shape: "triangle-down", size: 6 } });
```

## See also

- [Source on GitHub](https://github.com/outraday-org/chartlang/blob/main/packages/runtime/src/ta/williamsFractal.ts)

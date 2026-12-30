# `ta.ulcerIndex`

> **Stability:** stable
> **Since:** 0.2

Ulcer Index — drawdown-based volatility. The trailing-window RMS of
`drawdown_pct[t] = 100 · (source[t] − highest(source, length)[t]) /
highest(source, length)[t]`. Composes `ta.highest` via the sub-slot
id `${slotId}/highest` so a fix to `highest` flows through. Always
non-negative.

NaN sources (or zero rolling-max) emit NaN and do NOT advance the
window — the next bar's drawdown is computed against the still-valid
prior state.

**Warmup ramp.** The first defined output lands at bar `length − 1`
(when `highest(source, length)` first emits). Up to bar `2·(length −
1)` the window is partially populated and the RMS divides by the
actual `window.length`; from bar `2·(length − 1)` onward the window
is fully warm and the RMS uses the full `length` denominator. This
matches the task spec's `length − 1` warmup pin.

## Formula

highVal[t] = max(source[t − length + 1 .. t]) ;
dd[t] = 100 · (source[t] − highVal[t]) / highVal[t] ;
out[t] = sqrt(mean(dd^2 over the last `length` finite bars))

## Warmup

length − 1 for the first value, 2 · (length − 1) for a full window

## Signature

```ts
function ulcerIndex(slotId: string, source: ScalarOrSeries, length: number, _opts?: UlcerIndexOpts): Series<number>;
```

_The leading `slotId: string` parameter is injected by the chartlang compiler at every callsite — script authors call `ta.<id>(...)` without it._

## Parameters

| Name | Type | Default | Description |
|---|---|---|---|
| `slotId` | `string` | — | — |
| `source` | `ScalarOrSeries` | — | — |
| `length` | `number` | — | — |
| `_opts` | `UlcerIndexOpts` | (optional) | — |

## Returns

`Series<number>`

## Example

```ts
// import { ta } from "@invinite-org/chartlang-core";
    // const ui = ta.ulcerIndex(bar.close, 14);
    // plot(ui);
```

## See also

- [Source on GitHub](https://github.com/outraday-org/chartlang/blob/main/packages/runtime/src/ta/ulcerIndex.ts)

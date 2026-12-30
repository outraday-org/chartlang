# `ta.chop`

> **Stability:** stable
> **Since:** 0.2

Choppiness Index — sub-pane volatility regime indicator. High
values (`> 61.8`) signal a sideways / choppy market; low values
(`< 38.2`) signal a strong trend. Output range `[0, 100]`. Reads
`bar.high` / `bar.low` / `bar.close` directly (no source param,
mirrors Pine). Composes the registered `ta.highest` / `ta.lowest`
primitives via sub-slots `${slotId}/highest` and `${slotId}/lowest`
for the range denominator; the TR-sum numerator is a sliding-window
sum inside the slot (same internal TR math as `ta.atr` but raw —
Pine `ta.chop` does NOT use the Wilder-smoothed ATR). NaN until
the trailing `length`-bar window is fully warmed AND the range is
positive.

## Formula

TR[t]  = max(high − low, |high − prevClose|, |low − prevClose|) ;
range  = highest(high, length) − lowest(low, length) ;
sumTr  = Σ TR over trailing length bars ;
chop   = 100 · log10(sumTr / range) / log10(length)

## Warmup

length − 1

## Signature

```ts
function chop(slotId: string, length: number, _opts?: ChopOpts): Series<number>;
```

_The leading `slotId: string` parameter is injected by the chartlang compiler at every callsite — script authors call `ta.<id>(...)` without it._

## Parameters

| Name | Type | Default | Description |
|---|---|---|---|
| `slotId` | `string` | — | — |
| `length` | `number` | — | — |
| `_opts` | `ChopOpts` | (optional) | — |

## Returns

`Series<number>`

## Example

```ts
// import { ta } from "@invinite-org/chartlang-core";
    // const c = ta.chop(14);
    // plot(c);
```

## See also

- [Source on GitHub](https://github.com/outraday-org/chartlang/blob/main/packages/runtime/src/ta/chop.ts)

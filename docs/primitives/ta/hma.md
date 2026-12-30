# `ta.hma`

> **Stability:** stable
> **Since:** 0.2

Hull moving average — `WMA(2·WMA(src, N/2) − WMA(src, N), sqrt(N))`.
Composes three WMA sub-slots derived from the parent slot id
(`${slotId}/half`, `${slotId}/full`, `${slotId}/final`). The intermediate
`diff = 2·halfWMA − fullWMA` is a scalar passed into the final WMA;
no separate primitive owns the diff stream. Warmup is the full chain:
`length + ceil(sqrt(length)) − 2`. Tick-mode propagates through every
sub-slot's replace-head branch.

## Formula

halfLen = floor(length / 2) ;
sqrtLen = round(sqrt(length)) ;
half   = WMA(source, halfLen) ;
full   = WMA(source, length) ;
diff   = 2 · half − full ;
out    = WMA(diff, sqrtLen)

## Warmup

length + round(sqrt(length)) − 2

## Signature

```ts
function hma(slotId: string, source: ScalarOrSeries, length: number, _opts?: HmaOpts): Series<number>;
```

_The leading `slotId: string` parameter is injected by the chartlang compiler at every callsite — script authors call `ta.<id>(...)` without it._

## Parameters

| Name | Type | Default | Description |
|---|---|---|---|
| `slotId` | `string` | — | — |
| `source` | `ScalarOrSeries` | — | — |
| `length` | `number` | — | — |
| `_opts` | `HmaOpts` | (optional) | — |

## Returns

`Series<number>`

## Example

```ts
// import { ta } from "@invinite-org/chartlang-core";
    // const h = ta.hma(bar.close, 21);
    // plot(h);
```

## See also

- [Source on GitHub](https://github.com/outraday-org/chartlang/blob/main/packages/runtime/src/ta/hma.ts)

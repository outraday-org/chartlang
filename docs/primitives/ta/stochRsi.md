# `ta.stochRsi`

> **Stability:** stable
> **Since:** 0.2

Stochastic of the Wilder RSI series (%K + %D). Composes
`ta.rsi(source, rsiLength)`, then applies the Stochastic transform
(`ta.highest` + `ta.lowest` over `stochLength`), then smooths via
`ta.sma(kSmoothing)` for `k` and `ta.sma(dSmoothing)` on `k` for
`d`. Output bounded `[0, 100]` (or `NaN`).

Defaults `{ rsiLength: 14, stochLength: 14, kSmoothing: 3,
dSmoothing: 3 }`. The flat-window (`hh === ll` of the RSI series)
edge emits `NaN` at `k` (and propagates to `d`) — diverges from
invinite's prev-or-50 fallback per task spec.

The registry records `primarySeriesKey: "k"`, `visibleSeriesKeys:
["k", "d"]`, and `yDomain: { kind: "fixed", min: 0, max: 100 }`
via `TA_REGISTRY_METADATA`.

## Formula

rsi  = rsi(source, rsiLength) ;
hh   = highest(rsi, stochLength) ;
ll   = lowest(rsi, stochLength) ;
kRaw = 100 · (rsi − ll) / (hh − ll) ; NaN if hh === ll ;
k    = sma(kRaw, kSmoothing) ;
d    = sma(k, dSmoothing)

## Warmup

rsiLength + stochLength + kSmoothing + dSmoothing − 3 for full windows; `k` emits from bar rsiLength + kSmoothing and `d` dSmoothing − 1 bars later, because the high / low skip NaN

## Signature

```ts
function stochRsi(slotId: string, source: ScalarOrSeries, opts?: StochRsiOpts): StochRsiResult;
```

_The leading `slotId: string` parameter is injected by the chartlang compiler at every callsite — script authors call `ta.<id>(...)` without it._

## Parameters

| Name | Type | Default | Description |
|---|---|---|---|
| `slotId` | `string` | — | — |
| `source` | `ScalarOrSeries` | — | — |
| `opts` | `StochRsiOpts` | (optional) | — |

## Returns

`StochRsiResult`

## Example

```ts
// import { ta } from "@invinite-org/chartlang-runtime";
    // const s = ta.stochRsi("slot", bar.close);
    // plot(s.k); plot(s.d);
```

## See also

- [Source on GitHub](https://github.com/outraday-org/chartlang/blob/main/packages/runtime/src/ta/stochRsi.ts)

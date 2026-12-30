# `ta.chandelier`

> **Stability:** stable
> **Since:** 0.2

Chandelier Exit — two ATR-offset trailing stops anchored to the
trailing `length`-bar extremes. `long` is the trailing stop for
long trades (highest of `bar.high` over the window minus
`multiplier · ATR`); `short` is the symmetric stop for short
trades (lowest of `bar.low` plus `multiplier · ATR`). Composes
`ta.atr` plus `ta.highest` / `ta.lowest` at sub-slots
`${slotId}/atr` / `${slotId}/highHigh` / `${slotId}/lowLow`. Returns
a cached `{ long, short }` record (same identity every bar).

Source field is hard-coded to `bar.high` (for the upper window)
and `bar.low` (for the lower window) — matches Pine
`ta.chandelier_exit` and the conventional TradingView reading.
Invinite's `source` parameter (default `close`) is deliberately
omitted; a `source` opt could land in a follow-up.

NaN in ATR or the rolling extreme → NaN at both outputs. The
composed sub-slots each handle their own tick replay; tick-side
just reads `series.current` from each sub-slot and recomputes.

## Formula

long  = highest(bar.high, length) − multiplier · atr(length) ;
short = lowest(bar.low,   length) + multiplier · atr(length)

## Warmup

length − 1

## Anchors

length, multiplier

## Signature

```ts
function chandelier(slotId: string, opts?: ChandelierOpts): ChandelierResult;
```

_The leading `slotId: string` parameter is injected by the chartlang compiler at every callsite — script authors call `ta.<id>(...)` without it._

## Parameters

| Name | Type | Default | Description |
|---|---|---|---|
| `slotId` | `string` | — | — |
| `opts` | `ChandelierOpts` | (optional) | — |

## Returns

`ChandelierResult`

## Example

```ts
// import { ta } from "@invinite-org/chartlang-core";
    // const c = ta.chandelier({ length: 22, multiplier: 3 });
    // plot(c.long);
    // plot(c.short);
```

## See also

- [Source on GitHub](https://github.com/outraday-org/chartlang/blob/main/packages/runtime/src/ta/chandelier.ts)

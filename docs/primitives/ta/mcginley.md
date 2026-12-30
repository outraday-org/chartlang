# `ta.mcginley`

> **Stability:** stable
> **Since:** 0.2

McGinley Dynamic — an adaptive moving average with an automatic
lag-compensation correction. The recurrence
`mc[t] = mc[t-1] + (src[t] − mc[t-1]) / (length · (src[t] / mc[t-1])⁴)`
scales the step size by the relative change between source and the
prior MA value, so the indicator tracks faster on strong moves and
smoother on quiet bars. NaN source forward-fills the prior value;
`prev === 0` is the well-defined zero-seed fix-point and emits NaN
(the recurrence cannot escape a zero anchor — matches the invinite
reference's NaN-correct degenerate handling).

## Formula

seed at length-th finite source bar : mc = src ;
mc[t] = mc[t-1] + (src[t] − mc[t-1]) / (length · (src[t] / mc[t-1])^4)

## Warmup

length − 1

## Signature

```ts
function mcginley(slotId: string, source: ScalarOrSeries, length: number, _opts?: McginleyOpts): Series<number>;
```

_The leading `slotId: string` parameter is injected by the chartlang compiler at every callsite — script authors call `ta.<id>(...)` without it._

## Parameters

| Name | Type | Default | Description |
|---|---|---|---|
| `slotId` | `string` | — | — |
| `source` | `ScalarOrSeries` | — | — |
| `length` | `number` | — | — |
| `_opts` | `McginleyOpts` | (optional) | — |

## Returns

`Series<number>`

## Example

```ts
// import { ta } from "@invinite-org/chartlang-core";
    // const m = ta.mcginley(bar.close, 14);
    // plot(m);
```

## See also

- [Source on GitHub](https://github.com/outraday-org/chartlang/blob/main/packages/runtime/src/ta/mcginley.ts)

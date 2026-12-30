# `ta.fixedRangeVolumeProfile`

> **Stability:** stable
> **Since:** 0.5

Fixed-Range Volume Profile — bucketizes volume between two
user-picked time anchors, inclusive on both ends.

Bars before `opts.from` emit NaN. Bars after `opts.to` reuse the
frozen profile captured at the `to` bar. If `opts.from > opts.to`,
the primitive emits one `fixed-range-inverted` diagnostic per slot
and returns NaN series values.

## Formula

Port of invinite fixed-range-vp: collect candles in the
fixed `[from, to]` window, bucket volume by price, then
derive POC / value-area high / value-area low through the
shared volume-profile pipeline.

## Warmup

NaN before `opts.from`; a degenerate `from === to`
one-bar window can emit on the anchor bar when it has
finite positive volume. Covers the whole range, up to the
latest 1,500 bars at `opts.to` (more when the script reads
further back).

## Anchors

`opts.from: Time` and `opts.to: Time`, typically supplied
by two `input.time(..., { pickFromChart: true })` inputs.

## Signature

```ts
function fixedRangeVolumeProfile(slotId: string, opts: FixedRangeVolumeProfileOpts): FixedRangeVolumeProfileResult;
```

_The leading `slotId: string` parameter is injected by the chartlang compiler at every callsite — script authors call `ta.<id>(...)` without it._

## Parameters

| Name | Type | Default | Description |
|---|---|---|---|
| `slotId` | `string` | — | — |
| `opts` | `FixedRangeVolumeProfileOpts` | — | — |

## Returns

`FixedRangeVolumeProfileResult`

## Example

```ts
// import { input, plot, ta } from "@invinite-org/chartlang-core";
    // const from = input.time(0, { pickFromChart: true, title: "From" });
    // const to = input.time(0, { pickFromChart: true, title: "To" });
    // const vp = ta.fixedRangeVolumeProfile({ from: from.value, to: to.value });
    // plot(vp.poc, { style: { kind: "horizontal-histogram", buckets: vp.buckets } });
```

## See also

- [Source on GitHub](https://github.com/outraday-org/chartlang/blob/main/packages/runtime/src/ta/fixedRangeVolumeProfile.ts)

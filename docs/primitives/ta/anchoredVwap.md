# `ta.anchoredVwap`

> **Stability:** stable
> **Since:** 0.2

Anchored Volume-Weighted Average Price — accumulates
`Σ(source · volume) / Σ(volume)` over every bar at or after
`anchorTime` (a UTC millisecond epoch the script author hard-codes
or computes from a literal). Bars with `bar.time < anchorTime` emit
`NaN`; the first bar with `bar.time ≥ anchorTime` starts the
accumulation, which never resets. Without `opts.source`, a bar counts
with the host's `Bar.vwap` when that is finite and positive, else with
`hlc3`; an explicit `source: "hlc3"` always uses `hlc3`.

**Sticky anchor.** The anchor is captured on the first call (slot
init) and ignored on subsequent calls — the slot's anchor is
sticky. Re-anchoring requires a new compiler-generated callsite id
(i.e. editing the script). A future `input.time()` will lift the
anchor to a user input that can change at runtime.

**NaN handling.** NaN source or non-positive / NaN volume
contributes zero (the average stays well-defined across data gaps).
Bars before `anchorTime` or before any volume has accumulated emit
NaN.

**Tick mode.** Replays the head bar's contribution against a
snapshot of the prior-close `(cumPV, cumV, started)` tuple so a
partial-bar tick doesn't pollute the next close's accumulator.

## Formula

anchoredVwap[t] = Σ_{u ≥ anchor}(source[u] · volume[u]) / Σ_{u ≥ anchor}(volume[u])

## Warmup

0 (NaN until first bar with `bar.time ≥ anchorTime`)

## Signature

```ts
function anchoredVwap(slotId: string, anchorTime: number, opts?: AnchoredVwapOpts): Series<number>;
```

_The leading `slotId: string` parameter is injected by the chartlang compiler at every callsite — script authors call `ta.<id>(...)` without it._

## Parameters

| Name | Type | Default | Description |
|---|---|---|---|
| `slotId` | `string` | — | — |
| `anchorTime` | `number` | — | — |
| `opts` | `AnchoredVwapOpts` | (optional) | — |

## Returns

`Series<number>`

## Example

```ts
// import { ta } from "@invinite-org/chartlang-runtime";
    // const av = ta.anchoredVwap("slot", 1_700_000_000_000);
    // const head = av.current;
```

## See also

- [Source on GitHub](https://github.com/outraday-org/chartlang/blob/main/packages/runtime/src/ta/anchoredVwap.ts)

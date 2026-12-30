# `ta.vwap`

> **Stability:** stable
> **Since:** 0.2

Volume-Weighted Average Price (VWAP), session-anchored to the UTC
calendar day. Accumulates `Σ(source · volume) / Σ(volume)` over
the bars since the most recent UTC midnight; resets to NaN at the
top of every UTC day. Without `source`, a bar counts with the host's
`Bar.vwap` when that is finite and positive, else with `hlc3` (Pine's
default); an explicit `source: "hlc3"` always uses `hlc3`.

**Session boundary.** The session reset keys off
`floor(bar.time / 86_400_000)` (the UTC calendar day). A future
release lifts session detection to `syminfo.session.regularStart` per
invinite — until then VWAP behaves as a UTC-day-anchored VWAP.

**NaN handling.** Bars with NaN source or non-positive / NaN volume
contribute zero to the accumulator (the average stays well-defined
across data gaps). The first bar of every new day before any
volume accumulates yields NaN (`cumV === 0`).

**Tick mode.** Replays the head bar's contribution against a
snapshot of the prior-close (cumPV, cumV, dayKey) tuple so a
partial-bar tick doesn't pollute the next close's accumulator.

## Formula

vwap[t] = Σ_{u ∈ session(t)}(source[u] · volume[u]) / Σ_{u ∈ session(t)}(volume[u])

## Warmup

0 (NaN until the first bar with cumV > 0 in the session)

## Signature

```ts
function vwap(slotId: string, opts?: VwapOpts): Series<number>;
```

_The leading `slotId: string` parameter is injected by the chartlang compiler at every callsite — script authors call `ta.<id>(...)` without it._

## Parameters

| Name | Type | Default | Description |
|---|---|---|---|
| `slotId` | `string` | — | — |
| `opts` | `VwapOpts` | (optional) | — |

## Returns

`Series<number>`

## Example

```ts
// import { ta } from "@invinite-org/chartlang-runtime";
    // const v = ta.vwap("slot", { source: "hlc3" });
    // const head = v.current;
```

## See also

- [Source on GitHub](https://github.com/outraday-org/chartlang/blob/main/packages/runtime/src/ta/vwap.ts)

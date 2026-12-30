# `ta.supertrend`

> **Stability:** stable
> **Since:** 0.2

Supertrend — ATR-driven trailing-stop trend follower. Computes
`basicUpper / basicLower = hl2 ± multiplier · atr(length)` per
bar, smooths to `finalUpper / finalLower` via the standard
persistence rule (carry forward unless the prior close pierced
the band), and emits a single `line` Series equal to the active
final band for the current direction. `direction` flips when
`close` crosses the prior `finalUpper` (→ `+1`) or `finalLower`
(→ `-1`). Composes `ta.atr` at sub-slot `${slotId}/atr`.

NaN ATR (warmup or NaN-propagation) → NaN outputs; local state
freezes so the next finite bar resumes from the prior closed
state. Returns a cached `{ line, direction, bull, bear }` record
(same identity every bar), where `bull` equals `line` when
`direction === +1` (else `NaN`) and `bear` equals `line` when
`direction === -1` (else `NaN`). Warmup is `length − 1` — the same as
`ta.atr`'s warmup, since Supertrend cannot run until ATR is warm.

## Formula

basicUpper = hl2 + multiplier · atr ;
basicLower = hl2 − multiplier · atr ;
finalUpper = basicUpper < prevFinalUpper || prevClose > prevFinalUpper ? basicUpper : prevFinalUpper ;
finalLower = basicLower > prevFinalLower || prevClose < prevFinalLower ? basicLower : prevFinalLower ;
direction  = close > prevFinalUpper ? +1 : close < prevFinalLower ? −1 : prevDirection ;
line       = direction === +1 ? finalLower : finalUpper ;
bull       = direction === +1 ? line : NaN ;
bear       = direction === −1 ? line : NaN

## Warmup

length − 1 (`line`, `direction`; `bull` / `bear` are NaN while the trend points the other way)

## Signature

```ts
function supertrend(slotId: string, opts?: SupertrendOpts): SupertrendResult;
```

_The leading `slotId: string` parameter is injected by the chartlang compiler at every callsite — script authors call `ta.<id>(...)` without it._

## Parameters

| Name | Type | Default | Description |
|---|---|---|---|
| `slotId` | `string` | — | — |
| `opts` | `SupertrendOpts` | (optional) | — |

## Returns

`SupertrendResult`

## Example

```ts
// import { ta } from "@invinite-org/chartlang-core";
    // const s = ta.supertrend({ length: 10, multiplier: 3 });
    // plot(s.line);
```

## See also

- [Source on GitHub](https://github.com/outraday-org/chartlang/blob/main/packages/runtime/src/ta/supertrend.ts)

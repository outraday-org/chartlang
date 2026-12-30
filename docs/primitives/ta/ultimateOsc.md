# `ta.ultimateOsc`

> **Stability:** stable
> **Since:** 0.2

Larry Williams' Ultimate Oscillator. Sources from `bar.high` /
`bar.low` / `bar.close` directly (no `source` arg — matches Pine).
Weighted average of three buying-pressure / true-range ratios over
`shortLength` / `mediumLength` / `longLength` windows (defaults
`7` / `14` / `28`). Output bounded `[0, 100]` (or `NaN`).

Zero-TR window (flat-line input over the long window) emits `NaN`.
The registry records `yDomain: { kind: "fixed", min: 0, max: 100 }`
via `TA_REGISTRY_METADATA`.

## Formula

bp = close − min(low, prevClose) ;
tr = max(high, prevClose) − min(low, prevClose) ;
avgN = Σ bp[t − N + 1 .. t] / Σ tr[t − N + 1 .. t] ;
uo = 100 · (4 · avgShort + 2 · avgMedium + avgLong) / 7

## Warmup

longLength − 1 (a longer `shortLength` or `mediumLength` starts with a partial window)

## Signature

```ts
function ultimateOsc(slotId: string, opts?: UltimateOscOpts): Series<number>;
```

_The leading `slotId: string` parameter is injected by the chartlang compiler at every callsite — script authors call `ta.<id>(...)` without it._

## Parameters

| Name | Type | Default | Description |
|---|---|---|---|
| `slotId` | `string` | — | — |
| `opts` | `UltimateOscOpts` | (optional) | — |

## Returns

`Series<number>`

## Example

```ts
// import { ta } from "@invinite-org/chartlang-runtime";
    // const u = ta.ultimateOsc("slot");
    // plot(u);
```

## See also

- [Source on GitHub](https://github.com/outraday-org/chartlang/blob/main/packages/runtime/src/ta/ultimateOsc.ts)

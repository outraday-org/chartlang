# `ta.connorsRsi`

> **Stability:** stable
> **Since:** 0.2

Connors RSI — three-component blend of `RSI(source, rsiLength)`,
`RSI(streak, streakLength)`, and `PercentRank(ROC(source, 1),
rocLength)` averaged into a single line bounded `[0, 100]`. The
registry records `yDomain: { kind: "fixed", min: 0, max: 100 }` in
`TA_REGISTRY_METADATA`. Composes `ta.rsi` for both RSI
components (no private RSI math). Defaults `(3, 2, 100)` matches
Larry Connors' original spec.

## Formula

diff       = source[t] − source[t − 1] ;
streak[t]  = signed run-length of consecutive same-sign diffs ;
rsiClose   = rsi(source, rsiLength) ;
rsiStreak  = rsi(streak, streakLength) ;
roc1       = 100 · diff / source[t − 1] ;
pctRank    = 100 · #(roc1[i] < roc1[t]) / validWindowCount
             over i in [t − rocLength, t − 1] ;
crsi       = (rsiClose + rsiStreak + pctRank) / 3 ;
components that are NaN are skipped — count adjusts

## Warmup

max(rsiLength, streakLength + 1, rocLength + 1) for all three parts; emits from bar 1 as the average of the parts that exist

## Signature

```ts
function connorsRsi(slotId: string, source: ScalarOrSeries, opts?: ConnorsRsiOpts): Series<number>;
```

_The leading `slotId: string` parameter is injected by the chartlang compiler at every callsite — script authors call `ta.<id>(...)` without it._

## Parameters

| Name | Type | Default | Description |
|---|---|---|---|
| `slotId` | `string` | — | — |
| `source` | `ScalarOrSeries` | — | — |
| `opts` | `ConnorsRsiOpts` | (optional) | — |

## Returns

`Series<number>`

## Example

```ts
// import { ta } from "@invinite-org/chartlang-runtime";
    // const c = ta.connorsRsi("slot", bar.close);
    // plot(c);
```

## See also

- [Source on GitHub](https://github.com/outraday-org/chartlang/blob/main/packages/runtime/src/ta/connorsRsi.ts)

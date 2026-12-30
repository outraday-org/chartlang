# `ta.pivotsHighLow`

> **Stability:** stable
> **Since:** 0.2

Pivots High Low — centred-window swing-pivot detector with optional
independent per-side confirmation windows (`highLeftLength`,
`highRightLength`, `lowLeftLength`, `lowRightLength`), each falling
back to the shared `(leftLength, rightLength)` options and then to
`4`:

- `highLeft  = opts?.highLeftLength  ?? opts?.leftLength  ?? 4`
- `highRight = opts?.highRightLength ?? opts?.rightLength ?? 4`
- `lowLeft   = opts?.lowLeftLength   ?? opts?.leftLength  ?? 4`
- `lowRight  = opts?.lowRightLength  ?? opts?.rightLength ?? 4`

For each centre bar `c`, marks an **up-pivot** if `bar.high(c)` is
strictly greater than every `bar.high` in the `highLeft`-bar left
window AND greater-or-equal to every `bar.high` in the `highRight`-bar
right window (matches Pine `ta.pivothigh` tie-break — equal highs to
the right do not disqualify the centre). Mirrors for **down-pivot**
with `bar.low` over `(lowLeft, lowRight)` (strict-less on left, leq
on right).

Output is centred independently per side — at live bar `t`,
`high.current` reports the up-pivot status of bar `t − highRight`
(warming up after `highLeft + highRight` bars) and `low.current`
reports the down-pivot status of bar `t − lowRight` (warming up after
`lowLeft + lowRight` bars). Full warmup for both sides is
`max(highLeft + highRight, lowLeft + lowRight)` bars.

Outputs encode **price levels** and unbroken-level tracking:
- `high.current` = `bar.high(centre)` when up-pivot, NaN otherwise;
  `low.current` = `bar.low(centre)` when down-pivot, NaN otherwise.
- `lastHigh` / `lastLow` forward-fill the most recently confirmed
  pivot high / low (`NaN` before the first confirmation).
- `nearestUnbrokenHigh` / `nearestUnbrokenLow` report the nearest
  unbroken confirmed pivot high (`>= bar.close`, fallback lowest) and
  low (`<= bar.close`, fallback highest), capped at 64 tracked pivots
  per side.
- `unbrokenHighBreak` / `unbrokenLowBreak` emit `true` on bars that
  strictly break at least one currently unbroken confirmed pivot per
  `opts.breakRule` (`"wick"` default | `"close"`), removing broken
  pivots so each level fires at most once.

NaN in any window slot → no pivot at the centre. Returns a cached
`{ high, low, lastHigh, lastLow, nearestUnbrokenHigh,
nearestUnbrokenLow, unbrokenHighBreak, unbrokenLowBreak }` record
(same identity every bar).

## Formula

high = bar.high(centre) when bar.high(centre) > every left high AND ≥ every right high, NaN otherwise ;
low  = bar.low(centre)  when bar.low(centre)  < every left low  AND ≤ every right low,  NaN otherwise ;
lastHigh / lastLow = forward-filled latest confirmed pivot high / low ;
unbrokenHighBreak = exists unbroken high < breakHigh ;
unbrokenLowBreak  = exists unbroken low  > breakLow

## Warmup

at least max(highLeftLength + highRightLength, lowLeftLength + lowRightLength); NaN until a pivot occurs

## Anchors

highLeftLength, highRightLength, lowLeftLength, lowRightLength, leftLength, rightLength

## Signature

```ts
function pivotsHighLow(slotId: string, opts?: PivotsHighLowOpts): PivotsHighLowResult;
```

_The leading `slotId: string` parameter is injected by the chartlang compiler at every callsite — script authors call `ta.<id>(...)` without it._

## Parameters

| Name | Type | Default | Description |
|---|---|---|---|
| `slotId` | `string` | — | — |
| `opts` | `PivotsHighLowOpts` | (optional) | — |

## Returns

`PivotsHighLowResult`

## Example

```ts
// import { ta } from "@invinite-org/chartlang-core";
    // const p = ta.pivotsHighLow({
    //     highLeftLength: 10,
    //     highRightLength: 10,
    //     lowLeftLength: 6,
    //     lowRightLength: 6,
    // });
    // plot(p.high);
    // plot(p.low);
```

## See also

- [Source on GitHub](https://github.com/outraday-org/chartlang/blob/main/packages/runtime/src/ta/pivotsHighLow.ts)

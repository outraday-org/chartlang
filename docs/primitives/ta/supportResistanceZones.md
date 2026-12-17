# `ta.supportResistanceZones`

> **Stability:** stable
> **Since:** 1.16

Causal Support & Resistance Zones, confirmed at the close, with frozen bounds.
Selector ranks 1-8 on both sides share an eight-channel budget; a terminal
break reserves its previous slot for one close before active rank compaction.
Each selector exposes historical lower/upper/generation and active/terminal
(0/1) series. Absent prices and generations are NaN, never zero.

**Options.** All numeric values must be finite; bar/count fields are integers.
Bounds are inclusive. Unknown keys and the inactive mode's tolerance are refused.

| Option | Type | Default | Bounds / unit |
|---|---|---|---|
| lookback | integer | 252 | 16..4096 closed bars |
| leftBars | integer | 5 | 1..64 bars |
| rightBars | integer | 5 | 1..64 bars of confirmation delay |
| atrLength | integer | 14 | 1..256 bars (Wilder ATR) |
| minTouches | integer | 3 | 2..16 distinct anchors |
| touchSpacing | integer | 8 | 1..512 bars between anchors |
| minSpan | integer | 40 | 1..4095 bars from first to last anchor |
| maxZones | integer | 6 | 1..8 total selected zones, both sides together |
| correctionBars | integer | 128 | 1..512 retained replay bars |
| minWidthAtr | number | 0.5 | 0.01..10 formation ATR |
| breakBufferAtr | number | 0.05 | 0..10 formation ATR |
| mode | string | atr | atr or percent |
| toleranceAtr | number | 1 | 0.01..10 seed ATR; atr mode only |
| tolerancePercent | number | 0.5 | 0.001..20 percent; percent mode only |

Pivot windows plus their center bar must fit lookback; ATR length must fit it.
Both minSpan + rightBars and (minTouches - 1) * touchSpacing + rightBars must
be strictly below lookback. Percent 0.5 means 0.5%, not a 0.5 fraction.

**Availability and selection.** The full lookback and positive ATR are needed
for a ready frame; ready does not imply a zone. A pivot's historical anchor is
known only rightBars later. A zone starts at its confirming close, never the
first touch. The current frame is a snapshot, NOT a historical series; select
support1..support8 or resistance1..resistance8 and bind its scalar field before
indexing (for example lower[1]). Rank means distance to the close's band, then
strength, lower bound and older generation, not permanent identity.

**Lifecycle.** Bounds freeze at confirmation ATR. Later independent anchors
update evidence, not boundaries. One close beyond a buffered bound retires it;
expiry is current index - last touch anchor index > lookback. Capacity eviction
can also retire a zone. There is no automatic role reversal or overlap merge.
A terminal selector retains its old geometry/generation for that one close
(active=0, terminal=1), then clears or is replaced. Compare prior known bounds
only when generation is unchanged and the prior selector was active; creation,
replacement and disappearance are initialization, never a price transition.
Unbuffered boundary crossings are not the buffered retirement test; wick
touches are not close entry/exit. Strength is evidence, not a probability.

**Identity and persistence.** Cold replay identity is sr:<first epoch-ms>:<generation>;
generation is monotonic within that engine, not globally unique. Host snapshots
carry the engine checkpoint/suffix, counters, selector histories and terminal
reservations. Missing, malformed or incompatible zone state refuses restoration
before mutation; use bounded replay/not-ready instead. Draw-free primary-clock
scripts can restore exactly; drawings and external/secondary folds remain lossy.
Cold replay is a reset, not proof of continuity. Changing options/symbol/interval
resets this slot. Ticks do not commit zones or advance selector history.
A close the engine refuses (invalid, forming, out-of-order, history limit) is
skipped with a support-resistance-bar-skipped warning and the previous outputs
stay; changed values at an already committed time reset the slot with a
support-resistance-reset warning. Each warns once per slot and kind per mount.

See the canonical support-resistance-zones and support-resistance-zone-alert
examples: fixed eight draw callsites, close-entry, guarded edge and empty-side
handling. The pure engine is

## Formula

Confirmed pivots cluster at formation ATR; boundaries freeze until break/expiry.

## Warmup

max(lookback, minSpan) + leftBars + rightBars + atrLength (conservative sizing)

## Signature

```ts
function supportResistanceZones(slotId: string, opts?: SupportResistanceOptions): SupportResistanceResult;
```

_The leading `slotId: string` parameter is injected by the chartlang compiler at every callsite — script authors call `ta.<id>(...)` without it._

## Parameters

| Name | Type | Default | Description |
|---|---|---|---|
| `slotId` | `string` | — | — |
| `opts` | `SupportResistanceOptions` | (optional) | Validated formation/lifecycle options; changing them resets the slot. |

## Returns

`Confirmed frame and sixteen statically named selector records.`

## Example

```ts
```ts
// Inside a compiled indicator compute callback:
const sr = ta.supportResistanceZones({ maxZones: 6 });
const lower = sr.support1.lower;
const previous = lower[1];
```
```

## See also

- [Source on GitHub](https://github.com/outraday-org/chartlang/blob/main/packages/runtime/src/ta/supportResistanceZones.ts)

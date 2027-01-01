# Bar State

`barstate` tells a script what kind of step it is running. On loaded history a
script runs once per bar. On a live chart it runs for every price update (a
*tick*) of the open bar, and once more when the bar closes.

| Step | | `isnew` | `ishistory` | `isrealtime` | `isconfirmed` | `islast` |
| --- | --- | --- | --- | --- | --- |
| Loaded history bar | true | true | false | true | false |
| First tick of a bar, or a last history bar sent as open | true | false | true | false | true |
| Later tick of the same bar | false | false | true | false | true |
| Close after ticks | true | false | false | true | true |
| Close without ticks | true | false | false | true | true |
| Open bar finished by a newer bar | true | false | false | true | true |
| Pre-close run of an alert | true | false | true | true | true |

`isfirst` is true on every step of bar 0 and depends on nothing else. A runner
restored from a snapshot goes on with the same rows; it does not see `isfirst`
again.

The same script gives the same closed bars live and after a reload, `isnew` and
`isconfirmed` included. `ishistory` and `islast` are not part of that: they say how
the bar arrived, and after a reload a formerly live bar is history.

## Which one to use

- **Only on finished bars**: `if (barstate.isconfirmed)`. It holds on loaded
  history too, so a counter or a drawing guarded by it is complete after a reload.
- **Only on the open bar**: `if (barstate.isrealtime)`.
- **Once per bar**: no guard. `state.*`, `ta.*` and drawings start every step from
  the state before the bar, so a plain `count.value += 1` counts each bar once.
  Guarded by `isnew` it would be missing on the later ticks of the open bar.
- **Something that lives through the ticks of a bar**: reset `state.tick.*` with
  `if (barstate.isnew)`. On the close it is reset again, which leaves the same
  value as loaded history.

## Differences from Pine

| | Pine | chartlang |
| --- | --- | --- |
| `isnew` on the close after ticks | false | true |
| `isrealtime` on the closing step of a live bar | true | false |
| `islast` on the last loaded bar of a closed market | true | false, unless the host sends that bar as open |
| Before the close of an alert's bar | no such step | pre-close run: `isrealtime` and `isconfirmed` both true |

`isnew` differs because of what it is for. Pine also puts `var` variables back
before every tick, so there `if barstate.isnew` followed by `count += 1` counts a
bar on loaded history and loses it on a live one. In chartlang the closing step is
new again and the bar is counted.

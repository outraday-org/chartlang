---
"@invinite-org/chartlang-runtime": minor
"@invinite-org/chartlang-core": patch
"@invinite-org/chartlang-host-worker": patch
"@invinite-org/chartlang-host-quickjs": patch
"@invinite-org/chartlang-alert-runner": patch
---

For script authors: three things behave differently. You do not have to change or recompile a script for them.

1. **`barstate.isconfirmed` is true on loaded bars.** Until now it was true only on bars that closed while the script was running, so a script that counts, draws or alerts on confirmed bars did nothing on history. It now does so on every loaded bar. Counters and "already in a trade" flags are therefore filled when the live bars begin. Alerts for loaded bars are not sent: the alert runner delivers only the bar it is evaluating. (If you built a host of your own: do not deliver alerts that you drain after a `history` event.)
2. **`barstate.isnew` is true on the first tick of a bar.** It was false on every tick. It is false on the later ticks, and true again on the close.
3. **A tick changes the open bar, never the last closed one.** `bar.close[1]` is the bar before the open one, and averages and counters include the open bar once. Until now the first tick overwrote the last closed bar, and the close added that bar a second time. Each tick starts from the state before the bar: what an earlier tick counted, plotted or drew is taken back. Use `state.tick.*` to keep something from tick to tick.

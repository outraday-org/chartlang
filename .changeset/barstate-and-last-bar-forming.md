---
"@invinite-org/chartlang-runtime": minor
"@invinite-org/chartlang-adapter-kit": minor
"@invinite-org/chartlang-core": patch
"@invinite-org/chartlang-host-worker": patch
"@invinite-org/chartlang-host-quickjs": patch
"@invinite-org/chartlang-alert-runner": patch
"@invinite-org/chartlang-pine-converter": patch
"@invinite-org/chartlang-cli": patch
"@invinite-org/chartlang-language-service": patch
"@invinite-org/chartlang-examples": patch
---

`barstate` is right on loaded history and on the open bar, and a host can say that its last history bar is still open.

- **Behaviour change:** `barstate.isconfirmed` is true on loaded history. Before, it was true on live closes only, so a script guarded by it did nothing during a replay. Such scripts now also count, draw and alert on old bars, and scripts that keep state on confirmed bars warm up correctly in the alert runner.
- **Behaviour change:** `barstate.isnew` is true on the first tick of a bar. It stays false on later ticks and true on closes, also on a close after ticks.
- A `history` event takes `lastBarForming: true`: its last bar runs as the first tick of that bar. Nothing of it is committed, and ticks or the close of the same bar continue it. Without the flag every bar is closed, as before. Secondary streams and both hosts support it.
- A pre-close run of the alert runner still reports `isrealtime` and `isconfirmed` both true.
- adapter-kit: `applyBarEvent(bars, event)` keeps an adapter's candle list in step with the runtime. `isTakenBack`, `putBarPoint` and `putLatest` do the same for its plots. The example adapters, and the copies `chartlang add-adapter` writes, use them. Before, a tick always overwrote their last candle, also when it belonged to a new bar, and each tick added one more point of the same bar.
- pine-converter: a Pine `var` that is read with `[n]` keeps its value on later ticks of the open bar.

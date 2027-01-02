---
"@invinite-org/chartlang-runtime": minor
"@invinite-org/chartlang-alert-runner": minor
"@invinite-org/chartlang-host-quickjs": patch
"@invinite-org/chartlang-host-worker": patch
---

The alert runner can feed a script bars of other symbols. Nothing changes without the new options: values, snapshots and snapshot keys stay as they are.

- alert-runner: `securityFeeds` lists what the script's `request.security` calls read with the alert's inputs, and `ownSymbols` the spellings that mean the alert's own symbol. So an `input.symbol` or `input.interval` counts with the value that was set, not with the script's default. Bars go in under `feedKey(symbol, interval)`, which the package now exports.
- alert-runner: `onPreClose` takes the forming bars of other feeds in `secondary`, so an evaluation before the close sees both symbols at the same moment. `warmUp` and `onPreClose` refuse a listed feed that is left out; `[]` and `null` say that there is nothing.
- alert-runner: another symbol's history is fed in time order with the main bars, so no single call computes years of it. A runner that reads another symbol is `"lossy"`: it stores no snapshot and warms up at each start.
- With `securityFeeds`, the expression form `request.security({ symbol, interval: "" }, (bar) => ...)` on the chart's own symbol is computed. Without it, the callback is still ignored.
- With `securityFeeds`, a value that cannot be given is an error and never a silent `NaN`: a call outside the list, a read further back than the 5,000 bars kept of another symbol, and an error in an expression, which the bar that reads it throws.
- runtime and both hosts: the same through `securityRoster`.

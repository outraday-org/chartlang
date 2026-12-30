---
"@invinite-org/chartlang-alert-runner": minor
---

`requiredHistoryFor(manifest, floor, inputs?)` and `runner.requiredHistory()` now include the history a script declares in `manifest.warmup`, evaluated for the alert's inputs. A script using `ta.sma(bar.close, 1500)` asks for 1,500 bars instead of 1,000, so its first live bar has a value; with a floor of 0, `ta.sma(bar.close, 200)` asks for 200 instead of 1. Pass the same `inputs` to `requiredHistoryFor` as to the runner to get the same number.

The default floor stays 1,000, and manifests without `warmup` keep their number. `capabilitiesHash` does not change, so snapshots of stored modules still restore. A script recompiled with a compiler that declares warmup gets a new `scriptHash` and warms up once.

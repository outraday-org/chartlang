---
"@invinite-org/chartlang-runtime": patch
"@invinite-org/chartlang-host-quickjs": patch
"@invinite-org/chartlang-host-worker": patch
---

A runner that took a `close` with `forming: true` no longer writes to its persistent state store, on `dispose` either. Before, disposing such a copy saved the state of the unfinished bar. The alert runner was not affected: its copies have no store.

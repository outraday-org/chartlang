---
"@invinite-org/chartlang-compiler": minor
"@invinite-org/chartlang-runtime": minor
"@invinite-org/chartlang-host-quickjs": patch
"@invinite-org/chartlang-host-worker": patch
---

A named export or a dependency that reads further back than the default export no longer gets `NaN`. The runtime sized the shared bar buffers from the default export's manifest; it now takes the largest requirement of the default export, the named exports and the dependencies. This also fixes stored modules, without recompiling them. Reading a dependency's output at a dynamic index works too.

The compiler adds the depth of consumed producers (same-file and cross-file) and, in files with several exports, of file-level helpers to `maxLookback` and `seriesCapacities`. Recompiled scripts of that kind get a new module text and therefore a new snapshot key.

A state snapshot whose buffers have another size than the runner's is refused with a `SnapshotError` (`state-snapshot-capacity-mismatch`; `warmStart` reports `state-snapshot-malformed`) and the host replays. This happens once for stored snapshots of multi-export files whose buffers are now larger.

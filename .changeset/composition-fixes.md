---
"@invinite-org/chartlang-compiler": minor
"@invinite-org/chartlang-core": minor
"@invinite-org/chartlang-runtime": minor
"@invinite-org/chartlang-alert-runner": minor
"@invinite-org/chartlang-host-quickjs": minor
"@invinite-org/chartlang-host-worker": patch
"@invinite-org/chartlang-conformance": patch
"@invinite-org/chartlang-language-service": patch
---

Indicator composition works in more shapes and **computes correct values where it silently did not**:

- `ta.*` state is kept per mounted script. Two `withInputs` aliases of one producer shared their state, and so did a named export that another indicator reads: averages advanced twice per bar and both lines were wrong. This also corrects stored modules.
- Reading a consumed named export's history (`slow.output("line")[2]`) counts bars; it counted every bar twice.
- A producer that only a named export reads, or that another private producer reads, is mounted. It returned `NaN`. Producers run before their readers whatever the order of the reads. Needs a recompile.
- `.output(...)` directly on an imported indicator works without a `withInputs` alias. It threw at run time. Needs a recompile.
- A module that imports a producer can be the first one a realm evaluates. It threw "runtime >= 0.7 is required". Needs a recompile.
- `withInputs({ key: value })` accepts the declared inputs of a producer in the same file. It rejected every key.
- After a snapshot restore, named exports continue at the right bar index.

Files with several exports or with producers load in QuickJS, and so in the alert runner, which delivers the alerts of named exports. `requiredHistoryFor(manifest, ...)` and `runner.requiredHistory()` count `manifest.siblings`.

A state snapshot of a composed script or multi-export file that holds `ta.*` state from an earlier runtime is refused once with a `SnapshotError` (`state-snapshot-shared-ta-slots`; `warmStart` reports `state-snapshot-malformed`), and the host replays: two aliases may have shared one state in it. New snapshots of such files carry `taSlotScope: "runner"`. Snapshots of single scripts do not change.

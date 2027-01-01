---
"@invinite-org/chartlang-runtime": minor
"@invinite-org/chartlang-adapter-kit": minor
"@invinite-org/chartlang-core": minor
"@invinite-org/chartlang-host-worker": patch
"@invinite-org/chartlang-host-quickjs": patch
"@invinite-org/chartlang-conformance": patch
"@invinite-org/chartlang-language-service": patch
---

The runtime knows the bar that is still open. The first `tick` of a bar opens it, later ticks revise it, and the `close` with the same time confirms it. Before, a tick overwrote the last CLOSED bar, so a live chart drifted away from a reload. Main, secondary and `request.security` expression streams follow the same rules.

- A tick or close of a newer bar first closes the open one with its last values; its emissions come in the same drain. A feed without closes works.
- **Behaviour change:** a tick or close for a bar that is already closed is ignored and reported once as `stale-bar-event` (new diagnostic code). Before, a tick revised that bar and a second close appended it again. A host that puts the open bar into `history` and then ticks it has to send that bar as a `tick` instead.
- A dependency's output no longer grows by one value per tick.
- A `state.series` slot that a tick does not write reads `NaN`, as in a replay, not the value of the last closed bar.
- A snapshot taken while a bar is open stores it (`StreamSnapshot.forming`) and is `snapshotVersion: 3`. All other snapshots stay at version 2 and load as before.
- For code that drives the runtime's internals: `RuntimeContext` has a second flag, `commits`; `runDepStep` / `runSiblingStep` take a step `{ advance, commit }` instead of the bar and `isTick`; `DepOutputStore` has `replaceHead`.

Closed bars and full replays compute the same values as before.

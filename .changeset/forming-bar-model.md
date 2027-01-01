---
"@invinite-org/chartlang-runtime": minor
"@invinite-org/chartlang-adapter-kit": minor
"@invinite-org/chartlang-host-worker": patch
"@invinite-org/chartlang-host-quickjs": patch
"@invinite-org/chartlang-conformance": patch
---

Live equals reload: a chart fed with ticks now ends up with the same closed bars as one that loads them, for every primitive, drawing, alert, order, dependency and `request.security`.

The first `tick` of a bar opens it, later ticks revise it, and the `close` with the same time confirms it. Each of these steps starts from the state before the bar. Before, a tick overwrote the last CLOSED bar, and the close after it added that bar a second time.

- A tick or close of a newer bar first closes the open one with its last values; its emissions come in the same drain. A feed without closes works.
- **Behaviour change:** a tick or close for a bar that is already closed is ignored and reported once as `stale-bar-event` (new diagnostic code). A host that puts the open bar into `history` and then ticks it has to send that bar as a `tick` instead.
- **Behaviour change:** what an earlier tick of a bar drew and a later one does not is taken back: a plot as a point with `value: null` and `colorValue: null`, a drawing as `remove` or as an `update` to what it was before the bar. An adapter of your own has to forget that point (`isTakenBack` in adapter-kit).
- Variables a script declares outside `compute` are not reset between ticks. Keep state in `state.*`.
- A snapshot taken while a bar is open holds the closed bars only. The snapshot format is unchanged.
- For code that drives the runtime's internals: `RuntimeContext` has `commits` and `openBar`, and `isTick` is always `false`; `DrawingSlot` is read-only; `runDepStep` / `runSiblingStep` take a step `{ commit, revises }` instead of the bar and `isTick`; `DepOutputStore` has `buffers`.

Closed bars and full replays compute the same values as before.

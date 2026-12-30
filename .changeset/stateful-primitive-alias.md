---
"@invinite-org/chartlang-compiler": minor
"@invinite-org/chartlang-language-service": patch
---

New compile error `stateful-primitive-alias`: a stateful primitive must be called directly. `const { sma } = ta`, `const s = ta.sma`, `const t = ta`, passing bare `ta` to a helper, `(ta.sma)(...)` and `ctx.ta.sma(...)` used to compile, but the calls got no slot id and were missing from `maxLookback` and `warmup` (the manifest claimed `offset: 0, complete: true`). The same goes for `draw`, `state`, `state.tick`, `request`, `order`, `plot`, `hline`, `alert` and the other slot-backed primitives. `state.tick["float"](0)` now reports `stateful-call-element-access`, like `ta["ema"](...)`. Stateless members (`ta.nz`, `time.*`, `order.position`) may still be aliased. Forms that did work keep working: passing `{ ta }` to a helper typed `Pick<ComputeContext, "ta">`, and `const t = ta` used only for stateless members.

**Scripts that alias a stateful primitive no longer compile**; write the call out. Already compiled modules are not affected.

A context destructured in the body (`compute(ctx) { const { state } = ctx; ... }`) now gives `state`, `request` and `order` calls their slot ids too.

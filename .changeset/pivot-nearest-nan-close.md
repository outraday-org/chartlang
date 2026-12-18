---
"@invinite-org/chartlang-core": patch
"@invinite-org/chartlang-runtime": patch
"@invinite-org/chartlang-host-quickjs": patch
"@invinite-org/chartlang-language-service": patch
---

`ta.pivotsHighLow`: `nearestUnbrokenHigh` / `nearestUnbrokenLow` answer `NaN` when `bar.close` is not finite (there is no price to be nearest to) instead of an arbitrary fallback level; the closed-bar snapshot of the unbroken sets is aliased rather than copied on every bar; the result's hover summary names all eight series; the JSDoc states that the 64-per-side tracked set is wider than a chart that draws only its recent pivots.

---
"@invinite-org/chartlang-core": minor
"@invinite-org/chartlang-runtime": minor
"@invinite-org/chartlang-compiler": minor
"@invinite-org/chartlang-host-quickjs": minor
"@invinite-org/chartlang-language-service": minor
---

Extend `ta.pivotsHighLow`, `ta.williamsFractal`, and `ta.supertrend` outputs:

- `ta.pivotsHighLow`: add `breakRule?: "wick" | "close"` option (default `"wick"`) and `lastHigh`, `lastLow`, `nearestUnbrokenHigh`, `nearestUnbrokenLow`, `unbrokenHighBreak`, `unbrokenLowBreak` series (bounded 64-pivot tracking per side, tick-safe non-mutating replay, matching the chart break-line semantics).
- `ta.williamsFractal`: add forward-filled `lastUp` and `lastDown` series.
- `ta.supertrend`: add mutually exclusive `bull` and `bear` regime series alongside `line` and `direction`.
- Regenerate compiler ambient shim, QuickJS dispatcher bundle, language-service hover registry, primitive docs, and skills reference.

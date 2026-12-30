---
"@invinite-org/chartlang-compiler": minor
"@invinite-org/chartlang-conformance": patch
"@invinite-org/chartlang-runtime": patch
"@invinite-org/chartlang-core": patch
"@invinite-org/chartlang-language-service": patch
---

The compiler writes `manifest.warmup`: the bars a script's `ta.*` calls need before they are warm, following chained indicators, history reads (`ta.sma(bar.close, 20)[5]` declares 24) and `input.int` / `input.float` lengths. Turn it into a bar count with `resolveWarmup` from core. Where the compiler cannot know (a `state.*` slot other than `state.array`, another script's output, a data-dependent primitive, a `ta.*` call that does not run on every bar, ...), the declaration says `complete: false` and is a lower bound. `maxLookback` and `seriesCapacities` are unchanged.

**Recompiled scripts get a new identity.** The compiled module embeds the manifest, so hosts that key on a hash of the module text, such as the alert runner's snapshots, see a new key for every recompiled script and warm up again. Stored modules that are not recompiled keep theirs.

Scripts can now use the documented options `ta.adx({ smoothing })`, `ta.pmo` / `ta.smi` / `ta.tsi({ firstSmoothing, secondSmoothing, lineStyle })` and `ta.vortex({ outputs })`; the compiler rejected them with TS2353. The names it accepted instead (`length` for `pmo`, `smoothLength` for `smi`, `shortLength` / `longLength` for `tsi`) never had an effect at run time and are now type errors.

Corrected the `@warmup` line of 23 primitives, which now state the bar index of the first value. `ta.*` results do not change. A new audit in the conformance package measures every primitive against the compiler's rules.

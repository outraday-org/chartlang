---
"@invinite-org/chartlang-core": minor
"@invinite-org/chartlang-compiler": patch
"@invinite-org/chartlang-language-service": patch
---

Add the warmup contract: `ScriptManifest.warmup` (optional, absent means unknown) declares the history a script's `ta.*` calls need as an expression over its inputs, and `resolveWarmup(manifest, inputs)` turns it into a bar count of at most `MAX_WARMUP_BARS` (5,000). New types `WarmupExpr`, `WarmupDeclaration` and `ResolvedWarmup`. The compiler's ambient core shim and the hover registry know the new names.

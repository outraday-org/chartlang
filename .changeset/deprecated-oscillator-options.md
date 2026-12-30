---
"@invinite-org/chartlang-compiler": patch
"@invinite-org/chartlang-core": patch
"@invinite-org/chartlang-language-service": patch
---

Scripts that pass `length` to `ta.pmo`, `smoothLength` to `ta.smi`, or `shortLength` / `longLength` to `ta.tsi` compile again. 1.20.0 turned these names into type errors, although earlier versions accepted them. They are now deprecated options without any effect, as before: use `firstSmoothing` and `secondSmoothing`.

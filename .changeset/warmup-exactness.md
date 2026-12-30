---
"@invinite-org/chartlang-alert-runner": patch
"@invinite-org/chartlang-compiler": patch
"@invinite-org/chartlang-runtime": patch
"@invinite-org/chartlang-host-quickjs": patch
"@invinite-org/chartlang-host-worker": patch
"@invinite-org/chartlang-language-service": patch
---

`manifest.warmup` no longer claims `complete: true` with too few bars. These shapes are now counted in full or marked `complete: false`:

- a destructured input or context member that is assigned to later (`let { len } = inputs; len = 100`);
- a `state.array` that is read before the bar's own push (it needs one more bar), or pushed to through a helper, an alias, `a["push"]` or behind `continue` / `break`;
- a series among the options or as the replacement of `ta.nz`, e.g. `ta.bb(src, 20, { multiplier: ta.sma(...).current })`;
- history reads through `any`, a cast, a numeric destructuring key (`const { 5: old } = series`) or a helper with a type of its own;
- calls behind `&&=`, `||=`, `??=`, `f?.(...)` or a destructuring default;
- file-level variables that keep a value from bar to bar, and `order.position()`.

A series index no longer takes the value of an outer constant that a destructured or later-declared name shadows, or that a destructuring assignment changes. `maxLookback` was too small there and the read stayed `NaN`.

A volume profile with a `rowSize` of `NaN` (from an indicator that is still cold) threw since the last change; it falls back to one bucket again.

A named export's manifest carries its own `maxBarsBack`; it repeated the default export's. In a file with several exports, `manifest.warmup` of a script that reads a same-file producer counts the producer's own calls in its lower bound, as in a file with one export. Both reach the alert runner's `requiredHistoryFor`.

`validateAlertInputs` refuses a file in which a named export declares `input.externalSeries`: the runner can feed the default export only, so the named one would have run on `NaN`.

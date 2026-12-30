# Compiler warmup extraction

> **Status: TODO**

## Goal

Have the compiler write `manifest.warmup` from the script's `ta.*` calls,
following chained indicators and lengths taken from inputs, and prove the numbers
against the real runtime.

## Prerequisites

Task 4.

## Current Behavior

`packages/compiler/src/analysis/extractMaxLookback.ts` reads numeric lengths only
for `highestbars`/`lowestbars`, support/resistance zones and calls inside a
`request.security` callback. `ta.donchian(252)` yields `maxLookback: 0`.

## Desired Behavior

| Script reads | `offset` |
|--------------|----------|
| `ta.sma(bar.close, 20)` | `19` |
| `ta.donchian(252)` | `251` |
| `ta.rsi(bar.close, inputs.len)` | `{ op: "input", key: "len" }` |
| `ta.sma(ta.rsi(bar.close, 14), 9)` | `22` (14 + 8) |
| `ta.ema(bar.close, 200)` | `199` (nominal length) |
| `ta.sma(bar.close, 20)[5]` | `24` (19 + 5) |
| `ta.sma(bar.close, inputs.len)` | `{ op: "add", args: [{ op: "input", key: "len" }, -1] }` |

Constant parts are folded, so simple scripts carry a plain number.

## Requirements

### 1. Rule table: `packages/compiler/src/analysis/taWarmup.ts`

One entry per `ta.*` name in `STATEFUL_PRIMITIVES`, including `ta.nz`:

```ts
type TaWarmupRule = Readonly<{
    /** Positional arguments that are series sources; their warmup is added. */
    sources: ReadonlyArray<number>;
    /** Own offset, built from positional and option arguments. */
    own: (args: TaArgs) => WarmupExpr;
    /** `false`: depends on the data, so only a lower bound exists. */
    bounded: boolean;
}>;
```

- The runtime source and the audit in section 4 are the truth, not the JSDoc.
  Read each formula and the option defaults from the runtime file; never infer
  them from the name. Many `@warmup` tags are wrong today (measured
  2026-12-30 over the golden bars):

  | Primitive | `@warmup` says | First value at |
  |-----------|----------------|----------------|
  | `hma` | `ceil(sqrt)` | `round(sqrt)`, as the code does |
  | `mcginley`, `dpo`, `chop`, `supertrend` line, `chandelier`, `keltner` upper | `length` | `length − 1` |
  | `keltner` middle | `length` | 0 |
  | `mfi` | `length + 1` | `length` |
  | `ultimateOsc` | `longLength` | `longLength − 1` |
  | `chandeKrollStop` | `length + smoothing − 1` | one less |
  | `connorsRsi` | `max(...) + 1` | 1 (averages the parts that exist) |
  | `stochRsi` defaults | 30 | k 17, d 19 |
  | `fisher` trigger | `length` | 1 |
  | `rvgi` defaults | 13 | rvgi 12, signal 15 |
  | `psar`, `obv`, `pvt`, `nvi`, `pvi`, `netVolume` | 1 | 0 |

  Re-measure each one, then correct the tag in the runtime file and, where it
  is repeated, in `packages/core/src/ta/ta.ts`. Regenerate
  `docs/primitives/ta/*`, the hover registry and
  `skills/chartlang-coding/references/primitives.md`.
- The JSDoc convention is an offset: "length − 1" means the first value appears at
  bar index `length − 1`.
- **The offset means "fully warm", not "first finite".** Some primitives emit
  early from a partial window: `stochRsi` (its `highest`/`lowest` skip `NaN`),
  `connorsRsi`, `fisher` trigger, `keltner` middle. Their rule is the bar at
  which every stage has a full window (for `stochRsi`:
  `rsiLength + stochLength + k + d − 3`). They go on the audit's exception
  list with that reason.
- **Recursive averages** whose `@warmup` is 0 (`ema`, `dema`, `tema`, `macd`,
  `ppo`, `tsi`, `trix`, `pmo`, `smi`, `klinger`, ...) use their nominal length
  minus one. With several stages use the longest stage, or the sum when one stage
  feeds the next. Record each choice in a short comment.
- `hma` needs `length + round(sqrt(length)) - 2` (`hma.ts` uses `Math.round`;
  first values: 5 → 5, 10 → 11, 20 → 22). For a constant length, fold the exact
  value. For an input length use `2 * length`, which is always enough.
- `ichimoku` adds `displacement`.
- `opts.offset` only shifts where a plot is drawn and does not affect `.current`
  (`seriesView.ts`), so it adds nothing; pin that with a test. `ta.alma`'s
  `offset` is the Gaussian centre, not a shift, and adds nothing either.
- `bounded: false`: `valuewhen`, `barssince`, `zigZag`, `anchoredVwap`,
  `pivotsHighLow`, `williamsFractal` (both stay `NaN` until a pivot occurs),
  `adr`, `pivotsStandard` (both depend on UTC days, so the need varies with the
  chart interval), and the anchored, fixed-range, visible-range and session
  volume profiles. `psar` is bounded.
- A primitive is judged by its main outputs. `supertrend.bull` / `.bear` are
  `NaN` whenever the trend points the other way; `line` and `direction` are
  bounded, so the primitive is bounded and those two outputs are audit
  exceptions.
- Boolean results (`crossover`, `crossunder`, `cross`, `rising`, `falling`)
  are `false` while cold. Their rule is the warmup of their sources plus their
  own length; the audit checks them against a hand-computed first `true`, not
  "first finite".
- `ta.nz` passes its source's warmup through: `nz(x)` is finite at bar 0, but the
  number is a placeholder until `x` is warm. It is exempt from the equality
  check.
- `maRibbon` takes a `lengths` array: use the largest element when all are
  constants, otherwise the known lower bound with `complete: false`.
- `readZoneWarmup` in `extractMaxLookback.ts` is a private function that returns
  a number built from the inputs' **maxima** (`inputLoopBounds`). Export it and
  call it from the rule; do not write the formula twice. The zone rule is
  therefore a constant upper bound and does not follow input overrides. Say so
  in the comment.
- Running totals and session-anchored values (`obv`, `cum`, `adl`, `pvt`, `nvi`,
  `pvi`, `netVolume`, `vwap`) are bounded with offset 0: they emit at once.
  Document that their level depends on where history, or the session, starts.

A unit test compares the table's keys with the `ta.*` names in
`STATEFUL_PRIMITIVES` (101 of its 205 entries, `ta.nz` included), so a new
primitive without a rule fails CI. Add the step to the new-primitive
checklists: `.github/pull_request_template.md` ("For new `ta.*` primitives")
and `packages/runtime/src/ta/CLAUDE.md` ("Five-file test set").

**Fix the ambient shim first.** `packages/compiler/src/program.ts` declares
some option types differently from core, so scripts using the real option
names do not compile (`ta.adx(7, { smoothing: 5 })` fails with TS2353):

| Type | Missing in the shim | Only in the shim |
|------|---------------------|------------------|
| `AdxOpts` | `smoothing` | |
| `PmoOpts` | `firstSmoothing`, `secondSmoothing`, `lineStyle` | `length` |
| `SmiOpts` | `firstSmoothing`, `secondSmoothing`, `lineStyle` | `smoothLength` |
| `TsiOpts` | `firstSmoothing`, `secondSmoothing`, `lineStyle` | `shortLength`, `longLength` |
| `VortexOpts` | `outputs`, `lineStyle` | |

Bring these into line with `packages/core/src/ta/ta.ts` and add a compile test
per repaired option. Without this the audit cannot run a non-default length
for these primitives.

### 2. Analysis pass: `packages/compiler/src/analysis/extractWarmup.ts`

`extractMaxLookback` takes `(sourceFile, checker, sourcePath, scope,
inputLoopBounds, externalSeriesInputKeys)`. Give the new pass the first four
plus the export's input descriptors, and return `WarmupDeclaration`.

- The passes run on the original syntax tree, before slot ids are injected, so
  positional argument indexes are those the author wrote.
- Walk every `ta.*` call; the result is the `max` over all calls, including calls
  whose value is unused.
- **Indexed reads.** Also walk every element access on a series outside a source
  argument (`sma[5]`, `macd.hist[2]`, `ta.sma(close, 20)[5]`): it needs the
  traced warmup of its base **plus** `N`. Without this,
  `ta.sma(close, 20)[5]` would declare 19 with `complete: true`, while its first
  value is at bar 24. A non-constant index sets `complete: false`.
- **Source tracing:** resolve a source argument through `const` and destructured
  bindings, parentheses, `as` casts, result members (`macd.hist`, `bb.upper`),
  `.current`, `[N]` (adds `N`), and arithmetic (max of the operands). OHLCV fields
  and literals are 0.
- Match identifiers by symbol through the checker, not by text, so shadowed names
  cannot mislead. Guard against cycles.
- **Lengths:** numeric literal, `const` number, `inputs.<int|float key>`, and
  `+`, `*` by a non-negative constant, `Math.max`, `Math.round`, `Math.ceil`,
  `Math.floor`. Subtracting a constant is `add` with a negative constant. Other
  subtraction and division are allowed only when they fold to a constant.
- **Constant folding is new work.** `collectConstNumberEnv` resolves only
  `const x = <signed numeric literal>`; `const a = b * 2` is not folded. Fold
  in this pass and leave the existing helper's behaviour alone.
- **Constant scope.** `collectConstNumberEnv(useSite, scopeRoot)` stops at
  `scopeRoot`, and `buildDrawnManifest` passes the `define*` call. A top-level
  `const K = 7` is therefore invisible in a multi-export file (today
  `bar.close[K]` falls back to `dynamicFallback: 5000` there). For this pass
  use `sourceFile` as the constant scope root on both paths. Do not change what
  `extractMaxLookback` sees: `maxLookback` and `seriesCapacities` must stay
  byte-identical.
- **Whose input.** `inputs.<key>` counts only when the checker resolves
  `inputs` to the `compute` parameter of the export being compiled. A
  single-export file is walked whole, private dependencies included; a key that
  belongs to a dependency, or that `withInputs` overrides, must not be read as
  the consumer's input. Use the constant lower bound and `complete: false`.
- Numeric `input.enum` values are legal lengths but are not `int`/`float`
  descriptors: `complete: false`.
- `let` variables, function parameters and any other expression: set
  `complete: false` and keep the largest known lower bound.
- **`state.*`.** A script can build its own recursive indicator in a state
  slot (an EMA in `state.float`), which no rule can bound. Any use of a
  `state.*` slot other than `state.array` sets `complete: false`, whether or
  not it feeds a `ta.*` source. This is deliberately conservative; narrowing
  it (for example to slots written from bar data) is follow-up work.
- `state.array(K)`: contributes `K - 1`.
- `<dep>.output(...)`: `complete: false`. Resolving producer scripts is out of
  scope.
- `request.security` / `request.lowerTf`: main-timeframe calls over the returned
  bars count normally. A callback form runs on another clock, so skip its body
  and set `complete: false`.
- Keep expressions small: flatten nested `add`/`max`, drop duplicates, fold
  constants, order arguments deterministically. Above 64 nodes, emit the constant
  lower bound with `complete: false`.
- No new diagnostics. Incomplete warmup is normal, not an author error.

### 3. Manifest assembly

- `packages/compiler/src/manifest.ts::buildManifest`: accept and emit `warmup`
  as an optional argument. The function is an allow-list and freezes each field
  by hand, so add the field explicitly with a recursive freeze.
- `packages/compiler/src/api.ts`: call the pass on both real paths, the
  single-export one (near line 367) and `buildDrawnManifest` (near line 494),
  scoped per binding. The third `buildManifest` call (near line 253) is the
  error path and passes no `warmup`.
- On the two real paths emit the field always, including
  `{ offset: 0, complete: true }`. Absence is reserved for "unknown".
- **Committed example artifacts.** Seven examples have committed
  `.chart.js`, `.chart.d.ts` and `.chart.manifest.json` files under
  `examples/scripts/`. No root script writes them (`examples:generate` writes
  other files), and they are already stale: a fresh compile adds
  `compilerVersion` to all seven and `maxDrawings` to `fib-retracement`.
  Recompile the seven with the CLI's compile command (see
  `packages/cli/CLAUDE.md` and `examples/CLAUDE.md` for how they were made) and
  commit all three files each. Expected diff: `warmup`, `compilerVersion`,
  that one `maxDrawings`, and the refreshed bundle text. Explain it in the pull
  request.
- No other committed file holds a whole manifest (no `.snap` files; conformance
  hashes cover emissions). Confirm with the test run.
- Adding `warmup` changes the compiled module text, which embeds the manifest.
  Hosts that key on a hash of the module (the alert runner's snapshot key) see
  a new identity for every recompiled script. State this in the changeset; task
  6 covers the snapshot side.

### 4. Proof against the runtime

Create `packages/conformance/src/warmupAudit.test.ts` (that package already
depends on compiler and runtime). For every bounded primitive, with default and
with one non-default length:

1. compile a script that plots its outputs;
2. run it over deterministic bars with varying prices and volume;
3. assert the first finite output is at index `<= offset`;
4. for non-recursive primitives assert equality, so the table is not merely
   generous. List exceptions explicitly with a reason (recursive averages,
   early emitters, data-dependent outputs, booleans, `ta.nz`; see section 1).

Use `generateGoldenBars()` (10,000 deterministic daily bars with varying price
and volume) and put several primitives into one script, so the audit compiles
tens of scripts and not hundreds.

Add chained cases: `sma(rsi14, 9)` = 22, `rsi(sma5, 14)` = 18, `stochRsi`,
`ema(macd.hist)`, a sum of two averages, `ta.sma(close, 20)[5]` = 24, and an
input override passed to `resolveWarmup`, including one outside the
descriptor's `min`/`max`.

### 5. Other tests and docs

- **Unit:** every branch in section 2.
- **Property:** offsets grow monotonically with the length; adding an unrelated
  call never lowers the result.
- **Determinism:** compiling twice gives identical bytes.
- `docs/spec/manifest.md`, `packages/compiler/CLAUDE.md`, and in
  `skills/chartlang-setup` where history sizing is described.
- `skills/chartlang-coding/SKILL.md` (the `maxLookback` passage near line 115)
  and `docs/language/series-and-indexing.md` (near lines 68 and 157): say that
  no manual warmup line is needed.
- `docs/reference/glossary.md` says an EMA warms over `n − 1` bars while its
  `@warmup` is 0. Align the wording with the nominal-length rule.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `packages/compiler/src/analysis/{taWarmup,extractWarmup}.ts` + tests | Create | Rules and pass |
| `packages/compiler/src/analysis/index.ts`, `manifest.ts`, `api.ts` | Modify | Wiring |
| `packages/compiler/src/analysis/extractMaxLookback.ts` | Modify | Export `readZoneWarmup` only |
| `packages/compiler/src/program.ts` + tests | Modify | Shim option types |
| `packages/conformance/src/warmupAudit.test.ts` | Create | Runtime proof |
| `packages/runtime/src/ta/*.ts`, `packages/core/src/ta/ta.ts` | Modify | Wrong `@warmup` tags only |
| `docs/primitives/ta/*`, hover registry, `skills/chartlang-coding/references/primitives.md` | Regenerate | Tags |
| `examples/scripts/*.chart.{js,d.ts,manifest.json}` (7 examples) | Regenerate | Manifests |
| `.github/pull_request_template.md`, `packages/runtime/src/ta/CLAUDE.md` | Modify | Checklist |
| `packages/host-quickjs/src/dispatcherSource.generated.ts` | Regenerate | Runtime and core changed |
| Docs and skills above | Modify | Follow-through |

If the rule table pushes this over one session, land sections 1 and 4 with
literal lengths first, then section 2's tracing.

## Gates

`pnpm typecheck`, `pnpm lint`, `pnpm format:check`, compiler, runtime and
conformance tests at 100% coverage, `pnpm conformance`, `pnpm docs:check`,
`pnpm docs:gate`, `pnpm hover:check`, `pnpm skills:gate`, `pnpm bench:ci`.
`pnpm examples:gate` and `pnpm examples:sync` must stay green but do not look
at the example manifests; they prove nothing for this change.

## Changeset

`.changeset/compiler-warmup.md`: compiler minor; conformance patch; runtime and
core patch for the corrected `@warmup` tags; host-quickjs patch (rebuilt
dispatcher); examples patch if its published content changed.

## Acceptance Criteria

- [ ] Every primitive has a rule, and the audit confirms it.
- [ ] Every `@warmup` tag agrees with the audit.
- [ ] `ta.sma(close, 20)[5]` declares 24.
- [ ] A script using a `state.*` slot other than `state.array` is incomplete.
- [ ] Chained indicators add up; input lengths follow overrides.
- [ ] Unknown cases say `complete: false`, never a wrong exact number.
- [ ] `maxLookback` and `seriesCapacities` are unchanged for the whole corpus.

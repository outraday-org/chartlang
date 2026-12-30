# Warmup manifest contract

> **Status: TODO**

## Goal

Define how a manifest states the history a script needs, and one function that
turns the statement into a bar count for given inputs.

## Prerequisites

None. Independent of tasks 1-3.

## Current Behavior

`ScriptManifest.maxLookback` covers explicit history reads and sizes ring
buffers. Nothing states what `ta.*` calls need. Each consumer guesses:

| Consumer | Guess |
|----------|-------|
| `packages/alert-runner/src/runner.ts` | floor of 1,000 bars |
| invinite screener | 250 bars, refuses scripts that declare nothing |
| invinite list feeds | floor of 64 bars |
| invinite server backtest | 250 bars plus one |

## Desired Behavior

```ts
const { bars, complete } = resolveWarmup(manifest, { length: 252 });
```

## Requirements

### 1. Types in `packages/core/src/types.ts`

```ts
/** Bars BEFORE the current one, as an expression over the script's inputs. */
export type WarmupExpr =
    | number
    | Readonly<{ op: "input"; key: string }>
    | Readonly<{ op: "add" | "max"; args: ReadonlyArray<WarmupExpr> }>
    | Readonly<{ op: "mul"; by: number; arg: WarmupExpr }>;

export type WarmupDeclaration = Readonly<{
    /** Bars before the current one until every `ta.*` read is warm. */
    offset: WarmupExpr;
    /** `false`: the compiler met something it could not bound; treat `offset` as a lower bound. */
    complete: boolean;
}>;
```

Add `readonly warmup?: WarmupDeclaration` to `ScriptManifest`. **Absent means
unknown** (an older compiler or a runtime-built stub), never zero. Say so in the
JSDoc, like `compilerVersion` does.

The value is JSON-safe by construction, because manifests cross the worker and
QuickJS boundaries and are stored by consumers.

### 2. `packages/core/src/warmup.ts`

```ts
export const MAX_WARMUP_BARS = 5_000;

export type ResolvedWarmup = Readonly<{
    /** Total bars needed including the current one, in [1, MAX_WARMUP_BARS]. */
    bars: number;
    complete: boolean;
    /** The uncapped need exceeded MAX_WARMUP_BARS. */
    capped: boolean;
}>;

/** `null` when the manifest declares no warmup. */
export function resolveWarmup(
    manifest: Pick<ScriptManifest, "warmup" | "maxLookback" | "maxBarsBack" | "inputs">,
    inputs?: Readonly<Record<string, unknown>>,
): ResolvedWarmup | null;
```

Rules:

- `bars = max(max(offset, maxLookback) + 1, maxBarsBack ?? 0)`, rounded up.
  `maxBarsBack` is already a bar count: `requiredHistoryFor` in the alert
  runner takes it without `+ 1`, and `runner.test.ts` pins 300 for a manifest
  with `maxBarsBack: 300`.
- Input value: follow `packages/runtime/src/inputs/resolveInputs.ts` exactly,
  so the count describes what the script will run with. The runtime does
  **not** clamp. An override is used as given when it has the right type (`int`:
  `Number.isInteger`; `float`: finite number), even outside `min`/`max`.
  A wrong type, or a non-integer for an `int` input, falls back to
  `defaultValue`. No rounding. (Measured: `input.int(20, {min: 5, max: 50})`
  into `ta.sma` with override 100 gives the first value at bar 99; with 7.5 or
  `"9"` at bar 19.) The alert runner rejects out-of-range inputs before this
  point; that is its own rule and stays there.
- Unknown key, a non-numeric input kind, or no numeric default: contributes 0
  and forces `complete: false`.
- Negative constants are legal inside `add`: `ta.sma(close, inputs.len)` is
  `{ op: "add", args: [{ op: "input", key: "len" }, -1] }`, because the
  expression has no subtraction. Clamp only the **final** offset at 0. A
  non-finite intermediate result counts as 0.
- `mul.by` must be a finite number `>= 0`; otherwise the declaration is
  malformed. This keeps the result monotonic in every input.
- `max` or `add` with no arguments is 0.
- **Untrusted input:** consumers read manifests from storage. A malformed `warmup`
  (wrong shape, unknown `op`, nesting deeper than 64) returns `null` and never
  throws.
- Pure: no I/O, no `Date`.

Export from the root barrel. `seriesCapacities.dynamicFallback` is not included:
it is a buffer size, and consumers that care already read it.

### 3. Compiler shim

`packages/compiler/src/program.ts` carries an ambient copy of `ScriptManifest`
near line 1519. Add the field there in lockstep; `packages/compiler/CLAUDE.md`
explains the rule. The compiler does not emit the field until task 5.

### 4. Tests

- **Unit:** every operator; overrides inside and outside `min`/`max` (used as
  given), wrong-type and non-integer overrides (default); `add` with a negative
  constant; missing key; the cap; `maxLookback` or `maxBarsBack` winning, with
  `maxBarsBack: 300` giving 300 and not 301; an absent field; each malformed
  shape, a negative `mul.by` included.
- **Property:** monotonic in every input for expressions built from the
  operators; result always an integer in `[1, 5000]`; arbitrary JSON never
  throws; `JSON.parse(JSON.stringify(x))` does not change the result.
- **Type test:** `ScriptManifest` without `warmup` still type-checks.

### 5. Docs

- `docs/spec/manifest.md`: a table row and a "Warmup" section with one example,
  the meaning of `complete`, and the difference from `maxLookback`.
- `packages/core/CLAUDE.md`: `maxLookback` sizes buffers, `warmup` sizes history;
  never derive one from the other.

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `packages/core/src/warmup.ts` + unit and property tests | Create | Resolver |
| `packages/core/src/types.ts` | Modify | Types |
| `packages/core/src/index.ts` | Modify | Exports |
| `packages/compiler/src/program.ts` | Modify | Shim |
| `docs/spec/manifest.md`, `packages/core/CLAUDE.md` | Modify | Contract |

## Gates

`pnpm typecheck`, `pnpm lint`, `pnpm format:check`, core and compiler tests at
100% coverage, `pnpm docs:check`. (`pnpm docs:snippets` does not scan
`docs/spec/`.) Rebuild the QuickJS dispatcher.

## Changeset

`.changeset/manifest-warmup-contract.md`: core minor, compiler patch.

## Acceptance Criteria

- [ ] `resolveWarmup` answers for every valid expression and never throws.
- [ ] Input values resolve exactly as in the runtime's `resolveInputs`.
- [ ] Absent, incomplete and zero are three distinguishable results.
- [ ] No emitted manifest changes yet.

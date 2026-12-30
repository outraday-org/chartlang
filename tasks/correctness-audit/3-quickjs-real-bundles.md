# QuickJS loads real bundles

> **Status: TODO**

## Goal

The QuickJS host loads every module shape the compiler emits: single export,
several named exports, private dependencies in one file, cross-file
dependencies. A replay that runs out of step budget reports it instead of
ending early.

## Prerequisites

Task 2 (its compile helper and the list of composition examples).

## Current Behavior

- `packages/host-quickjs/src/moduleSourceToScript.ts` rewrites module text with
  regular expressions: `export default <expr>`, a lone
  `export { x as default }`, `export const __manifest`, `export const
  __dependencies`, and `export const <name> =`. esbuild emits one
  `export { a as default, b, c as d }` list for multi-export bundles; that form
  is not matched. (C-8)
- The passing multi-export test in `packages/host-quickjs/src/integration.test.ts`
  uses a hand-written `export const` module.
- alert-runner fixtures `dep-crossover-gate`, `dep-diamond`,
  `dep-error-halts-parent`, `dep-multi-export`, `dep-private-single-file` are
  pinned as QuickJS load failures. `dep-cross-file` is untested on QuickJS.
- The default step limit truncates a long replay; invinite works around it with
  2,000 ms and 250-bar chunks, the Data API with 250 ms per 25 bars, and both
  match the text `"step overshoot"`. (C-9, see also C-29 in task 13)

## Desired Behavior

- All six composition examples (`idiom-multi-export`, `idiom-dep-output`,
  `idiom-with-inputs`, `idiom-cross-file-import`, `trend-composition`,
  `trend-confirmation`) and all `dep-*` fixtures load and run on QuickJS and
  give the in-process result.
- A module shape the host cannot load fails with a typed error that names the
  export statement, never with a guest `SyntaxError`.
- A truncated replay is visible to the caller as data, not only as a message.

## Requirements

### 1. Reproduce

In `packages/host-quickjs/src/realBundles.test.ts`: compile each of the six
examples and each `dep-*` fixture with the real compiler (helper from task 2),
load on QuickJS, push 300 bars from `syntheticBars(300, 42)`, compare the
drained emissions with an in-process `createScriptRunner` run. Record which
fail and with what message in `FINDINGS.md` C-8 before fixing.

### 2. Export handling

Replace the pattern-per-form approach with one pass over the module's
top-level export statements. Two acceptable designs; choose by which is smaller
and keeps the sandbox rules in `packages/host-quickjs/CLAUDE.md`:

- **A. Tokenise exports.** Parse `export { … }` lists properly (several
  specifiers, `as`, trailing comma, multi-line), plus the existing declaration
  forms. Strings, template literals and comments must not match: scan with a
  small state machine or reuse the scanner the compiler already depends on, as
  long as it is not pulled into the guest.
- **B. Load as an ES module in QuickJS** and read the namespace object, if the
  QuickJS binding in use supports module evaluation with the current limits and
  interrupt handler. Then `moduleSourceToScript` shrinks to manifest
  extraction.

Either way:

- The mapping from export name to guest global stays internal; the dispatcher
  contract (`dispatcherCore.ts`) is unchanged unless a test shows it must
  change.
- Unknown top-level export syntax (`export * from`, `export function`,
  `export class`, `export let`) raises `QuickJsHostError` with code
  `module-shape-unsupported` and the offending statement's first 80 characters.
  Add the code to `errors.ts` with JSDoc (`@since`, stability, `@example`).

Unit tests in `moduleSourceToScript.test.ts`: each export form, each form
inside a string / template / comment (must not match), CRLF line endings, a
minified one-line module, a module with a `//# sourceMappingURL` trailer.
Property test `moduleSourceToScript.property.test.ts`: for generated lists of
identifiers and aliases, the rewritten script exposes exactly those names.

### 3. Un-pin the load failures

Flip the five pinned alert-runner fixtures to real runs and add
`dep-cross-file`. If a fixture still cannot run for a reason outside the export
rewrite (for example the producer registry inside the guest), fix that here
when it is under ~100 lines; otherwise record a `deferred` row with the exact
error and leave the pin with the finding's id in the test title.

### 4. Truncated replays (C-9)

Reproduce: load a script with a 5,000-bar history at the default limits and
show that fewer bars are computed than pushed, with no error.

Fix so that the caller can tell from data:

- the result of a history push carries the number of bars actually computed, or
- the host splits a history push into chunks itself so the per-call step budget
  applies per chunk.

Prefer the second if it removes the need for the consumers' chunking; keep the
option to set the chunk size. Whatever is chosen, an unfinished push must not
resolve as success. Document in `packages/host-quickjs/CLAUDE.md` and the
integrator skill (`skills/chartlang-setup/`).

### 5. Dispatcher bundle

After any change in `packages/runtime` or `packages/core`:
`pnpm --filter @invinite-org/chartlang-host-quickjs build:dispatcher`, and
commit `dist/dispatcher.js` + `src/dispatcherSource.generated.ts`
(`dispatcherFreshness.test.ts` guards it).

## Files to Create / Modify

| File | Action | Purpose |
|------|--------|---------|
| `packages/host-quickjs/src/moduleSourceToScript.ts` (+ tests) | Modify | All export forms |
| `packages/host-quickjs/src/moduleSourceToScript.property.test.ts` | Create | Property test |
| `packages/host-quickjs/src/realBundles.test.ts` | Create | Compiler output on QuickJS |
| `packages/host-quickjs/src/errors.ts` | Modify | `module-shape-unsupported` |
| `packages/host-quickjs/src/createQuickJsHost.ts`, `limits.ts` (+ tests) | Modify | Truncation visible |
| `packages/host-quickjs/src/sandbox.test.ts` | Modify | New surface stays sandboxed |
| `packages/alert-runner/src/*.test.ts`, `__fixtures__/` | Modify | Un-pin `dep-*` |
| `packages/host-quickjs/CLAUDE.md`, `packages/alert-runner/CLAUDE.md`, `skills/chartlang-setup/` | Modify | Contract text |

## Gates

`pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm docs:check`,
`pnpm skills:gate`, `pnpm bench:ci` (round-trip bench must not regress by more
than 10%).

## Changeset

`quickjs-real-bundles.md`: `minor` for `@invinite-org/chartlang-host-quickjs`
(new error code, loads more shapes; `minor` also if the push result gains a
field), `patch` for `@invinite-org/chartlang-alert-runner`.

## Acceptance Criteria

- Six composition examples and six `dep-*` fixtures run on QuickJS with
  in-process-identical output, compiled by the real compiler.
- No hand-written module remains as the only proof of a bundle shape.
- An unsupported export form fails with `module-shape-unsupported`.
- A history push that exceeds its budget cannot be mistaken for a complete one;
  a test shows it.
- Sandbox-escape suite green; coverage 100% in both packages.
- C-8 and C-9 are `fixed`, or `deferred` with the exact remaining error.

# packages/compiler/

`@invinite-org/chartlang-compiler` — TS-AST transformer + esbuild-driven bundler.

## Invariants

- **Literal `maxDrawings` budgets survive compiler manifest rebinding.** The
  structural extractor reads all five nonnegative integer bucket counts and
  `buildManifest` freezes/forwards them; otherwise an authored eight-box budget
  disappears before the runtime sees it.

- **Zone series sizing follows the actual Series type**, including direct
  nested fields, field aliases and static/nested/rest renamed destructuring.
  Nonexistent keys and dynamic string selection fail the embedded type check;
  genuine dynamic history indices use the existing fallback. Zone warmup is
  conservative `max(lookback, minSpan) + leftBars + rightBars + atrLength`,
  using input maxima (unknown option objects use contract maxima). Main-clock
  callsites are pinned as `seriesCapacities["sr:<callsiteId>"] = 1` so imports
  cannot silently omit required zone state. Secondary folds are deliberately
  excluded: their private state still requires bounded replay after restart.

- **`compile`/`bundleModule` resolve `@invinite-org/chartlang-core` from
  disk by default; `inMemoryModules` overrides that.** The esbuild
  `bundle: true` step pins `resolveDir` to the compiler package dir and
  walks `node_modules` to inline core — fine on a normal Node install,
  but it throws "Could not resolve @invinite-org/chartlang-core" when the
  compiler runs somewhere the workspace package is not installed as a
  resolvable module (e.g. a bundled serverless function). Passing
  `inMemoryModules` (`{ [specifier]: selfContainedEsmSource }`) installs an
  esbuild plugin whose resolve/load hooks serve those specifiers from
  memory before the filesystem walk. Values MUST be pre-bundled (no
  remaining bare imports). Default behavior (no map / empty map) is
  byte-identical — keep it that way so the determinism + golden tests hold.
- **`inMemoryChartSources` resolves sibling `./X.chart` imports from
  memory; it is a DIFFERENT seam from `inMemoryModules`.** A host that
  compiles a single source string (the demo's `/api/compile` route) cannot
  read sibling composition producers (`import x from "./base-trend.chart"`)
  from disk. `inMemoryChartSources` (`{ "./X.chart": producerSource }`,
  keyed by the specifier **as written**) feeds two paths: (1) the cross-file
  **producer resolver** (`createProducerResolver`'s `inMemorySources`) so
  dependency analysis + bundling inline the producer — this is what
  `inMemoryModules` (an esbuild bare-specifier seam) CANNOT do, because the
  `dep-dynamic` error is raised in analysis before esbuild runs; and (2) the
  **typecheck program** via `inMemoryChartImports` (the resolving specifiers),
  which `createProgramForSource` serves as per-specifier virtual
  `CompiledScriptObject` stub `.ts` files mapped through a host
  `resolveModuleNames` hook — the ambient `declare module "./X.chart"` shim
  does NOT satisfy a *relative* import, so the stub is required to avoid a
  spurious `TS2307`. Both are opt-in and lazy (only resolving specifiers are
  consulted), so absent/empty ⇒ byte-identical to the disk path. The
  language-service forwards its own `inMemoryChartSources` option to
  `compile` in lockstep.
- **Callsite-id format is load-bearing.** Slot ids follow
  `<sourcePath>:<line>:<col>#<callIndex>` (§5.5). Lines and columns are
  1-based, read from the **input** source file before any rewrite. The
  runtime keys per-script state on this exact string — change the format
  and every cached state goes stale. Hand-written code always uses
  `callIndex = 0`; non-zero is reserved for future macros. The minting is
  centralised in the exported `callsiteIdFor(sourceFile, call, sourcePath)`
  helper in `callsiteIdInjection.ts`; both the injector AND the
  `request.security` expression analyser (`extractRequestAnalysis`) call it so
  the injected leading-argument literal and the
  `manifest.securityExpressions[*].slotId` are byte-identical. Never re-derive
  the format inline.
- **`request.security` has two arities; the expression form is analysed, not
  rewritten.** `extractRequestAnalysis` (in `extractRequestedIntervals.ts`)
  detects a second arrow/function-expression argument and records one
  `SecurityExpressionDescriptor { slotId, symbol?, interval, paramName }` per
  callsite in `manifest.securityExpressions` (sorted by `slotId`, omitted when
  empty so data-only snapshots stay byte-identical). The compiled callback stays
  **inline** in the emitted module — the descriptor is only the registry the
  runtime uses to know which slot id runs on an HTF clock. A string-literal OR
  `input.interval`-default `interval` anchors an expression unit (Task 3); an
  `input.enum` interval (multi-valued) does not, and an empty (`""`,
  chart-timeframe) interval does not (the main clock, not an HTF clock). The
  descriptor's `symbol` is attached only
  for a string-literal or `input.symbol`-default symbol (a single concrete
  clock); an `input.enum`/dynamic/empty-literal/omitted symbol leaves it off
  (omitted ⇒ chart symbol), exactly as a multi-valued `input.enum` interval
  can't anchor a single clock.
- **`request.security` reads BOTH the `symbol` and `interval` opts the same
  four ways — string literal, `input.enum`, an `input.symbol` / `input.interval`
  **default**, or dynamic — and emits `manifest.requestedFeeds`.**
  `resolveOptString` (called for `{ symbol }`) reads a string literal, an
  `inputs.<enum>` access (all options), an `inputs.<name>` `input.symbol`
  **default** literal (via the shared `getInputDefault(expr, inputs, kind)`
  helper, `kind = "symbol"`), an absent property, or a genuinely-dynamic
  expression. `getInputDefault` / `getInputsEnumOptions` first `unwrapInputAccess`
  the expression — stripping enclosing parentheses + `as` casts — so the
  pine-converter's input-bound feed emit `inputs.<name> as string` (now a
  **redundant** cast — the `compute` `inputs` bag is typed per-descriptor via
  core's `ResolvedInputs`, so an `input.symbol` / `input.interval` read already
  resolves to `string`; the cast stays legal and still round-trips through
  `unwrapInputAccess`) still resolves to the descriptor default; a hand-written
  un-cast `inputs.<name>` is unchanged.
  The **interval branch** (`resolveIntervals`) now mirrors this:
  a string literal, an `input.enum` (cartesian), or an `input.interval`
  **default** (`getInputDefault(..., "interval")`) — **reversed from the
  previous "`interval` never uses the input default" rule (Task 3)**. An empty
  (`""`) interval is the **chart timeframe**: a fixed literal / enum blank on
  the chart symbol collapses onto the **primary stream** (no feed, no
  `requestedIntervals` entry — Pine's empty `request.security` tf), while a
  blank `input.interval` default retains `{ interval: "" }` in
  `requestedFeeds` so an input-aware host can resolve an override. Empty never
  enters `requestedIntervals` or an expression clock. A present-symbol +
  chart-tf pair stays a distinct feed keyed `feedKey(symbol, "")` (=
  `"<symbol>@"`). The retained declaration is compile-time discovery only: the
  raw runtime does not create an arbitrary override stream unless the host
  resolves and registers the active roster.
  `readLiteralInterval` accepts the same literal + `input.interval`-default
  anchor for the expression descriptor (empty → no expression unit, since the
  chart timeframe is the main clock, not an HTF clock). A dynamic symbol emits
  the append-only `request-security-symbol-not-literal` diagnostic and is
  excluded (mirrors `request-security-interval-not-literal`; both can fire on
  one callsite). **Deferred (out of scope, README → Deferred/Follow-Up):** the
  *runtime* resolution of a present-symbol + chart-tf `{ symbol, interval: "" }`
  feed against a real adapter (a "different instrument on the chart's clock")
  needs the host/adapter dynamic-feed API — the compiler emits the manifest
  entry (so input-bound scripts compile clean), runtime resolution is a future
  epic. The analyser builds `RequestAnalysis.feeds` as the cartesian
  product of resolved symbols × intervals, deduped into a
  `Map<string, RequestedFeed>` keyed by the shared core `feedKey(symbol,
  interval)` and emitted sorted by that key (byte-stable for the determinism
  gate). `requestedFeeds` is omitted when empty (no-`request.security` snapshots
  stay byte-identical) and — like `securityExpressions` — attaches to the
  **default manifest only**. A symbol-omitted (or empty-literal, per `feedKey`'s
  empty-collapse) feed keeps its interval in `requestedIntervals` (the
  unchanged main-symbol projection); a present-symbol feed does not.
  `request.lowerTf` has no symbol dimension — it never produces a feed and keeps
  its existing interval-only path. The capture check `validateSecurityExpr`
  runs **once at file scope** (the `validateExpressions: true` flag is passed
  only by `transformAndAnalyse`'s file-level call, never the per-drawn
  `buildDrawnManifest` call) so multi-export files don't double-report. Its
  subset: the `bar` param + body locals, ambient `ta` / `inputs` (resolved via
  the now-exported `resolveCoreSymbolName`), `Math.*` (individual hostile
  members like `Math.random` stay the hostile-global pass's job), the pure
  value globals `NaN` / `undefined` / `Infinity` (`SAFE_VALUE_GLOBALS`), and
  literals; anything else — a nested function/arrow, a `this` reference, or an
  outer binding reached via a shorthand opts property (`{ outerLen }`) or a
  parameter default (`(bar = outer) => …`) — is
  `request-security-expr-captures-local`. Parameter initialisers are walked
  alongside the body precisely to catch that last form. The
  `securityExpressions` list attaches to the **default manifest only** (mirrors
  `plots` scoping).
- **`declaredInputKinds` gates input kinds and MUST compare the WIRE kind.**
  The optional opt (`TransformAndAnalyseOptions` / `CompileOptions`, forwarded by
  `compile` and copied by `stripWriteFlag` — miss that copy and `compileFile` +
  `compileProject` are silently ungated) carries the host's
  `Capabilities.inputs`; `extractInputs` emits one error `unsupported-input-kind`
  per declaration outside it. **Absent ⇒ skipped entirely** — the option is the
  CALLER's assertion about the execution environment (the compiler cannot know
  which adapter runs the artifact; a host serving one artifact to several
  adapters must pass their INTERSECTION), so it can only ever be opt-in. The
  comparison runs against `KIND_TO_WIRE[kind]`, never the callsite builder name:
  `input.externalSeries` is `"external-series"` only *after* that map, and the
  exemption written against the camelCase spelling matches nothing and fails
  **open** with no test noticing. The roster is threaded to the file-level
  `extractInputs` call ONLY — `buildDrawnManifest`'s per-binding call discards
  its diagnostics, so passing it there adds nothing and risks double-reporting
  every input of a multi-export file. Distinct from `unknown-input-kind`, which
  means the callee is not an `input.*` builder at all.
- **Static-analysis runs on the original AST.** `structuralChecks`,
  `forbiddenConstructs`, and `statefulCallInLoop` operate on the source
  file as parsed; the transformer is a pure rewrite step that never
  mutates input nodes. Extractors (capabilities / max-lookback / inputs)
  also run on the original AST — the rewrite is only for the bundler in
  Task 3.
- **`manifest.warmup` is emitted on both analysed paths, always.**
  `extractWarmup` (`analysis/extractWarmup.ts`) runs once per manifest: scope =
  whole file for a single export, `defineCall` per export otherwise. The error-path
  manifest carries none, because absent means unknown, never zero.
  `buildManifest` freezes the expression node by node (it is an allow-list).
  - `TA_WARMUP` (`analysis/taWarmup.ts`) holds one rule per `ta.*` name in
    `STATEFUL_PRIMITIVES`; a unit test compares the keys, and
    `packages/conformance/src/warmupAudit.test.ts` proves the numbers against the
    runtime. Take formulas and defaults from the runtime file, never from the
    name. A rule counts until **every stage has a full window**, not to the first
    finite value; recursive averages count nominal length − 1 per stage.
  - **An exact number must be enough.** Whatever the pass cannot bound sets
    `complete: false` and keeps a lower bound; it never reports a diagnostic.
    Beyond the obvious cases (a `let`, a parameter, `.output(...)`, any `state.*`
    slot but `state.array`) that covers a `ta.*` call that does not run on every
    bar: behind a data-dependent `if` / `?:` / `&&`, after a conditional
    `return`, `throw` or labelled `break`, or in a helper. Its slot advances only when the call runs. Conditions over
    inputs, `syminfo`, `timeframe` and `barstate.isconfirmed` do not count.
  - **A binding is trusted only while nothing writes to it.** `collectWrites`
    (`analysis/scriptWrites.ts`) lists reassigned bindings (`let { len } = inputs;
    len = 100`) and mutated containers; file-level state that a script writes to
    makes it incomplete. `state.array` counts only as `const a = state.array(K)`
    used through `a.<member>`: `K - 1`, or `K` when read before the bar's own push.
    Options are traced too, because a multiplier can be a series.
  - Names resolve by checker symbol. `inputs.<key>` enters the expression only when
    it is the `compute` parameter of the export being compiled; a dependency's
    `inputs.len` is another input. The calls of a same-file producer are walked
    with its consumer, in multi-export files too: they raise the lower bound, and
    `.output(...)` keeps the declaration incomplete.
  - Constants fold in this pass, through names up to file level.
    `collectConstNumberEnv` stays literal-only, so `maxLookback` and
    `seriesCapacities` do not change. Never derive one field from the other.
  - Expressions are built with `analysis/warmupExpr.ts` only: it folds, merges and
    orders, which is what keeps the output byte-stable. Above 64 nodes the
    constant lower bound is emitted.
  - The zone rule calls `readZoneWarmup` and is a constant from the inputs'
    maxima; it does not follow overrides.
- **Stateful primitives may only be called directly, and `runStatefulAlias`
  enforces it** (`analysis/statefulAlias.ts`, `stateful-primitive-alias`).
  Everything that analyses a call (slot injection, lookback, warmup, loops)
  matches `resolveCalleeName`'s spelling, so any other route to a slot-backed
  entry has to be an error, never a silent miss. If you teach
  `resolveCalleeName` a new spelling, the pass follows by itself: it accepts a
  callee exactly when `resolveCalleeName` returns the same name. The namespaces
  come from the dotted prefixes of `slot: true` registry entries; `slot: false`
  entries may be aliased. Contexts are recognised by type
  (`isCoreRootSymbol`), which also lets `const { state } = ctx` resolve. `any`
  cannot be followed. A direct `ta["x"](...)` stays with the injector's
  `stateful-call-element-access`; the pass reports only the forms the injector
  misses (`state.tick["float"](0)`).
  Two forms that reach a stateful call stay legal: `{ ta }` handed to a
  parameter typed from core (`Pick<ComputeContext, "ta">`), and a `const`
  namespace alias that only reads stateless members.
- **A manifest's `maxLookback` / `dynamicFallback` cover what runs on its
  behalf.** `historyFor` in `api.ts` merges the export's own depth with every
  producer it consumes (`analysis/producerHistory.ts`; same-file ones measured
  with their own inputs, cross-file ones from the snapshot's `maxLookback` /
  `seriesCapacities`) and, in multi-export files, with the file-level helpers. A
  private producer has no manifest at run time, so nothing else can ask for its
  depth. `sr:` pins are never taken over from another script. The runtime then
  takes the largest manifest of the bundle. `maxBarsBack` is each export's own
  (`readMaxBarsBack`), because hosts size history from `manifest.siblings`; the
  other `define*` overrides in a named manifest are still the default export's.
- **`extractMaxLookback` ignores the universal `opts.offset`.** `offset`
  is a presentation-only display x-shift (Option A): it rides the plot
  emission as `PlotEmission.xShift` and the adapter renders it; the
  numeric series value is unshifted, so the runtime never reads a deeper
  buffer slot. `offset` (any sign, literal or not) contributes `0` to
  `maxLookback`. This is distinct from the `bar.point(-N, …)` rule below,
  which is a real historical buffer read.
- **`extractMaxLookback` sizes the buffer for the volume profiles.** They read
  their window straight from the ring, so without a request a script that never
  looks back would profile one bar. `ta.visibleRangeVolumeProfile` raises
  `maxLookback` to 99 (the runtime's 100-bar fallback viewport); the session,
  anchored and fixed-range ones start at a time, so they get a fixed 1,500 bars
  (`OPEN_ENDED_PROFILE_BARS`: a day of 1-minute bars, and shallow enough for the
  alert runner's step budget; measure in QuickJS before raising it). A new
  primitive that reads `ohlcv` beyond its own slot needs a line here too.
- **`extractMaxLookback` counts a negative-literal `bar.point(-N, …)` as
  lookback depth.** `bar.point(offset, price)` resolves an integer bar
  offset to a `WorldPoint` at runtime against the time ring buffer; a
  negative integer-literal offset reads `time.at(N)`, so the buffer must
  retain `N` slots — `isBarPointCall` + `readBarPointLookback` raise
  `maxLookback` by `abs(N)`, exactly like a `series[N]` lookback. The
  call is matched TEXTUALLY (`bar.point` property-access shape, mirroring
  the OHLCV `isSeriesShapedAccess` recognition) so it fires for both the
  destructured `compute({ bar })` binding and a `declare const bar: Bar`
  test fixture. `bar.point(0, …)` (current) and positive (future,
  extrapolated) offsets contribute `0`; const-resolvable negative expressions
  fold to their precise depth, while genuinely dynamic negative offsets request
  `seriesCapacities.dynamicFallback = 5000` and emit the shared
  `dynamic-series-index` warning. The ambient `program.ts` shim declares
  `Bar.point` in lockstep with core. Drawing anchors stay ONLY `WorldPoint {
  time, price }`.
- **`extractMaxLookback` counts a literal-length `ta.highestbars` /
  `ta.lowestbars` as `length − 1` lookback depth.** Both primitives return
  the bar OFFSET (≤ 0) to the trailing-window extreme, so the deepest offset
  they can return is `−(length − 1)`. A downstream `bar.point(<that offset>,
  …)` anchor reads `time.at(length − 1)`, so the time ring buffer must retain
  `length − 1` slots. `readHighestLowestBarsDepth` reads the LITERAL second
  positional `length` arg in the `ta.`-prefixed branch of `visit` and raises
  `maxLookback` to `length − 1` (it returns `0` for `length <= 1`). A
  non-literal length contributes `0` (cannot be sized at compile time). This
  is independent of the `opts.offset` and `bar.point(-N, …)` rules and stacks
  via the shared `maxLookback` max.
- **`extractMaxLookback` counts element reads of an `input.externalSeries`
  input as lookback.** A same-chart external-series input arrives in `compute`
  as a `Series<number>` view backed by a runtime ring, so `bound[N]`
  (via `const bound = inputs.<key>`, a destructured `const { bound } = inputs`,
  or a direct `inputs.<key>[N]` / `inputs["<key>"][N]`) is a real buffer
  read — literal → `maxLookback`,
  non-literal → `dynamicFallback = 5000`, exactly like `bar.close[N]`. The
  external keys come from the manifest inputs (`kind === "external-series"`)
  passed as `externalSeriesInputKeys`; the match is TEXTUAL on the `inputs`
  binding. Passing the input to a `ta.*` builtin (`ta.sma(bound, len)`)
  contributes `0` — the primitive reads only `source.current` and buffers its
  own window, so the source ring needs no extra depth (literal OR dynamic
  length). Without this sizing the runtime ring collapsed to the OHLCV capacity
  (often 1) and a deep external read returned `NaN`.
- **`extractMaxLookback` resolves bounded-loop & const series indices to a
  precise `maxLookback`.** Every series index runs through
  `resolveIndexUpperBound` (`analysis/resolveIndexBound.ts`): a numeric
  literal, a bare bounded-loop induction variable (`series[i]` inside
  `for (let i = 0; i < N; i++)` → `N − 1`; `<=` → `N`), an integer
  input-bound induction variable (`i <= (inputs.len as number)`) sized from
  the input descriptor's `max`, and a lexically visible `const`
  numeric-literal binding (`series[k]`) each size the ring
  buffer exactly, with **no** `dynamic-series-index` warning and **no**
  `dynamicFallback`. An integer input bound with no descriptor `max` is still
  accepted as a bounded loop but resolves to `null`, so the existing
  `dynamic-series-index` + `dynamicFallback = 5000` path sizes the buffer. The
  resolver **over-approximates and never under-sizes**:
  it returns `null` (keeping today's warn + `dynamicFallback = 5000`) for a
  non-terminating `>`/`>=` loop, a loop variable reassigned in the body
  beyond its `++`, a shadowed loop name that does not resolve to the loop's
  own declaration (checker symbol-identity guarded), a `let`/mutable
  binding, a `const` not initialised from a numeric literal, an unknown
  identifier, or any non-affine expression (see below). A resolved
  negative bound contributes `0`. **Affine combinations** (`+`, `−`, `*`,
  unary `±`, and parentheses) of literals / `const` numbers /
  bounded-loop ranges are sized via integer interval arithmetic on the
  interval's **upper endpoint**: `resolveIndexUpperBound` is
  `evalInterval(argument, …).hi`, where `evalInterval` represents each
  loop variable as its full `[start, max]` range (so `K − i` is largest
  when `i` is smallest) and multiplication is sign-correct (min/max of the
  four endpoint products). Division, modulo, exponent, bitwise operators,
  other prefix unaries (`~`, `!`), calls, property accesses, and unknown
  identifiers — or any sub-term the evaluator cannot bound — collapse the
  whole interval to `null` and fall back to the `dynamic-series-index` +
  `dynamicFallback = 5000` path; a non-finite endpoint (overflow /
  pathological literal) is rejected the same way. The numeric `const`
  environment is rebuilt at **each index use site** (`collectConstNumberEnv`)
  so it obeys declaration order, sibling-block isolation, and shadowing;
  a single scope-wide map would be unsound. `parseBoundedForLoop`
  (`analysis/loopBounds.ts`) is the **single source of truth** for "what is
  a bounded loop" — both `forbiddenConstructs` (reject every other shape)
  and `resolveIndexUpperBound` (size the index range) call it so the two
  passes can never disagree. `unwrapParens` also lives in `loopBounds.ts`
  (a leaf module) so `extractMaxLookback` and `resolveIndexBound` share it
  without a circular import.
- **`extractMaxLookback` recognises all state-series-bound variables as
  series-shaped.** `collectSeriesVarNames` adds a variable's name to
  `seriesVarNames` when its initializer is a `ta.*` call **or** a
  `state.series(...)`, `state.boolSeries(...)`, or `state.stringSeries(...)`
  call (matched on `resolveCalleeName(...)`, the same resolution the
  slot-injection pass uses — so an
  element-access form like `state["series"](...)` is not recognised; that
  form is rejected upstream as `stateful-call-element-access`). Once the name
  is collected, `isSeriesShapedAccess`'s identifier branch and the shared
  `resolveIndexUpperBound` path size an `s[N]` index **identically** to a
  `ta.*`-bound variable: a resolvable index (literal / bounded-loop
  induction var / `const` numeric binding) folds into `maxLookback` with no
  diagnostic; a genuinely-dynamic index trips `dynamic-series-index` +
  `dynamicFallback = 5000`. This is analysis-only — no index-resolution logic
  is re-implemented. Typed aliases (`const t = s; t[2]`) are also recognised
  by the Series-type branch shared with structured zone channels. The slot-id injection for `state.series`
  needs no change (Task 1 registered it `{ slot: true }`).
- **`state.array` / `state.map` capacity must resolve to a bounded
  positive-integer literal.** `runStateArrayCapacity`
  (`analysis/stateArrayCapacity.ts`) walks the **original** AST and, for each
  bounded-collection callsite whose `resolveCalleeName(...)` is in
  `CAPACITY_GUARDED_NAMES` (`state.array`, `state.map` — append future bounded
  collections here rather than forking a parallel pass; the element-access form
  is not double-reported, it is already `stateful-call-element-access`), reads
  the capacity as `node.arguments[0]`. Both primitives share the
  `state-array-capacity-not-literal` / `state-array-capacity-exceeds-max` codes
  and `MAX_STATE_ARRAY_CAPACITY` ceiling; the message interpolates the matched
  primitive name (byte-identical to the old text for `state.array`). This is the pre-injection position: the pass
  runs before `callsiteIdInjection` prepends the slot-id literal, so the
  capacity is `arguments[0]` here even though it becomes `arguments[1]` in the
  emitted module — never read `arguments[1]` in this pass. Capacity resolution
  **reuses** `resolveIndexUpperBound` + `collectConstNumberEnv` (the same
  machinery that sizes a series index), so a numeric literal, a
  parenthesised/unary-`±` literal, an affine combination, and a `const`
  numeric binding (`const K = 20; state.array(K)`) all resolve; a `let`, an
  input, or any runtime value resolves to `null`. A `null` capacity (or a
  missing argument) errors `state-array-capacity-not-literal`; a resolved
  capacity that is `<= 0`, non-integer, or `> MAX_STATE_ARRAY_CAPACITY`
  (100_000) errors `state-array-capacity-exceeds-max`. Both are **errors** — a
  non-literal capacity breaks the bounded-snapshot guarantee. The pass is
  independent of `statefulCallInLoop`: a `state.array(...)` inside a loop
  collects both codes (acceptable, mirrors element-access multi-reporting).
- **No DOM lib.** `program.ts` pins `lib: ["lib.es2022.d.ts"]` on the
  in-memory program so scripts cannot rely on browser globals. Hostile
  globals (`Math.random`, `Date`, `fetch`, `setTimeout`, …) are
  separately rejected by `forbiddenConstructs`.
- **Core resolves through an ambient shim.** `program.ts` ships a
  hand-rolled `.d.ts` for `@invinite-org/chartlang-core` so the compiler
  is host-machine independent and deterministic. The shim must stay in
  lockstep with `packages/core/src/` — every new core export needs a
  matching declaration here, and so does every new FIELD on a mirrored type
  (`Bar.closeTime` is the current example: it is optional and typed
  `Time | undefined` exactly as core spells it; `ScriptManifest.warmup` with
  `WarmupExpr` / `WarmupDeclaration` is another).
  In particular the shim
  declares scalar `Bar`,
  the indexable `BarSeries` (OHLCV + derived fields as
  `PriceSeries`/`VolumeSeries` = `number & Series<number>`), and
  `ComputeContext.bar: BarSeries` — this is what makes a compiled script's
  `bar.close[1]` type-check while `bar.close * 2` / `plot(bar.close)` /
  `ta.ema(bar.close, …)` keep working. `extractMaxLookback` already
  recognises `bar.<ohlcv>[N]` textually (via `OHLCV_FIELDS`), so a direct
  `bar.close[N]` sizes the ring buffer with no analyser change.
  - **The shim's `CapabilityId` union is the ONLY hand-maintained mirror of
    core's.** `extractCapabilities.ts` imports the real union from core, so a
    new capability id is one shim edit, not two. The four-arm literals in
    `manifest.ts`, `api.ts`, the shim's own `ScriptManifest` and
    `analysis/structuralChecks.ts` are the script **kind** union
    (`"indicator" | "drawing" | "alert" | "alertCondition"`) — a different set,
    and unaffected by a capability addition.
  - **`order` is a shim-lockstep surface like `draw`.** The shim declares
    `OrderAction` / `OrderOpts` / `OrderPosition` / `OrderNamespace` +
    `const order` + `ComputeContext.order`; core DERIVES its `OrderNamespace`
    from the frozen object (for the hover generator) while the shim declares
    the shape, so the two are structurally equal rather than textually
    identical. `order` has no overloaded member, so the `Readonly<{ … }>` form
    is safe here — see the `RequestNamespace` interface rule above before
    adding one that does. Only a `compile()`-based test typechecks the shim;
    `transformAndAnalyse` does not.
  - **The render-order `z` option lives on a shim `ZOrdered` mixin.** Core's
    `z?: number` (the `plot-draw-z-order` feature) reaches the shim two ways:
    `PlotOpts` carries `z?` directly, and `ZOrdered = Readonly<{ z?: number }>`
    is intersected into **every** world-space `draw.*` opts type
    (`LineDrawStyle`, `ShapeStyle`, `HighlighterStyle`, `BrushStyle`,
    `TextOpts`, `ArrowMarkerOpts`, `FillBetweenStyle`, `FibOpts`,
    `RegressionTrendOpts`, `FrameOpts`; `ArrowOpts`/`PathOpts` inherit it via
    `LineDrawStyle`) — mirroring core's `drawingStyle.ts`. `TableOpts` is
    **excluded** (a viewport-HUD overlay, not part of the render sort — see
    core's `CLAUDE.md`). Without the mixin a
    `draw.*(…, { z })` callsite fails the semantic-typecheck gate with TS2353
    even though core accepts it. `z` is a type/contract addition only in the
    shim (no analyser change — it is not a series read); the omit-when-`0`
    emission + global render sort live in runtime / adapter-kit / the adapter.
  - **Overloaded shim namespaces are `interface`s, never `Readonly<{ … }>`
    object types.** `RequestNamespace` carries the two `security` overloads
    (data + expression form). `Readonly<T>` is a homomorphic mapped type, and
    mapping over a member with multiple call signatures **collapses the
    overloads to one** — so a `Readonly<{ security(opts): SecurityBar;
    security(opts, expr): Series<number> }>` shim makes the full `compile()`
    type-check reject `request.security({ interval }, (bar) => …)` with TS2554
    ("Expected 1 arguments, but got 2"). Declaring `RequestNamespace` as an
    `interface` preserves both arities. `transformAndAnalyse` (analysis-only)
    does NOT type-check, so the only guard against this is a `compile()`-based
    test (`compile.test.ts` → "type-checks the request.security expression
    overload through the ambient shim"). Any future overloaded namespace
    member must follow the interface pattern.
  - **Input presentation metadata is a shim + extractor lockstep surface.**
    Core's `CommonInputOpts` (`group?`, `inline?`, `tooltip?`, `display?`,
    `confirm?`) is declared in the shim, intersected into the common input
    descriptor base and `ExternalSeriesDescriptor<T>`, and applied to every
    builder opts type. Normal builders serialize through
    `copyObjectLiteralFields`, which intentionally copies any literal-valued
    opts property. `input.externalSeries(...)` does NOT use that generic path:
    `serialiseExternalSeries` must explicitly copy those five metadata keys
    alongside `title`, with literal-only diagnostics, or adapter panel metadata
    silently drops for that one kind.
  - **The `compute` `inputs` bag is typed per-descriptor — a shim lockstep
    surface, and the shim is what actually types a script's `inputs`.** The
    shim mirrors core's `ResolveInputValue` / `ResolvedInputs` /
    `ResolveComputeInputs` map, the generic `ComputeContext<TInputs>` /
    `ComputeFn<TInputs>`, and all four `Define*Opts<I>` + `define*<I extends
    InputSchema = InputSchema>` decls, so `inputs.<key>` resolves to its runtime
    value (`external-series` → `Series<number>`, `int` → `number`, …) with no
    cast. Value types MUST equal `runtime/resolveInputs` output. The back-compat
    default (`string extends keyof I ? Record<string,unknown> : …`) keeps a
    no-inputs script's bag `Readonly<Record<string, unknown>>` — never widen it
    to a distributed descriptor union. Editing core's map without the shim (or
    vice-versa) breaks the observable typing.
- **Callee resolution handles nested core namespaces.** `resolveCalleeName`
  must preserve full names such as `state.tick.float` in addition to
  one-hop names like `ta.ema`; callsite-id injection and loop diagnostics
  key directly on those registry names.
- **The ambient `state` shim mirrors the non-numeric slots in lockstep.** The
  `StateNamespace` shim carries `color(init: Color): MutableSlot<Color>`,
  `boolSeries(init): BoolSeriesSlot`, and `stringSeries(init): StringSeriesSlot`
  alongside the numeric `series`, plus the two new slot view types
  (`BoolSeriesSlot = MutableSlot<boolean> & Series<boolean>`,
  `StringSeriesSlot = MutableSlot<string> & Series<string>`) declared next to
  `NumberSeriesSlot`. `Color` is already declared in the shim (`type Color =
  string`). These are type/contract additions only — the `STATEFUL_PRIMITIVES`
  registry entries + slot-id injection for the new factories land with the T12
  runtime task, not here.
- **Determinism is testable.** `transformAndAnalyse(src, opts)` printed
  twice must yield byte-identical strings via `ts.createPrinter`. Slot
  ids are pure string literals, never template strings or symbol
  references. The same goes for `compile`'s `moduleSource` — esbuild's
  `transform` output is deterministic with fixed flags and the
  `__manifest` JSON keys land in `buildManifest` insertion order.
- **`manifest.compilerVersion` is stamped unconditionally and must never
  become a `buildManifest` argument.** `manifest.ts` reads
  `COMPILER_VERSION` from the generated `src/version.generated.ts`, so the
  compiler build is the only thing that can answer it and a caller cannot
  forge it — which is what makes an ABSENT value on a manifest mean "not
  built by a compiler" (see `packages/core/CLAUDE.md`). Determinism holds
  because the constant is fixed per build; determinism *across* compiler
  versions was never a property. **Three files move in lockstep:**
  `packages/core/src/types.ts` (`ScriptManifest`), the `program.ts` ambient
  shim's `ScriptManifest` mirror, and this stamp.
  `src/version.generated.ts` is emitted from `packages/compiler/package.json`
  by `pnpm compiler:version:generate` — never hand-edit it. That generator is
  chained into the root `changeset:version` script **between**
  `changeset version` and `biome format --write .`; drop it from there and
  every release ships a constant one version behind and red-lights the
  `compiler:version:gate` on the release PR.
- **A sourcemap never changes the module.** Hosts key caches and snapshots on
  `moduleSource`, so the text handed to esbuild is the same with and without a
  map. esbuild's map therefore leads to the PRINTED text; `scriptMap.ts` composes
  it with the places `sourceOrigins.ts` finds by walking the printed text and
  the transformed tree side by side. Keep three things: where the two trees
  part there is no origin (never a neighbour's, that is a wrong line); code that
  is not the author's stays as a segment without a source; and
  `x_chartlang_bundleLength` (the offset of the `__manifest` tail) and
  `x_chartlang_bundleHash` are how host-worker refuses a map of another module. A transformer that makes up a node
  in an author's place calls `ts.setOriginalNode`. A new text rewrite
  after the print needs its origins too (`rewriteProducer` keeps
  `bodyOrigins`).
- **`__manifest` shape is `export const`.** `bundle.ts`'s
  `formatManifestAssignment` emits `export const __manifest = …;` so the
  runtime can recover the manifest via dynamic `import(...)`. The `.d.ts`
  sibling (`typesEmit.ts`) declares the symbol in lockstep — both halves
  must stay aligned.
- **The emitted `default` carries the REAL (primary) manifest, not the
  author stub.** After the `__manifest` line, `api.ts` appends
  `bundle.ts:formatCompiledDefaultRebind(bundle.moduleSource, result.manifest)`
  — a single line that reassigns the esbuild default `var` binding to
  `Object.freeze({ ...<binding>, manifest: <inline primary JSON> })`. ESM
  live-binding makes `mod.default.manifest` the real manifest, so feeding
  `mod.default` straight into `createScriptRunner` (bypassing the shared
  `buildBundleFromModule` loader) no longer collapses series capacity to 1.
  The binding NAME is captured from the emitted source (the `<ident> as
  default` shape inside a statement-boundary-anchored `export {` clause,
  taking the LAST match — esbuild hoists the export clause to the end of
  the module, so a string literal containing `… as default` mid-file is
  never captured; works for both pretty and minified output; never
  hardcoded); the manifest JSON is INLINED (not a
  reference to the `__manifest` const) so host-quickjs's `moduleSourceToScript`
  — which rewrites `export const __manifest` into a global, erasing the binding
  — never sees a dangling reference. Exactly one `export … as default` remains
  (the reassign is not a second default export), so the guest single-default
  guard holds. For the multi-export (siblings) case the default still carries
  the PRIMARY `result.manifest` (never the array). The primary manifest JSON
  therefore appears twice in the tail (once in `__manifest`, once inline) — a
  deliberate decoupling, not drift; `__manifest`'s JSON stays byte-identical.
- **`__dependencies` lists everything the module mounts, in run order**
  (`listProducerMounts`): what any export reads, plus what those producers read,
  each after its own producers. `manifest.dependencies` stays the list of direct
  reads of one export; never build the mounts from it. An imported producer's
  own producers are NOT mounted: their local ids would need a namespace per
  producer file.
- **`__dependencies` is prepended PRE-bundle, not appended.** The
  `export const __dependencies = [...]` line synthesised by
  `formatDependenciesAssignment` lands inside the source `compile()`
  hands to `bundleModule`. Cross-file `withInputs`-aliased bindings
  (`const trend = baseTrend;` after the chain rewrite) are bare
  references that esbuild's tree-shaker drops if nothing else
  references them — the export keeps each alias alive in the
  tree-shake. The dep-cross-file conformance scenario fails at load
  time if this contract regresses.
- **`compileFile` writes are atomic.** `writeAtomic` renders to a
  `<target>.tmp.<rand>` sibling and `rename`s into place; on failure the
  temp file is unlinked. Anyone touching `compileFile` must preserve this
  contract — half-written triples are worse than no triple.
- **`compileProject` does not write.** It walks the directory in
  parallel + collects results in memory. The CLI loops `compileFile`
  itself when sibling files are needed (Phase-1 Task 11).
- **`STATEFUL_PRIMITIVES` is a `ReadonlySet<{ name, slot }>` as of
  Phase-2 Task 5.** The shape widened from `ReadonlySet<string>` so
  `ta.nz` (the only stateless cross-functional primitive) can opt
  out of slot-id injection. `callsiteIdInjection` resolves the
  entry by name and skips the slot-id literal when `slot === false`;
  `statefulCallInLoop` flags every entry regardless of `slot`
  (Pine-parity — stateless primitives are still forbidden in loop
  bodies). Future per-port batches (Tasks 6–28) append `slot: true`
  entries; only `ta.nz` carries `slot: false`. The `program.ts`
  ambient shim mirrors the shape — keep the two in lockstep.
- **`manifest.plots[*].slotId` must equal the injected callsite
  literal.** `injectCallsiteIds` accumulates one `PlotSlotDescriptor`
  per `plot()` / `hline()` callsite using the *same* minted `slotId` it
  injects as the leading argument (never a second derivation) — the
  runtime echoes that literal as `PlotEmission.slotId`, so any drift
  silently breaks host-side override keying. The plot **kind** is NOT a
  callee member (chartlang has no `plot.*` member API); it is derived
  from the opts object literal's `style.kind` string literal
  (`plotKindFromCallsite`), mirroring the runtime's `buildStyle`. Bare
  `plot` (no `style`) ⇒ `line`; `hline` ⇒ `horizontal-line`; a dynamic
  / non-literal `style` ⇒ best-effort `line` (slot still listed). For
  multi-export files the flat plot-slot list attaches to the **default
  manifest only** (mirrors how `outputs?` scopes; per-export plot
  partitioning is deferred). `columns` is a first-class literal kind in this
  inventory (never rewritten to histogram), and the ambient `PlotKind` /
  `PlotOptsStyle` mirrors carry the matching union arms.
- **`manifest.plots[*].defaultVisible` is a boolean-literal-only static
  visibility hint for `plot` and `hline`.** `injectCallsiteIds` reads a `visible`
  opt via `readLiteralVisible` (sibling of `readLiteralTitle`) and records
  `defaultVisible: true|false` ONLY for a **direct boolean-literal**
  `plot(x, { visible: false })` or `hline(x, { visible: false })` — a compile-time hint a host can use to
  pre-toggle a legend entry before the first emission. A dynamic / input-driven
  `{ visible: showRsi }`, a ternary, or any non-literal records **nothing**
  (resolved per run at runtime — Task 3's `PlotEmission.visible`), keeping the
  conservative computed-title posture (no constant-folding). The read is gated
  to `calleeName === "plot" || calleeName === "hline"`; bgcolor/barcolor
  descriptors never carry `defaultVisible`.
  Omitted ⇒ "no static hint, defaults to visible"; the field is dropped from
  the descriptor when unset so apiVersion:1 manifests stay byte-identical when
  visibility is unused. `PlotSlotDescriptor` is a **core** type
  (`packages/core/src/types.ts`); the append-only `defaultVisible?` lives there
  and is mirrored in the `program.ts` shim `PlotSlotDescriptor` in lockstep.
- **Glyph plot titles are display identity, not dependency-output identity.**
  `extractBindingOutputs` excludes literal `shape` / `character` / `arrow`
  styles from the `.output(title)` namespace (like bgcolor/barcolor), so Pine's
  legal duplicate plotshape titles do not trip `duplicate-output-title`.
  Numeric line/columns/histogram titles remain unique and referenceable; do not
  weaken the duplicate guard for those producer outputs.

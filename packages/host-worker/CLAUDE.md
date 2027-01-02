# packages/host-worker/

`@invinite-org/chartlang-host-worker` — browser-default `ScriptHost`.
Phase-1 walking-skeleton ships the postMessage wire protocol +
measurement-only CPU watchdog. Phase-5's QuickJS host re-uses the
same `ScriptHost` shape with real preemption + hard heap caps.

## Invariants

- **New zone primitives require a rebuilt boot artifact**, not merely a green
  `createWorkerBoot` source integration cell. A missing `dist/worker-boot.js`
  FAILS the artifact suite by name; only `CHARTLANG_ALLOW_MISSING_HOST_ARTIFACTS=1`
  skips it. Zone restore validation is the
  runtime's pre-mutation staging seam; a snapshotError keeps the host replayable.
  Secondary expression folds remain bounded-replay/lossy after reconnect.

- **Module load uses `data:` URLs, not `Blob` + `createObjectURL`.**
  A single code path runs in both browsers and Node (vitest tests).
  Production browsers, Node 18+, and the Worker spec all accept
  `import("data:text/javascript;base64,...")`. Do not "fix" this
  back to a `Blob`-based scheme — it would split the production
  and test paths and bring back a coverage exemption.
- **The `@invinite-org` dependencies are `workspace:*`, never a range.**
  `dist/worker-boot.js` contains their code, and with a range Changesets leaves
  host-worker out of a release that raises the runtime, so the published worker
  keeps the old one (1.8.2 did). The first line of the built file names the
  versions inside; `pnpm worker-boot:gate` checks both.
- **`workerBoot.ts` is the thin `self` adapter; the testable factory
  is `createWorkerBoot.ts`.** Production browsers load
  `dist/worker-boot.js` (bundled via `scripts/buildWorkerBoot.ts`);
  tests drive `createWorkerBoot(scope)` directly against a
  `MessageChannel`-backed `WorkerBootScope`. `workerBoot.ts` and
  `defaultWorkerFactory.ts` are the only files excluded from
  `vitest.config.ts` coverage besides `dist/worker-boot.js`.
- **Validation runs on `drain()`, not on every emit.** The worker's
  `filterEmissions` is the trust boundary into postMessage — it
  walks every plot / alert / alert-condition / log / order through
  adapter-kit's `validateEmission`
  and sinks failures into the diagnostics array. The runtime
  already validates on push (`pushPlot` / `pushAlert` in
  `runtime/src/emit/emissionsQueue.ts`), so `filterEmissions` is a
  defence-in-depth pass against a host-side compromise. Drawings
  pass through unchanged (no `draw.*` in Phase 1). A dropped
  emission's diagnostic carries a `slotId` only where the channel has
  one: plots, alerts and **orders** are attributable, alert-conditions
  and logs pass `null`. The filter must never dedupe: `orders` is an
  append-only channel (RFC 0002 §6), so two same-slot same-bar orders
  both survive — collapsing one would diverge the emitted stream from
  the runtime's own position fold.
- **`step-overshoot` is fire-and-forget — no nonce.** Only `drain`
  round-trips carry a nonce. Overshoots happen inside `candleEvent`
  dispatch which is fire-and-forget by design. Adding a nonce
  to overshoot would require a synchronous reply contract per
  push, which Phase 1 explicitly avoids. Every overshoot carries
  `eventKind`; a bulk `history` replay additionally carries `barCount`, while
  `close` / `tick` carry no invented count. `createWorkerHost` forwards the
  frame unchanged through `onStepOvershoot`; it must never collapse back into
  the fatal `onWorkerError` string channel.
- **Module load delegates to the shared runtime loader
  `buildBundleFromModule`.** `createWorkerBoot` imports
  `buildBundleFromModule` (+ `CompiledModuleExport`) from
  `@invinite-org/chartlang-runtime` and calls it on the dynamically-imported
  module namespace — the boot owns NO merge logic (the local copy +
  `isSingleManifest`/`isCompiledScriptObject` were deleted; see
  `packages/runtime/CLAUDE.md` for the loader contract). The loader merges the
  authoritative `__manifest` sidecar over `mod.default` (it carries fields the
  runtime `defineIndicator` stub zeroes — `requestedIntervals`, `outputs`,
  `plots`, `maxLookback`, `requestedFeeds`), so an MTF (`request.security`)
  script registers its secondary streams instead of dropping every secondary
  candle with `unknown-secondary-stream`. It also throws on a stub-shaped
  default with no `__manifest` sidecar (a raw `defineIndicator(...)` object) —
  so the host fails loud instead of running all-NaN. host-quickjs's
  `dispatcherCore` calls the SAME loader for cross-host parity. The whole
  `__manifest` is spread through, so the HTF-expression
  `request.security(opts, expr)` form needs no host change — its
  `manifest.securityExpressions` rides the same sidecar (covered by
  `integration.test.ts`'s expression-form boot test). The multi-symbol feature
  (`manifest.requestedFeeds` + the composite `CandleEvent.streamKey`
  `feedKey(symbol, interval)`) rides the SAME spread with NO dispatcher/boot
  change: `requestedFeeds` is an unknown-to-the-stub field the full spread
  carries through, and `streamKey` passes untouched, so a two-symbol script
  routes each composite stream (covered by `integration.test.ts`'s
  two-symbol data-form test).
- **A script error's line is found in two halves, and a doubt is no line.**
  The worker reads places in the MODULE from the stack
  (`readScriptErrorPositions`, one pattern for V8, WebKit and Firefox: the
  percent-encoded `data:` address holds no blank and no second colon); the page
  maps them (`createScriptPositionMapper`), because the map is large and holds
  the author's text. `createWorkerHost` strips it from the `load` frame.
  `positions` on `fatal` also MARKS a script error: it is there, maybe empty,
  only when `runner.push` threw, and decides between `onScriptError` and
  `onWorkerError`. It is a list because core's stubs throw inside the bundle;
  the first place that maps is the author's. A throwing dependency or second
  export never gets here: the runner catches it and puts `positions` on its
  `dep-error` diagnostic through `locateScriptError`, and `createWorkerHost` adds
  `sourcePosition` on `emissions`. Stack forms cannot be proven in
  Node: `apps/site/tests/e2e/script-error-line.spec.ts` runs them in Chromium
  and WebKit. invinite's chart has its own worker and uses both exports.
- **Frames are processed one at a time through a single promise
  chain.** The `message` listener is `async`, so without the chain a
  second frame's body would begin while the first was still awaiting.
  The ordering-sensitive verbs depend on it: the deferred warm start
  must run before the first push lands, and "import before the first
  push" must observe pushes in wire order.
- **Snapshot verbs are `exportSnapshot` / `importSnapshot` and their
  refusals are `snapshotError`, never `fatal`.** Import is legal only
  AFTER `load` and BEFORE the first push, and only when the envelope's
  `StateStoreKey` matches the one the `load` frame carried (absent on
  both sides also matches). The ack returns the LAST bar folded in, so
  the caller resumes at `barIndex + 1` — the host never skips bars for
  it. `fatal` stays reserved for a dead runner: a `snapshotError` means
  the runner is alive and the caller can fall back to full replay.
  The key is **caller-supplied** (`CreateWorkerHostOpts.stateStoreKey`)
  because the host cannot derive `scriptHash` / `symbol` /
  `mainInterval`. host-quickjs mirrors all of this verbatim — see its
  CLAUDE.md before changing either side.
- **The boot store is shape (b): a JSON `persistence` descriptor on the
  `load` frame, NOT a second `createWorkerBoot` parameter.**
  `createWorkerBoot(scope)` must stay callable with one argument —
  `workerBoot.ts` bundles into the shipped `dist/worker-boot.js` and a
  required second parameter would break every consumer loading it by
  URL. `idbStateStore` also needs a `StateStoreKey` at construction,
  which the boot only learns at `load`. So the descriptor rides the
  frame and the boot builds the store itself; nothing but JSON crosses
  the boundary. Restore is one deferred `warmStart`, fired on the first
  candle event carrying a bar time. Trap: a consumer that pushes FULL
  history after a warm start re-seeds the runner and discards the
  restore (harmlessly — same outputs, no speed-up); the store only pays
  off for a host that pushes the gap.
- **The exchange calendar rides the `load` frame as ROWS, and gets no
  frame kind of its own.** `CreateWorkerHostOpts.sessionCalendar` →
  `load.sessionCalendar: SessionCalendarDay[]` →
  `createScriptRunner({ sessionCalendar })`, which builds the O(1)
  `lookup()` inside the worker. The interface cannot be posted (a method
  does not survive `structuredClone`), so rows are the only wire form.
  Consumer-supplied: chartlang ships no holiday data. host-quickjs mirrors
  the field verbatim.
- **`HostToWorker.load` carries `limits` alongside `capabilities`.**
  The worker boot is stateless about both — no in-worker default
  capabilities bag, no in-worker default limits. The host is the
  single source of truth.
- **`createWorkerHost` returns a frozen `ScriptHost`.** Mirrors
  `createScriptRunner`'s immutability contract in the runtime so
  consumer-repo adapters cannot monkey-patch methods after
  construction.
- **`setExternalSeries(feeds)` mirrors `setPlotOverrides` but affects
  compute inputs.** The host resolves initial feeds during `load()` and
  sends live `setExternalSeries` frames as complete-map replacements. The
  worker boot calls `runner.setExternalSeries(feeds)` directly; omitted
  keys clear previous feeds and later reads produce the runtime's `NaN`
  feed fallback.
- **A `history` `candleEvent` that OVERLAPS already-processed history on a
  non-fresh runner re-seeds (a forward continuation appends) — the boot
  forwards it verbatim.** The re-seed (replay from bar 0 with the latest live
  feed / override maps, undrained emissions dropped) is a RUNTIME behavior
  (`resetStateForHistoryReseed`); the boot owns no history special-casing.
  `resetStateForHistoryReseed` must survive verbatim in `dist/worker-boot.js`
  (`minify: false`) — it is the downstream invinite preflight marker. Secondary
  streams reset empty on re-seed, so a host driving `request.security` scripts
  must re-push each secondary `history` after the main one. Pinned by
  `createWorkerBoot.test.ts`.
- **`dispose()` clears `pendingDrains` after terminating.** A
  drain awaiting a reply post-dispose stays unresolved forever
  (the worker is gone). Tests assert this — adding a "resolve
  with empty emissions on dispose" shortcut would mask resource
  leaks.
- **`securityRoster` is a field of the `load` frame**, passed by the boot to
  `createScriptRunner` as it is: the host's resolved `request.security` feeds
  instead of the manifest's. Both hosts carry it; keep them alike.

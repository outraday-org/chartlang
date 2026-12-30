---
title: "Script manifest"
since: "1.0"
status: "stable"
---

# Script Manifest

The script manifest is the JSON sidecar a compiler emits beside a compiled
chartlang bundle. Hosts and adapters use it to render settings UI, register
secondary streams, size history buffers, route alert conditions, and gate
capabilities without executing user code.

A conforming `apiVersion: 1` manifest MUST be a JSON-compatible object. It
MUST round-trip through `JSON.stringify` and `structuredClone` unchanged.

## Schema

| Field | Required | Type | Meaning |
| --- | --- | --- | --- |
| `apiVersion` | Yes | literal `1` | The frozen script-language version. Every v1 manifest uses numeric `1`. |
| `kind` | Yes | `"indicator"` \| `"drawing"` \| `"alert"` \| `"alertCondition"` | The script constructor used by the source module. |
| `name` | Yes | string | Human-readable script name. |
| `inputs` | Yes | record of input descriptors | Static settings schema. Keys are script-authored input ids. |
| `capabilities` | Yes | `CapabilityId[]` | Capability families the script may use: `"indicators"`, `"drawings"`, `"alerts"`, `"alertConditions"`, `"orders"`. Values are deduplicated. |
| `requestedIntervals` | Yes | string array | Secondary interval ids the runtime must register, sorted and deduplicated from request primitives plus `requiresIntervals`. Empty when no secondary stream is needed. |
| `userPickableInterval` | Yes | boolean | `true` when the input schema contains one `input.interval(...)`; otherwise `false`. |
| `seriesCapacities` | Yes | record of non-negative integers | Extra per-series history capacities inferred by the compiler. The v1 dynamic-index fallback key is `dynamicFallback: 5000`, present **only** for a series index the compiler cannot prove bounded (provably-bounded indices fold into `maxLookback` instead). |
| `maxLookback` | Yes | non-negative integer | Largest **provably-bounded** numeric series lookback the compiler found — a literal, a bounded-loop induction variable, a `const` numeric literal, or an affine combination of those, not only literal lookbacks. Runtime main-series capacity is at least `maxLookback + 1`. A volume profile counts with the window it reads: 100 bars for `ta.visibleRangeVolumeProfile`, 1,500 for the session, anchored and fixed-range ones. Includes the producers the script consumes through `.output(...)` and, in a multi-export file, the file-level helpers. |
| `compilerVersion` | No | string | Version of the compiler that produced this manifest. A conforming compiler MUST stamp its own package version on every manifest it builds. **Absent means unknown, never a version** — a manifest built at script runtime inside the bundle (`defineAlertCondition`) has no compiler to ask, and a pre-1.11 manifest predates the stamp. Consumers keying an artifact cache or a persistent-store `compilerVersion` on it MUST treat the absent case as a cache bypass. `@since 1.11`. |
| `warmup` | No | warmup declaration | History the script's `ta.*` calls need before their values are warm, as an expression over its inputs. **Absent means unknown, never zero.** See [Warmup](#warmup). `@since 1.20`. |
| `maxDrawings` | No | drawing-count object | Per-bucket drawing budget requested by `defineIndicator` or `defineDrawing`. Buckets are `lines`, `labels`, `boxes`, `polylines`, and `other`. |
| `maxBarsBack` | No | non-negative integer | Author-declared historical lookback override. Alerts and indicators may declare it; drawing scripts do not use it. |
| `format` | No | `"price"` \| `"volume"` \| `"percent"` \| `"compact"` | Value-formatting hint for axis labels, legends, and cursors. Alert scripts do not use it. |
| `precision` | No | integer | Decimal precision hint. Missing means the adapter should use the symbol default. |
| `scale` | No | `"price"` \| `"left"` \| `"right"` \| `"new"` | Indicator scale-axis request. Missing means adapter default. |
| `requiresIntervals` | No | string array | Author-declared interval ids that must exist in adapter `Capabilities.intervals`. Sorted and deduplicated in compiled sidecars. |
| `shortName` | No | string | Compact legend or chip label. Missing means hosts derive a short label from `name`. |
| `alertConditions` | No | alert-condition descriptor array | Static condition list for `defineAlertCondition` scripts. |
| `dependencies` | No | dependency-declaration array | Each `<binding>.output(...)` read in `compute` records one entry. Producer name, outputs, and effective input overrides are static. Optional; absent on scripts that have no deps. `@since 0.7`. |
| `outputs` | No | output-declaration array | Titles + kinds of every `plot(value, { title })` call this script makes. Consumed by downstream scripts via `<binding>.output("title")`. Optional; absent on scripts whose `plot` calls have no titles. `@since 0.7`. |
| `plots` | No | plot-slot-descriptor array | One entry per `plot()` / `hline()` callsite, in source order, carrying the callsite `slotId`, statically-known plot `kind`, and literal `title` when present. Lets an embedder build a Style-tab plot list (and key host overrides by `slotId`) before the first emission. Optional; absent on scripts with no plot/hline callsites. `@since 0.8`. |
| `securityExpressions` | No | security-expression descriptor array | One entry per expression-form `request.security({ interval }, (bar) => …)` callsite, each `{ slotId, interval, paramName }` (sorted by `slotId`). Lets the runtime mount one higher-timeframe expression runner per callsite. Optional; absent on scripts that use only the data form `request.security({ interval })`. `@since 0.7`. |
| `exportName` | No | string | The module-export binding name when the file declares multiple drawn indicators — `"default"` for the default export, the local name for `export const foo`. Absent on single-script files for byte-identical back-compat. `@since 0.7`. |
| `siblings` | No | script-manifest array | Every other drawn manifest in the same compiled file. Populated only on the default manifest's emission to the host when the array sidecar form is used. `@since 0.7`. |
| `isDrawn` | No | boolean | `true` when the binding is part of the module's exported surface (default or named) and the host should mount + render it. `false` for private `const` deps acting only as data feeds. `@since 0.7`. |

`maxDrawings` is part of the public `ScriptManifest` type and of manifests
returned by the script constructors. The compiler sidecar builder carries it
through compiled output, so runtime drawing budgets apply before any drawing
reaches an adapter.

### Warmup

`warmup` states how many bars must precede the current one before every `ta.*`
read in the script is warm:

| Field | Required | Type | Meaning |
| --- | --- | --- | --- |
| `offset` | Yes | warmup expression | Bars **before** the current one. |
| `complete` | Yes | boolean | `true`: `offset` is enough. `false`: the compiler met something it could not bound, so `offset` is only a lower bound. |

A warmup expression is a finite number or one of these objects:

| `op` | Fields | Value |
| --- | --- | --- |
| `"input"` | `key` | The effective value of the `int` or `float` input `key`. |
| `"add"` | `args` | Sum of the argument expressions; `0` when empty. |
| `"max"` | `args` | Largest argument expression; `0` when empty. |
| `"mul"` | `by`, `arg` | `arg` times the finite constant `by`, which MUST be `>= 0`. |

There is no subtraction, so `ta.sma(bar.close, inputs.length)` is declared as:

```json
{
    "offset": { "op": "add", "args": [{ "op": "input", "key": "length" }, -1] },
    "complete": true
}
```

Hosts turn the declaration into a bar count with `resolveWarmup` from
`@invinite-org/chartlang-core`:

```ts
const need = resolveWarmup(manifest, { length: 252 });
// { bars: 252, complete: true, capped: false }
```

- `bars` includes the current bar. It is the largest of `offset + 1`,
  `maxLookback + 1`, and `maxBarsBack`, rounded up and limited to
  `MAX_WARMUP_BARS`; `capped` says that the limit applied.
- Input values resolve as in the runtime: an override of the right type is used
  as given, even outside `min` / `max`, and any other override falls back to
  `defaultValue`. The runtime also ignores overrides for input kinds missing
  from `Capabilities.inputs`, so do not pass those.
- An `input` that is not a declared `int` or `float` with a numeric default
  contributes `0` and makes the result incomplete.
- It answers for one manifest. For a multi-export file, resolve every
  `siblings` entry too (without overrides: `inputs` reach the default export
  only) and take the largest `bars`.
- The result is `null` when the manifest has no `warmup`, or a malformed one
  (unknown `op`, wrong field type, negative `by`, more than 64 levels of
  nesting). Treat `null` as unknown and keep your own floor. It is not the same
  as `{ "offset": 0, "complete": true }`, which declares that no history is
  needed.

The compiler writes `warmup` into every manifest it builds, `offset: 0`
included. The field is missing only on manifests of compilers before 1.20 and on
those built at script runtime. How it counts:

- **"Warm" means that every stage has a full window**, which can be later than
  the first finite value. `ta.ema(bar.close, 200)` emits from bar 0 and declares
  its nominal length minus one, `199`. `ta.stochRsi` and `ta.connorsRsi` also
  emit from partial windows. The `@warmup` line on a primitive's page states the
  first value.
- **Sources add up.** `ta.sma(ta.rsi(bar.close, 14), 9)` declares `14 + 8`, and
  `ta.sma(bar.close, 20)[5]` declares `19 + 5`. The script's `offset` is the
  largest over all its calls, unused ones included.
- **Lengths** may be constants, `int` / `float` inputs, sums of them, products
  with a constant, and `Math.max` / `round` / `ceil` / `floor` of those.
- `ta.supportResistanceZones` counts an input-bound option with the input's
  `max`. That number does not follow overrides.
- Running totals (`ta.obv`, `ta.cum`, ...) and `ta.vwap` declare `0`. Their
  level still depends on where the history, or the session, starts.

`complete` is `false` when the script

- uses a `state.*` slot other than `state.array`, `order.position()`, a file-level
  variable it writes to, another script's `.output(...)`, or a `request.security`
  callback;
- calls a primitive that waits for an event, an anchor or a session (`ta.valuewhen`,
  `ta.barssince`, `ta.zigZag`, `ta.anchoredVwap`, the pivots, `ta.adr`,
  `ta.williamsFractal`, the volume profiles);
- calls a `ta.*` primitive on some bars only, behind a condition that changes
  with the data, or from a helper function; or
- uses a length, history index or source the compiler cannot follow (a `let`, a
  parameter, an external series, a numeric `input.enum`, ...).

`warmup` and `maxLookback` answer different questions. `maxLookback` sizes ring
buffers from explicit history reads such as `bar.close[20]`; `warmup` sizes the
history a host loads. A script that calls `ta.sma(bar.close, 200)` and never
indexes a series has `maxLookback: 0` and still needs 200 bars. Neither value
may be derived from the other.

### Script Kinds

| `kind` | Source constructor | Base capability |
| --- | --- | --- |
| `"indicator"` | `defineIndicator(...)` | `"indicators"` |
| `"drawing"` | `defineDrawing(...)` | `"drawings"` |
| `"alert"` | `defineAlert(...)` | `"alerts"` |
| `"alertCondition"` | `defineAlertCondition(...)` | `"alertConditions"` |

Additional capability ids may appear when a script uses another family, such
as an indicator that calls `alert(...)`.

`"orders"` is the one `CapabilityId` **no script kind seeds**. It is derived
purely from callsites — `order.buy`, `order.sell`, or `order.close` anywhere in
`compute` adds it, exactly as `alert(...)` adds `"alerts"`. `order.position()`
is a read and adds nothing, so a script that only inspects its position never
asks the adapter for a capability it does not use. There is no strategy script
kind. The adapter-side gate is the separate `Capabilities.orders` boolean; see
[Adapter capabilities](../adapters/capabilities.md).

### Drawing Counts

`maxDrawings` has this shape:

| Field | Type | Meaning |
| --- | --- | --- |
| `lines` | non-negative integer | Budget for line-like drawings. |
| `labels` | non-negative integer | Budget for label/text-like drawings. |
| `boxes` | non-negative integer | Budget for box/shape-like drawings. |
| `polylines` | non-negative integer | Budget for polyline/path-like drawings. |
| `other` | non-negative integer | Budget for every drawing kind outside the first four buckets. |

The runtime effective budget for a bucket is the minimum of the manifest
bucket and `Capabilities.maxDrawingsPerScript` for that bucket. If
`maxDrawings` is omitted, the adapter capability alone is the limit.

### Alert Conditions

Each `alertConditions` entry has this shape:

| Field | Required | Type | Meaning |
| --- | --- | --- | --- |
| `id` | Yes | non-empty string | Condition id. It is the source object key normalised into data. |
| `title` | Yes | string | Display title for an alert-creation UI. |
| `description` | Yes | string | Human-readable condition explanation. |
| `defaultMessage` | Yes | string | Message template hosts use when the user has not supplied one. |

`AlertConditionEmission.conditionId` MUST match one manifest
`alertConditions[].id`. Unknown ids are invalid runtime signals and produce
`unknown-alert-condition`.

### Indicator Dependencies

`dependencies`, `outputs`, `exportName`, `siblings`, and `isDrawn` are
additive optional fields introduced by indicator composition. Single-
script files emit byte-identical manifests when none of the new fields
apply.

Each `dependencies[]` entry has this shape:

| Field | Required | Type | Meaning |
| --- | --- | --- | --- |
| `localId` | Yes | non-empty string | The consumer-side `const` binding name. Doubles as the dep id at runtime. |
| `producerName` | Yes | string | The producer's `defineIndicator(...)` `name`. Display label only. |
| `producerSourcePath` | Yes | string | Where the producer was declared. Same-file producers carry the consumer's `sourcePath`; cross-file imports carry the import specifier. |
| `producerExportName` | Yes | string | Which export of the producer module is bound — `"default"` for cross-file `import X from "./Y.chart"`, the binding name for same-file `const X = defineIndicator(...)`. |
| `effectiveInputs` | Yes | record of JSON values | The folded `withInputs` overrides the consumer applied. Empty object when no `withInputs` was chained. |
| `outputs` | Yes | output-declaration array | The producer's titled outputs the consumer may read. |
| `isDrawn` | Yes | boolean | `true` when the dep is also a drawn export of the same file; `false` for private `const` deps. |

Each `outputs[]` entry has this shape:

| Field | Required | Type | Meaning |
| --- | --- | --- | --- |
| `title` | Yes | non-empty string | Plot title from the producer's `plot(value, { title })` call. |
| `kind` | Yes | `"series-number"` | The runtime view type returned by `<binding>.output(title)`. Frozen at `"series-number"` for `apiVersion: 1`. |

The compiler's sidecar is a single `ScriptManifest` when the file declares
exactly one drawn indicator and a `ReadonlyArray<ScriptManifest>` when two
or more drawn indicators co-exist. In the array form, the first entry is
the default export's manifest; subsequent entries are the named exports.
The default's `siblings` field is omitted in the array form (the array
itself is the sibling surface).

### Plot Slot Descriptors

`plots` is the static slot list an embedder reads to build a Style-tab plot
list — and to key host [plot overrides](../adapters/contract.md#plot-overrides)
by `slotId` — **before** any candle is pushed. It covers every plotted value,
including untitled plots that `outputs` omits. Each `plots[]` entry has this
shape:

| Field | Required | Type | Meaning |
| --- | --- | --- | --- |
| `slotId` | Yes | non-empty string | The compiler-issued callsite id — the same id that appears as `PlotEmission.slotId` at runtime. |
| `kind` | Yes | `PlotKind` | The statically-known plot kind. Derived from the callee (`hline` ⇒ `"horizontal-line"`) and the opts `style.kind` string literal; a dynamic/non-literal style falls back to `"line"` (best-effort). |
| `title` | No | string | Present only when the callsite's opts object literal carries a string-literal `title`. Omitted otherwise. |

Entries are in source (callsite) order and the array round-trips through
`JSON.stringify` / `structuredClone` like every other manifest field. In a
multi-export file the flat plot list is attached to the **default** manifest
only; sibling manifests carry no `plots` (per-export partitioning is deferred
follow-up work).

## Input Descriptors

`inputs` is a record whose keys are input ids and whose values are one of the
descriptor shapes below. Every descriptor is JSON-compatible.

All input descriptors except `external-series` share these fields:

| Field | Required | Type | Meaning |
| --- | --- | --- | --- |
| `kind` | Yes | input kind literal | Discriminator. |
| `defaultValue` | Yes | kind-specific JSON value | Default used when the host or adapter provides no override. |
| `title` | No | string | Display label. Missing means the host may derive a label from the input id. |

There is no generic `uiHint` field in v1. UI hints are the explicit optional
fields in the descriptor tables below. A future generic hint field must be
optional and additive under the [versioning rules](./versioning.md).

| `kind` | `defaultValue` | Additional fields |
| --- | --- | --- |
| `"int"` | finite number | Optional `min`, `max`, and `step` finite numbers. Hosts SHOULD render integer controls. |
| `"float"` | finite number | Optional `min`, `max`, and `step` finite numbers. |
| `"bool"` | boolean | None. Hosts SHOULD render a toggle or checkbox. |
| `"string"` | string | Optional `multiline: boolean`. |
| `"enum"` | string | Required `options: string[]`. `defaultValue` MUST be one of the options. |
| `"color"` | string | CSS color string. Hosts SHOULD render a color picker when available. |
| `"source"` | `"open"` \| `"high"` \| `"low"` \| `"close"` \| `"hl2"` \| `"hlc3"` \| `"ohlc4"` \| `"hlcc4"` | Source series picker. |
| `"time"` | finite number | Optional `pickFromChart: boolean`; value is UTC milliseconds. |
| `"price"` | finite number | Price picker. |
| `"symbol"` | string | Symbol picker. |
| `"interval"` | string | Adapter interval picker. Only one `input.interval(...)` may appear per script. |

`external-series` is different because it describes a named external feed:

| Field | Required | Type | Meaning |
| --- | --- | --- | --- |
| `kind` | Yes | `"external-series"` | Discriminator. |
| `name` | Yes | string | Adapter feed id. |
| `schema` | Yes | `{ "kind": "external-series-schema" }` | Opaque v1 schema placeholder. |
| `title` | No | string | Display label. |

## Construction Guarantees

A conforming compiler MUST construct a manifest deterministically for
identical source, compiler options, and source path:

- Callsite ids used to derive capacities and capability use are stable for
  identical source and source path, as specified in
  [Grammar and static analyses](./grammar.md#callsite-identity).
- Arrays in the produced manifest are fresh copies, not aliases of compiler
  working arrays.
- Nested records and arrays are recursively frozen before the compiler returns
  the manifest object.
- Re-running compilation over identical inputs produces the same manifest data
  and the same JSON representation, excluding object key ordering not
  guaranteed by JSON consumers.

Hosts and adapters MUST treat manifests as immutable. They may clone them, but
must not depend on mutating them.

## JSON Compatibility

Every manifest value MUST be one of:

- `null`
- boolean
- finite number
- string
- array of JSON-compatible values
- plain object with string keys and JSON-compatible values

The manifest MUST NOT contain functions, class instances, `Date`, `Map`,
`Set`, `RegExp`, `bigint`, symbols, `undefined`, `NaN`, `Infinity`, or
accessor properties whose getters are needed to read the value.

`JSON.stringify(manifest)` followed by `JSON.parse(...)` MUST preserve the
same data. `structuredClone(manifest)` MUST preserve the same data.

## Versioning Hook

The manifest schema is frozen for `apiVersion: 1`.

Within the `1.x` line, implementations MAY add optional fields that older
runtimes and adapters can ignore. Removing a field, renaming a field, changing
a field type, changing a discriminator, making an optional field required, or
changing the meaning of existing data requires `apiVersion: 2`.

The compatibility policy is defined in [apiVersion contract](./versioning.md).

## Mechanical Verification

This page was checked against the current exported manifest and compiler
builder inventories by extracting the `ScriptManifest` field names and the
compiler sidecar builder's returned keys, then comparing both sets to the
schema table above. No drift is recorded.

Input descriptor kind membership was checked against the v1 input descriptor
union: `int`, `float`, `bool`, `string`, `enum`, `color`, `source`, `time`,
`price`, `symbol`, `interval`, and `external-series`.

## Conformance Checklist

- Manifest is a JSON-compatible plain object with `apiVersion: 1`.
- Required fields are present: `apiVersion`, `kind`, `name`, `inputs`,
  `capabilities`, `requestedIntervals`, `userPickableInterval`,
  `seriesCapacities`, and `maxLookback`.
- Optional fields, when present, use the exact names and value domains listed
  above.
- `inputs` contains only the twelve v1 descriptor kinds and only
  JSON-compatible descriptor values.
- `input.interval(...)` contributes `userPickableInterval: true`; no other
  input kind does.
- `requestedIntervals` is the sorted, deduplicated union of static request
  intervals and `requiresIntervals`.
- `alertConditions` ids match the ids that runtime `signal(...)` may emit.
- `compilerVersion`, when the manifest came from a compiler, is that
  compiler's own package version — not a placeholder and not caller-supplied.
- Arrays and nested records are copied and recursively frozen by the compiler
  before returning the manifest.
- The manifest round-trips through `JSON.stringify` and `structuredClone`
  without data changes.
- Additive optional fields are allowed in `1.x`; removals or type changes are
  rejected as `apiVersion: 2` work.

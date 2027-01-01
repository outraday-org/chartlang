// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { ScriptScaffold } from "../transform/ir.js";
import { BAR_INDEX_SENTINEL } from "./emitHelpers.js";

/**
 * Which chartlang surfaces a converted scaffold references, derived once by
 * {@link scanUsage}. Both the import-minimization pass ({@link
 * import("./emitImports.js").emitImports}) and the `compute` destructure
 * ({@link import("./emitCompute.js").emitCompute}) read this single flag set
 * so the emitted import list and the destructured parameter list never drift.
 *
 * @since 0.1
 * @stable
 * @example
 *     const flags: UsageFlags = {
 *         draw: true,
 *         state: false,
 *         ta: false,
 *         plot: false,
 *         hline: false,
 *         bgcolor: false,
 *         barcolor: false,
 *         alert: false,
 *         order: false,
 *         input: false,
 *         request: false,
 *         barstate: true,
 *         time: false,
 *         session: false,
 *         math: false,
 *         color: false,
 *         syminfo: false,
 *         drawingHandle: true,
 *         barIndex: false,
 *         sourceField: false,
 *         series: false,
 *     };
 *     void flags;
 */
export type UsageFlags = Readonly<{
    draw: boolean;
    state: boolean;
    ta: boolean;
    plot: boolean;
    hline: boolean;
    bgcolor: boolean;
    barcolor: boolean;
    alert: boolean;
    order: boolean;
    input: boolean;
    request: boolean;
    barstate: boolean;
    time: boolean;
    session: boolean;
    /** The module-scope `math` namespace — a top-level import only, never destructured. */
    math: boolean;
    /** The module-scope `color` namespace — a top-level import only, never destructured. */
    color: boolean;
    /** The `syminfo` view — a `compute` destructure only, never a top-level import. */
    syminfo: boolean;
    drawingHandle: boolean;
    barIndex: boolean;
    /** The `SourceField` type — needed by a `bar[inputs.<src> as SourceField]` read. */
    sourceField: boolean;
    /** The `Series` type — needed by an external-series input value/history read. */
    series: boolean;
}>;

// The full corpus of generated source the usage scan walks: every input
// descriptor, every state-slot initializer, and every compute statement.
function corpusOf(scaffold: ScriptScaffold): string {
    return [
        ...scaffold.inputs.map((entry) => entry.code),
        ...scaffold.stateSlots.map((slot) => slot.initExpr),
        ...scaffold.computeBody.statements,
    ].join("\n");
}

/**
 * Scan a populated {@link ScriptScaffold} once to decide which chartlang
 * surfaces it references. `draw`/`state` are forced on when the scaffold
 * carries handle/ring/state allocations (the codegen-owned preamble uses
 * them) even if no statement names them directly; `DrawingHandle` is needed
 * whenever any handle slot or ring is emitted (the helper signatures
 * reference it). Everything else is a substring scan over the generated
 * source corpus — every compute statement and input descriptor is already a
 * final chartlang source string, so a textual scan is exact.
 *
 * @since 0.1
 * @stable
 * @example
 *     import { scanUsage } from "./usage.js";
 *     declare const scaffold: import("../transform/ir.js").ScriptScaffold;
 *     scanUsage(scaffold).draw; // boolean
 */
export function scanUsage(scaffold: ScriptScaffold): UsageFlags {
    const corpus = corpusOf(scaffold);
    const hasHandles = scaffold.handleSlots.length > 0;
    const hasRings = scaffold.handleRings.length > 0;
    // The `bar_index` bridge counts in a `state.int` slot.
    const barIndex = corpus.includes(`${BAR_INDEX_SENTINEL}(`);
    const hasState = scaffold.stateSlots.length > 0 || barIndex;
    // The `DrawingHandle` type import is needed only by the helper signatures —
    // the non-compact slot helper and the ring helper. A compact handle slot
    // lowers to a bare `const <name> = draw.<kind>(…)` with no type annotation,
    // so a script whose every handle slot is compact never names `DrawingHandle`.
    const hasNonCompactHandle = scaffold.handleSlots.some((slot) => !slot.compact);
    return {
        draw: hasHandles || hasRings || corpus.includes("draw."),
        state: hasState || corpus.includes("state."),
        ta: corpus.includes("ta."),
        plot: /\bplot\b/.test(corpus),
        hline: /\bhline\b/.test(corpus),
        bgcolor: /\bbgcolor\b/.test(corpus),
        barcolor: /\bbarcolor\b/.test(corpus),
        alert: /\balert\b/.test(corpus),
        // The `order` scan names the MEMBERS, not the namespace, because Pine
        // has its own unrelated `order` root: `array.sort(a, order.ascending)`
        // normally folds to a `"asc"`/`"desc"` string literal
        // (`mapping/arrayReductions.ts`), but an `array.sort` over a collection
        // the converter did not recognise passes the enum through verbatim. A
        // bare `order.` scan would import the chartlang namespace for that
        // leak, in a script with no order call at all.
        order: /\border\.(?:buy|sell|close|position)\(/.test(corpus),
        input: corpus.includes("input."),
        request: corpus.includes("request."),
        barstate: corpus.includes("barstate."),
        // `time.` / `session.` only match the calendar/session accessor
        // namespaces — `bar.time` is a trailing-dot-free scalar and a `{ time:
        // … }` object key reads `time:`, so neither false-positives here.
        time: corpus.includes("time."),
        session: corpus.includes("session."),
        // `math.` matches the chartlang `math.*` namespace members
        // (`math.roundToMintick`/`math.nz`/`math.avg`/`math.sum`). It is
        // case-sensitive, so bare `Math.abs`/`Math.round` (capital `M`, the
        // no-rewrap passthrough) never false-positives here. `syminfo.` matches
        // the injected `syminfo.mintick` step.
        math: corpus.includes("math."),
        // `color.` matches every chartlang `color.*` member that SURVIVES the
        // color lowering: `color.withAlpha(...)` (dynamic base/transp), a
        // dynamic 3-arg `color.rgb(...)` passthrough, and a bare palette member
        // (`color.green`) emitted verbatim in a plain assignment. An all-literal
        // color folds to a quoted `#RRGGBB` / `#RRGGBBAA` string with no
        // `color.` token, so a hex-only script imports no `color`.
        color: corpus.includes("color."),
        syminfo: corpus.includes("syminfo."),
        drawingHandle: hasNonCompactHandle || hasRings,
        barIndex,
        sourceField: corpus.includes("as SourceField"),
        series: corpus.includes("Series<"),
    };
}

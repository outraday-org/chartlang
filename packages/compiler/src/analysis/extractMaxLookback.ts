// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import ts from "typescript";
import {
    SUPPORT_RESISTANCE_LIMITS,
    SUPPORT_RESISTANCE_DEFAULTS,
} from "@invinite-org/chartlang-core";
import { callsiteIdFor } from "../transformers/callsiteIdInjection.js";

import { type CompileDiagnostic, createDiagnostic } from "../diagnostics.js";
import { resolveCalleeName } from "../transformers/resolveCallee.js";
import { type InputLoopBounds, unwrapParens } from "./loopBounds.js";
import { collectConstNumberEnv, resolveIndexUpperBound } from "./resolveIndexBound.js";

const OHLCV_FIELDS = new Set(["close", "open", "high", "low", "volume", "time"]);
const STATE_SERIES_CALLEES = new Set(["state.series", "state.boolSeries", "state.stringSeries"]);

/**
 * Maximum literal lookback `N` discovered across every series read in the
 * source plus the inferred `seriesCapacities` record. `dynamicFallback`
 * captures the §6.6 contract: any non-literal series index contributes
 * `5000` so the runtime can size its ring buffers safely.
 *
 * @since 0.1
 * @example
 *     const r: ExtractMaxLookbackResult = {
 *         maxLookback: 20,
 *         seriesCapacities: {},
 *         diagnostics: [],
 *     };
 *     void r;
 */
export type ExtractMaxLookbackResult = Readonly<{
    maxLookback: number;
    seriesCapacities: Readonly<Record<string, number>>;
    diagnostics: ReadonlyArray<CompileDiagnostic>;
}>;

/**
 * Walk the source file's `ElementAccessExpression` nodes and infer
 * `maxLookback` plus any `dynamicFallback` capacity from non-literal index
 * reads on Phase-1 series shapes: `bar.<ohlcv>[N]`, `ta.<name>(...)[N]`,
 * identifier-bound series variables (`const e = ta.ema(...); e[N];` or
 * `const s = state.series(...); s[N];` and the bool/string equivalents), and
 * same-chart external-series inputs (`const bound = inputs.<key>; bound[N];`
 * or `inputs.<key>[N]`) whose
 * key is passed in `externalSeriesInputKeys` — the fed `Series<number>` view is
 * backed by a runtime ring buffer, so an element-access read of it is a real
 * lookback the buffer must be sized for.
 *
 * The optional `scope` parameter narrows both the series-variable
 * collection and the lookback walk to a single AST subtree (typically
 * one binding's `defineCall`) so multi-export files derive per-binding
 * `maxLookback` values. Defaults to the whole `sourceFile`. Subtrees in
 * `skip` are not walked: with every `define*` call skipped, a whole-file pass
 * measures the file-level helpers.
 *
 * @since 0.1
 * @example
 *     // const { maxLookback, seriesCapacities, diagnostics } =
 *     //     extractMaxLookback(sourceFile, checker, "demo.chart.ts");
 *     const fn: typeof extractMaxLookback = extractMaxLookback;
 *     void fn;
 */
export function extractMaxLookback(
    sourceFile: ts.SourceFile,
    checker: ts.TypeChecker,
    sourcePath: string,
    scope: ts.Node = sourceFile,
    inputLoopBounds: InputLoopBounds = new Map(),
    externalSeriesInputKeys: ReadonlySet<string> = new Set(),
    skip: ReadonlySet<ts.Node> = new Set(),
): ExtractMaxLookbackResult {
    let maxLookback = 0;
    const seriesCapacities: Record<string, number> = {};
    const diagnostics: CompileDiagnostic[] = [];

    const seriesVarNames = collectSeriesVarNames(scope, checker, externalSeriesInputKeys);

    const visit = (node: ts.Node, inSecurityCallback: boolean): void => {
        if (skip.has(node)) return;
        if (ts.isCallExpression(node)) {
            const calleeName = resolveCalleeName(node, checker);
            // A `request.security({ interval }, (bar) => …)` expression callback
            // runs on a SECONDARY clock whose stream must retain enough history to
            // warm the indicators inside it — the host bulk-warms that stream
            // BEFORE the script's first compute captures the callback, so a stream
            // sized only for the main body's lookback would evict the warmup window
            // and the secondary indicator would read NaN forever. Walk the callback
            // with `inSecurityCallback` so an indicator length there feeds the
            // shared ring capacity (`resolveCapacity` = maxLookback + 1).
            if (calleeName === "request.security") {
                node.arguments.forEach((arg, index) => {
                    visit(
                        arg,
                        inSecurityCallback ||
                            (index === 1 &&
                                (ts.isArrowFunction(arg) || ts.isFunctionExpression(arg))),
                    );
                });
                visit(node.expression, inSecurityCallback);
                return;
            }
            if (calleeName?.startsWith("ta.")) {
                if (calleeName === "ta.supportResistanceZones") {
                    const warmup = readZoneWarmup(node, checker, scope, inputLoopBounds);
                    maxLookback = Math.max(maxLookback, warmup);
                    if (!inSecurityCallback)
                        seriesCapacities[`sr:${callsiteIdFor(sourceFile, node, sourcePath)}`] = 1;
                }
                maxLookback = Math.max(maxLookback, (PROFILE_BARS.get(calleeName) ?? 1) - 1);
                const barsDepth = readHighestLowestBarsDepth(calleeName, node);
                if (barsDepth > maxLookback) maxLookback = barsDepth;
                if (inSecurityCallback) {
                    const warmup = readSecurityIndicatorWarmup(node);
                    if (warmup > maxLookback) maxLookback = warmup;
                }
            }
            if (isBarPointCall(node)) {
                const depth = readBarPointLookback(node, scope, checker, inputLoopBounds);
                if (depth === null) {
                    const offset = node.arguments[0];
                    if (offset !== undefined) {
                        diagnostics.push(
                            createDiagnostic({
                                severity: "warning",
                                code: "dynamic-series-index",
                                message:
                                    "Non-literal series index — runtime will use the 5000-slot dynamic fallback buffer.",
                                file: sourcePath,
                                node: offset,
                                sourceFile,
                            }),
                        );
                    }
                    seriesCapacities.dynamicFallback = 5000;
                } else if (depth > maxLookback) {
                    maxLookback = depth;
                }
            }
        }
        if (ts.isElementAccessExpression(node)) {
            if (isSeriesShapedAccess(node, checker, seriesVarNames, externalSeriesInputKeys)) {
                const argument = node.argumentExpression;
                const constEnv = collectConstNumberEnv(argument, scope);
                const bound = resolveIndexUpperBound(argument, node, {
                    constEnv,
                    checker,
                    inputLoopBounds,
                });
                if (bound !== null) {
                    if (bound > maxLookback) maxLookback = bound;
                } else {
                    diagnostics.push(
                        createDiagnostic({
                            severity: "warning",
                            code: "dynamic-series-index",
                            message:
                                "Non-literal series index — runtime will use the 5000-slot dynamic fallback buffer.",
                            file: sourcePath,
                            node: argument,
                            sourceFile,
                        }),
                    );
                    seriesCapacities.dynamicFallback = 5000;
                }
            }
        }
        ts.forEachChild(node, (child) => visit(child, inSecurityCallback));
    };
    visit(scope, false);

    return Object.freeze({
        maxLookback,
        seriesCapacities: Object.freeze({ ...seriesCapacities }),
        diagnostics: Object.freeze(diagnostics.slice()),
    });
}

/**
 * The window of a profile that starts at a time (session start, anchor, range
 * start), so that no bar count is known here. One day of 1-minute bars is 1,440.
 *
 * Every extra bar costs run time: once the window fills the buffer, each new bar
 * walks all of it. With 5,000 bars that alone exceeds the alert runner's
 * default `maxSteps` for a warm-up chunk of 25 bars.
 */
const OPEN_ENDED_PROFILE_BARS = 1500;

/**
 * Bars the volume profiles read straight from the bar buffer. The visible range
 * is the runtime's: `updateFallbackViewport` in `streamState.ts`.
 */
const PROFILE_BARS: ReadonlyMap<string, number> = new Map([
    ["ta.visibleRangeVolumeProfile", 100],
    ["ta.anchoredVolumeProfile", OPEN_ENDED_PROFILE_BARS],
    ["ta.fixedRangeVolumeProfile", OPEN_ENDED_PROFILE_BARS],
    ["ta.sessionVolumeProfile", OPEN_ENDED_PROFILE_BARS],
]);

/**
 * Cap on the warmup capacity a single `request.security` indicator may request,
 * mirroring the `dynamicFallback` ceiling so a pathological literal length can't
 * size a multi-million-slot ring.
 */
const SECURITY_WARMUP_CAP = 5000;

/**
 * The warmup history (in bars) a `ta.*` call inside a `request.security`
 * expression callback needs to retain on its secondary stream. Approximated by
 * the largest integer-literal argument to the call — the conventional `length`
 * for the length-based indicators (`ta.rsi(src, 14)` → 14, `ta.ema(src, 200)` →
 * 200), positionally robust across the differing `ta` signatures since the
 * length is always the call's sole / largest numeric literal. A non-length
 * literal (e.g. a threshold) only over-sizes the buffer, never under-sizes it;
 * the `SECURITY_WARMUP_CAP` ceiling bounds the over-size. Indicators with no
 * literal length (self-warming, e.g. `ta.vwap`) contribute `0`.
 */
function readSecurityIndicatorWarmup(call: ts.CallExpression): number {
    let warmup = 0;
    for (const argument of call.arguments) {
        if (!ts.isNumericLiteral(argument)) continue;
        const value = Number(argument.text);
        if (!Number.isFinite(value) || value <= 0) continue;
        const bounded = Math.min(Math.floor(value), SECURITY_WARMUP_CAP);
        if (bounded > warmup) warmup = bounded;
    }
    return warmup;
}

/**
 * Whether a call is a `bar.point(…)` invocation. Matched textually on the
 * `bar.point` property-access shape — the same OHLCV-style textual recognition
 * `isSeriesShapedAccess` uses — so it fires for both the destructured
 * `compute({ bar })` binding and a `declare const bar: Bar` test fixture.
 */
function isBarPointCall(call: ts.CallExpression): boolean {
    const expression = call.expression;
    return (
        ts.isPropertyAccessExpression(expression) &&
        expression.name.text === "point" &&
        ts.isIdentifier(expression.expression) &&
        expression.expression.text === "bar"
    );
}

/**
 * The historical-lookback depth a `bar.point(offset, …)` call contributes,
 * or `0` when it reads the current / a future bar. A negative integer-literal
 * first argument (`bar.point(-N, …)` — or the converter's parenthesised
 * `bar.point(-(N), …)`) anchors `N` bars back, so the runtime's time ring
 * buffer must retain `N` extra slots — exactly like a `series[N]` lookback.
 * `bar.point(0, …)` (current) and positive offsets (future, extrapolated, no
 * buffer depth) contribute `0`; a const-resolvable negative expression folds
 * to its precise depth, while a genuinely dynamic negative offset requests the
 * shared 5000-slot fallback so valid historical anchors do not silently become
 * NaN merely because their distance is computed at runtime.
 */
function readBarPointLookback(
    call: ts.CallExpression,
    scope: ts.Node,
    checker: ts.TypeChecker,
    inputLoopBounds: InputLoopBounds,
): number | null {
    const first = call.arguments[0];
    if (first === undefined) return 0;
    const expr = unwrapParens(first);
    if (ts.isPrefixUnaryExpression(expr) && expr.operator === ts.SyntaxKind.MinusToken) {
        const operand = unwrapParens(expr.operand);
        if (ts.isNumericLiteral(operand)) {
            const n = Number(operand.text);
            if (Number.isFinite(n) && n > 0) return n;
        }
        const constEnv = collectConstNumberEnv(operand, scope);
        return resolveIndexUpperBound(operand, call, {
            constEnv,
            checker,
            inputLoopBounds,
        });
    }
    return 0;
}

/**
 * Whether `expr` is a same-chart external-series input read — `inputs.<key>`
 * or `inputs["<key>"]` for a `key` the manifest declared as
 * `input.externalSeries(...)`. Such an input arrives in `compute` as a
 * `Series<number>` view backed by a runtime ring buffer, so an element-access
 * read of it (`bound[N]`) is a genuine lookback exactly like `bar.close[N]` —
 * the compiler must size it, or the buffer collapses to the OHLCV-derived
 * capacity (often 1 for a consumer that only touches OHLCV through the feed).
 * Matched textually on the `inputs` binding the destructured `compute({ inputs })`
 * contract guarantees. Note passing the input to a `ta.*` builtin
 * (`ta.sma(bound, len)`) needs NO extra capacity — the primitive reads only
 * `.current` and buffers its own window — so only direct element access counts.
 */
function externalInputKeyOfExpr(
    expr: ts.Expression,
    externalSeriesInputKeys: ReadonlySet<string>,
): string | null {
    if (
        ts.isPropertyAccessExpression(expr) &&
        ts.isIdentifier(expr.expression) &&
        expr.expression.text === "inputs" &&
        externalSeriesInputKeys.has(expr.name.text)
    ) {
        return expr.name.text;
    }
    if (
        ts.isElementAccessExpression(expr) &&
        ts.isIdentifier(expr.expression) &&
        expr.expression.text === "inputs" &&
        ts.isStringLiteralLike(expr.argumentExpression) &&
        externalSeriesInputKeys.has(expr.argumentExpression.text)
    ) {
        return expr.argumentExpression.text;
    }
    return null;
}

function collectSeriesVarNames(
    scope: ts.Node,
    checker: ts.TypeChecker,
    externalSeriesInputKeys: ReadonlySet<string>,
): ReadonlySet<string> {
    const names = new Set<string>();
    const visit = (node: ts.Node): void => {
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
            const initializer = node.initializer;
            if (initializer && ts.isCallExpression(initializer)) {
                const calleeName = resolveCalleeName(initializer, checker);
                // All three `state.*Series(...)` constructors return
                // history-bearing slots: `s[N]` reads the slot's ring buffer,
                // so its literal index must fold into `maxLookback`. Matched on
                // the resolved callee name (the slot-injection path) so an
                // element-access form like `state["series"](...)` is not
                // recognised — that form is rejected upstream as
                // `stateful-call-element-access`.
                if (
                    calleeName?.startsWith("ta.") ||
                    (calleeName !== null && STATE_SERIES_CALLEES.has(calleeName))
                ) {
                    names.add(node.name.text);
                }
            } else if (
                initializer &&
                externalInputKeyOfExpr(initializer, externalSeriesInputKeys) !== null
            ) {
                // `const bound = inputs.bound;` — the external-series view is
                // series-shaped, so a later `bound[N]` is a real lookback.
                names.add(node.name.text);
            }
        }
        // `const { bound } = inputs;` — collect each destructured external-series
        // input under its LOCAL name (honouring a `{ bound: b }` rename).
        if (
            ts.isVariableDeclaration(node) &&
            ts.isObjectBindingPattern(node.name) &&
            node.initializer &&
            ts.isIdentifier(node.initializer) &&
            node.initializer.text === "inputs"
        ) {
            for (const element of node.name.elements) {
                if (!ts.isIdentifier(element.name)) continue;
                const sourceKey =
                    element.propertyName && ts.isIdentifier(element.propertyName)
                        ? element.propertyName.text
                        : element.name.text;
                if (externalSeriesInputKeys.has(sourceKey)) names.add(element.name.text);
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(scope);
    return names;
}

/**
 * The historical-lookback depth a `ta.highestbars` / `ta.lowestbars` call
 * contributes. Both primitives return the bar OFFSET (≤ 0) to the extreme
 * over the trailing `length`-bar window, so the deepest offset they can
 * return is `-(length − 1)`. A downstream `bar.point(<that offset>, …)`
 * anchor reads `time.at(length − 1)`, so the runtime's time ring buffer
 * must retain `length − 1` slots. Only a LITERAL second positional `length`
 * arg can be sized at compile time; a non-literal length contributes `0`.
 */
function readHighestLowestBarsDepth(calleeName: string, call: ts.CallExpression): number {
    if (calleeName !== "ta.highestbars" && calleeName !== "ta.lowestbars") return 0;
    const lengthArg = call.arguments[1];
    if (lengthArg === undefined || !ts.isNumericLiteral(lengthArg)) return 0;
    const length = Number(lengthArg.text);
    if (!Number.isFinite(length) || length <= 1) return 0;
    return length - 1;
}

function isSeriesShapedAccess(
    node: ts.ElementAccessExpression,
    checker: ts.TypeChecker,
    seriesVarNames: ReadonlySet<string>,
    externalSeriesInputKeys: ReadonlySet<string>,
): boolean {
    const expression = node.expression;
    // Follow the actual type, so nested fields, renamed/nested destructuring and
    // field aliases all retain their numeric Series identity. Raw arrays lack current.
    const expressionType = checker.getTypeAtLocation(expression);
    if (
        expressionType.getProperty("current") !== undefined &&
        expressionType.getProperty("length") !== undefined &&
        checker.getIndexTypeOfType(expressionType, ts.IndexKind.Number) !== undefined
    )
        return true;
    if (ts.isPropertyAccessExpression(expression)) {
        if (OHLCV_FIELDS.has(expression.name.text)) return true;
        // Direct `inputs.<externalSeriesKey>[N]` without an intermediate binding.
        if (externalInputKeyOfExpr(expression, externalSeriesInputKeys) !== null) return true;
    }
    if (ts.isElementAccessExpression(expression)) {
        // Direct `inputs["<externalSeriesKey>"][N]` without an intermediate binding.
        if (externalInputKeyOfExpr(expression, externalSeriesInputKeys) !== null) return true;
    }
    if (ts.isCallExpression(expression)) {
        const calleeName = resolveCalleeName(expression, checker);
        if (calleeName?.startsWith("ta.")) return true;
    }
    if (ts.isIdentifier(expression)) {
        if (seriesVarNames.has(expression.text)) return true;
    }
    return false;
}

/**
 * The bars a `ta.supportResistanceZones` call replays. Options bound to an
 * input count with the input's `max`, and options that cannot be read with the
 * contract maxima, so the number is an upper bound for every input value within
 * the declared range.
 *
 * @since 1.20
 * @stable
 * @example
 *     // ta.supportResistanceZones({ lookback: 100, minSpan: 10, leftBars: 5,
 *     //     rightBars: 5, atrLength: 14 }) -> 124
 *     const fn: typeof readZoneWarmup = readZoneWarmup;
 *     void fn;
 */
export function readZoneWarmup(
    call: ts.CallExpression,
    checker: ts.TypeChecker,
    scope: ts.Node,
    inputLoopBounds: InputLoopBounds,
): number {
    const options = call.arguments[0];
    const uncertainOptions =
        options !== undefined &&
        (!ts.isObjectLiteralExpression(options) ||
            options.properties.some(
                (property) =>
                    (!ts.isPropertyAssignment(property) &&
                        !ts.isShorthandPropertyAssignment(property)) ||
                    (property.name !== undefined && ts.isComputedPropertyName(property.name)),
            ));
    const maxima = new Map<string, number>();
    if (options !== undefined && ts.isObjectLiteralExpression(options))
        for (const property of options.properties) {
            if (
                (!ts.isPropertyAssignment(property) &&
                    !ts.isShorthandPropertyAssignment(property)) ||
                (!ts.isIdentifier(property.name) && !ts.isStringLiteralLike(property.name))
            )
                continue;
            const initializer = unwrapParens(
                ts.isShorthandPropertyAssignment(property) ? property.name : property.initializer,
            );
            let bound = resolveIndexUpperBound(initializer, call, {
                checker,
                inputLoopBounds,
                constEnv: collectConstNumberEnv(initializer, scope),
            });
            if (
                ts.isPropertyAccessExpression(initializer) &&
                ts.isIdentifier(initializer.expression) &&
                initializer.expression.text === "inputs"
            )
                bound = inputLoopBounds.get(initializer.name.text) ?? null;
            maxima.set(property.name.text, bound ?? Number.POSITIVE_INFINITY);
        }
    // Unknown/nonliteral option objects use contract maxima, never guessed defaults.
    const limit = SUPPORT_RESISTANCE_LIMITS;
    const get = (
        key: "lookback" | "minSpan" | "leftBars" | "rightBars" | "atrLength",
        maximum: number,
    ) =>
        Math.min(
            uncertainOptions ? maximum : (maxima.get(key) ?? SUPPORT_RESISTANCE_DEFAULTS[key]),
            maximum,
        );
    return (
        Math.max(get("lookback", limit.lookback[1]), get("minSpan", limit.minSpan[1])) +
        get("leftBars", limit.pivot[1]) +
        get("rightBars", limit.pivot[1]) +
        get("atrLength", limit.atrLength[1])
    );
}

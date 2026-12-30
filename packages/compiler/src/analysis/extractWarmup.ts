// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { WarmupDeclaration, WarmupExpr } from "@invinite-org/chartlang-core";
import ts from "typescript";

import { resolveCalleeName } from "../transformers/resolveCallee.js";
import type { ExtractedDescriptor } from "./extractInputs.js";
import { readZoneWarmup } from "./extractMaxLookback.js";
import { inputLoopBoundsFromDescriptors } from "./loopBounds.js";
import { collectConstNumberEnv, resolveIndexUpperBound } from "./resolveIndexBound.js";
import { TA_WARMUP, type TaArgs } from "./taWarmup.js";
import { addWarmup, limitWarmup, maxWarmup, scaleWarmup } from "./warmupExpr.js";

const COLD: WarmupDeclaration = Object.freeze({ offset: 0, complete: true });
/** Nothing is known: at least 0 bars. */
const UNKNOWN: WarmupDeclaration = Object.freeze({ offset: 0, complete: false });

/** Views whose fields do not change from bar to bar. */
const CONSTANT_VIEWS = new Set(["syminfo", "timeframe"]);

type InputRef = Readonly<{ key: string; own: boolean }>;
type ContextRef = Readonly<{ name: string; own: boolean }>;

/**
 * Derive `manifest.warmup`: the bars that must precede the current one before
 * every `ta.*` read of one script is warm. The result is the maximum over all
 * `ta.*` calls, history reads (`sma[5]`) and `state.array` slots in `scope`,
 * each including the warmup of the sources it is fed from.
 *
 * Whatever the pass cannot bound (a `state.*` slot, another script's output, a
 * dynamic length, a `ta.*` call that does not run on every bar, ...) sets
 * `complete: false` and leaves a lower bound. It never reports a diagnostic.
 *
 * `scope` is the subtree to walk: the whole file for a single-export script,
 * `defineCall` otherwise. Only `inputs.<key>` of `defineCall`'s own `compute`
 * can become part of the expression, with `inputs` its extracted descriptors.
 *
 * @since 1.20
 * @stable
 * @example
 *     // ta.sma(ta.rsi(bar.close, 14), 9) -> { offset: 22, complete: true }
 *     const fn: typeof extractWarmup = extractWarmup;
 *     void fn;
 */
export function extractWarmup(
    sourceFile: ts.SourceFile,
    checker: ts.TypeChecker,
    scope: ts.Node,
    defineCall: ts.CallExpression,
    inputs: Readonly<Record<string, ExtractedDescriptor>>,
): WarmupDeclaration {
    const inputLoopBounds = inputLoopBoundsFromDescriptors(inputs);
    const traced = new Map<ts.Node, WarmupDeclaration>();
    const lengths = new Map<ts.Node, WarmupDeclaration | null>();
    const everyBar = new Map<ts.Node, boolean>();
    /**
     * Nodes that another traced node is computed from. Their warmup is part of
     * its own, so a second term for them would only make the result longer.
     */
    const covered = new Set<ts.Node>();
    let reader: ts.Node | undefined;

    // ---- names -----------------------------------------------------------

    /** The declaration `id` refers to, when it is in the script itself. */
    function declarationOf(id: ts.Identifier): ts.Declaration | undefined {
        const symbol = ts.isShorthandPropertyAssignment(id.parent)
            ? checker.getShorthandAssignmentValueSymbol(id.parent)
            : checker.getSymbolAtLocation(id);
        const declaration = symbol?.declarations?.[0];
        return declaration?.getSourceFile() === sourceFile ? declaration : undefined;
    }

    /** Follow `const` aliases, parentheses and casts to the underlying expression. */
    function origin(expr: ts.Expression): ts.Expression {
        const seen = new Set<ts.Expression>();
        let current = unwrap(expr);
        while (ts.isIdentifier(current)) {
            const initializer = constInitializer(declarationOf(current));
            // `const a = b, b = a` is a type error, but must not hang the pass.
            if (initializer === undefined || seen.has(initializer)) break;
            seen.add(initializer);
            current = unwrap(initializer);
        }
        return current;
    }

    /** The `ComputeContext` member `expr` names, e.g. `bar` for `bar` or `ctx.bar`. */
    function contextRef(expr: ts.Expression): ContextRef | null {
        const node = origin(expr);
        if (ts.isPropertyAccessExpression(node)) return contextMember(node.expression, node.name);
        const declaration = ts.isIdentifier(node) ? declarationOf(node) : undefined;
        return declaration !== undefined && ts.isBindingElement(declaration)
            ? contextBinding(declaration)
            : null;
    }

    /** `ctx.<name>`, where `ctx` is the parameter of a `compute` function. */
    function contextMember(expr: ts.Expression, name: ts.MemberName): ContextRef | null {
        const base = origin(expr);
        const parameter = ts.isIdentifier(base) ? declarationOf(base) : undefined;
        return parameter !== undefined && ts.isParameter(parameter)
            ? computeRef(parameter, name.text)
            : null;
    }

    /** `{ <name> }` in the parameter of `compute`, or in `const { <name> } = ctx`. */
    function contextBinding(element: ts.BindingElement): ContextRef | null {
        const name = bindingKey(element);
        const owner = element.parent.parent;
        if (name === null) return null;
        if (ts.isParameter(owner)) return computeRef(owner, name);
        if (!ts.isVariableDeclaration(owner) || owner.initializer === undefined) return null;
        const base = origin(owner.initializer);
        const parameter = ts.isIdentifier(base) ? declarationOf(base) : undefined;
        return parameter !== undefined && ts.isParameter(parameter)
            ? computeRef(parameter, name)
            : null;
    }

    function computeRef(parameter: ts.ParameterDeclaration, name: string): ContextRef | null {
        const call = defineCallOf(parameter.parent);
        return call === null ? null : { name, own: call === defineCall };
    }

    /** The input `expr` reads: `inputs.len`, `inputs["len"]` or a destructured `len`. */
    function inputRef(expr: ts.Expression): InputRef | null {
        const node = origin(expr);
        if (ts.isPropertyAccessExpression(node)) return inputOf(node.expression, node.name.text);
        if (ts.isElementAccessExpression(node)) {
            const key = node.argumentExpression;
            return ts.isStringLiteralLike(key) ? inputOf(node.expression, key.text) : null;
        }
        const element = ts.isIdentifier(node) ? declarationOf(node) : undefined;
        if (element === undefined || !ts.isBindingElement(element)) return null;
        const key = bindingKey(element);
        const owner = element.parent.parent;
        if (key === null) return null;
        if (ts.isBindingElement(owner)) return inputRefOf(contextBinding(owner), key);
        return ts.isVariableDeclaration(owner) && owner.initializer !== undefined
            ? inputOf(owner.initializer, key)
            : null;
    }

    function inputOf(bag: ts.Expression, key: string): InputRef | null {
        return inputRefOf(contextRef(bag), key);
    }

    function isGlobalMath(expr: ts.Expression): boolean {
        return ts.isIdentifier(expr) && expr.text === "Math" && declarationOf(expr) === undefined;
    }

    // ---- lengths ---------------------------------------------------------

    /** A length as an expression over the inputs; `null` when nothing is known. */
    function lengthOf(expr: ts.Expression): WarmupDeclaration | null {
        return memoized(lengths, expr, null, () => {
            const length = readLength(expr);
            // Beyond this, sums lose precision and may overflow to a non-JSON value.
            return length !== null &&
                typeof length.offset === "number" &&
                !(Math.abs(length.offset) <= Number.MAX_SAFE_INTEGER)
                ? null
                : length;
        });
    }

    function readLength(expr: ts.Expression): WarmupDeclaration | null {
        const input = inputRef(expr);
        if (input !== null) {
            const kind = input.own ? inputs[input.key]?.kind : undefined;
            return kind === "int" || kind === "float"
                ? { offset: { op: "input", key: input.key }, complete: true }
                : null;
        }
        const node = origin(expr);
        if (ts.isNumericLiteral(node)) return { offset: Number(node.text), complete: true };
        if (ts.isPrefixUnaryExpression(node)) return readUnaryLength(node);
        if (ts.isBinaryExpression(node)) return readBinaryLength(node);
        if (
            ts.isCallExpression(node) &&
            ts.isPropertyAccessExpression(node.expression) &&
            isGlobalMath(node.expression.expression)
        ) {
            return readMathLength(node.expression.name.text, node.arguments);
        }
        return null;
    }

    function readUnaryLength(node: ts.PrefixUnaryExpression): WarmupDeclaration | null {
        const operand = lengthOf(node.operand);
        if (node.operator === ts.SyntaxKind.PlusToken) return operand;
        return node.operator === ts.SyntaxKind.MinusToken && isConstant(operand)
            ? { offset: 0 - operand.offset, complete: true }
            : null;
    }

    function readBinaryLength(node: ts.BinaryExpression): WarmupDeclaration | null {
        const left = lengthOf(node.left);
        const right = lengthOf(node.right);
        if (left === null || right === null) return null;
        const complete = left.complete && right.complete;
        switch (node.operatorToken.kind) {
            case ts.SyntaxKind.PlusToken:
                return { offset: addWarmup([left.offset, right.offset]), complete };
            case ts.SyntaxKind.MinusToken:
                return isConstant(right)
                    ? { offset: addWarmup([left.offset, -right.offset]), complete }
                    : null;
            case ts.SyntaxKind.AsteriskToken:
                if (isConstant(left)) return scaleLength(right, left.offset);
                return isConstant(right) ? scaleLength(left, right.offset) : null;
            case ts.SyntaxKind.SlashToken:
                return isConstant(left) && isConstant(right)
                    ? { offset: left.offset / right.offset, complete: true }
                    : null;
            default:
                return null;
        }
    }

    function scaleLength(length: WarmupDeclaration, by: number): WarmupDeclaration | null {
        return by >= 0 || isConstant(length)
            ? { offset: scaleWarmup(length.offset, by), complete: length.complete }
            : null;
    }

    function readMathLength(
        name: string,
        args: ReadonlyArray<ts.Expression>,
    ): WarmupDeclaration | null {
        if (name === "max") {
            // One known argument is enough for a lower bound.
            const known = args.map(lengthOf).filter((length) => length !== null);
            if (known.length === 0) return null;
            return {
                offset: maxWarmup(known.map(({ offset }) => offset)),
                complete: known.length === args.length && known.every(({ complete }) => complete),
            };
        }
        const [argument] = args;
        if (argument === undefined) return null;
        const length = lengthOf(argument);
        if (length === null) return null;
        const { offset, complete } = length;
        if (name !== "round" && name !== "ceil" && name !== "floor") return null;
        if (typeof offset === "number") return { offset: Math[name](offset), complete };
        if (isInteger(offset, inputs)) return length;
        // An expression cannot round. Take the most that rounding can add.
        if (!complete) return null;
        const most = { round: 0.5, ceil: 1, floor: 0 }[name];
        return { offset: addWarmup([offset, most]), complete };
    }

    // ---- series ----------------------------------------------------------

    /** Bars before the current one until the value of `expr` is warm. */
    function trace(expr: ts.Expression): WarmupDeclaration {
        const node = unwrap(expr);
        if (reader !== undefined && reader !== node) covered.add(node);
        return memoized(traced, node, UNKNOWN, () => {
            const outer = reader;
            reader = node;
            const warmup = limitWarmup(readTrace(node));
            reader = outer;
            return warmup;
        });
    }

    function readTrace(node: ts.Expression): WarmupDeclaration {
        const input = inputRef(node);
        if (input !== null) {
            // An external series has a warmup of its own that only its producer knows.
            const kind = input.own ? inputs[input.key]?.kind : undefined;
            return kind === undefined || kind === "external-series" ? UNKNOWN : COLD;
        }
        const context = contextRef(node);
        if (context !== null) return context.name === "inputs" ? UNKNOWN : COLD;
        if (ts.isIdentifier(node)) return traceIdentifier(node);
        if (ts.isPropertyAccessExpression(node)) return trace(node.expression);
        if (ts.isElementAccessExpression(node)) return traceElement(node);
        if (ts.isCallExpression(node)) return traceCall(node);
        if (ts.isBinaryExpression(node) && !isAssignment(node)) {
            return latest([node.left, node.right].map(trace));
        }
        if (ts.isConditionalExpression(node)) {
            return latest([node.condition, node.whenTrue, node.whenFalse].map(trace));
        }
        if (ts.isPrefixUnaryExpression(node) && !isIncrement(node.operator)) {
            return trace(node.operand);
        }
        return isLiteral(node) ? COLD : UNKNOWN;
    }

    function traceIdentifier(id: ts.Identifier): WarmupDeclaration {
        const declaration = declarationOf(id);
        // `NaN`, `undefined`, or a name imported from core.
        if (declaration === undefined || ts.isImportSpecifier(declaration)) return COLD;
        const initializer = constInitializer(declaration);
        if (initializer !== undefined) return trace(initializer);
        if (!ts.isBindingElement(declaration)) return UNKNOWN;
        // `const { macd } = ta.macd(...)`: a member is as warm as the whole result.
        let owner: ts.Node = declaration;
        while (ts.isBindingElement(owner)) {
            const context = contextBinding(owner);
            // `compute({ bar: { close } })`
            if (context !== null) return context.name === "inputs" ? UNKNOWN : COLD;
            owner = owner.parent.parent;
        }
        const source = constPatternInitializer(owner);
        return source === undefined ? UNKNOWN : trace(source);
    }

    function traceElement(node: ts.ElementAccessExpression): WarmupDeclaration {
        const base = trace(node.expression);
        // `ribbon["sma20"]` or `bar[inputs.source]` selects a member.
        if (!isSeries(node.expression)) return base;
        const back = historyDepth(node);
        return back === null
            ? { offset: base.offset, complete: false }
            : { offset: addWarmup([base.offset, back]), complete: base.complete };
    }

    /** The largest `N` of a `series[N]` read, or `null` when it is not a constant. */
    function historyDepth(node: ts.ElementAccessExpression): number | null {
        const index = node.argumentExpression;
        const length = lengthOf(index);
        // Input-bounded loops are left out: the runtime does not clamp an input
        // to its `max`.
        const depth = isConstant(length)
            ? length.offset
            : resolveIndexUpperBound(index, node, {
                  checker,
                  constEnv: collectConstNumberEnv(index, sourceFile),
              });
        return depth === null ? null : Math.max(0, depth);
    }

    function traceCall(node: ts.CallExpression): WarmupDeclaration {
        const name = resolveCalleeName(node, checker);
        if (name?.startsWith("ta.")) return traceTaCall(name, node);
        if (name === "request.security" || name === "request.lowerTf") {
            // Aligned to the main bars; a callback runs on another clock.
            return node.arguments.length > 1 ? UNKNOWN : COLD;
        }
        const pure =
            name?.startsWith("time.") ||
            name?.startsWith("session.") ||
            (ts.isPropertyAccessExpression(node.expression) &&
                isGlobalMath(node.expression.expression));
        return pure ? latest(node.arguments.map(trace)) : UNKNOWN;
    }

    function traceTaCall(name: string, node: ts.CallExpression): WarmupDeclaration {
        const rule = Object.hasOwn(TA_WARMUP, name) ? TA_WARMUP[name] : undefined;
        if (rule === undefined || node.arguments.some(ts.isSpreadElement)) return UNKNOWN;
        const sources = latest(
            rule.sources.flatMap((index) => {
                const source = node.arguments[index];
                return source === undefined ? [] : [trace(source)];
            }),
        );
        let complete = rule.bounded && sources.complete;
        const known = (length: WarmupDeclaration | null, least: number): WarmupExpr => {
            complete = complete && length?.complete === true;
            return length?.offset ?? least;
        };
        const args: TaArgs = {
            length: (index) => {
                const argument = node.arguments[index];
                return known(argument === undefined ? null : lengthOf(argument), 1);
            },
            option: (index, option, fallback, least = 1) => {
                const value = readOption(node.arguments[index], option);
                if (value === undefined) return fallback;
                return known(value === null ? null : lengthOf(value), least);
            },
            largestOption: (index, option, fallback) => {
                const value = readOption(node.arguments[index], option);
                if (value === undefined) return fallback;
                const list = value === null ? null : unwrap(value);
                if (list === null || !ts.isArrayLiteralExpression(list)) return known(null, 1);
                const elements = list.elements.map(lengthOf);
                const constants = elements.filter(isConstant).map(({ offset }) => offset);
                return known(
                    {
                        offset: Math.max(1, ...constants),
                        complete: constants.length === elements.length,
                    },
                    1,
                );
            },
            // `readZoneWarmup` matches `inputs` by name, so only the exported
            // script's own inputs may answer.
            zoneWarmup: () =>
                readZoneWarmup(
                    node,
                    checker,
                    sourceFile,
                    isInside(node, defineCall) ? inputLoopBounds : new Map(),
                ),
        };
        const own = rule.own(args);
        return {
            offset: addWarmup([sources.offset, typeof own === "number" ? Math.max(0, own) : own]),
            complete,
        };
    }

    /**
     * The value of an option: `undefined` when the runtime default applies,
     * `null` when the options are not a plain inline object literal.
     */
    function readOption(
        argument: ts.Expression | undefined,
        name: string,
    ): ts.Expression | null | undefined {
        if (argument === undefined || isUndefined(argument)) return undefined;
        const options = unwrap(argument);
        if (!ts.isObjectLiteralExpression(options)) return null;
        let value: ts.Expression | undefined;
        for (const property of options.properties) {
            if (ts.isShorthandPropertyAssignment(property)) {
                if (property.name.text === name) value = property.name;
                continue;
            }
            if (!ts.isPropertyAssignment(property)) return null;
            const key = property.name;
            if (!ts.isIdentifier(key) && !ts.isStringLiteralLike(key)) return null;
            if (key.text === name) value = property.initializer;
        }
        return value !== undefined && isUndefined(value) ? undefined : value;
    }

    function isUndefined(expr: ts.Expression): boolean {
        const node = unwrap(expr);
        return (
            ts.isIdentifier(node) && node.text === "undefined" && declarationOf(node) === undefined
        );
    }

    function isSeries(expr: ts.Expression): boolean {
        const type = checker.getTypeAtLocation(expr);
        return (
            type.getProperty("current") !== undefined &&
            checker.getIndexTypeOfType(type, ts.IndexKind.Number) !== undefined
        );
    }

    // ---- control flow ----------------------------------------------------

    /**
     * Whether `node` runs on every bar. A `ta.*` slot only advances when its call
     * runs, so behind a condition that changes with the data no bar count is
     * enough. A condition over inputs is the same on every bar.
     */
    function runsEveryBar(node: ts.Node): boolean {
        return memoized(everyBar, node, false, () => {
            let child = node;
            for (let parent = node.parent; parent !== undefined; parent = parent.parent) {
                if (ts.isFunctionLike(parent)) return defineCallOf(parent) !== null;
                if (ts.isBlock(parent) && !isReachedEveryBar(parent, child)) return false;
                if (ts.isCaseBlock(parent)) return false;
                const condition = conditionOf(parent, child);
                if (condition !== null && !isConstantCondition(condition)) return false;
                child = parent;
            }
            return false;
        });
    }

    /** `false` when an earlier statement of `block` leaves it on some bars only. */
    function isReachedEveryBar(block: ts.Block, statement: ts.Node): boolean {
        return block.statements.every((earlier) => {
            if (earlier.pos >= statement.pos) return true;
            return exitsIn(earlier).every(runsEveryBar);
        });
    }

    function isConstantCondition(expr: ts.Expression): boolean {
        const node = origin(expr);
        if (inputRef(node) !== null) return !isSeries(node);
        if (isLiteral(node)) return true;
        if (ts.isIdentifier(node)) return declarationOf(node) === undefined;
        if (ts.isPropertyAccessExpression(node)) {
            const view = contextRef(node.expression)?.name ?? "";
            // A closed bar is always confirmed, and slots advance on closed bars only.
            if (view === "barstate") return node.name.text === "isconfirmed";
            return CONSTANT_VIEWS.has(view);
        }
        if (ts.isPrefixUnaryExpression(node)) return isConstantCondition(node.operand);
        return (
            ts.isBinaryExpression(node) &&
            isConstantCondition(node.left) &&
            isConstantCondition(node.right)
        );
    }

    // ---- walk ------------------------------------------------------------

    /** The `ta.*` calls and history reads of the script. */
    const reads = new Set<ts.Expression>();
    const offsets: WarmupExpr[] = [];
    let complete = true;
    const contribute = (warmup: WarmupDeclaration): void => {
        complete = complete && warmup.complete;
        if (needsHistory(warmup.offset)) offsets.push(warmup.offset);
    };
    const visitedOutside = new Set<ts.Node>();

    const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node)) {
            const name = resolveCalleeName(node, checker);
            if (name === "request.security" && node.arguments.length > 1) {
                contribute(UNKNOWN);
                return;
            }
            visitCall(name, node);
        } else if (ts.isElementAccessExpression(node)) {
            if (isSeries(node.expression)) reads.add(node);
        } else if (ts.isIdentifier(node)) {
            visitOutside(node);
        }
        ts.forEachChild(node, visit);
    };

    function visitCall(name: string | null, node: ts.CallExpression): void {
        if (name?.startsWith("ta.")) {
            reads.add(node);
            if (!runsEveryBar(node)) contribute(UNKNOWN);
            return;
        }
        if (name === "state.array") {
            contribute({ offset: arrayDepth(node), complete: true });
            return;
        }
        if (name?.startsWith("state.")) {
            // A script can build its own recursive average in a slot.
            contribute(UNKNOWN);
            return;
        }
        if (!ts.isPropertyAccessExpression(node.expression)) return;
        const method = node.expression.name.text;
        if (method === "output") {
            // `<dependency>.output(...)`: the producer's own warmup is not read.
            contribute(UNKNOWN);
            return;
        }
        const slot = origin(node.expression.expression);
        if (!ts.isCallExpression(slot) || resolveCalleeName(slot, checker) !== "state.array") {
            return;
        }
        if (method === "clear") contribute(UNKNOWN);
        if (method === "push") {
            const pushed = latest(node.arguments.map(trace));
            contribute({
                offset: addWarmup([pushed.offset, arrayDepth(slot)]),
                complete: pushed.complete && runsEveryBar(node),
            });
        }
    }

    /** `K - 1` for `state.array(K)`; `runStateArrayCapacity` rejects a dynamic `K`. */
    function arrayDepth(call: ts.CallExpression): number {
        const [capacity] = call.arguments;
        const length = capacity === undefined ? null : lengthOf(capacity);
        return isConstant(length) ? Math.max(0, length.offset - 1) : 0;
    }

    /** Follow a helper that is declared in the file but outside `scope`. */
    function visitOutside(id: ts.Identifier): void {
        const declaration = declarationOf(id);
        if (declaration === undefined || isInside(declaration, scope)) return;
        if (visitedOutside.has(declaration)) return;
        visitedOutside.add(declaration);
        const isScript =
            ts.isVariableDeclaration(declaration) &&
            declaration.initializer !== undefined &&
            ts.isCallExpression(declaration.initializer) &&
            resolveCalleeName(declaration.initializer, checker)?.startsWith("define");
        // Another script of the file: only its `.output(...)` matters here.
        if (!isScript) visit(declaration);
    }

    visit(scope);
    for (const read of reads) {
        const warmup = trace(read);
        complete = complete && warmup.complete;
    }
    for (const read of reads) if (!covered.has(read)) contribute(trace(read));
    const { offset, complete: withinLimit } = limitWarmup({
        offset: maxWarmup(offsets),
        complete: true,
    });
    return Object.freeze({ offset, complete: complete && withinLimit });
}

/** A constant `0` adds nothing to a maximum: no valid length makes the others negative. */
function needsHistory(offset: WarmupExpr): boolean {
    return typeof offset !== "number" || offset > 0;
}

/** The warmup of a value computed from all of `parts`. */
function latest(parts: ReadonlyArray<WarmupDeclaration>): WarmupDeclaration {
    return {
        offset: maxWarmup(parts.map(({ offset }) => offset).filter(needsHistory)),
        complete: parts.every(({ complete }) => complete),
    };
}

/** `pending` answers a node that is reached again while it is being computed. */
function memoized<T>(cache: Map<ts.Node, T>, node: ts.Node, pending: T, compute: () => T): T {
    const known = cache.get(node);
    if (known !== undefined) return known;
    cache.set(node, pending);
    const value = compute();
    cache.set(node, value);
    return value;
}

function inputRefOf(bag: ContextRef | null, key: string): InputRef | null {
    return bag?.name === "inputs" ? { key, own: bag.own } : null;
}

function isConstant(
    length: WarmupDeclaration | null,
): length is Readonly<{ offset: number; complete: boolean }> {
    return length?.complete === true && typeof length.offset === "number";
}

function isInteger(
    expr: WarmupExpr,
    inputs: Readonly<Record<string, ExtractedDescriptor>>,
): boolean {
    if (typeof expr === "number") return Number.isInteger(expr);
    if (expr.op === "input") return inputs[expr.key]?.kind === "int";
    if (expr.op === "mul") return Number.isInteger(expr.by) && isInteger(expr.arg, inputs);
    return expr.args.every((arg) => isInteger(arg, inputs));
}

function unwrap(expr: ts.Expression): ts.Expression {
    let current = expr;
    while (
        ts.isParenthesizedExpression(current) ||
        ts.isAsExpression(current) ||
        ts.isSatisfiesExpression(current) ||
        ts.isNonNullExpression(current)
    ) {
        current = current.expression;
    }
    return current;
}

/** The initializer of `const <name> = ...`. */
function constInitializer(declaration: ts.Node | undefined): ts.Expression | undefined {
    return declaration !== undefined &&
        ts.isVariableDeclaration(declaration) &&
        ts.isIdentifier(declaration.name)
        ? constPatternInitializer(declaration)
        : undefined;
}

/** The initializer of a `const` declaration, destructuring included. */
function constPatternInitializer(declaration: ts.Node): ts.Expression | undefined {
    return ts.isVariableDeclaration(declaration) &&
        (ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const) !== 0
        ? declaration.initializer
        : undefined;
}

/** The property a binding element reads; `null` when it is not exactly one. */
function bindingKey(element: ts.BindingElement): string | null {
    if (element.dotDotDotToken !== undefined || element.initializer !== undefined) return null;
    const key = element.propertyName ?? element.name;
    return ts.isIdentifier(key) || ts.isStringLiteralLike(key) ? key.text : null;
}

/** The `define*({ compute })` call that `fn` is the `compute` of. */
function defineCallOf(fn: ts.Node): ts.CallExpression | null {
    const property = ts.isMethodDeclaration(fn) ? fn : fn.parent;
    if (!ts.isMethodDeclaration(property) && !ts.isPropertyAssignment(property)) return null;
    if (!ts.isIdentifier(property.name) || property.name.text !== "compute") return null;
    const call = property.parent.parent;
    return ts.isCallExpression(call) ? call : null;
}

/** The condition under which `parent` evaluates `child`; `null` when it always does. */
function conditionOf(parent: ts.Node, child: ts.Node): ts.Expression | null {
    if (ts.isIfStatement(parent)) return child === parent.expression ? null : parent.expression;
    if (ts.isConditionalExpression(parent)) {
        return child === parent.condition ? null : parent.condition;
    }
    return ts.isBinaryExpression(parent) && isShortCircuit(parent) && child === parent.right
        ? parent.left
        : null;
}

function isShortCircuit({ operatorToken: { kind } }: ts.BinaryExpression): boolean {
    return (
        kind === ts.SyntaxKind.AmpersandAmpersandToken ||
        kind === ts.SyntaxKind.BarBarToken ||
        kind === ts.SyntaxKind.QuestionQuestionToken
    );
}

/**
 * The statements in `node` that can skip what follows it: `return`, `throw` and
 * a labelled `break`, not those of functions inside it.
 */
function exitsIn(node: ts.Node): ReadonlyArray<ts.Statement> {
    if (ts.isReturnStatement(node) || ts.isThrowStatement(node)) return [node];
    if (ts.isBreakStatement(node) && node.label !== undefined) return [node];
    if (ts.isFunctionLike(node)) return [];
    const found: ts.Statement[] = [];
    ts.forEachChild(node, (child) => {
        found.push(...exitsIn(child));
    });
    return found;
}

function isAssignment({ operatorToken: { kind } }: ts.BinaryExpression): boolean {
    return kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment;
}

function isIncrement(operator: ts.PrefixUnaryOperator): boolean {
    return operator === ts.SyntaxKind.PlusPlusToken || operator === ts.SyntaxKind.MinusMinusToken;
}

function isLiteral(node: ts.Expression): boolean {
    return (
        ts.isNumericLiteral(node) ||
        ts.isStringLiteralLike(node) ||
        node.kind === ts.SyntaxKind.TrueKeyword ||
        node.kind === ts.SyntaxKind.FalseKeyword ||
        node.kind === ts.SyntaxKind.NullKeyword
    );
}

function isInside(node: ts.Node, ancestor: ts.Node): boolean {
    return node.pos >= ancestor.pos && node.end <= ancestor.end;
}

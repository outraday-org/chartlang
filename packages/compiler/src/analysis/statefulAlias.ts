// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { StatefulPrimitiveEntry } from "@invinite-org/chartlang-core";
import ts from "typescript";

import { type CompileDiagnostic, createDiagnostic } from "../diagnostics.js";
import {
    isCoreRootSymbol,
    resolveCalleeName,
    resolveCoreSymbolForElementAccess,
    resolveCoreSymbolName,
} from "../transformers/resolveCallee.js";
import { isTransparent, unwrap } from "./unwrapExpression.js";

/**
 * Reject every use of a slot-backed primitive (`ta.sma`, `plot`,
 * `state.tick.float`, ...) or of a namespace that holds one (`ta`, `draw`,
 * `state`, `state.tick`, `request`, `order`) other than the direct call
 * `ta.sma(...)`. Slot-id injection and every `ta.*` analysis (lookback,
 * warmup, loop check) recognise calls by that spelling, so a call through
 * `const { sma } = ta` or `const s = ta.sma` would silently get neither.
 *
 * Emits `stateful-primitive-alias`, or `stateful-call-element-access` for a
 * call through element access that the callsite-id transformer cannot see
 * (`state.tick["float"](0)`). Its own form (`ta["ema"](...)`) stays with the
 * transformer. Stateless entries (`ta.nz`, `time.*`, `order.position`) may be
 * aliased: they own no slot. Two forms that reach a stateful call correctly are
 * allowed: handing `{ ta }` to a parameter typed as the context, and a `const`
 * alias of a namespace that only ever reads stateless members.
 *
 * Names resolve by checker symbol and by the `ComputeContext` type, so
 * `(ctx) => ctx.ta.sma(...)` is caught and a user's own `plot` is not. A value
 * typed `any` cannot be followed.
 *
 * @since 1.21
 * @stable
 * @example
 *     // const diagnostics = runStatefulAlias(
 *     //     sourceFile, checker, "demo.chart.ts", STATEFUL_PRIMITIVES_BY_NAME,
 *     // );
 *     const fn: typeof runStatefulAlias = runStatefulAlias;
 *     void fn;
 */
export function runStatefulAlias(
    sourceFile: ts.SourceFile,
    checker: ts.TypeChecker,
    sourcePath: string,
    statefulByName: ReadonlyMap<string, StatefulPrimitiveEntry>,
): ReadonlyArray<CompileDiagnostic> {
    const diagnostics: CompileDiagnostic[] = [];
    const namespaces = slotNamespaces(statefulByName);
    const isSlot = (name: string): boolean => statefulByName.get(name)?.slot === true;

    const report = (
        node: ts.Node,
        code: "stateful-primitive-alias" | "stateful-call-element-access",
        message: string,
    ): void => {
        diagnostics.push(
            createDiagnostic({
                severity: "error",
                code,
                message,
                file: sourcePath,
                node,
                sourceFile,
            }),
        );
    };

    const reportAlias = (node: ts.Node, name: string): void => {
        const call = namespaces.has(name) ? `${name}.<name>(...)` : `${name}(...)`;
        report(
            node,
            "stateful-primitive-alias",
            `\`${name}\` cannot be aliased, destructured, passed around or called through another object: the compiler only recognises stateful calls spelled \`${call}\`.`,
        );
    };

    /** The registry spelling of an expression (`ta`, `ta.sma`, `ta.*` for a computed member). */
    const qualify = (expression: ts.Expression): string | null => {
        const node = unwrap(expression);
        if (ts.isIdentifier(node)) {
            const name = resolveCoreSymbolName(checker, node);
            // `import * as core`: the module symbol's name is its quoted specifier.
            return name === null || name.startsWith('"') ? null : name;
        }
        if (!ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node)) {
            return null;
        }
        const member = memberName(node);
        const base = qualify(node.expression);
        if (base !== null) return `${base}.${member ?? "*"}`;
        if (member === null) return null;
        const property = checker.getTypeAtLocation(node.expression).getProperty(member);
        return property !== undefined && isCoreRootSymbol(property) ? member : null;
    };

    /** `const { sma } = ta`, with `namespace` the registry spelling of the source. */
    const checkNamespacePattern = (pattern: ts.ObjectBindingPattern, namespace: string): void => {
        for (const element of pattern.elements) {
            const key = element.dotDotDotToken === undefined ? bindingKey(element) : null;
            if (key === null) {
                reportAlias(element, namespace);
                continue;
            }
            const name = `${namespace}.${key}`;
            if (namespaces.has(name) && ts.isObjectBindingPattern(element.name)) {
                checkNamespacePattern(element.name, name);
            } else if (namespaces.has(name) || isSlot(name)) {
                reportAlias(element, name);
            }
        }
    };

    /** `({ ta: { sma } }) => ...`: a namespace taken apart inside a context pattern. */
    const checkContextPattern = (pattern: ts.ObjectBindingPattern): void => {
        const type = checker.getTypeAtLocation(pattern);
        for (const element of pattern.elements) {
            if (!ts.isObjectBindingPattern(element.name)) continue;
            const key = bindingKey(element);
            if (key === null || !namespaces.has(key)) continue;
            const property = type.getProperty(key);
            if (property !== undefined && isCoreRootSymbol(property)) {
                checkNamespacePattern(element.name, key);
            }
        }
    };

    const checkReference = (
        node: ts.Identifier | ts.PropertyAccessExpression | ts.ElementAccessExpression,
        name: string,
    ): boolean => {
        // `void ta;` only marks a name as used.
        if (ts.isVoidExpression(node.parent)) return true;
        const computed = name.endsWith(".*") && namespaces.has(name.slice(0, -2));
        if (namespaces.has(name)) {
            if (isAccessTarget(node)) return true;
            reportAlias(node, name);
            return false;
        }
        if (!computed && !isSlot(name)) return true;
        const { parent } = node;
        if (ts.isCallExpression(parent) && parent.expression === node) {
            if (resolveCalleeName(parent, checker) === name) return true;
            if (ts.isElementAccessExpression(node)) {
                // `ta["ema"](...)` is the transformer's own diagnostic.
                const owner = resolveCoreSymbolForElementAccess(node, checker);
                if (owner !== null && !owner.startsWith('"')) return true;
                const target = name.slice(0, name.lastIndexOf("."));
                report(
                    node,
                    "stateful-call-element-access",
                    `Element-access calls on the \`${target}\` namespace bypass callsite-id injection. Use the property-access form (\`${target}.<name>(...)\`).`,
                );
                return false;
            }
        }
        reportAlias(node, computed ? name.slice(0, -2) : name);
        return false;
    };

    /** `helper({ ta })` where the parameter is typed as the context, so calls resolve there. */
    const isTypedContextArgument = (node: ts.ShorthandPropertyAssignment): boolean => {
        const literal = node.parent;
        if (!ts.isCallExpression(literal.parent)) return false;
        const property = checker.getContextualType(literal)?.getProperty(node.name.text);
        return property !== undefined && isCoreRootSymbol(property);
    };

    /** `const t = ta` whose every use is a stateless member such as `t.nz(x)`. */
    const isStatelessAlias = (
        node: ts.VariableDeclaration,
        alias: ts.Identifier,
        namespace: string,
    ): boolean => {
        if ((ts.getCombinedNodeFlags(node) & ts.NodeFlags.Const) === 0) return false;
        const symbol = checker.getSymbolAtLocation(alias);
        let uses = 0;
        const isStatelessUse = (use: ts.Identifier): boolean => {
            const { parent } = use;
            uses += 1;
            if (!ts.isPropertyAccessExpression(parent) || parent.expression !== use) return false;
            const member = `${namespace}.${parent.name.text}`;
            return !namespaces.has(member) && !isSlot(member);
        };
        const onlyStatelessUses = (child: ts.Node): boolean => {
            if (ts.isShorthandPropertyAssignment(child)) {
                return checker.getShorthandAssignmentValueSymbol(child) !== symbol;
            }
            if (ts.isIdentifier(child) && child !== alias) {
                if (checker.getSymbolAtLocation(child) === symbol) return isStatelessUse(child);
            }
            return ts.forEachChild(child, (next) => !onlyStatelessUses(next) || undefined) !== true;
        };
        // An exported alias has uses this file cannot see.
        const statement = node.parent.parent;
        const exported =
            ts.isVariableStatement(statement) &&
            statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) === true;
        return !exported && onlyStatelessUses(sourceFile) && uses > 0;
    };

    const visit = (node: ts.Node): void => {
        if (ts.isTypeNode(node) || ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
            return;
        }
        if (ts.isBindingElement(node)) {
            // The names a pattern declares are not references.
            if (!ts.isIdentifier(node.name)) visit(node.name);
            if (node.initializer !== undefined) visit(node.initializer);
            return;
        }
        if (ts.isObjectBindingPattern(node)) checkContextPattern(node);
        if (
            ts.isVariableDeclaration(node) &&
            ts.isObjectBindingPattern(node.name) &&
            node.initializer !== undefined
        ) {
            const source = qualify(node.initializer);
            if (source !== null && namespaces.has(source)) {
                checkNamespacePattern(node.name, source);
                visit(node.name);
                return;
            }
        }
        if (
            ts.isVariableDeclaration(node) &&
            ts.isIdentifier(node.name) &&
            node.initializer !== undefined
        ) {
            const source = qualify(node.initializer);
            if (
                source !== null &&
                namespaces.has(source) &&
                isStatelessAlias(node, node.name, source)
            ) {
                return;
            }
        }
        if (ts.isShorthandPropertyAssignment(node)) {
            if (isTypedContextArgument(node)) return;
            const name = resolveCoreSymbolName(
                checker,
                node.name,
                checker.getShorthandAssignmentValueSymbol(node),
            );
            if (name !== null && (namespaces.has(name) || isSlot(name))) reportAlias(node, name);
            return;
        }
        if (
            ts.isIdentifier(node) ||
            ts.isPropertyAccessExpression(node) ||
            ts.isElementAccessExpression(node)
        ) {
            const name = qualify(node);
            if (name !== null && !checkReference(node, name)) return;
            if (ts.isPropertyAccessExpression(node)) {
                visit(node.expression);
                return;
            }
        }
        ts.forEachChild(node, visit);
    };

    ts.forEachChild(sourceFile, visit);
    return Object.freeze(diagnostics.slice());
}

/** Every dotted prefix of a slot-backed name: `state.tick.float` gives `state` and `state.tick`. */
function slotNamespaces(
    statefulByName: ReadonlyMap<string, StatefulPrimitiveEntry>,
): ReadonlySet<string> {
    const namespaces = new Set<string>();
    for (const { name, slot } of statefulByName.values()) {
        if (!slot) continue;
        for (let dot = name.indexOf("."); dot !== -1; dot = name.indexOf(".", dot + 1)) {
            namespaces.add(name.slice(0, dot));
        }
    }
    return namespaces;
}

/** Whether `node`, wrappers aside, is the object of a member access. */
function isAccessTarget(node: ts.Node): boolean {
    let current = node;
    while (isTransparent(current.parent)) current = current.parent;
    const { parent } = current;
    return (
        (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) &&
        parent.expression === current
    );
}

function memberName(node: ts.PropertyAccessExpression | ts.ElementAccessExpression): string | null {
    if (ts.isPropertyAccessExpression(node)) return node.name.text;
    const argument = node.argumentExpression;
    return ts.isStringLiteralLike(argument) ? argument.text : null;
}

/** The property a binding element reads, or `null` when it is computed. */
function bindingKey(element: ts.BindingElement): string | null {
    const key = element.propertyName ?? element.name;
    return ts.isIdentifier(key) || ts.isStringLiteralLike(key) ? key.text : null;
}

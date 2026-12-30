// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import ts from "typescript";

import { unwrap } from "./unwrapExpression.js";

/** Methods that change the array, map or set they are called on. */
const MUTATORS = new Set([
    "add",
    "clear",
    "copyWithin",
    "delete",
    "fill",
    "pop",
    "push",
    "reverse",
    "set",
    "shift",
    "sort",
    "splice",
    "unshift",
]);

/**
 * What a script does with its own bindings.
 *
 * @since 1.21
 * @stable
 * @example
 *     // `let { len } = inputs; len = 100;` -> `assigned` holds the binding of `len`
 *     declare const writes: ScriptWrites;
 *     void writes.assigned.size;
 */
export type ScriptWrites = Readonly<{
    /** Bindings that get another value after their declaration. */
    assigned: ReadonlySet<ts.Declaration>;
    /** Bindings whose array, object, map or set is written to. */
    mutated: ReadonlySet<ts.Declaration>;
    /** Every use of a binding, its declaration included. */
    references: ReadonlyMap<ts.Declaration, ReadonlyArray<ts.Identifier>>;
}>;

/**
 * Collect the writes to, and uses of, every binding of a file. `declarationOf`
 * answers the declaration a name refers to, or `undefined` for a foreign one.
 *
 * @since 1.21
 * @stable
 * @example
 *     // const { assigned } = collectWrites(sourceFile, declarationOf);
 *     const fn: typeof collectWrites = collectWrites;
 *     void fn;
 */
export function collectWrites(
    sourceFile: ts.SourceFile,
    declarationOf: (id: ts.Identifier) => ts.Declaration | undefined,
): ScriptWrites {
    const assigned = new Set<ts.Declaration>();
    const mutated = new Set<ts.Declaration>();
    const references = new Map<ts.Declaration, ts.Identifier[]>();

    const mark = (id: ts.Node, into: Set<ts.Declaration>): void => {
        const declaration = ts.isIdentifier(id) ? declarationOf(id) : undefined;
        if (declaration !== undefined) into.add(declaration);
    };
    /** `target` is on the left of an assignment, possibly a pattern. */
    const assign = (target: ts.Expression): void => {
        const node = unwrap(target);
        if (ts.isArrayLiteralExpression(node)) {
            node.elements.forEach(assign);
        } else if (ts.isObjectLiteralExpression(node)) {
            for (const property of node.properties) {
                if (ts.isShorthandPropertyAssignment(property)) mark(property.name, assigned);
                else if (ts.isPropertyAssignment(property)) assign(property.initializer);
                else if (ts.isSpreadAssignment(property)) assign(property.expression);
            }
        } else if (ts.isSpreadElement(node)) {
            assign(node.expression);
        } else if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
            mark(rootOf(node), mutated);
        } else {
            // `[a = 1] = ...`: the default is an assignment the walk visits itself.
            mark(node, assigned);
        }
    };
    const visit = (node: ts.Node): void => {
        if (ts.isIdentifier(node)) {
            const declaration = declarationOf(node);
            if (declaration !== undefined) {
                const uses = references.get(declaration);
                if (uses === undefined) references.set(declaration, [node]);
                else uses.push(node);
            }
        } else if (ts.isBinaryExpression(node)) {
            if (isAssignmentToken(node.operatorToken.kind)) assign(node.left);
        } else if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
            if (isIncrementToken(node.operator)) assign(node.operand);
        } else if (ts.isForOfStatement(node) || ts.isForInStatement(node)) {
            if (!ts.isVariableDeclarationList(node.initializer)) assign(node.initializer);
        } else if (
            ts.isCallExpression(node) &&
            ts.isPropertyAccessExpression(node.expression) &&
            MUTATORS.has(node.expression.name.text)
        ) {
            mark(rootOf(node.expression), mutated);
        }
        ts.forEachChild(node, visit);
    };
    visit(sourceFile);
    return { assigned, mutated, references };
}

/**
 * Whether an operator writes to its left operand: `=`, `+=`, `&&=`, ...
 *
 * @since 1.21
 * @stable
 * @example
 *     isAssignmentToken(ts.SyntaxKind.PlusEqualsToken); // true
 */
export function isAssignmentToken(kind: ts.SyntaxKind): boolean {
    return kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment;
}

/**
 * Whether a unary operator is `++` or `--`.
 *
 * @since 1.21
 * @stable
 * @example
 *     isIncrementToken(ts.SyntaxKind.PlusPlusToken); // true
 */
export function isIncrementToken(operator: ts.SyntaxKind): boolean {
    return operator === ts.SyntaxKind.PlusPlusToken || operator === ts.SyntaxKind.MinusMinusToken;
}

/** `a` in `a.b[0].c`. */
function rootOf(expr: ts.Expression): ts.Expression {
    let node = unwrap(expr);
    while (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
        node = unwrap(node.expression);
    }
    return node;
}

// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import ts from "typescript";

/**
 * Whether `node` only wraps an expression without changing its value:
 * parentheses, `as`, `satisfies`, `!` and `<T>x`.
 *
 * @since 1.21
 * @stable
 * @example
 *     // isTransparent(node); // true for the node of `(ta)` or `ta as Ta`
 *     const fn: typeof isTransparent = isTransparent;
 *     void fn;
 */
export function isTransparent(
    node: ts.Node,
): node is
    | ts.ParenthesizedExpression
    | ts.AsExpression
    | ts.NonNullExpression
    | ts.SatisfiesExpression
    | ts.TypeAssertion {
    return (
        ts.isParenthesizedExpression(node) ||
        ts.isAsExpression(node) ||
        ts.isNonNullExpression(node) ||
        ts.isSatisfiesExpression(node) ||
        ts.isTypeAssertionExpression(node)
    );
}

/**
 * The expression inside every transparent wrapper of `expression`.
 *
 * @since 1.21
 * @stable
 * @example
 *     // unwrap(node); // `ta` for `(ta as Ta)!`
 *     const fn: typeof unwrap = unwrap;
 *     void fn;
 */
export function unwrap(expression: ts.Expression): ts.Expression {
    let current = expression;
    while (isTransparent(current)) current = current.expression;
    return current;
}

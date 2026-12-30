// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { WarmupDeclaration, WarmupExpr } from "@invinite-org/chartlang-core";

/** Largest expression, in nodes, a manifest may carry. */
const MAX_NODES = 64;

type Term = Readonly<{ by: number; atom: WarmupExpr }>;

/** `constant + sum(by * atom)`, where an atom is an `input` or a `max`. */
type LinearForm = Readonly<{ constant: number; terms: ReadonlyMap<string, Term> }>;

function toLinear(exprs: ReadonlyArray<WarmupExpr>, by = 1): LinearForm {
    let constant = 0;
    const terms = new Map<string, Term>();
    const visit = (expr: WarmupExpr, factor: number): void => {
        if (typeof expr === "number") {
            constant += expr * factor;
        } else if (expr.op === "add") {
            for (const arg of expr.args) visit(arg, factor);
        } else if (expr.op === "mul") {
            visit(expr.arg, factor * expr.by);
        } else if (factor !== 0) {
            const key = JSON.stringify(expr);
            terms.set(key, { by: (terms.get(key)?.by ?? 0) + factor, atom: expr });
        }
    };
    for (const expr of exprs) visit(expr, by);
    return { constant, terms };
}

function byText(a: string, b: string): number {
    return a < b ? -1 : Number(a > b);
}

function fromLinear({ constant, terms }: LinearForm): WarmupExpr {
    const args: WarmupExpr[] = [...terms]
        .sort(([a], [b]) => byText(a, b))
        .map(([, { by, atom }]) => (by === 1 ? atom : { op: "mul", by, arg: atom }));
    const [only] = args;
    if (only === undefined) return constant;
    if (constant !== 0) args.push(constant);
    return args.length === 1 ? only : { op: "add", args };
}

/**
 * The sum of `exprs` in normal form: constants folded, equal terms merged,
 * arguments in a fixed order with the constant last.
 *
 * @since 1.20
 * @stable
 * @example
 *     addWarmup([{ op: "input", key: "len" }, 3, -4]);
 *     // { op: "add", args: [{ op: "input", key: "len" }, -1] }
 */
export function addWarmup(exprs: ReadonlyArray<WarmupExpr>): WarmupExpr {
    return fromLinear(toLinear(exprs));
}

/**
 * `expr` times the constant `by >= 0`, in the normal form of `addWarmup`.
 *
 * @since 1.20
 * @stable
 * @example
 *     scaleWarmup({ op: "input", key: "len" }, 2);
 *     // { op: "mul", by: 2, arg: { op: "input", key: "len" } }
 */
export function scaleWarmup(expr: WarmupExpr, by: number): WarmupExpr {
    return fromLinear(toLinear([expr], by));
}

/**
 * The largest of `exprs`, `0` when empty. Nested `max` is flattened, and of the
 * arguments that differ only in their constant the largest remains.
 *
 * @since 1.20
 * @stable
 * @example
 *     maxWarmup([19, { op: "input", key: "len" }, 13]);
 *     // { op: "max", args: [{ op: "input", key: "len" }, 19] }
 */
export function maxWarmup(exprs: ReadonlyArray<WarmupExpr>): WarmupExpr {
    const largest = new Map<string, LinearForm>();
    const visit = (expr: WarmupExpr): void => {
        if (typeof expr !== "number" && expr.op === "max") {
            for (const arg of expr.args) visit(arg);
            return;
        }
        const form = toLinear([expr]);
        const variablePart = JSON.stringify(fromLinear({ constant: 0, terms: form.terms }));
        const known = largest.get(variablePart);
        if (known === undefined || form.constant > known.constant) largest.set(variablePart, form);
    };
    for (const expr of exprs) visit(expr);
    const args = [...largest.values()]
        .map(fromLinear)
        .sort(
            (a, b) =>
                Number(typeof a === "number") - Number(typeof b === "number") ||
                byText(JSON.stringify(a), JSON.stringify(b)),
        );
    const [only] = args;
    if (only === undefined) return 0;
    return args.length === 1 ? only : { op: "max", args };
}

function countNodes(expr: WarmupExpr): number {
    if (typeof expr === "number" || expr.op === "input") return 1;
    if (expr.op === "mul") return 1 + countNodes(expr.arg);
    return expr.args.reduce<number>((sum, arg) => sum + countNodes(arg), 1);
}

/** The value of `expr` when every input is `0`; no valid length is smaller. */
function constantLowerBound(expr: WarmupExpr): number {
    if (typeof expr === "number") return expr;
    if (expr.op === "input") return 0;
    if (expr.op === "mul") return expr.by * constantLowerBound(expr.arg);
    const values = expr.args.map(constantLowerBound);
    return expr.op === "max" ? Math.max(...values) : values.reduce((a, b) => a + b, 0);
}

/**
 * Replace an expression of more than 64 nodes with its constant lower bound,
 * marked incomplete, so a manifest stays small and never nests deeper than
 * `resolveWarmup` reads.
 *
 * @since 1.20
 * @stable
 * @example
 *     limitWarmup({ offset: 19, complete: true }); // unchanged
 */
export function limitWarmup(warmup: WarmupDeclaration): WarmupDeclaration {
    if (countNodes(warmup.offset) <= MAX_NODES) return warmup;
    return { offset: Math.max(0, constantLowerBound(warmup.offset)), complete: false };
}

// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

// `export default <expr>;` — the form a hand-written / unbundled source uses.
const EXPORT_DEFAULT_RE = /^\s*export\s+default\s+/m;
const EXPORT_DEFAULT_GLOBAL_RE = /^\s*export\s+default\s+/gm;

// `export { <ident> as default, <ident>, ... };` — esbuild's bundled form, on
// one line or several. esbuild hoists every export of the module into this one
// clause, so a multi-export file lists its named exports here and a composition
// lists `__dependencies`. Only a clause made of plain specifiers matches. esbuild
// escapes non-ASCII names (`größe` is `gr\\u00F6\\u00DFe`).
const NAME = "(?:[\\w$]|\\\\u[0-9A-Fa-f]{4}|\\\\u\\{[0-9A-Fa-f]+\\})+";
const SPECIFIER = `${NAME}(?:\\s+as\\s+${NAME})?`;
const EXPORT_CLAUSE_GLOBAL_RE = new RegExp(
    `^\\s*export\\s*\\{\\s*(${SPECIFIER}(?:\\s*,\\s*${SPECIFIER})*)\\s*,?\\s*\\}\\s*;?`,
    "gm",
);

const EXPORT_MANIFEST_RE = /^\s*export\s+const\s+__manifest\s*=/m;

// `export const __dependencies = [...];` — §22.10 indicator-composition
// private-dep sidecar from the compiler's `formatDependenciesAssignment`
// emitter. Same shape as `__manifest`; rewrites to the host-realm-visible
// `globalThis.__chartlang_compiled_dependencies` slot.
const EXPORT_DEPENDENCIES_RE = /^\s*export\s+const\s+__dependencies\s*=/m;

// `export const <name> = ...;` — every other named const export. Drives
// the §22.10 multi-export sibling capture. Anchored to start-of-line so
// it never matches `var foo = "export const X = 1"` string literals.
// The reserved sidecar exports (`__manifest`, `__dependencies`) are
// rewritten by their dedicated patterns *before* this one runs, so the
// generic named-export rewrite never sees them in practice.
const EXPORT_NAMED_CONST_GLOBAL_RE = /^(\s*)export\s+const\s+([A-Za-z_$][\w$]*)\s*=/gm;

type Specifier = Readonly<{ local: string; exported: string }>;

function specifiersOf(list: string): ReadonlyArray<Specifier> {
    return list.split(",").map((specifier) => {
        const names = specifier.trim().split(/\s+as\s+/);
        return { local: names[0], exported: names[names.length - 1] };
    });
}

/**
 * The left-hand side that hands one export to the dispatcher. `name` is an
 * identifier as the module spells it, so it is a valid string literal between
 * quotes, escapes included.
 */
function exportTarget(name: string): string {
    if (name === "default") return "globalThis.__chartlang_compiled_default";
    if (name === "__dependencies") return "globalThis.__chartlang_compiled_dependencies";
    return `(globalThis.__chartlang_compiled_named = globalThis.__chartlang_compiled_named || {})["${name}"]`;
}

/**
 * Rewrites a compiled ESM module source so the QuickJS dispatcher can capture
 * the default export and optional `__manifest` const into known globals. The
 * matchers are anchored to the start of a line (`/m` flag) so occurrences
 * inside string literals or block comments mid-file are left alone.
 *
 * Two default-export forms are recognised: the literal
 * `export default <expr>;` produced by hand-written sources and test
 * fixtures, and the renamed form `export { <ident> as default };` produced
 * by `esbuild`'s `bundle: true` output (and emitted by the chartlang
 * compiler's `bundle.ts`). The clause may list named exports and
 * `__dependencies` next to the default. Bundled output is the production path; the
 * literal form keeps unit-test fixtures readable.
 *
 * Throws if the module declares zero or more than one default-export
 * statement (across both forms) — the dispatcher relies on exactly one
 * default-export site so the `globalThis.__chartlang_compiled_default` slot
 * is unambiguous.
 *
 * @since 0.5
 * @internal
 * @stable
 * @example
 *     const out = moduleSourceToScript("export default { compute };");
 *     void out;
 */
export function moduleSourceToScript(source: string): string {
    const literalCount = (source.match(EXPORT_DEFAULT_GLOBAL_RE) ?? []).length;
    const clauses = [...source.matchAll(EXPORT_CLAUSE_GLOBAL_RE)];
    const renamedCount = clauses
        .flatMap((match) => specifiersOf(match[1]))
        .filter(({ exported }) => exported === "default").length;
    const total = literalCount + renamedCount;
    if (total === 0) {
        throw new Error("compiled module did not declare an export default");
    }
    if (total > 1) {
        throw new Error("compiled module declared multiple export default statements");
    }

    let out = source;
    // esbuild's clause is the last one. A line that looks like a clause before
    // it is text of the script, in a template literal, and stays as it is.
    const clause = clauses.at(-1);
    if (clause !== undefined) {
        const assignments = specifiersOf(clause[1])
            .map(({ local, exported }) => `${exportTarget(exported)} = ${local};`)
            .join("\n");
        out = `${out.slice(0, clause.index)}${assignments}${out.slice(clause.index + clause[0].length)}`;
    }
    out = out.replace(EXPORT_DEFAULT_RE, "globalThis.__chartlang_compiled_default = ");
    out = out.replace(EXPORT_MANIFEST_RE, "globalThis.__chartlang_compiled_manifest =");
    out = out.replace(EXPORT_DEPENDENCIES_RE, "globalThis.__chartlang_compiled_dependencies =");
    // §22.10 indicator-composition: every remaining `export const X = …;`
    // is a drawn-sibling. Rewrite the binding to seed the host-realm-
    // visible global map with the assigned value so the dispatcher can
    // pluck the compiled `{ manifest, compute }` out when building the
    // `CompiledScriptBundle`. The expression after `=` survives intact,
    // so any trailing semicolon and the value-side reach the global slot
    // unchanged.
    out = out.replace(
        EXPORT_NAMED_CONST_GLOBAL_RE,
        (_match, leading: string, name: string) => `${leading}${exportTarget(name)} =`,
    );
    return out;
}

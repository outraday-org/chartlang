// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { compile } from "@invinite-org/chartlang-compiler";
import { describe, expect, it } from "vitest";

import { moduleSourceToScript } from "./moduleSourceToScript.js";

const REAL_SCRIPT_SOURCE = `
import { defineIndicator, ta, plot, alert } from "@invinite-org/chartlang-core";
export default defineIndicator({
    name: "EMA cross",
    apiVersion: 1,
    compute: ({ bar }) => {
        const fast = ta.ema(bar.close, 12);
        const cross = ta.crossover(fast, bar.close);
        plot(fast);
        if (cross.current) alert("EMA crossed");
    },
});
`;

describe("moduleSourceToScript", () => {
    it("rewrites the single export default into a global assignment", () => {
        const out = moduleSourceToScript("export default { manifest, compute };");
        expect(out).toBe("globalThis.__chartlang_compiled_default = { manifest, compute };");
    });

    it("rewrites export const __manifest into a global assignment", () => {
        const src = "export const __manifest = { name: 'x' };\nexport default { compute };";
        const out = moduleSourceToScript(src);
        expect(out).toContain("globalThis.__chartlang_compiled_manifest = { name: 'x' };");
        expect(out).toContain("globalThis.__chartlang_compiled_default = { compute };");
    });

    it("ignores `export default` inside a string literal", () => {
        const src = 'const banner = "export default fake";\nexport default { compute };';
        const out = moduleSourceToScript(src);
        expect(out).toBe(
            'const banner = "export default fake";\nglobalThis.__chartlang_compiled_default = { compute };',
        );
    });

    it("ignores `export default` inside a line comment", () => {
        const src = "// export default ignored\nexport default { compute };";
        const out = moduleSourceToScript(src);
        expect(out).toContain("// export default ignored");
        expect(out).toContain("globalThis.__chartlang_compiled_default = { compute };");
    });

    it("throws when there is no export default", () => {
        expect(() => moduleSourceToScript("const x = 1;")).toThrow(
            /did not declare an export default/,
        );
    });

    it("throws when there are multiple export default statements", () => {
        const src = "export default { a: 1 };\nexport default { b: 2 };";
        expect(() => moduleSourceToScript(src)).toThrow(/multiple export default statements/);
    });

    it("rewrites a single-line `export { foo as default };` form (esbuild bundle)", () => {
        const src = "var foo = { compute };\nexport { foo as default };";
        const out = moduleSourceToScript(src);
        expect(out).toBe("var foo = { compute };\nglobalThis.__chartlang_compiled_default = foo;");
    });

    it("rewrites the multi-line `export { foo as default };` form (esbuild bundle)", () => {
        const src =
            "var ema_chart_default = { compute };\nexport {\n  ema_chart_default as default\n};";
        const out = moduleSourceToScript(src);
        expect(out).toContain("globalThis.__chartlang_compiled_default = ema_chart_default;");
        expect(out).not.toContain("export {");
    });

    it("accepts a trailing comma in the renamed-default form", () => {
        const src = "var x = 1;\nexport { x as default, };";
        const out = moduleSourceToScript(src);
        expect(out).toContain("globalThis.__chartlang_compiled_default = x;");
    });

    it("throws when literal + renamed default forms coexist", () => {
        const src = "export default { a: 1 };\nvar x = 2;\nexport { x as default };";
        expect(() => moduleSourceToScript(src)).toThrow(/multiple export default statements/);
    });

    it("throws when two renamed-default forms appear", () => {
        const src = "var a = 1;\nvar b = 2;\nexport { a as default };\nexport { b as default };";
        expect(() => moduleSourceToScript(src)).toThrow(/multiple export default statements/);
    });

    it("rewrites the manifest assignment alongside the renamed default form", () => {
        const src = [
            "var ema_chart_default = { compute };",
            "export { ema_chart_default as default };",
            'export const __manifest = {"apiVersion":1};',
        ].join("\n");
        const out = moduleSourceToScript(src);
        expect(out).toContain("globalThis.__chartlang_compiled_default = ema_chart_default;");
        expect(out).toContain('globalThis.__chartlang_compiled_manifest = {"apiVersion":1};');
    });

    it("rewrites a top-level named export onto the host-visible global map", () => {
        // §22.10 indicator-composition multi-export sibling capture. The
        // dispatcher reads `globalThis.__chartlang_compiled_named.X`
        // back when building the `CompiledScriptBundle`.
        const src = [
            "export const sibling = { compute: () => {} };",
            "export default { compute };",
        ].join("\n");
        const out = moduleSourceToScript(src);
        expect(out).toContain(
            '(globalThis.__chartlang_compiled_named = globalThis.__chartlang_compiled_named || {})["sibling"] =',
        );
        // No surviving `export` keyword — the bundle is evaluated as a
        // top-level script.
        expect(out).not.toMatch(/^\s*export\b/m);
    });

    it("rewrites multiple named exports independently", () => {
        const src = [
            "export const fast = 1;",
            "export const slow = 2;",
            "export default { compute };",
        ].join("\n");
        const out = moduleSourceToScript(src);
        expect(out).toContain('["fast"] =');
        expect(out).toContain('["slow"] =');
        expect(out).toContain("globalThis.__chartlang_compiled_default = { compute };");
        expect(out).not.toMatch(/^\s*export\b/m);
    });

    it("rewrites __dependencies into a host-visible global", () => {
        const src = [
            "export default {};",
            "export const __dependencies = [{ localId: 'base', compiled: base }];",
        ].join("\n");
        const out = moduleSourceToScript(src);
        expect(out).toContain(
            "globalThis.__chartlang_compiled_dependencies = [{ localId: 'base', compiled: base }];",
        );
        expect(out).not.toMatch(/^\s*export\b/m);
    });

    it("does not match the reserved __manifest / __dependencies names as siblings", () => {
        // The named-export rewrite excludes the reserved sidecar
        // identifiers; each gets its own dedicated rewrite.
        const src = [
            "export default {};",
            "export const __manifest = { a: 1 };",
            "export const __dependencies = [];",
        ].join("\n");
        const out = moduleSourceToScript(src);
        expect(out).not.toContain('["__manifest"] =');
        expect(out).not.toContain('["__dependencies"] =');
        expect(out).toContain("globalThis.__chartlang_compiled_manifest = { a: 1 };");
        expect(out).toContain("globalThis.__chartlang_compiled_dependencies = [];");
    });

    it("rewrites a clause that lists named exports and dependencies next to the default", () => {
        const out = moduleSourceToScript(
            "var a = 1, b = 2;\nexport {\n  __dependencies,\n  deep,\n  a as named,\n  b as default\n};\n",
        );
        const named = (key: string): string =>
            `(globalThis.__chartlang_compiled_named = globalThis.__chartlang_compiled_named || {})["${key}"]`;
        expect(out).toBe(
            [
                "var a = 1, b = 2;",
                "globalThis.__chartlang_compiled_dependencies = __dependencies;",
                `${named("deep")} = deep;`,
                `${named("named")} = a;`,
                "globalThis.__chartlang_compiled_default = b;",
                "",
            ].join("\n"),
        );
    });

    it("leaves a line of script text alone that looks like an export clause", async () => {
        const text = "\nexport { a, b };\n";
        const { moduleSource } = await compile(
            `import { defineIndicator } from "@invinite-org/chartlang-core";
const note = \`${text}\`;
export default defineIndicator({
    name: "Note",
    apiVersion: 1,
    compute({ plot }) {
        plot(note.length, { title: note });
    },
});`,
            { apiVersion: 1, sourcePath: "note.chart.ts" },
        );
        expect(moduleSource).toContain(text);
        expect(moduleSourceToScript(moduleSource)).toContain(text);
    });

    it("reads non-ASCII export names, which esbuild escapes", async () => {
        const script = `defineIndicator({ name: "x", apiVersion: 1, compute({ plot }) { plot(1); } })`;
        const { moduleSource } = await compile(
            `import { defineIndicator } from "@invinite-org/chartlang-core";
export const größe = ${script};
export default ${script};`,
            { apiVersion: 1, sourcePath: "names.chart.ts" },
        );
        const globals: Record<string, unknown> = {};
        new Function("globalThis", moduleSourceToScript(moduleSource))(globals);
        expect(Object.keys(globals.__chartlang_compiled_named as object)).toEqual(["größe"]);
    });

    it("rewrites real `compile(...)` output (esbuild-bundled, renamed-default form)", async () => {
        // Acceptance criterion §3 of the bundle fix: the host-quickjs adapter
        // must absorb the actual shape produced by the compiler's bundler,
        // not just a hand-written fixture. A regression in either side
        // (compiler dropping renamed-default, or this regex narrowing) trips
        // here before the QuickJS integration test bites.
        const compiled = await compile(REAL_SCRIPT_SOURCE, {
            apiVersion: 1,
            sourcePath: "ema-cross.chart.ts",
        });
        // Sanity: real compiler output uses the renamed-default form.
        expect(compiled.moduleSource).toMatch(/export\s*\{\s*[A-Za-z_$][\w$]*\s+as\s+default\s*\}/);
        expect(compiled.moduleSource).toContain("export const __manifest = ");

        const out = moduleSourceToScript(compiled.moduleSource);
        expect(out).toContain("globalThis.__chartlang_compiled_default = ");
        expect(out).toContain("globalThis.__chartlang_compiled_manifest =");
        // No `export` statements survive — the dispatcher evaluates this as
        // a top-level script and ESM exports would be a SyntaxError.
        expect(out).not.toMatch(/^\s*export\b/m);
    });
});

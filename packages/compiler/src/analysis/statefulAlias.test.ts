// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { STATEFUL_PRIMITIVES, STATEFUL_PRIMITIVES_BY_NAME } from "@invinite-org/chartlang-core";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { transformAndAnalyse } from "../api.js";
import { createProgramForSource } from "../program.js";
import { runStatefulAlias } from "./statefulAlias.js";

const NAMES = "alert, draw, hline, order, plot, request, session, state, ta, time";
const HEAD = `import { type ComputeContext, defineIndicator, ${NAMES} } from "@invinite-org/chartlang-core";\n`;

function run(source: string) {
    const { sourceFile, checker } = createProgramForSource(source, {
        sourcePath: "demo.chart.ts",
    });
    return runStatefulAlias(sourceFile, checker, "demo.chart.ts", STATEFUL_PRIMITIVES_BY_NAME);
}

/** `code name` of every diagnostic, the name being the first one the message quotes. */
function found(source: string): ReadonlyArray<string> {
    return run(source).map((d) => `${d.code} ${/`([^`]+)`/.exec(d.message)?.[1]}`);
}

function script(body: string, params = `{ bar, ${NAMES} }`): string {
    return `${HEAD}export default defineIndicator({
    name: "x",
    apiVersion: 1,
    compute(${params}) {
        ${body}
    },
});
`;
}

const alias = (name: string): string => `stateful-primitive-alias ${name}`;

describe("runStatefulAlias", () => {
    it.each([
        ["destructuring", "const { sma } = ta; sma(bar.close, 20);", ["ta.sma"]],
        ["renamed destructuring", "const { sma: s, ema } = ta;", ["ta.sma", "ta.ema"]],
        ["a quoted key", `const { "sma": s } = ta;`, ["ta.sma"]],
        ["a computed key", `const k = "sma" as const; const { [k]: s } = ta;`, ["ta"]],
        ["a rest element", "const { nz, ...rest } = ta;", ["ta"]],
        ["a nested namespace", "const { tick } = state;", ["state.tick"]],
        ["nested destructuring", "const { tick: { float } } = state;", ["state.tick.float"]],
        ["assignment destructuring", "let sma; ({ sma } = ta);", ["ta"]],
        ["a member alias", "const s = ta.sma; s(bar.close, 20);", ["ta.sma"]],
        ["a bare primitive alias", "const p = plot; p(bar.close);", ["plot"]],
        ["a namespace alias", "const t = ta; t.sma(bar.close, 20);", ["ta"]],
        ["an element-access alias", `const s = ta["sma"];`, ["ta.sma"]],
        ["a computed member alias", "const k = String(1); const s = (ta as any)[k];", ["ta"]],
        ["a namespace argument", "((t: typeof ta) => t.sma(bar.close, 9))(ta);", ["ta"]],
        ["a shorthand property", "const o = { ta, plot, bar };", ["ta", "plot"]],
        ["a property value", "const o = { avg: ta.sma };", ["ta.sma"]],
        ["a parameter default", "const f = (avg = ta.sma) => avg;", ["ta.sma"]],
        ["a binding default", "const { avg = ta.sma } = {} as { avg?: unknown };", ["ta.sma"]],
        ["Function.prototype.call", "ta.sma.call(null, bar.close, 20);", ["ta.sma"]],
        ["a parenthesised callee", "(ta.sma)(bar.close, 20);", ["ta.sma"]],
        ["a non-null namespace", "ta!.sma(bar.close, 20);", ["ta.sma"]],
        ["a cast namespace", "(ta as typeof ta).sma(bar.close, 20);", ["ta.sma"]],
        ["a satisfies namespace", "(ta satisfies object).sma(bar.close, 20);", ["ta.sma"]],
        ["an angle-bracket cast", "(<typeof ta>ta).sma(bar.close, 20);", ["ta.sma"]],
    ])("rejects %s", (_label, body, names) => {
        expect(found(script(body))).toEqual(names.map(alias));
    });

    it("rejects an alias of every slot-backed primitive and of every namespace", () => {
        const slots = [...STATEFUL_PRIMITIVES].filter((e) => e.slot).map((e) => e.name);
        const roots = new Set(NAMES.split(", "));
        const reachable = slots.filter((name) => roots.has(name.split(".")[0] as string));
        expect(new Set(reachable.map((name) => name.split(".")[0]))).toEqual(
            new Set(["alert", "draw", "hline", "order", "plot", "request", "state", "ta"]),
        );
        const names = [...reachable, "draw", "order", "request", "state", "state.tick"];
        const body = names.map((name, i) => `const x${i} = ${name};`).join(" ");
        expect(found(script(body))).toEqual(names.map(alias));
    });

    it("rejects primitives reached through the context object", () => {
        expect(found(script("c.plot(c.ta.sma(c.bar.close, 20));", "c"))).toEqual([
            alias("plot"),
            alias("ta.sma"),
        ]);
        expect(found(script(`c["ta"].sma(c.bar.close, 20);`, "c"))).toEqual([alias("ta.sma")]);
        expect(found(script("rest.ta.sma(bar.close, 20);", "{ bar, ...rest }"))).toEqual([
            alias("ta.sma"),
        ]);
    });

    it("rejects primitives reached through a namespace import", () => {
        const source = `import * as core from "@invinite-org/chartlang-core";
declare const close: core.Series<number>;
core.plot(core.ta.sma(close, 20));
core["ta"]["sma"](close, 20);
`;
        expect(found(source)).toEqual([
            alias("plot"),
            alias("ta.sma"),
            "stateful-call-element-access ta",
        ]);
    });

    it("rejects destructuring a namespace inside a context pattern", () => {
        const body = "sma(bar.close, 20);";
        expect(found(script(body, "{ bar, ta: { sma } }"))).toEqual([alias("ta.sma")]);
        expect(found(script(`const { bar, ta: { sma } } = c; ${body}`, "c"))).toEqual([
            alias("ta.sma"),
        ]);
    });

    it("rejects a nested element-access call the transformer does not see", () => {
        expect(found(script(`state.tick["float"](0);`))).toEqual([
            "stateful-call-element-access state.tick",
        ]);
        expect(found(script("const k = String(1); (state.tick as any)[k](0);"))).toEqual([
            "stateful-call-element-access state.tick",
        ]);
    });

    it("leaves `ta[...](...)` to the transformer, which reports it once", () => {
        const source = script(`ta["ema"](bar.close, 20);`);
        expect(run(source)).toEqual([]);
        const { diagnostics } = transformAndAnalyse(source, { sourcePath: "demo.chart.ts" });
        expect(diagnostics.map((d) => d.code)).toEqual(["stateful-call-element-access"]);
    });

    it("accepts direct calls and stateless aliases", () => {
        const accepted = `
            plot(ta.sma(bar.close, 20)); ta.sma?.(bar.close, 9); state.tick.float(0);
            const { nz } = ta; const n = ta.nz; const { hour } = time; const t = time;
            const at = order.position; const open = session.isOpen; void at; void open;
            void ta; void ta.sma; void plot;
            const w = (ta as any).somethingElse;
            type Ta = typeof ta; const f = (x: Ta) => x; void f;
        `;
        expect(found(script(accepted))).toEqual([]);
        const helper = "const avg = ({ bar, ta }: ComputeContext) => ta.sma(bar.close, 20);\n";
        expect(found(script("avg(c);", "c").replace(HEAD, HEAD + helper))).toEqual([]);
    });

    it("ignores user code that shares a primitive's name", () => {
        const source = `
const ta = { sma: (x: number) => x };
const plot = (x: number) => x;
const { sma } = ta;
const o = { ta, plot };
const { ta: { sma: other } } = o;
const { [String(1)]: { length } } = {} as Record<string, string>;
const { draw: { line } } = { draw: { line: 1 } };
const p = plot;
export { ta };
void [sma, other, length, line, p, o["ta"], [1][Number(0)]];
`;
        expect(found(source)).toEqual([]);
    });

    it("points at the alias and names the call to write", () => {
        const [diagnostic] = run(script("const s = ta.sma;"));
        expect(diagnostic).toMatchObject({ severity: "error", line: 6, column: 19 });
        expect(diagnostic?.message).toContain("`ta.sma(...)`");
        expect(run(script("const t = ta;"))[0]?.message).toContain("`ta.<name>(...)`");
    });
});

describe("a context destructured in the body", () => {
    it("gives every namespace its slot ids and its analysis", () => {
        const { diagnostics, manifest } = transformAndAnalyse(
            script(
                "const { bar, plot, state, ta } = c; const n = state.float(0); plot(ta.sma(bar.close, 20)); void n;",
                "c",
            ),
            { sourcePath: "demo.chart.ts" },
        );
        expect(diagnostics).toEqual([]);
        expect(manifest.plots).toHaveLength(1);
        // `state.float` is seen: it makes the declaration a lower bound.
        expect(manifest.warmup).toEqual({ offset: 19, complete: false });
    });
});

describe("aliasing forms that reach a stateful call", () => {
    const helper = (
        param: string,
        call: string,
    ): string => `${HEAD}const average = (${param}) => ${call};
export default defineIndicator({
    name: "x",
    apiVersion: 1,
    compute({ bar, ta }) {
        average({ ta });
    },
});
`;

    it("allows `{ ta }` for a helper typed as the context", () => {
        const source = helper('{ ta }: Pick<ComputeContext, "ta">', "ta.sma(1, 9)");
        expect(found(source)).toEqual([]);
        const { transformed } = transformAndAnalyse(source, { sourcePath: "demo.chart.ts" });
        expect(ts.createPrinter().printFile(transformed)).toMatch(/ta\.sma\("demo\.chart\.ts:/);
    });

    it("rejects `{ ta }` when the parameter is not typed as the context", () => {
        expect(found(helper("c: { ta: any }", "c"))).toEqual([alias("ta")]);
    });

    it.each([["stateless members", "const t = ta; t.nz(bar.close); t.nz(bar.open);"]])(
        "allows a const namespace alias with %s",
        (_label, body) => {
            expect(found(script(body))).toEqual([]);
        },
    );

    it.each([
        ["a let alias", "let t = ta; t.nz(bar.close);"],
        ["a stateful member", "const t = ta; t.nz(bar.close); t.sma(bar.close, 9);"],
        ["a passed alias", "const t = ta; String(t);"],
        ["a shorthand of the alias", "const t = ta; ({ t });"],
        ["destructuring the alias", "const t = ta; const { sma } = t;"],
        ["a nested namespace member", "const s = state; s.tick.float(0);"],
    ])("still rejects %s", (_label, body) => {
        expect(found(script(body)).length).toBeGreaterThan(0);
    });

    it("rejects an exported alias", () => {
        expect(found(`${HEAD}export const t = ta;\n`)).toEqual([alias("ta")]);
    });
});

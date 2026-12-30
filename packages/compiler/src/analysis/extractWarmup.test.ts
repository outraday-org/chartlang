// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { WarmupDeclaration, WarmupExpr } from "@invinite-org/chartlang-core";
import { describe, expect, it } from "vitest";

import { transformAndAnalyse } from "../api.js";
import { createProgramForSource } from "../program.js";
import { extractInputs } from "./extractInputs.js";
import { extractWarmup } from "./extractWarmup.js";
import { runStructuralChecks } from "./structuralChecks.js";

const IMPORT = `import {
    defineIndicator, draw, input, plot, request, state, ta, time,
} from "@invinite-org/chartlang-core";
`;
const INPUTS = `{
    len: input.int(20),
    slow: input.int(50, { max: 60 }),
    ratio: input.float(1.5),
    size: input.enum(10, [10, 20]),
    on: input.bool(true),
    src: input.source("close"),
    feed: input.externalSeries({ name: "feed", schema: { kind: "external-series-schema" } }),
}`;
const CONTEXT =
    "{ bar, inputs, ta, plot, state, request, syminfo, timeframe, barstate, time, session, draw }";

const len: WarmupExpr = { op: "input", key: "len" };
const slow: WarmupExpr = { op: "input", key: "slow" };
const ratio: WarmupExpr = { op: "input", key: "ratio" };

/** Compile a whole file and return the warmup of its default export. */
function warmupOf(source: string): WarmupDeclaration | undefined {
    const { manifest, diagnostics } = transformAndAnalyse(IMPORT + source, {
        sourcePath: "demo.chart.ts",
    });
    expect(diagnostics.filter(({ severity }) => severity === "error")).toEqual([]);
    return manifest.warmup;
}

/** The warmup of a script whose `compute` has the given body. */
function body(statements: string, context = CONTEXT, head = "") {
    return warmupOf(`${head}
export default defineIndicator({
    name: "demo", apiVersion: 1, inputs: ${INPUTS},
    compute(${context}) { ${statements} },
});`);
}

/** The same for many bodies in one file, because each program costs a type check. */
function bodies(statements: ReadonlyArray<string>): ReadonlyArray<WarmupDeclaration> {
    const scripts = statements.map(
        (code, index) => `export const s${index} = defineIndicator({
    name: "s${index}", apiVersion: 1, inputs: ${INPUTS}, compute(${CONTEXT}) { ${code} } });`,
    );
    const { program, sourceFile, checker } = createProgramForSource(
        `${IMPORT}${scripts.join("\n")}`,
        { sourcePath: "demo.chart.ts" },
    );
    expect(program.getSemanticDiagnostics(sourceFile).map((d) => d.messageText)).toEqual([]);
    return runStructuralChecks(sourceFile, checker, "demo.chart.ts").bindings.map(
        ({ defineCall }) => {
            const { inputs } = extractInputs(sourceFile, checker, "demo.chart.ts", defineCall);
            return extractWarmup(sourceFile, checker, defineCall, defineCall, inputs);
        },
    );
}

function expectAll(cases: ReadonlyArray<readonly [string, WarmupDeclaration]>): void {
    const actual = bodies(cases.map(([statements]) => statements));
    expect(cases.map(([statements], index) => [statements, actual[index]])).toEqual(cases);
}

/** The pass alone, for sources the type check would reject. */
function unchecked(statements: string) {
    const { sourceFile, checker } = createProgramForSource(
        `${IMPORT}export default defineIndicator({
    name: "demo", apiVersion: 1, compute(${CONTEXT}) { ${statements} },
});`,
        { sourcePath: "demo.chart.ts" },
    );
    const [binding] = runStructuralChecks(sourceFile, checker, "demo.chart.ts").bindings;
    if (binding === undefined) throw new Error("no define call");
    return extractWarmup(sourceFile, checker, sourceFile, binding.defineCall, {});
}

const exact = (offset: WarmupExpr) => ({ offset, complete: true });
const atLeast = (offset: WarmupExpr) => ({ offset, complete: false });

describe("extractWarmup: calls", () => {
    it.each<[string, WarmupExpr]>([
        ["ta.sma(bar.close, 20)", 19],
        ["ta.donchian(252)", 251],
        ["ta.rsi(bar.close, inputs.len)", len],
        ["ta.sma(ta.rsi(bar.close, 14), 9)", 22],
        ["ta.ema(bar.close, 200)", 199],
        ["ta.sma(bar.close, 20)[5]", 24],
        ["ta.sma(bar.close, inputs.len)", { op: "add", args: [len, -1] }],
    ])("%s", (call, offset) => {
        expect(body(`${call};`)).toEqual(exact(offset));
    });

    it("declares an explicit zero for a script without ta.* calls", () => {
        expect(body("plot(bar.close);")).toEqual(exact(0));
    });

    it("takes the maximum over all calls, unused ones included", () => {
        expect(body("ta.sma(bar.close, 5); plot(ta.ema(bar.close, 9)); ta.atr(7);")).toEqual(
            exact(8),
        );
        expect(body("ta.sma(bar.close, inputs.len); ta.atr(8);")).toEqual(
            exact({ op: "max", args: [{ op: "add", args: [len, -1] }, 7] }),
        );
    });

    it("ignores the presentation offset, but not the Gaussian centre's length", () => {
        expect(body("ta.sma(bar.close, 20, { offset: 50 });")).toEqual(exact(19));
        expect(body("ta.alma(bar.close, 9, { offset: 0.5 });")).toEqual(exact(8));
    });

    it("folds the last window of hma for a constant and bounds it for an input", () => {
        expect(body("ta.hma(bar.close, 5);")).toEqual(exact(5));
        expect(body("ta.hma(bar.close, 10);")).toEqual(exact(11));
        expect(body("ta.hma(bar.close, 20);")).toEqual(exact(22));
        expect(body("ta.hma(bar.close, inputs.len);")).toEqual(
            exact({ op: "mul", by: 2, arg: len }),
        );
    });

    it("keeps a lower bound for data-dependent primitives", () => {
        expect(body("ta.williamsFractal({ length: 3 });")).toEqual(atLeast(6));
        expect(body("ta.pivotsHighLow({ leftLength: 5, highRightLength: 9 });")).toEqual(
            atLeast(14),
        );
        expect(body("ta.barssince(ta.crossover(bar.close, ta.sma(bar.close, 20)));")).toEqual(
            atLeast(20),
        );
    });

    it("never lets a degenerate length lower its source", () => {
        expect(body("ta.sma(ta.rsi(bar.close, 14), 0);")).toEqual(exact(14));
    });

    it("gives up on an unknown primitive, a spread call and a missing length", () => {
        expect(unchecked("ta.bogus(bar.close, 20);")).toEqual(atLeast(0));
        expect(unchecked("ta.sma(...[bar.close, 20]);")).toEqual(atLeast(0));
        expect(unchecked("ta.rsi();")).toEqual(atLeast(1));
        expect(unchecked("ta.rsi(bar.close, Math.round());")).toEqual(atLeast(1));
    });
});

describe("extractWarmup: options", () => {
    it("reads defaults, values and shorthands", () => {
        expect(body("ta.macd(bar.close);")).toEqual(exact(33));
        expect(body("ta.macd(bar.close, undefined);")).toEqual(exact(33));
        expect(body("ta.macd(bar.close, { 'slowLength': 40 });")).toEqual(exact(47));
        expect(body("const slowLength = 40; ta.macd(bar.close, { slowLength });")).toEqual(
            exact(47),
        );
        expect(body("const fastLength = 5; ta.macd(bar.close, { fastLength });")).toEqual(
            exact(33),
        );
        expect(unchecked("ta.macd(bar.close, { slowLength: undefined });")).toEqual(exact(33));
        expect(body("ta.change(bar.close, { length: inputs.len });")).toEqual(exact(len));
    });

    it("does not guess at options it cannot read", () => {
        const call = "ta.change(bar.close, ";
        expect(body(`const o = { length: 5 }; ${call} o);`)).toEqual(atLeast(1));
        expect(body(`const o = { length: 5 }; ${call} { ...o });`)).toEqual(atLeast(1));
        expect(body(`${call} { ["length"]: 5 });`)).toEqual(atLeast(1));
        expect(body(`let n = 5; ${call} { length: n });`)).toEqual(atLeast(1));
    });

    it("adds the displacement of ichimoku, whose smallest value is zero", () => {
        expect(body("ta.ichimoku();")).toEqual(exact(77));
        expect(body("ta.ichimoku({ displacement: 0 });")).toEqual(exact(51));
        expect(body("let d = 3; ta.ichimoku({ displacement: d });")).toEqual(atLeast(51));
    });

    it("uses the largest constant of maRibbon's lengths", () => {
        expect(body("ta.maRibbon(bar.close);")).toEqual(exact(49));
        expect(body("ta.maRibbon(bar.close, { lengths: [5, 30, 9] });")).toEqual(exact(29));
        expect(body("ta.maRibbon(bar.close, { lengths: [5, inputs.len] });")).toEqual(atLeast(4));
        expect(body("const l = [5]; ta.maRibbon(bar.close, { lengths: l });")).toEqual(atLeast(0));
        expect(body("const l = [5]; ta.maRibbon(bar.close, { lengths: l, ...{} });")).toEqual(
            atLeast(0),
        );
    });

    it("takes the zone bound from the inputs' maxima, also for a dependency", () => {
        const zones = (lookback: string) =>
            `ta.supportResistanceZones({ lookback: ${lookback}, minSpan: 5, leftBars: 2, rightBars: 2, atrLength: 5 });`;
        expect(body(zones("30"))).toEqual(exact(39));
        expect(body(zones("inputs.slow"))).toEqual(exact(69));
        const dependency = warmupOf(`
const dep = defineIndicator({ name: "dep", apiVersion: 1, inputs: { slow: input.int(20) },
    compute({ inputs, ta }) { ${zones("inputs.slow")} } });
export default defineIndicator({ name: "demo", apiVersion: 1, inputs: { slow: input.int(20, { max: 25 }) },
    compute({ plot }) { plot(1); } });
void dep;`);
        // The contract's maximum lookback, not the consumer's 25.
        expect(dependency).toEqual(exact(4096 + 9));
    });
});

describe("extractWarmup: lengths", () => {
    const rsi = (length: string) => `ta.rsi(bar.close, ${length});`;
    const sma = (length: string, before = "") => body(`${before} ${rsi(length)}`);

    it("resolves constants, inputs and their combinations", () => {
        const cases: ReadonlyArray<readonly [string, WarmupExpr]> = [
            ["(7)", 7],
            ["+7", 7],
            ["2 * 5 + 6 / 2 - 1", 12],
            ["-(-7)", 7],
            ["Math.max(3, 9, 4)", 9],
            ["Math.round(20 / 3)", 7],
            ["Math.ceil(20 / 3)", 7],
            ["Math.floor(20 / 3)", 6],
            ["inputs.len + 5", { op: "add", args: [len, 5] }],
            ["inputs.len - 5", { op: "add", args: [len, -5] }],
            ["inputs.len + inputs.slow", { op: "add", args: [len, slow] }],
            ["3 * inputs.len", { op: "mul", by: 3, arg: len }],
            ["(inputs.len as number) * 3", { op: "mul", by: 3, arg: len }],
            ["(inputs.len satisfies number)!", len],
            ["inputs['len']", len],
            ["Math.max(inputs.len, 10, inputs.slow)", { op: "max", args: [len, slow, 10] }],
            // Rounding whole numbers changes nothing; otherwise take its largest effect.
            [
                "Math.round(Math.max(inputs.len, 3 * inputs.slow + 1))",
                {
                    op: "max",
                    args: [{ op: "add", args: [{ op: "mul", by: 3, arg: slow }, 1] }, len],
                },
            ],
            ["Math.round(inputs.ratio)", { op: "add", args: [ratio, 0.5] }],
            [
                "Math.ceil(inputs.len * 0.5)",
                {
                    op: "add",
                    args: [{ op: "mul", by: 0.5, arg: len }, 1],
                },
            ],
            ["Math.floor(inputs.ratio)", ratio],
        ];
        expectAll(cases.map(([length, offset]) => [rsi(length), exact(offset)]));
    });

    it("does not resolve anything else", () => {
        const cases = [
            "10 - inputs.len",
            "inputs.len / 2",
            "2 / inputs.len",
            "inputs.len * inputs.slow",
            "inputs.len * -1",
            "-inputs.len",
            "~7",
            "7 % 4",
            "Math.min(5, 7)",
            "Math.max()",
            "Math.round(inputs.len / 2)",
            "inputs.size as number",
            "inputs.on ? 10 : 20",
            "bar.close.length",
            "Number(7)",
            "1 / 0",
            "0 / 0",
            "1e300",
            "Math.round(Math.max(inputs.ratio, bar.close.length))",
        ];
        expectAll(cases.map((length) => [rsi(length), atLeast(1)]));
    });

    it("keeps a partly known maximum as a lower bound", () => {
        expect(sma("Math.max(9, bar.close.length) + 1")).toEqual(atLeast(10));
        expect(sma("2 * Math.max(9, bar.close.length)")).toEqual(atLeast(18));
        expect(sma("Math.floor(Math.max(9.5, bar.close.length))")).toEqual(atLeast(9));
        expect(sma("Math.max(9, bar.close.length) * bar.close.length")).toEqual(atLeast(1));
    });

    it("folds constants through names, also from the top of the file", () => {
        expect(sma("b", "const a = 4; const b = a * 2;")).toEqual(exact(8));
        expect(body("ta.sma(bar.close, K);", CONTEXT, "const K = 7;")).toEqual(exact(6));
        expect(sma("n", "const n = inputs.len * 2;")).toEqual(
            exact({ op: "mul", by: 2, arg: len }),
        );
        expect(sma("n", "let n = 9;")).toEqual(atLeast(1));
    });

    it("is not misled by a shadowed name", () => {
        expect(
            body("const n = 50; { const n = 5; ta.sma(bar.close, n); }", CONTEXT, "const n = 90;"),
        ).toEqual(exact(4));
        expect(body("{ const inputs = { len: 5 }; ta.rsi(bar.close, inputs.len); }")).toEqual(
            atLeast(1),
        );
        expect(
            sma("Math.max(9, 3)", "const Math = { max: (a: number, b: number) => a + b };"),
        ).toEqual(atLeast(1));
    });

    it("reads an input through every way of naming it", () => {
        const call = "ta.rsi(bar.close, n);";
        expect(body(`const { len: n } = inputs; ${call}`)).toEqual(exact(len));
        expect(body(`const i = inputs; const n = i.len; ${call}`)).toEqual(exact(len));
        expect(body(call, "{ bar, ta, inputs: { len: n } }")).toEqual(exact(len));
        expect(body("ta.rsi(ctx.bar.close, ctx.inputs.len);", "ctx")).toEqual(exact(len));
        expect(
            body("const { bar, inputs: i, ta: t } = ctx; ta.rsi(bar.close, i.len); void t;", "ctx"),
        ).toEqual(exact(len));
    });

    it("does not follow a rest element, a default or an unknown bag", () => {
        const call = "ta.rsi(bar.close, n);";
        expect(body(`const { len: n = 5 } = inputs; ${call}`)).toEqual(atLeast(1));
        expect(
            body("const { on, ...rest } = inputs; ta.rsi(bar.close, rest.len); void on;"),
        ).toEqual(atLeast(1));
        expect(body(`const { n } = { n: 5 }; ${call}`)).toEqual(atLeast(1));
        expect(body(`const [n] = [5] as const; ${call}`)).toEqual(atLeast(1));
        expect(body(`const { a: { n } } = { a: { n: 5 } }; ${call}`)).toEqual(atLeast(1));
        expect(
            body("const { bar } = { bar: { close: 1 } }; ta.sma(bar.close, 5);", "{ ta }"),
        ).toEqual(atLeast(4));
        expect(unchecked("for (const n of [5]) { ta.rsi(bar.close, n); }")).toEqual(atLeast(1));
        expect(body(`const { ["len"]: n } = inputs; ${call}`)).toEqual(atLeast(1));
        expect(body(`const { "len": n } = inputs; ${call}`)).toEqual(exact(len));
        expect(
            body("const f = ({ len }: { len: number }) => ta.rsi(bar.close, len); f({ len: 3 });"),
        ).toEqual(atLeast(1));
        expect(body("const k = 'len'; ta.rsi(bar.close, inputs[k]);")).toEqual(atLeast(1));
    });

    it("terminates on a circular const", () => {
        expect(unchecked("const n: number = n + 1; ta.rsi(bar.close, n);")).toEqual(atLeast(1));
        expect(unchecked("const n = n; ta.rsi(bar.close, n);")).toEqual(atLeast(1));
        expect(unchecked("const a: number = b; const b: number = a; ta.rsi(a, a + 1);")).toEqual(
            atLeast(1),
        );
    });
});

describe("extractWarmup: sources", () => {
    it("resolves every kind of source", () => {
        const cases: ReadonlyArray<readonly [string, number]> = [
            ["ta.ema(ta.macd(bar.close).hist, 5)", 37],
            ["ta.sma(ta.bb(bar.close, 20)['upper'], 5)", 23],
            ["ta.sma(ta.rsi(bar.close, 14).current, 5)", 18],
            ["ta.sma(ta.sma(bar.close, 20)[3], 5)", 26],
            ["ta.sma(ta.sma(bar.close, 20).current + ta.sma(bar.close, 30).current, 5)", 33],
            ["ta.sma(-ta.rsi(bar.close, 14).current, 5)", 18],
            ["ta.sma(inputs.on ? ta.rsi(bar.close, 14).current : bar.close, 5)", 18],
            ["ta.sma(Math.abs(ta.rsi(bar.close, 14).current), 5)", 18],
            ["ta.sma(ta.nz(ta.rsi(bar.close, 14).current), 5)", 18],
            ["ta.crossover(ta.sma(bar.close, 9), ta.sma(bar.close, 21))", 21],
            ["ta.sma(bar[inputs.src as 'close'], 5)", 4],
            ["ta.sma(inputs.ratio, 5)", 4],
            ["ta.sma(NaN, 5)", 4],
            ["ta.sma(syminfo.mintick, 5)", 4],
            ["ta.sma(time.hour(bar.time), 5)", 4],
            ["ta.sma(session.isOpen(bar.time, '0930-1600') ? 1 : 0, 5)", 4],
            ["ta.sma(request.security({ interval: '1W' }).close, 5)", 4],
            ["ta.sma(request.security({ interval: '1W' }).close[2], 5)", 6],
            ["ta.sma(+(true && null! || 'a' ? 1 : 2), 5)", 4],
        ];
        expectAll(cases.map(([call, offset]) => [`${call};`, exact(offset)]));
    });

    it("follows const and destructured bindings", () => {
        expect(body("const r = ta.rsi(bar.close, 14); ta.sma(r, 9);")).toEqual(exact(22));
        expect(body("const { hist: h } = ta.macd(bar.close); ta.ema(h, 5);")).toEqual(exact(37));
        expect(body("ta.sma(close, 5);", "{ ta, bar: { close } }")).toEqual(exact(4));
    });

    it("adds up expressions over inputs", () => {
        expect(body("ta.sma(ta.rsi(bar.close, inputs.len), inputs.slow);")).toEqual(
            exact({ op: "add", args: [len, slow, -1] }),
        );
    });

    it("reports a source it cannot follow as incomplete", () => {
        const cases: ReadonlyArray<readonly [string, string]> = [
            ["a let variable", "let x = 1; ta.sma(x, 5);"],
            ["an external series", "ta.sma(inputs.feed, 5);"],
            ["the raw inputs", "ta.sma(inputs as unknown as number, 5);"],
            [
                "raw inputs under another name",
                "const { inputs: i } = { inputs }; ta.sma(i.len, 5);",
            ],
            ["an unknown call", "ta.sma(Number('1'), 5);"],
            ["an object literal", "const o = { x: 1 }; ta.sma(o.x, 5);"],
            [
                "a parameter of a helper",
                "const f = ({ bar }: { bar: { close: number } }) => ta.sma(bar.close, 5); f({ bar: { close: 1 } });",
            ],
            ["an assignment", "let x = 1; ta.sma((x = 2), 5);"],
            ["an increment", "let x = 1; ta.sma(++x, 5);"],
            ["a decrement", "let x = 1; ta.sma(--x, 5);"],
            ["a postfix increment", "let x = 1; ta.sma(x++, 5);"],
            ["a template", "ta.sma(`${1}` as unknown as number, 5);"],
            ["a let pattern", "let { macd } = ta.change(bar.close) as any; ta.sma(macd, 5);"],
        ];
        expectAll(cases.map(([name, code]) => [`/* ${name} */ ${code}`, atLeast(4)]));
    });

    it("does not trace the whole inputs bag from a nested pattern", () => {
        expect(
            body("ta.sma(feed, 5); ta.sma(rest.len, 5);", "{ ta, inputs: { feed, ...rest } }"),
        ).toEqual(atLeast(4));
    });

    it("reports a circular source as incomplete", () => {
        expect(unchecked("const x: number = ta.sma(x, 5).current;")).toEqual(atLeast(0));
    });
});

describe("extractWarmup: history reads", () => {
    it("adds the index to the warmup of its base", () => {
        expect(body("const s = ta.sma(bar.close, 20); plot(s[5]);")).toEqual(exact(24));
        expect(body("const m = ta.macd(bar.close); plot(m.hist[2]);")).toEqual(exact(35));
        expect(body("plot(bar.close[7]);")).toEqual(exact(7));
        expect(body("const k = 2; const n = k * 3; plot(bar.close[n]);")).toEqual(exact(6));
        expect(body("plot(bar.close[-3]);")).toEqual(exact(0));
        expect(body("const xs = [1, 2]; plot(xs[1]);")).toEqual(exact(0));
    });

    it("bounds a loop index, but not one that depends on an input", () => {
        const loop = (limit: string) =>
            `const s = ta.sma(bar.close, 20); let t = 0;
             for (let i = 0; i < ${limit}; i++) { t = t + (s[i] ?? 0); } plot(t);`;
        expect(body(loop("5"))).toEqual(exact(23));
        expect(body(loop("inputs.slow"))).toEqual(atLeast(19));
        expect(body("plot(ta.sma(bar.close, 20)[inputs.len]);")).toEqual(atLeast(19));
        expect(body("let n = 3; plot(ta.sma(bar.close, 20)[n]);")).toEqual(atLeast(19));
        expect(body("plot(inputs.feed[3]);")).toEqual(atLeast(3));
    });
});

describe("extractWarmup: slots, dependencies and other clocks", () => {
    it("reports every state slot other than state.array as incomplete", () => {
        expect(body("const s = state.float(0); s.value = 1;")).toEqual(atLeast(0));
        expect(body("state.series(0); ta.sma(bar.close, 20);")).toEqual(atLeast(19));
        expect(body("state.map<string, number>(5);")).toEqual(atLeast(0));
        expect(body("state.tick.float(0);")).toEqual(atLeast(0));
    });

    it("counts a state.array with what is pushed into it", () => {
        expect(body("state.array<number>(20);")).toEqual(exact(19));
        expect(body("const K = 20; state.array<number>(K);")).toEqual(exact(19));
        expect(
            body(
                "const a = state.array<number>(5); a.push(ta.rsi(bar.close, 14).current); a.avg();",
            ),
        ).toEqual(exact(18));
        expect(body("const a = state.array<number>(5); a.push(a.last());")).toEqual(atLeast(5));
        expect(body("const a = state.array<number>(5); a.clear();")).toEqual(atLeast(4));
        expect(
            body("const a = state.array<number>(5); if (bar.close > bar.open) { a.push(1); }"),
        ).toEqual(atLeast(4));
        expect(unchecked("state.array();")).toEqual(exact(0));
    });

    it("skips a request.security callback", () => {
        expect(body("request.security({ interval: '1W' }, (b) => ta.sma(b.close, 200));")).toEqual(
            atLeast(0),
        );
        expect(
            body(`const w = request.security({ interval: "1W" }, (b) => ta.sma(b.close, 200));
                  ta.sma(w, 5);`),
        ).toEqual(atLeast(4));
    });

    const TREND = `defineIndicator({ name: "t", apiVersion: 1, inputs: { len: input.int(5) },
        compute({ bar, inputs, ta, plot }) { plot(ta.sma(bar.close, inputs.len), { title: "x" }); } })`;

    it("never reads a dependency's input as the consumer's", () => {
        const source = (own: string) => `
const trend = ${TREND};
export default defineIndicator({ name: "demo", apiVersion: 1, inputs: { len: input.int(50) },
    compute({ bar, inputs, ta, plot }) { plot(ta.rsi(bar.close, inputs.len)); ${own} } });`;
        expect(warmupOf(source("void trend;"))).toEqual(atLeast(len));
        expect(warmupOf(source('plot(trend.output("x").current);'))).toEqual(atLeast(len));
    });

    it("treats an input of a dependency as an unknown source", () => {
        expect(
            warmupOf(`
const dep = defineIndicator({ name: "dep", apiVersion: 1, inputs: { v: input.float(1) },
    compute({ inputs, ta }) { ta.sma(inputs.v, 5); } });
export default defineIndicator({ name: "demo", apiVersion: 1, compute({ plot }) { plot(1); } });
void dep;`),
        ).toEqual(atLeast(4));
    });

    it("scopes every export of a multi-export file to its own calls and inputs", () => {
        const { manifest, siblings, diagnostics } = transformAndAnalyse(
            `${IMPORT}
const K = 7;
export const trend = ${TREND};
export default defineIndicator({ name: "demo", apiVersion: 1, inputs: { len: input.int(50) },
    compute({ bar, ta, plot }) { plot(ta.sma(bar.close, K)); } });`,
            { sourcePath: "demo.chart.ts" },
        );
        expect(diagnostics.filter(({ severity }) => severity === "error")).toEqual([]);
        expect(manifest.warmup).toEqual(exact(6));
        expect(siblings?.[0]?.warmup).toEqual(exact({ op: "add", args: [len, -1] }));
    });

    it("follows helpers outside the export's scope", () => {
        const { manifest, diagnostics } = transformAndAnalyse(
            `${IMPORT}
function helper(x: number): number { return ta.sma(x, 30).current; }
export const trend = ${TREND};
export default defineIndicator({ name: "demo", apiVersion: 1,
    compute({ bar, ta, plot }) {
        plot(ta.sma(bar.close, 5)); plot(helper(1)); plot(helper(2)); plot(trend.output("x").current);
    } });`,
            { sourcePath: "demo.chart.ts" },
        );
        expect(diagnostics.filter(({ severity }) => severity === "error")).toEqual([]);
        expect(manifest.warmup).toEqual(atLeast(29));
    });
});

describe("extractWarmup: values the pass must not trust", () => {
    const SMA = "ta.sma(bar.close, 20)";

    it("gives up on a binding that is written after its declaration", () => {
        expectAll([
            [
                "let { len } = inputs; ta.sma(bar.close, len);",
                exact({ op: "add", args: [len, -1] }),
            ],
            ["let { len } = inputs; len = 100; ta.sma(bar.close, len);", atLeast(0)],
            ["let { len } = inputs; len *= 3; ta.sma(bar.close, len);", atLeast(0)],
            ["let { len } = inputs; len++; ta.sma(bar.close, len);", atLeast(0)],
            ["let { len } = inputs; [len] = [100]; ta.sma(bar.close, len);", atLeast(0)],
            ["let { len } = inputs; [...[len]] = [100]; ta.sma(bar.close, len);", atLeast(0)],
            ["let { len } = inputs; ({ len } = { len: 9 }); ta.sma(bar.close, len);", atLeast(0)],
            [
                "let { ...bag } = inputs; ({ ...bag } = inputs); ta.sma(bar.close, bag.len);",
                atLeast(0),
            ],
            ["let { len } = inputs; ({ a: len } = { a: 9 }); ta.sma(bar.close, len);", atLeast(0)],
            [
                "let { len } = inputs; for (len of [100]) { len; } ta.sma(bar.close, len);",
                atLeast(0),
            ],
            [`let { on } = inputs; on = bar.close > 1; if (on) { ${SMA}; }`, atLeast(19)],
            ["bar = { ...bar }; ta.sma(bar.close, 10);", atLeast(9)],
        ]);
        expect(body("len += 40; ta.sma(bar.close, len);", "{ bar, ta, inputs: { len } }")).toEqual(
            atLeast(0),
        );
        expect(body("close = 1 as never; ta.sma(close, 10);", "{ ta, bar: { close } }")).toEqual(
            atLeast(9),
        );
        expect(body("ctx = { ...ctx }; ta.sma(ctx.bar.close, ctx.inputs.len);", "ctx")).toEqual(
            atLeast(0),
        );
    });

    it("counts a state.array read before the bar's push in full", () => {
        const slot = "const a = state.array<number>(5);";
        expectAll([
            [`${slot} a.push(1); a.sum(); a.capacity;`, exact(4)],
            [`${slot} a.capacity; a.push(1);`, exact(4)],
            [`${slot} a.last(); a.push(1);`, exact(5)],
            [`${slot} a.push(1); const f = () => a.last(); f();`, exact(5)],
            [`${slot} a.push(${SMA}.current); a.sum();`, exact(23)],
            ["state.array<number>(5).push(1);", exact(4)],
        ]);
    });

    it("gives up on a state.array that is reachable by another route", () => {
        const slot = "const a = state.array<number>(5);";
        expectAll([
            [`${slot} const add = (x: typeof a) => { x.push(1); }; add(a);`, atLeast(4)],
            [`${slot} a["push"](1);`, atLeast(4)],
            [`${slot} const { push } = a; push(1);`, atLeast(4)],
            [`${slot} const push = a.push; push(1);`, atLeast(4)],
            ["let a = state.array<number>(5); a.push(1);", atLeast(4)],
            ["const o = { a: state.array<number>(5) }; o.a.push(1);", atLeast(4)],
        ]);
    });

    it("follows only loops that push on every bar", () => {
        const push = (code: string) => `const a = state.array<number>(5); ${code}`;
        const falls = "bar.close < bar.open";
        expectAll([
            [push("for (let i = 0; i < 2; i++) { a.push(1); }"), exact(4)],
            [push("do { a.push(1); } while (false);"), exact(4)],
            [
                push(`for (let i = 0; i < 2; i++) { if (${falls}) continue; a.push(1); }`),
                atLeast(4),
            ],
            [push(`for (let i = 0; i < 2; i++) { if (${falls}) break; a.push(1); }`), atLeast(4)],
            [push(`for (let i = 0; i < 2; i++) { if (${falls}) break; } a.push(1);`), exact(4)],
            [push(`for (let i = 0; i < 2; i++) { if (${falls}) continue; } a.push(1);`), exact(4)],
            [push("switch (1) { case 1: break; } a.push(1);"), exact(4)],
            [push("for (const x of [1]) { a.push(x); }"), atLeast(4)],
        ]);
        const loose = (code: string) => expect(unchecked(push(code))).toEqual(atLeast(4));
        loose(`while (${falls}) { a.push(1); }`);
        loose(`for (; ${falls}; ) { a.push(1); }`);
        expect(unchecked(push("for (;;) { a.push(1); }"))).toEqual(exact(4));
    });

    it("resolves an index by its own binding, not by an outer one of that name", () => {
        expectAll([
            ["const k = 3; { const { k } = { k: 40 }; bar.close[k]; }", atLeast(0)],
            ["const k = 3; { const [, k] = [1, 40]; bar.close[k as number]; }", atLeast(0)],
            [
                "const k = 3; const f = ({ k }: { k: number }) => bar.close[k]; f({ k });",
                atLeast(0),
            ],
            ["const k = 3; { const f = () => bar.close[k]; let k = 40; f(); }", atLeast(0)],
            ["const k = 3; for (const k of [40]) { bar.close[k]; } bar.close[k];", atLeast(3)],
            ["for (let i = 0; i < 3; i++) { [i] = [40]; bar.close[i]; }", atLeast(0)],
            [
                "for (let i = 0; i < 3; i++) { const o = { x: 0 }; o.x = 1; bar.close[i]; }",
                exact(2),
            ],
        ]);
    });

    it("counts a series among the options", () => {
        expectAll([
            [`ta.bb(bar.close, 20, { multiplier: ${SMA}.current });`, exact(38)],
            [`const multiplier = ${SMA}.current; ta.bb(bar.close, 20, { multiplier });`, exact(38)],
            ["ta.sma(ta.nz(bar.close, ta.sma(bar.close, 50).current), 10);", exact(58)],
            ["ta.sma(bar.close, 20, { offset: 2 });", exact(19)],
            ['ta.vwap({ source: "hl2" });', exact(0)],
            ["const base = { offset: 2 }; ta.sma(bar.close, 20, { ...base });", atLeast(19)],
        ]);
    });

    it("sees a history read behind another type", () => {
        expectAll([
            [`const s: any = ${SMA}; s[5];`, exact(24)],
            ["(bar.close as unknown as ReadonlyArray<number>)[30];", exact(30)],
            [`const { 5: old } = ${SMA}; plot(old);`, atLeast(19)],
            [`const { [5]: old } = ${SMA}; plot(old);`, atLeast(19)],
            [`const f = (s: { readonly [n: number]: number }) => s[5]; f(${SMA});`, atLeast(19)],
            ["const f = (s: ReadonlyArray<number>) => s[5]; f([1]);", exact(0)],
        ]);
    });

    it("sees every form of evaluation that can be skipped", () => {
        expectAll([
            [`let r: unknown = bar.close > bar.open; r &&= ${SMA}.current;`, atLeast(19)],
            [`let r: unknown = bar.close > bar.open; r ||= ${SMA}.current;`, atLeast(19)],
            [`let r: number | null = null; r ??= ${SMA}.current;`, atLeast(19)],
            [
                `const f = bar.close > 1 ? (x: number) => x : undefined; f?.(${SMA}.current);`,
                atLeast(19),
            ],
            [
                `const o: { a?: number } = {}; const { a = ${SMA}.current } = o; plot(a);`,
                atLeast(19),
            ],
        ]);
    });

    it("accepts what runs whether or not the rest does", () => {
        expectAll([
            [`${SMA}.current.toString?.();`, exact(19)],
            [
                `const { [String(${SMA}.current)]: c } = {} as Record<string, number>; plot(c);`,
                atLeast(19),
            ],
            [
                `const { a: { b = ${SMA}.current } } = { a: {} as { b?: number } }; plot(b);`,
                atLeast(19),
            ],
        ]);
        expect(unchecked(`while (${SMA}.current > 1) { plot(1); }`)).toEqual(exact(19));
        expect(unchecked(`for (let i = ${SMA}.current; i < 1; ) { plot(i); }`)).toEqual(exact(19));
    });

    it("treats file-level state and the order position as unbounded", () => {
        const file = (head: string, code: string) => body(code, CONTEXT, head);
        expect(file("let e = 0;", "e = e * 0.9 + bar.close; plot(e);")).toEqual(atLeast(0));
        expect(file("const xs: number[] = [];", "xs.push(1); plot(xs[0]);")).toEqual(atLeast(0));
        expect(file("const o = { v: 0 };", "o.v = 1; plot(o.v);")).toEqual(atLeast(0));
        expect(file("const xs = [1, 2];", "plot(xs[0]);")).toEqual(exact(0));
        expect(
            body("plot(order.position().size); ta.sma(bar.close, 5);", "{ bar, ta, plot, order }"),
        ).toEqual(atLeast(4));
    });
});

describe("extractWarmup: producers of a multi-export file", () => {
    it("raises the lower bound by a consumed producer's own calls", () => {
        const { manifest, siblings, diagnostics } = transformAndAnalyse(
            `${IMPORT}
const slow = defineIndicator({ name: "slow", apiVersion: 1,
    compute({ bar, ta, plot }) { plot(ta.sma(bar.close, 1500), { title: "x" }); } });
export const other = defineIndicator({ name: "other", apiVersion: 1,
    compute({ bar, ta, plot }) { plot(ta.sma(bar.close, 5)); } });
export default defineIndicator({ name: "demo", apiVersion: 1,
    compute({ plot }) { plot(slow.output("x").current); } });`,
            { sourcePath: "demo.chart.ts" },
        );
        expect(diagnostics.filter(({ severity }) => severity === "error")).toEqual([]);
        expect(manifest.warmup).toEqual(atLeast(1499));
        expect(siblings?.[0]?.warmup).toEqual(exact(4));
    });
});

describe("extractWarmup: calls that skip bars", () => {
    const CALL = "ta.sma(bar.close, 20)";

    it("accepts calls that run on every bar", () => {
        const cases = [
            `if (inputs.on) { ${CALL}; } else { ${CALL}; }`,
            `if (${CALL}.current > 1) { plot(1); }`,
            `if (inputs.len > 5 && !inputs.on) { ${CALL}; }`,
            `const wanted = inputs.on; if (wanted === true) { ${CALL}; }`,
            `if (syminfo.type === "crypto" || timeframe.isdaily) { ${CALL}; }`,
            `if (barstate.isconfirmed) { ${CALL}; }`,
            `if (!inputs.on) return; ${CALL};`,
            `const f = () => { return 1; }; f(); ${CALL};`,
            `${CALL}; if (bar.close > 1) return;`,
            `for (let i = 0; i < 3; i++) { if (bar.close > 1) break; } ${CALL};`,
            `plot(${CALL}.current > 1 ? 1 : 2);`,
            `const x = ${CALL}.current ?? 0; plot(x);`,
            `if (undefined === null) { ${CALL}; }`,
        ];
        expectAll(cases.map((code) => [code, exact(19)]));
    });

    it("reports calls that skip bars", () => {
        const cases = [
            `if (bar.close > bar.open) { ${CALL}; }`,
            `if (bar.close > bar.open) { plot(1); } else if (${CALL}.current > 1) { plot(2); }`,
            `if (barstate.islast) { ${CALL}; }`,
            `if (inputs.feed) { ${CALL}; }`,
            `if (inputs.len > 5 && bar.close > 1) { ${CALL}; }`,
            `if (bar.close > 1) return; ${CALL};`,
            `if (inputs.on) { if (bar.close > 1) { return; } } ${CALL};`,
            `if (bar.close > 1) throw new Error("x"); ${CALL};`,
            `skip: { if (bar.close > 1) break skip; ${CALL}; }`,
            `let on = true; if (on) { ${CALL}; }`,
            `if (Number("1")) { ${CALL}; }`,
            `const o = { on: true }; if (o.on) { ${CALL}; }`,
            `plot(bar.close > 1 ? ${CALL} : 2);`,
            `plot(bar.close > 1 && ${CALL}.current > 1 ? 1 : 0);`,
            `switch (inputs.len) { case 1: ${CALL}; }`,
            `const f = () => ${CALL}; f();`,
            `const o = { compute: () => ${CALL} }; o.compute();`,
            `const o = { run() { return ${CALL}; } }; o.run();`,
            `const o = { ["compute"]: () => ${CALL} }; o.compute();`,
        ];
        expectAll(cases.map((code) => [code, atLeast(19)]));
    });

    it("reports a call outside compute as incomplete", () => {
        expect(body("plot(1);", CONTEXT, "const top = ta.sma(1, 20); void top;")).toEqual(
            atLeast(19),
        );
    });
});

describe("extractWarmup: size and determinism", () => {
    it("replaces an oversized expression with its lower bound", () => {
        const calls = Array.from(
            { length: 40 },
            (_, i) => `ta.rsi(bar.close, inputs.len * ${i + 2});`,
        );
        expect(body(`${calls.join(" ")} ta.atr(50);`)).toEqual(atLeast(49));
    });

    it("stays small and fast for a chain that doubles at every step", () => {
        const steps = Array.from(
            { length: 40 },
            (_, i) =>
                `const s${i + 1} = ta.sma(s${i}.current + ta.ema(s${i}, inputs.len + ${i}).current, 3);`,
        );
        const warmup = body(`const s0 = ta.rsi(bar.close, inputs.slow); ${steps.join(" ")}`);
        expect(JSON.stringify(warmup).length).toBeLessThan(4_000);
    });

    it("does not depend on the order of the calls", () => {
        const one = body(
            "ta.sma(bar.close, inputs.len); ta.rsi(bar.close, inputs.slow); ta.atr(9);",
        );
        const two = body(
            "ta.atr(9); ta.rsi(bar.close, inputs.slow); ta.sma(bar.close, inputs.len);",
        );
        expect(JSON.stringify(one)).toBe(JSON.stringify(two));
    });
});

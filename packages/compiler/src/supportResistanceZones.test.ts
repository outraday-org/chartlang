// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import ts from "typescript";
import { compile } from "./api.js";
import { CORE_MODULE_PATH, createProgramForSource } from "./program.js";
import { extractMaxLookback } from "./analysis/extractMaxLookback.js";
import { createScriptRunner } from "../../runtime/src/createScriptRunner.js";
import { type CompiledModuleExport, buildBundleFromModule } from "../../runtime/src/loadBundle.js";
import { zoneFixture } from "../../runtime/src/structures/__fixtures__/zones.js";
import { capabilities, type Capabilities } from "@invinite-org/chartlang-adapter-kit";

const body = (expression: string) => `
import { defineIndicator, input, ta, plot } from "@invinite-org/chartlang-core";
export default defineIndicator({ name: "S/R", apiVersion: 1,
 inputs: { lookback: input.int(252, { min: 64, max: 512 }), left: input.int(5, { min: 1, max: 12 }) },
 compute({ inputs, ta, plot }) {
 const sr = ta.supportResistanceZones({ lookback: inputs.lookback, leftBars: inputs.left });
 ${expression}
 }});`;

describe("supportResistanceZones compiler contract", () => {
    it("keeps the public structures subpath in the package and create-only scaffold", async () => {
        const [packageText, scaffoldText] = await Promise.all([
            readFile(new URL("../../runtime/package.json", import.meta.url), "utf8"),
            readFile(new URL("../../../scripts/scaffold.ts", import.meta.url), "utf8"),
        ]);
        const expected = {
            types: "./dist/structures/structures.d.ts",
            import: "./dist/structures/structures.js",
            default: "./dist/structures/structures.js",
        };
        const packageValue: unknown = JSON.parse(packageText);
        expect(packageValue).toMatchObject({ exports: { "./structures": expected } });
        const source = ts.createSourceFile(
            "scaffold.ts",
            scaffoldText,
            ts.ScriptTarget.Latest,
            true,
        );
        const findRuntime = (node: ts.Node): ts.ObjectLiteralExpression | undefined => {
            if (
                ts.isPropertyAssignment(node) &&
                ts.isStringLiteral(node.name) &&
                node.name.text === "packages/runtime" &&
                ts.isObjectLiteralExpression(node.initializer)
            )
                return node.initializer;
            return ts.forEachChild(node, findRuntime);
        };
        const runtime = findRuntime(source);
        const entry = runtime?.properties.find(
            (property) =>
                ts.isPropertyAssignment(property) &&
                ts.isStringLiteral(property.name) &&
                property.name.text === "./structures",
        );
        if (
            entry === undefined ||
            !ts.isPropertyAssignment(entry) ||
            !ts.isObjectLiteralExpression(entry.initializer)
        )
            throw new Error("scaffold structures export missing");
        const conditions: Record<string, string> = {};
        for (const property of entry.initializer.properties) {
            if (
                ts.isPropertyAssignment(property) &&
                (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
                ts.isStringLiteral(property.initializer)
            )
                conditions[property.name.text] = property.initializer.text;
        }
        expect(conditions).toEqual(expected);
        expect(Object.keys(conditions).at(-1)).toBe("default");
    });
    it("mirrors every public zone type into the actual embedded declaration file", async () => {
        const source = await readFile(
            new URL("../../core/src/ta/support-resistance.ts", import.meta.url),
            "utf8",
        );
        const contract = ts.createSourceFile("contract.ts", source, ts.ScriptTarget.Latest, true);
        const { program } = createProgramForSource(body("plot(sr.support1.lower);"), {
            sourcePath: "parity.chart.ts",
        });
        const ambient = program.getSourceFile(CORE_MODULE_PATH);
        if (ambient === undefined) throw new Error("embedded declarations missing");
        const printer = ts.createPrinter({ removeComments: true });
        const declarationMap = (file: ts.SourceFile) => {
            const declarations = new Map<string, string>();
            const visit = (node: ts.Node): void => {
                if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node))
                    declarations.set(
                        node.name.text,
                        printer.printNode(ts.EmitHint.Unspecified, node, file).replace(/\s+/g, ""),
                    );
                ts.forEachChild(node, visit);
            };
            visit(file);
            return declarations;
        };
        const publicTypes = declarationMap(contract);
        const embeddedTypes = declarationMap(ambient);
        expect(publicTypes.size).toBeGreaterThan(15);
        for (const [name, definition] of publicTypes)
            expect(embeddedTypes.get(name), name).toBe(definition);
    });
    it.each([
        "plot(sr.support1.lower[1]);",
        "const lower = sr.support1.lower; plot(lower[1000]);",
        "const { support1: { generation: token } } = sr; plot(token[2000]);",
        "const { support1 } = sr; const { lower: bound } = support1; plot(bound[1000]);",
        "plot(sr.resistance8.upper[2]);",
        "const { support1, ...others } = sr; plot(others.resistance1.upper[1000]);",
    ])("compiles typed nested selectors and aliases: %s", async (expression) => {
        const compiled = await compile(body(expression), {
            apiVersion: 1,
            sourcePath: "zones.chart.ts",
        });
        expect(compiled.manifest.capabilities).toEqual(["indicators"]);
        expect(
            Object.keys(compiled.manifest.seriesCapacities).some((key) =>
                key.startsWith("sr:zones.chart.ts:"),
            ),
        ).toBe(true);
        expect(compiled.moduleSource).toMatch(/supportResistanceZones\("zones.chart.ts:/);
        expect(compiled.manifest.maxLookback).toBeGreaterThanOrEqual(
            expression.includes("2000") ? 2000 : expression.includes("1000") ? 1000 : 543,
        );
    });
    it("executes compiled nested aliases with deep literal and dynamic history indexing", async () => {
        const source = `import { defineIndicator, input, ta, plot } from "@invinite-org/chartlang-core";
        export default defineIndicator({ name: "Deep zone channels", apiVersion: 1,
            inputs: { age: input.int(1, { min: 1, max: 8 }) }, compute({ inputs, ta, plot }) {
                const sr = ta.supportResistanceZones({ lookback: 32, leftBars: 1, rightBars: 1, atrLength: 3, minTouches: 2, minSpan: 4, touchSpacing: 4 });
                const { support1: { lower } } = sr; const upper = sr.support1.upper;
                let age = inputs.age;
                plot(lower[1000], { title: "Deep lower" }); plot(upper[age], { title: "Dynamic upper" });
            } });`;
        const compiled = await compile(source, {
            apiVersion: 1,
            sourcePath: "deep-zones.chart.ts",
        });
        expect(compiled.manifest.maxLookback).toBe(1000);
        expect(compiled.manifest.seriesCapacities.dynamicFallback).toBe(5000);
        const loaded: CompiledModuleExport = await import(
            `data:text/javascript;base64,${Buffer.from(compiled.moduleSource).toString("base64")}`
        );
        const caps: Capabilities = {
            plots: capabilities.allLines(),
            drawings: new Set(),
            alerts: new Set(),
            inputs: new Set(["int"]),
            intervals: [],
            alertConditions: false,
            logs: false,
            multiTimeframe: false,
            multiSymbol: false,
            subPanes: 0,
            symInfoFields: new Set(),
            maxDrawingsPerScript: { lines: 0, labels: 0, boxes: 0, polylines: 0, other: 0 },
            maxLookback: 5000,
            maxTickHz: 10,
        };
        const runner = createScriptRunner({
            compiled: buildBundleFromModule(loaded),
            capabilities: caps,
        });
        try {
            await runner.onHistory(
                zoneFixture(1100).map(({ closed: _closed, ...entry }) => ({
                    ...entry,
                    interval: "1m",
                    symbol: "X",
                    volume: 1,
                })),
            );
            const result = runner.drain();
            expect(result.diagnostics).toEqual([]);
            expect(result.plots.slice(-2).map((entry) => entry.value)).toEqual([87.5, 92.5]);
        } finally {
            await runner.dispose();
        }
    });
    it.each(["support-resistance-zones", "support-resistance-zone-alert"])(
        "compiles canonical example %s",
        async (name) => {
            const source = await readFile(
                new URL(`../../../examples/scripts/${name}.chart.ts`, import.meta.url),
                "utf8",
            );
            const result = await compile(source, { apiVersion: 1, sourcePath: `${name}.chart.ts` });
            expect(result.manifest.maxLookback).toBeGreaterThanOrEqual(276);
        },
    );
    it("uses contract maxima for unknown/spread option objects", () => {
        const source = body(
            "const unknown = { ...inputs }; const other = ta.supportResistanceZones({ ...unknown }); plot(other.support1.lower);",
        );
        const { sourceFile, checker } = createProgramForSource(source, {
            sourcePath: "spread.chart.ts",
        });
        const result = extractMaxLookback(sourceFile, checker, "spread.chart.ts");
        expect(result.maxLookback).toBe(4480);
    });
    it.each([
        ["const lookback = 4096; ta.supportResistanceZones({ lookback });", 4120],
        ['ta.supportResistanceZones({ "lookback": 4096 });', 4120],
        [
            "const extra = { lookback: 4096 }; ta.supportResistanceZones({ lookback: 16, ...extra });",
            4480,
        ],
        ['ta.supportResistanceZones({ ["lookback"]: 4096 });', 4480],
    ] as const)("never under-sizes valid option object syntax: %s", (expression, expected) => {
        const { sourceFile, checker } = createProgramForSource(
            body(expression).replace(
                "const sr = ta.supportResistanceZones({ lookback: inputs.lookback, leftBars: inputs.left });",
                "",
            ),
            { sourcePath: "option-syntax.chart.ts" },
        );
        expect(extractMaxLookback(sourceFile, checker, "option-syntax.chart.ts").maxLookback).toBe(
            expected,
        );
    });
    it("sizes dynamic indices conservatively and does not treat geometry arrays as channels", () => {
        const source = body("let age = 2; const lower = sr.support1.lower; plot(lower[age]);");
        const { sourceFile, checker } = createProgramForSource(source, {
            sourcePath: "zones.chart.ts",
        });
        const result = extractMaxLookback(
            sourceFile,
            checker,
            "zones.chart.ts",
            sourceFile,
            new Map([
                ["lookback", 512],
                ["left", 12],
            ]),
        );
        expect(result.seriesCapacities.dynamicFallback).toBe(5000);
        expect(result.diagnostics.some((entry) => entry.code === "dynamic-series-index")).toBe(
            true,
        );
    });
    it.each([
        "plot(sr.support9.lower);",
        "const key: string = 'support1'; plot(sr[key].lower);",
        'plot(sr.support1.lower["not-an-age"]);',
        "for (let i = 0; i < 8; i += 1) { ta.supportResistanceZones(); }",
        "const { missing } = sr.support1; plot(missing);",
    ])("rejects invalid members/indexing/loop state: %s", async (expression) => {
        await expect(
            compile(body(expression), { apiVersion: 1, sourcePath: "zones.chart.ts" }),
        ).rejects.toThrow();
    });
});

// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { decode } from "@jridgewell/sourcemap-codec";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { EMA_CROSS, MULTI_EXPORT_COMPOSITION } from "./__fixtures__/scripts.js";
import { type CompiledScript, compile } from "./api.js";
import { bundleModule } from "./bundle.js";
import { createProducerResolver } from "./dependency/index.js";

// Each cell compiles up to nine scripts; a slow CI runner needs more than 5 s.
vi.setConfig({ testTimeout: 60_000 });

const SCRIPT = `import { defineIndicator } from "@invinite-org/chartlang-core";

// Types vanish in JavaScript, and the lines below them move up.
type Settings = {
    readonly length: number;
    readonly label: string;
};

const settings: Settings | undefined = undefined;

function lengthOf(value: Settings | undefined): number {
    return value!.length;
}

export default defineIndicator({
    name: "lines",
    apiVersion: 1,
    compute: ({ bar, plot, ta }) => {
        const average = ta.sma(bar.close, 3);

        plot(average.current + lengthOf(settings), { title: "Average" });

        if (bar.close.current > 1) {
            throw new Error("in compute");
        }
    },
});
`;

type Place = Readonly<{ source: string; line: number; column: number; text: string }>;

/** Where the map leads from the place `needle` has in the bundle. */
function placeOf(compiled: CompiledScript, needle: string): Place | null {
    const at = compiled.moduleSource.indexOf(needle);
    if (at === -1) throw new Error(`the bundle does not hold ${needle}`);
    const before = compiled.moduleSource.slice(0, at).split("\n");
    const column = before[before.length - 1].length;
    const map = JSON.parse(compiled.sourcemap ?? "") as {
        sources: string[];
        sourcesContent: string[];
        mappings: string;
    };
    const segment = decode(map.mappings)
        [before.length - 1].filter((entry) => entry[0] <= column)
        .at(-1);
    if (segment === undefined || segment.length === 1) return null;
    return {
        source: map.sources[segment[1]],
        line: segment[2] + 1,
        column: segment[3] + 1,
        text: map.sourcesContent[segment[1]].split(/\r?\n/)[segment[2]].slice(segment[3]),
    };
}

describe("the sourcemap of compile", () => {
    it("leads to the line and column the author wrote, not to the printed text", async () => {
        const compiled = await compile(SCRIPT, {
            apiVersion: 1,
            sourcePath: "scripts/lines.chart.ts",
            sourcemap: "external",
        });

        expect(placeOf(compiled, 'new Error("in compute")')).toEqual({
            source: "scripts/lines.chart.ts",
            line: 24,
            column: 19,
            text: 'new Error("in compute");',
        });
        expect(placeOf(compiled, "value.length")).toMatchObject({ line: 12, column: 12 });
        expect(placeOf(compiled, 'sma("scripts/')).toMatchObject({ line: 19, column: 28 });
        expect(placeOf(compiled, "lengthOf(settings)")).toMatchObject({ line: 21, column: 32 });
    });

    it("counts lines that end in CRLF", async () => {
        const compiled = await compile(SCRIPT.replaceAll("\n", "\r\n"), {
            apiVersion: 1,
            sourcePath: "lines.chart.ts",
            sourcemap: "external",
        });
        expect(placeOf(compiled, 'new Error("in compute")')).toMatchObject({
            line: 24,
            column: 19,
        });
    });

    it("leads through a minified bundle", async () => {
        const compiled = await compile(SCRIPT, {
            apiVersion: 1,
            sourcePath: "lines.chart.ts",
            sourcemap: "external",
            minify: true,
        });
        expect(placeOf(compiled, 'new Error("in compute")')).toMatchObject({
            line: 24,
            column: 19,
        });
    });

    it("holds the author's file alone, and nothing of core or of this machine", async () => {
        const { sourcemap = "" } = await compile(SCRIPT, {
            apiVersion: 1,
            sourcePath: "lines.chart.ts",
            sourcemap: "external",
        });
        const map = JSON.parse(sourcemap);
        expect(map.sources).toEqual(["lines.chart.ts"]);
        expect(map.sourcesContent).toEqual([SCRIPT]);
        expect(sourcemap).not.toContain(process.cwd());
    });

    it("gives no place for core's code and the compiler's own", async () => {
        const compiled = await compile(MULTI_EXPORT_COMPOSITION, {
            apiVersion: 1,
            sourcePath: "lines.chart.ts",
            sourcemap: "external",
        });
        expect(placeOf(compiled, "called outside compiled runtime")).toBeNull();
        expect(placeOf(compiled, "outputs: [{")).toBeNull();
        expect(placeOf(compiled, "{ localId:")).toBeNull();
    });

    it("leaves the module as it is without a map, byte for byte", async () => {
        for (const source of [SCRIPT, EMA_CROSS, MULTI_EXPORT_COMPOSITION]) {
            for (const minify of [false, true]) {
                const opts = { apiVersion: 1, sourcePath: "lines.chart.ts", minify } as const;
                const plain = await compile(source, opts);
                const mapped = await compile(source, { ...opts, sourcemap: "external" });
                const inline = await compile(source, { ...opts, sourcemap: "inline" });
                expect(mapped.moduleSource).toBe(plain.moduleSource);
                expect(inline.moduleSource.replace(/^\/\/# sourceMappingURL=data:.*\n/m, "")).toBe(
                    plain.moduleSource,
                );
            }
        }
    });

    it("says where the compiler's tail begins, which ties it to its module", async () => {
        const { moduleSource, sourcemap = "" } = await compile(SCRIPT, {
            apiVersion: 1,
            sourcePath: "lines.chart.ts",
            sourcemap: "external",
        });
        const { x_chartlang_bundleLength } = JSON.parse(sourcemap);
        expect(moduleSource.slice(x_chartlang_bundleLength)).toMatch(/^export const __manifest = /);
    });

    it("writes the same map inline", async () => {
        const opts = { apiVersion: 1, sourcePath: "lines.chart.ts" } as const;
        const inline = await compile(SCRIPT, { ...opts, sourcemap: "inline" });
        const external = await compile(SCRIPT, { ...opts, sourcemap: "external" });
        const encoded = /sourceMappingURL=data:application\/json;base64,(\S+)/.exec(
            inline.moduleSource,
        );
        const map = JSON.parse(Buffer.from(encoded?.[1] ?? "", "base64").toString("utf8"));
        expect(map.mappings).toBe(JSON.parse(external.sourcemap ?? "").mappings);
    });
});

const LEAF = `import { defineIndicator } from "@invinite-org/chartlang-core";

interface Unused { readonly a: number }

const leafStep = [1, 2];

export default defineIndicator({
    name: "leaf",
    apiVersion: 1,
    compute: ({ plot }) => {
        plot(leafStep[0], { title: "leaf" });
        throw new Error("in the leaf");
    },
});
`;

const BASE = `import { defineIndicator } from "@invinite-org/chartlang-core";
import leaf from "./leaf.chart";

export const extra = defineIndicator({
    name: "extra",
    apiVersion: 1,
    compute: () => {
        throw new Error("in the named export");
    },
});

export default defineIndicator({
    name: "base",
    apiVersion: 1,
    compute: ({ plot }) => {
        plot(leaf.output("leaf").current, { title: "line" });
        throw new Error("in the base");
    },
});
`;

const CONSUMER = `import { defineIndicator } from "@invinite-org/chartlang-core";

import base from "./base.chart";

export default defineIndicator({
    name: "consumer",
    apiVersion: 1,
    compute: ({ plot }) => {

        plot(base.output("line").current);
        throw new Error("in the consumer");
    },
});
`;

describe("the sourcemap of a composed script", () => {
    let dir = "";
    let relativeDir = "";

    beforeAll(async () => {
        dir = await mkdtemp(join(tmpdir(), "chartlang-map-"));
        relativeDir = relative(process.cwd(), dir);
        await writeFile(join(dir, "leaf.chart.ts"), LEAF);
        await writeFile(join(dir, "base.chart.ts"), BASE);
    });

    afterAll(async () => {
        await rm(dir, { recursive: true, force: true });
    });

    it("names each file's own lines, by a path like the caller's", async () => {
        const compiled = await compile(CONSUMER, {
            apiVersion: 1,
            sourcePath: join(relativeDir, "consumer.chart.ts"),
            sourcemap: "external",
        });
        const consumer = join(relativeDir, "consumer.chart.ts");
        const base = join(relativeDir, "base.chart.ts");
        const leaf = join(relativeDir, "leaf.chart.ts");

        expect(JSON.parse(compiled.sourcemap ?? "").sources).toEqual([leaf, base, consumer]);
        expect(placeOf(compiled, 'new Error("in the consumer")')).toMatchObject({
            source: consumer,
            line: 11,
            column: 15,
        });
        expect(placeOf(compiled, 'new Error("in the base")')).toMatchObject({
            source: base,
            line: 17,
            column: 15,
        });
        expect(placeOf(compiled, 'new Error("in the named export")')).toMatchObject({
            source: base,
            line: 8,
            column: 15,
        });
        expect(placeOf(compiled, 'new Error("in the leaf")')).toMatchObject({
            source: leaf,
            line: 12,
            column: 15,
        });
        // A dependency read is the compiler's call in the author's place.
        expect(placeOf(compiled, `__chartlang_depOutput("${consumer}`)).toMatchObject({
            source: consumer,
            line: 10,
            column: 14,
        });
    });

    it("names a dependency by its full path only beside a script named by one", async () => {
        const { sourcemap = "" } = await compile(CONSUMER, {
            apiVersion: 1,
            sourcePath: join(dir, "consumer.chart.ts"),
            sourcemap: "external",
        });
        expect(JSON.parse(sourcemap).sources).toEqual([
            join(dir, "leaf.chart.ts"),
            join(dir, "base.chart.ts"),
            join(dir, "consumer.chart.ts"),
        ]);
    });

    it("has no lines for a dependency whose resolver brings none", async () => {
        const leaf = await compile(LEAF, { apiVersion: 1, sourcePath: "leaf.chart.ts" });
        const compiled = await compile(
            CONSUMER.replace("./base.chart", "./leaf.chart").replace('"line"', '"leaf"'),
            {
                apiVersion: 1,
                sourcePath: join(relativeDir, "consumer.chart.ts"),
                sourcemap: "external",
                resolveProducer: createProducerResolver({ rootDir: dir }, async () => ({
                    moduleSource: leaf.moduleSource,
                    transformedSource: LEAF,
                    manifest: leaf.manifest,
                    siblings: [],
                })),
            },
        );
        expect(placeOf(compiled, 'new Error("in the leaf")')).toBeNull();
        expect(placeOf(compiled, 'new Error("in the consumer")')).toMatchObject({ line: 11 });
    });
});

describe("the sourcemap of bundleModule", () => {
    it("leads to the text it was given when that has no origin", async () => {
        const { moduleSource, sourcemap } = await bundleModule({
            transformedSource: "\nexport default { compute: () => missing.value };\n",
            sourcePath: "plain.chart.ts",
            sourcemap: "external",
            minify: false,
        });
        expect(
            placeOf({ moduleSource, sourcemap } as CompiledScript, "missing.value"),
        ).toMatchObject({ source: "plain.chart.ts", line: 2, column: 33 });
    });
});

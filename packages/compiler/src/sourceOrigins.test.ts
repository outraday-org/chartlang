// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { findOrigin, tracePrintedScript } from "./sourceOrigins.js";

function parse(source: string): ts.SourceFile {
    return ts.createSourceFile("a.ts", source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
}

describe("tracePrintedScript", () => {
    it("traces each node to its own place", () => {
        const points = tracePrintedScript("f(a, b);\n", parse("\n\nf(\n    a,\n    b,\n);\n"));
        expect(findOrigin(points, 0, 0)).toEqual([2, 0]);
        expect(findOrigin(points, 0, 2)).toEqual([3, 4]);
        expect(findOrigin(points, 0, 5)).toEqual([4, 4]);
    });

    it("notes nothing where text and tree part, and goes on behind it", () => {
        const points = tracePrintedScript(
            "const a = lowered;\nf(\na, b);\ng(c);\n",
            parse('import a from "./a.chart";\nf(a);\ng(c);\n'),
        );
        expect(points[0]).toEqual([]);
        // The call stands in both, its arguments do not.
        expect(findOrigin(points, 1, 0)).toEqual([1, 0]);
        expect(points[2]).toEqual([]);
        expect(findOrigin(points, 3, 2)).toEqual([2, 2]);
    });
});

describe("findOrigin", () => {
    it("never answers from another line", () => {
        expect(findOrigin([[[0, 7, 0]], [[4, 8, 2]]], 1, 3)).toBeNull();
        expect(findOrigin([[[0, 7, 0]]], 5, 0)).toBeNull();
    });
});

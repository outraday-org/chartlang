// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import ts from "typescript";

/**
 * One known place of a rewritten text: `[column, originalLine, originalColumn]`,
 * all 0-based. The line it stands on is its index in {@link OriginPoints}.
 *
 * @since 1.22
 * @stable
 * @example
 *     const point: OriginPoint = [4, 8, 2];
 *     void point;
 */
export type OriginPoint = readonly [column: number, originalLine: number, originalColumn: number];

/**
 * The known places of a rewritten text, by its 0-based line, each line in
 * column order.
 *
 * @since 1.22
 * @stable
 * @example
 *     const points: OriginPoints = [[], [[0, 8, 0]]];
 *     void points;
 */
export type OriginPoints = ReadonlyArray<ReadonlyArray<OriginPoint>>;

/**
 * Where a text the compiler hands to the bundler comes from: the author's
 * file by name, its text, and the places that lead back to it. Without
 * `points` the text IS the author's.
 *
 * @since 1.22
 * @stable
 * @example
 *     const origin: ScriptOrigin = { sourcePath: "demo.chart.ts", source: "" };
 *     void origin;
 */
export type ScriptOrigin = Readonly<{
    sourcePath: string;
    source: string;
    points?: OriginPoints;
}>;

type NodePair = readonly [written: ts.Node, authored: ts.Node];

function childrenOf(node: ts.Node): ReadonlyArray<ts.Node> {
    const children: ts.Node[] = [];
    ts.forEachChild(node, (child) => {
        children.push(child);
    });
    return children;
}

/**
 * The last place at or before `column` on `line`. Never one of another line.
 *
 * @since 1.22
 * @example
 *     findOrigin([[[0, 8, 2]]], 0, 5); // [8, 2]
 */
export function findOrigin(
    points: OriginPoints,
    line: number,
    column: number,
): readonly [line: number, column: number] | null {
    const found = points[line]?.filter((point) => point[0] <= column).at(-1);
    return found === undefined ? null : [found[1], found[2]];
}

/**
 * Walk a text and the tree it was written from side by side and note, for
 * every node that stands in both, where it came from. Where the two part (an
 * import the bundler lowers, a node the compiler made up) nothing is noted: a
 * place without an origin is honest, a neighbour's origin is a wrong line.
 *
 * @since 1.22
 * @example
 *     const fn: typeof traceOrigins = traceOrigins;
 *     void fn;
 */
export function traceOrigins(
    written: string,
    pairsOf: (writtenFile: ts.SourceFile) => ReadonlyArray<NodePair>,
    locate: (authored: ts.Node) => readonly [line: number, column: number] | null,
): OriginPoints {
    const file = ts.createSourceFile(
        "written.ts",
        written,
        ts.ScriptTarget.ES2022,
        true,
        ts.ScriptKind.TS,
    );
    const points: OriginPoint[][] = file.getLineStarts().map(() => []);
    const walk = ([node, authored]: NodePair): void => {
        const origin = locate(authored);
        if (origin !== null) {
            const at = file.getLineAndCharacterOfPosition(node.getStart(file));
            points[at.line].push([at.character, origin[0], origin[1]]);
        }
        const children = childrenOf(node);
        const authoredChildren = childrenOf(authored);
        if (children.length !== authoredChildren.length) return;
        children.forEach((child, index) => {
            const counterpart = authoredChildren[index];
            if (child.kind === counterpart.kind) walk([child, counterpart]);
        });
    };
    for (const pair of pairsOf(file)) walk(pair);
    for (const line of points) line.sort((a, b) => a[0] - b[0]);
    return points;
}

/**
 * The places of a printed script, traced to the text its author wrote.
 *
 * @since 1.22
 * @example
 *     const fn: typeof tracePrintedScript = tracePrintedScript;
 *     void fn;
 */
export function tracePrintedScript(printed: string, transformed: ts.SourceFile): OriginPoints {
    const authoredFile = ts.getOriginalNode(transformed, ts.isSourceFile);
    return traceOrigins(
        printed,
        (file) => [[file, transformed]],
        (node) => {
            const authored = ts.getOriginalNode(node);
            // A made-up node has no place; the file itself is no place in it.
            if (authored.pos < 0 || ts.isSourceFile(authored)) return null;
            const at = authoredFile.getLineAndCharacterOfPosition(authored.getStart(authoredFile));
            return [at.line, at.character];
        },
    );
}

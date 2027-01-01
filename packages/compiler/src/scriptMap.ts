// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { type SourceMapSegment, decode, encode } from "@jridgewell/sourcemap-codec";

import { type ScriptOrigin, findOrigin } from "./sourceOrigins.js";

/**
 * A stretch of whole lines in the text handed to the bundler. Without an
 * `origin` it is the compiler's own.
 *
 * @since 1.22
 * @example
 *     const piece: BundledPiece = { text: "const a = 1;" };
 *     void piece;
 */
export type BundledPiece = Readonly<{ text: string; origin?: ScriptOrigin }>;

// What the TypeScript scanner and esbuild both count as the end of a line.
const LINE_BREAK = /\r\n|[\n\r\u2028\u2029]/;

// FNV-1a. host-worker's `scriptError.ts` counts the same way.
function hashOf(text: string): number {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i += 1) {
        hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
    }
    return hash >>> 0;
}

/**
 * Turn the bundler's own map (bundle → the text it was handed) into a map to
 * the text the author wrote. Everything that is not the author's — core, the
 * compiler's helpers, a place without a known origin — stays in the map as a
 * segment WITHOUT a source, so a position there answers nothing instead of
 * the author's line before it.
 *
 * `bundle` binds the map to its module: the compiler's own tail
 * (`export const __manifest = …`) begins where it ends, and its hash tells one
 * version of a script from the next.
 *
 * @since 1.22
 * @example
 *     const fn: typeof composeScriptMap = composeScriptMap;
 *     void fn;
 */
export function composeScriptMap(
    opts: Readonly<{
        bundlerMap: string;
        pieces: ReadonlyArray<BundledPiece>;
        bundle?: string;
    }>,
): string {
    const bundledText = opts.pieces.map((piece) => piece.text).join("\n");
    const bundlerMap = JSON.parse(opts.bundlerMap) as {
        readonly mappings: string;
        readonly sourcesContent: ReadonlyArray<string | null>;
    };
    const bundledIndex = bundlerMap.sourcesContent.indexOf(bundledText);

    const origins: ScriptOrigin[] = [];
    // By line of the bundled text: which origin it belongs to, and which line of that piece it is.
    const lines: Array<readonly [origin: number, line: number] | null> = [];
    for (const { text, origin } of opts.pieces) {
        const index = origin === undefined ? -1 : origins.push(origin) - 1;
        text.split(LINE_BREAK).forEach((_, line) => {
            lines.push(index === -1 ? null : [index, line]);
        });
    }

    const originalOf = (
        line: number,
        column: number,
    ): readonly [origin: number, line: number, column: number] | null => {
        const place = lines[line];
        if (place === null) return null;
        const { points } = origins[place[0]];
        if (points === undefined) return [place[0], place[1], column];
        const found = findOrigin(points, place[1], column);
        return found === null ? null : [place[0], found[0], found[1]];
    };

    const mappings = decode(bundlerMap.mappings).map((segments) => {
        const line: SourceMapSegment[] = [];
        for (const segment of segments) {
            const original =
                segment.length !== 1 && segment[1] === bundledIndex
                    ? originalOf(segment[2], segment[3])
                    : null;
            if (original !== null) line.push([segment[0], ...original]);
            // Ends the author's stretch. Before one there is nothing to end.
            else if (line.length > 0 && line[line.length - 1].length > 1) line.push([segment[0]]);
        }
        return line;
    });

    return JSON.stringify({
        version: 3,
        sources: origins.map((origin) => origin.sourcePath),
        sourcesContent: origins.map((origin) => origin.source),
        names: [],
        mappings: encode(mappings),
        ...(opts.bundle === undefined
            ? {}
            : {
                  x_chartlang_bundleLength: opts.bundle.length,
                  x_chartlang_bundleHash: hashOf(opts.bundle),
              }),
    });
}

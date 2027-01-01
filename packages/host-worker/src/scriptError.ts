// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { decode } from "@jridgewell/sourcemap-codec";

import type { HostCompiledScript } from "./types.js";

/**
 * A place in a compiled module, 1-based as engines write it.
 *
 * @since 1.9
 * @stable
 * @example
 *     const position: ScriptPosition = { line: 120, column: 9 };
 *     void position;
 */
export type ScriptPosition = Readonly<{ line: number; column: number }>;

/**
 * A place in the text an author wrote, 1-based like a compile diagnostic.
 * `source` is the file: the `sourcePath` the script was compiled under, or
 * that of a `.chart` file it imports.
 *
 * @since 1.9
 * @stable
 * @example
 *     const position: ScriptSourcePosition = { source: "demo.chart.ts", line: 9, column: 3 };
 *     void position;
 */
export type ScriptSourcePosition = Readonly<{ source: string; line: number; column: number }>;

/**
 * An error a script threw. Without a known place `line`, `column` and
 * `source` are absent; they are never a guess.
 *
 * @since 1.9
 * @stable
 * @example
 *     const error: ScriptError = { message: "boom", source: "demo.chart.ts", line: 9, column: 3 };
 *     void error;
 */
export type ScriptError = Readonly<{ message: string }> & Partial<ScriptSourcePosition>;

// V8 writes `at f (<url>:<line>:<column>)`, WebKit and Firefox
// `f@<url>:<line>:<column>`. The module sits percent-encoded in its own
// address, so the address holds neither a blank nor a further colon. Only a
// line that is a frame counts: V8 opens the stack with the message, which may
// quote anything.
const MODULE_FRAME =
    /^\s*(?:at (?:async )?(?:.*\()?|.*@|)data:text\/javascript[^\s:]*:(\d+):(\d+)\)?$/gm;

const MODULE_ADDRESS = /data:text\/javascript\S*/g;

// A script may throw anything, also an object whose fields throw.
function framesOf(error: unknown): string {
    try {
        if (!(error instanceof Error) || typeof error.stack !== "string") return "";
        const header = String(error);
        return error.stack.startsWith(header) ? error.stack.slice(header.length) : error.stack;
    } catch {
        return "";
    }
}

/**
 * The places inside the script's `data:` module an error passed through,
 * innermost first, read from its stack in the forms of V8, WebKit and
 * Firefox. Empty when the stack names none.
 *
 * For a worker with its own boot. `lineOffset` is the number of lines that
 * boot puts in front of the compiled module, so that the answer counts from
 * the module's first line.
 *
 * @since 1.9
 * @stable
 * @example
 *     const error = new Error("boom");
 *     error.stack = "compute@data:text/javascript;charset=utf-8,x:13:5";
 *     readScriptErrorPositions(error, { lineOffset: 1 }); // [{ line: 12, column: 5 }]
 */
export function readScriptErrorPositions(
    error: unknown,
    options: Readonly<{ lineOffset?: number }> = {},
): ReadonlyArray<ScriptPosition> {
    const frames = framesOf(error);
    const lineOffset = options.lineOffset ?? 0;
    return [...frames.matchAll(MODULE_FRAME)]
        .map(([, line, column]) => ({ line: Number(line) - lineOffset, column: Number(column) }))
        .filter((position) => position.line >= 1);
}

/**
 * An error's message without the address of the module, which is the whole
 * module.
 *
 * @since 1.9
 * @example
 *     scriptErrorMessage(new Error("boom")); // "boom"
 */
export function scriptErrorMessage(error: unknown): string {
    try {
        const message = error instanceof Error ? error.message : String(error);
        return message.replace(MODULE_ADDRESS, "the script");
    } catch {
        return "unknown script error";
    }
}

// Where the compiler's own tail begins: the first text after the bundle.
const COMPILER_TAIL = "export const __manifest = ";

type DecodedMap = Readonly<{
    sources: ReadonlyArray<string>;
    mappings: ReturnType<typeof decode>;
}>;

// FNV-1a, as the compiler's `scriptMap.ts` writes it.
function hashOf(text: string): number {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i += 1) {
        hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
    }
    return hash >>> 0;
}

function decodeMap(
    compiled: Pick<HostCompiledScript, "moduleSource" | "sourcemap">,
): DecodedMap | null {
    if (compiled.sourcemap === undefined) return null;
    try {
        const map = JSON.parse(compiled.sourcemap) as {
            readonly sources: ReadonlyArray<string>;
            readonly mappings: string;
            readonly x_chartlang_bundleLength?: number;
            readonly x_chartlang_bundleHash?: number;
        };
        // Another compile's map, a module changed before its tail, or a map of
        // a compiler that counted in its own printed text: each would name a
        // wrong line.
        const { moduleSource } = compiled;
        const length = map.x_chartlang_bundleLength;
        if (length === undefined || !moduleSource.startsWith(COMPILER_TAIL, length)) return null;
        if (hashOf(moduleSource.slice(0, length)) !== map.x_chartlang_bundleHash) return null;
        return { sources: map.sources, mappings: decode(map.mappings) };
    } catch {
        return null;
    }
}

/**
 * Lead places in a compiled module back to the author's text, by the
 * `sourcemap` of the SAME compile (`compile(source, { sourcemap: "external" })`).
 * The mapper takes the places of one error, innermost first, and answers the
 * first that is the author's own code; `null` when none is. The map is decoded
 * on the first call.
 *
 * The text before `export const __manifest` must be what the compiler wrote.
 * A consumer may rewrite what follows; a module that no longer fits its map
 * gets no line.
 *
 * @since 1.9
 * @stable
 * @example
 *     const toSource = createScriptPositionMapper({ moduleSource: "export default {};" });
 *     toSource([{ line: 1, column: 1 }]); // null: compiled without a map
 */
export function createScriptPositionMapper(
    compiled: Pick<HostCompiledScript, "moduleSource" | "sourcemap">,
): (positions: ReadonlyArray<ScriptPosition>) => ScriptSourcePosition | null {
    let map: DecodedMap | null | undefined;
    return (positions) => {
        if (positions.length === 0) return null;
        if (map === undefined) map = decodeMap(compiled);
        if (map === null) return null;
        for (const { line, column } of positions) {
            const segment = map.mappings[line - 1]
                ?.filter((entry) => entry[0] <= column - 1)
                .at(-1);
            if (segment === undefined || segment.length === 1) continue;
            return {
                source: map.sources[segment[1]],
                line: segment[2] + 1,
                column: segment[3] + 1,
            };
        }
        return null;
    };
}

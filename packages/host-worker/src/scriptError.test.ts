// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { capabilities } from "@invinite-org/chartlang-adapter-kit";
import type { Capabilities, RuntimeDiagnostic } from "@invinite-org/chartlang-adapter-kit";
import type { Bar } from "@invinite-org/chartlang-core";
import { describe, expect, it, vi } from "vitest";

import { type CompiledScript, compile } from "../../compiler/src/api.js";
import { type WorkerBootScope, createWorkerBoot } from "./createWorkerBoot.js";
import { type CreateWorkerHostOpts, createWorkerHost } from "./createWorkerHost.js";
import type { HostToWorker, WorkerToHost } from "./protocol.js";
import {
    type ScriptError,
    createScriptPositionMapper,
    readScriptErrorPositions,
    scriptErrorMessage,
} from "./scriptError.js";
import type { HostCompiledScript, WorkerLike } from "./types.js";

const MODULE = "data:text/javascript;charset=utf-8,const%20a%20%3D%20f(1)%3B";

function errorWith(stack: string, message = "boom"): Error {
    const error = new Error(message);
    error.stack = stack;
    return error;
}

// The stacks are copied from a module worker in Chromium 148, Firefox 150 and
// WebKit 26.4, the address shortened.
describe("readScriptErrorPositions", () => {
    it("reads V8, innermost first", () => {
        const stack = `TypeError: Cannot read properties of undefined (reading 'z')
    at ${MODULE}:17:47
    at Array.map (<anonymous>)
    at Module.notFn (${MODULE}:17:32)
    at self.onmessage (http://localhost:3999/w.js:2:74)`;
        expect(readScriptErrorPositions(errorWith(stack))).toEqual([
            { line: 17, column: 47 },
            { line: 17, column: 32 },
        ]);
    });

    it("reads WebKit", () => {
        expect(
            readScriptErrorPositions(
                errorWith(`deep@${MODULE}:4:5\n@http://localhost:3999/w.js:2:74`),
            ),
        ).toEqual([{ line: 4, column: 5 }]);
        expect(readScriptErrorPositions(errorWith(`module code@${MODULE}:3:19`))).toEqual([
            { line: 3, column: 19 },
        ]);
    });

    it("reads Firefox", () => {
        const stack = `notFn/<@${MODULE}:17:43
notFn@${MODULE}:17:32
self.onmessage@http://localhost:3999/w.js:2:74
async*@http://localhost:3999/w.js:1:1
`;
        expect(readScriptErrorPositions(errorWith(stack))).toEqual([
            { line: 17, column: 43 },
            { line: 17, column: 32 },
        ]);
    });

    it("takes off the lines a consumer put in front, and never answers one of those", () => {
        const stack = `compute@${MODULE}:13:5\nwrap@${MODULE}:1:9`;
        expect(readScriptErrorPositions(errorWith(stack), { lineOffset: 1 })).toEqual([
            { line: 12, column: 5 },
        ]);
    });

    it("does not read a place out of the message", () => {
        const message = `see ${MODULE}:3:4`;
        expect(
            readScriptErrorPositions(
                errorWith(`Error: ${message}\n    at f (${MODULE}:8:9)`, message),
            ),
        ).toEqual([{ line: 8, column: 9 }]);
    });

    it("does not read a place out of a message that was changed later", () => {
        // V8 keeps the message of the moment the error was made.
        const stack = `Error: see ${MODULE}:5:3\n    at f (${MODULE}:8:9)`;
        expect(readScriptErrorPositions(errorWith(stack, "other"))).toEqual([
            { line: 8, column: 9 },
        ]);
    });

    it("answers nothing for an error that cannot be read", () => {
        const hostile = new Error("x");
        Object.defineProperty(hostile, "stack", {
            get: () => {
                throw new Error("gotcha");
            },
        });
        expect(readScriptErrorPositions(hostile)).toEqual([]);
    });

    it("answers nothing without a frame of the module", () => {
        expect(readScriptErrorPositions(errorWith("repeat@[native code]"))).toEqual([]);
        expect(readScriptErrorPositions("thrown text")).toEqual([]);
        const bare = new Error("no stack");
        Object.defineProperty(bare, "stack", { value: undefined });
        expect(readScriptErrorPositions(bare)).toEqual([]);
    });
});

describe("scriptErrorMessage", () => {
    it("leaves the module's address out", () => {
        expect(scriptErrorMessage(new Error(`Failed to import ${MODULE}`))).toBe(
            "Failed to import the script",
        );
        expect(scriptErrorMessage("thrown text")).toBe("thrown text");
        expect(scriptErrorMessage(Object.create(null))).toBe("unknown script error");
    });
});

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
    compute: ({ bar }) => {
        if (bar.close.current === 1) lengthOf(settings);

        if (bar.close.current === 2) {
            throw new Error("in compute");
        }

        if (bar.close.current === 3) throw "thrown text";
    },
});
`;

const SOURCE_PATH = "lines.chart.ts";

function compileLines(source = SCRIPT): Promise<CompiledScript> {
    return compile(source, { apiVersion: 1, sourcePath: SOURCE_PATH, sourcemap: "external" });
}

describe("createScriptPositionMapper", () => {
    const positionOf = (moduleSource: string, needle: string): { line: number; column: number } => {
        const before = moduleSource.slice(0, moduleSource.indexOf(needle)).split("\n");
        return { line: before.length, column: before[before.length - 1].length + 1 };
    };

    it("answers the author's line, also after the manifest was rewritten", async () => {
        const compiled = await compileLines();
        const at = positionOf(compiled.moduleSource, 'new Error("in compute")');
        const expected = { source: SOURCE_PATH, line: 22, column: 19 };
        expect(createScriptPositionMapper(compiled)([at])).toEqual(expected);

        const rewritten = compiled.moduleSource.replaceAll('"maxLookback":0', '"maxLookback":5000');
        expect(rewritten).not.toBe(compiled.moduleSource);
        const toSource = createScriptPositionMapper({ ...compiled, moduleSource: rewritten });
        expect(toSource([at])).toEqual(expected);
        expect(toSource([])).toBeNull();
    });

    it("passes over core's code to the author's line that called it", async () => {
        const compiled = await compileLines();
        const inCore = positionOf(compiled.moduleSource, "called outside compiled runtime");
        const inScript = positionOf(compiled.moduleSource, "value.length");
        const toSource = createScriptPositionMapper(compiled);
        expect(toSource([inCore])).toBeNull();
        expect(toSource([inCore, inScript])).toMatchObject({ line: 12, column: 12 });
        expect(toSource([{ line: 1_000_000, column: 1 }])).toBeNull();
    });

    it("refuses the map of an edit that kept the length", async () => {
        const old = await compileLines();
        const edited = await compileLines(SCRIPT.replace("thrown text", "other words"));
        const at = positionOf(edited.moduleSource, 'new Error("in compute")');
        expect(edited.moduleSource).toHaveLength(old.moduleSource.length);
        expect(createScriptPositionMapper(edited)([at])).toMatchObject({ line: 22 });
        const stale = { ...edited, sourcemap: old.sourcemap ?? "" };
        expect(createScriptPositionMapper(stale)([at])).toBeNull();
    });

    it("answers nothing rather than a wrong line", async () => {
        const compiled = await compileLines();
        const at = positionOf(compiled.moduleSource, 'new Error("in compute")');
        const { moduleSource, sourcemap = "" } = compiled;
        const withMap = (map: string | undefined, source = moduleSource): HostCompiledScript => ({
            moduleSource: source,
            manifest: compiled.manifest,
            ...(map === undefined ? {} : { sourcemap: map }),
        });
        // No map, a broken one, a line in front of the code, and the map of a
        // compiler that did not say which module it belongs to.
        const { x_chartlang_bundleLength: _bound, ...unbound } = JSON.parse(sourcemap);
        for (const script of [
            withMap(undefined),
            withMap("{"),
            withMap(sourcemap, `\n${moduleSource}`),
            withMap(JSON.stringify(unbound)),
        ]) {
            expect(createScriptPositionMapper(script)([at])).toBeNull();
        }
    });
});

function makeCapabilities(): Capabilities {
    return {
        plots: capabilities.allLines(),
        drawings: new Set(),
        alerts: new Set(),
        alertConditions: false,
        logs: false,
        inputs: new Set(),
        intervals: [],
        multiTimeframe: false,
        multiSymbol: false,
        subPanes: 0,
        symInfoFields: new Set(),
        maxDrawingsPerScript: { lines: 0, labels: 0, boxes: 0, polylines: 0, other: 0 },
        maxLookback: 5_000,
        maxTickHz: 10,
    };
}

/** The host and the real boot, joined by structured clones instead of a worker. */
function boot(opts: Omit<CreateWorkerHostOpts, "capabilities" | "workerLike"> = {}) {
    const posted: HostToWorker[] = [];
    const answered: WorkerToHost[] = [];
    let toPage: (ev: MessageEvent<unknown>) => void = () => undefined;
    let toBoot: (ev: MessageEvent<HostToWorker>) => unknown = () => undefined;
    const scope: WorkerBootScope = {
        addEventListener: (_type, listener) => {
            toBoot = listener;
        },
        postMessage: (msg) => {
            answered.push(msg);
            toPage({ data: structuredClone(msg) } as MessageEvent<unknown>);
        },
    };
    const workerLike: WorkerLike = {
        addEventListener: (type: string, listener: unknown) => {
            if (type === "message") toPage = listener as typeof toPage;
        },
        postMessage: (msg) => {
            posted.push(msg as HostToWorker);
            toBoot({ data: structuredClone(msg) } as MessageEvent<HostToWorker>);
        },
    };
    createWorkerBoot(scope);
    const host = createWorkerHost({ capabilities: makeCapabilities(), workerLike, ...opts });
    return { host, posted, answered };
}

const barWith = (close: number): Bar => ({
    time: 60_000,
    open: close,
    high: close,
    low: close,
    close,
    volume: 1,
    symbol: "X",
    interval: "1m",
});

const DEPENDENCY = `import { defineIndicator } from "@invinite-org/chartlang-core";

export default defineIndicator({
    name: "base",
    apiVersion: 1,
    compute: ({ bar, plot }) => {
        plot(bar.close, { title: "line" });
        if (bar.close.current > 1) {
            throw new Error("in the dependency");
        }
    },
});
`;

const COMPOSED = `import { defineIndicator } from "@invinite-org/chartlang-core";
import base from "./base.chart";

export const second = defineIndicator({
    name: "second",
    apiVersion: 1,
    compute: ({ bar }) => {
        if (bar.close.current > 1) throw new Error("in the second export");
    },
});

export default defineIndicator({
    name: "first",
    apiVersion: 1,
    compute: ({ plot }) => {
        plot(base.output("line").current);
    },
});
`;

describe("an error in a dependency or a second export", () => {
    const diagnosticsOf = async (
        load: (compiled: CompiledScript) => HostCompiledScript,
    ): Promise<ReadonlyArray<RuntimeDiagnostic>> => {
        const compiled = await compile(COMPOSED, {
            apiVersion: 1,
            sourcePath: "scripts/composed.chart.ts",
            sourcemap: "external",
            inMemoryChartSources: { "./base.chart": DEPENDENCY },
        });
        const { host } = boot();
        await host.load(load(compiled));
        const diagnostics: RuntimeDiagnostic[] = [];
        for (const [index, close] of [1, 2, 3].entries()) {
            const bar = { ...barWith(close), time: 60_000 * (index + 1) };
            await host.push({ kind: "close", bar });
            diagnostics.push(...(await host.drain()).diagnostics);
        }
        return diagnostics.filter(({ code }) => code === "dep-error");
    };

    it("is named with its line, once, and the script goes on", async () => {
        const diagnostics = await diagnosticsOf((compiled) => compiled);
        expect(
            diagnostics.map(({ bar, message, sourcePosition }) => ({
                bar,
                message,
                at: sourcePosition && `${sourcePosition.source}:${sourcePosition.line}`,
            })),
        ).toEqual([
            { bar: 1, message: "in the dependency", at: "scripts/base.chart.ts:9" },
            { bar: 1, message: "in the second export", at: "scripts/composed.chart.ts:8" },
            { bar: 2, message: "in the dependency", at: undefined },
            { bar: 2, message: "in the second export", at: undefined },
        ]);
    });

    it("has no line without the sourcemap", async () => {
        const diagnostics = await diagnosticsOf(({ moduleSource, manifest }) => ({
            moduleSource,
            manifest,
        }));
        expect(diagnostics).toHaveLength(4);
        expect(diagnostics.every((entry) => entry.sourcePosition === undefined)).toBe(true);
    });
});

describe("an error a script throws", () => {
    const errorOf = async (
        close: number,
        load: (compiled: CompiledScript) => HostCompiledScript = (compiled) => compiled,
    ): Promise<ScriptError | undefined> => {
        const onScriptError = vi.fn<(error: ScriptError) => void>();
        const onWorkerError = vi.fn<(message: string) => void>();
        const { host } = boot({ onScriptError, onWorkerError });
        await host.load(load(await compileLines()));
        await host.push({ kind: "close", bar: barWith(close) });
        await host.drain();
        expect(onWorkerError).not.toHaveBeenCalled();
        return onScriptError.mock.calls[0]?.[0];
    };

    it("is named with the line in compute", async () => {
        expect(await errorOf(2)).toEqual({
            message: "in compute",
            source: SOURCE_PATH,
            line: 22,
            column: 19,
        });
    });

    it("is named with the line in a helper, below types that vanish", async () => {
        expect(await errorOf(1)).toMatchObject({ source: SOURCE_PATH, line: 12 });
    });

    it("keeps its message when its place is not known", async () => {
        expect(await errorOf(3)).toEqual({ message: "thrown text" });
        const withoutMap = ({ moduleSource, manifest }: CompiledScript): HostCompiledScript => ({
            moduleSource,
            manifest,
        });
        expect(await errorOf(2, withoutMap)).toEqual({ message: "in compute" });
    });

    it("is named with the line at the top of the file, and still rejects load()", async () => {
        const onScriptError = vi.fn<(error: ScriptError) => void>();
        const compiled = await compileLines(
            SCRIPT.replace(
                "\nfunction lengthOf",
                "const first = lengthOf(settings);\nvoid first;\nfunction lengthOf",
            ),
        );
        const { host } = boot({ onScriptError });
        await expect(host.load(compiled)).rejects.toThrow("Cannot read properties of undefined");
        expect(onScriptError).toHaveBeenCalledTimes(1);
        expect(onScriptError.mock.calls[0]?.[0]).toMatchObject({ source: SOURCE_PATH, line: 13 });
    });

    it("is mapped with its own script's map while the next one loads", async () => {
        const onScriptError = vi.fn<(error: ScriptError) => void>();
        const { host } = boot({ onScriptError });
        await host.load(await compileLines());
        const next = await compile(`// next\n${SCRIPT}`, {
            apiVersion: 1,
            sourcePath: "next.chart.ts",
            sourcemap: "external",
        });
        void host.push({ kind: "close", bar: barWith(2) });
        await host.load(next);
        await host.push({ kind: "close", bar: barWith(2) });
        await host.drain();
        expect(onScriptError.mock.calls.map(([error]) => [error.source, error.line])).toEqual([
            [SOURCE_PATH, 22],
            ["next.chart.ts", 23],
        ]);
    });

    it("leaves the worker usable when a file throws something unreadable", async () => {
        const { host } = boot();
        const hostile = await compileLines(
            SCRIPT.replace("\nfunction lengthOf", "throw Object.create(null);\nfunction lengthOf"),
        );
        await expect(host.load(hostile)).rejects.toThrow("unknown script error");
        await host.load(await compileLines());
    });

    it("goes to onWorkerError as before when nobody asked for script errors", async () => {
        const onWorkerError = vi.fn<(message: string) => void>();
        const { host, posted } = boot({ onWorkerError });
        await host.load(await compileLines());
        await host.push({ kind: "close", bar: barWith(2) });
        await host.drain();
        expect(onWorkerError.mock.calls).toEqual([["in compute"]]);
        // The map holds the author's text and stays on the page.
        expect(JSON.stringify(posted)).not.toContain("sourcemap");
    });

    it("is not what a misused host reports", async () => {
        const onScriptError = vi.fn<(error: ScriptError) => void>();
        const onWorkerError = vi.fn<(message: string) => void>();
        const { host } = boot({ onScriptError, onWorkerError });
        await host.push({ kind: "close", bar: barWith(2) });
        await vi.waitFor(() => {
            expect(onWorkerError).toHaveBeenCalledWith("candleEvent before load");
        });
        expect(onScriptError).not.toHaveBeenCalled();
    });
});

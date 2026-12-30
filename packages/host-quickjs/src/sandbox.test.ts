// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { capabilities } from "@invinite-org/chartlang-adapter-kit";
import type { Capabilities, RunnerEmissions } from "@invinite-org/chartlang-adapter-kit";
import type { Bar, ScriptManifest } from "@invinite-org/chartlang-core";
import { describe, expect, it } from "vitest";

import { createQuickJsHost } from "./createQuickJsHost.js";
import { QuickJsStepAbortedError } from "./errors.js";
import { QUICKJS_STEPS_PER_INTERRUPT_POLL } from "./limits.js";

type RunResult = Readonly<{
    emissions: RunnerEmissions;
    hostErrors: ReadonlyArray<string>;
}>;

function makeCapabilities(): Capabilities {
    return {
        plots: capabilities.allLines(),
        drawings: capabilities.allPhase3Drawings(),
        alerts: capabilities.alerts("toast"),
        alertConditions: false,
        logs: false,
        inputs: new Set(),
        intervals: [],
        multiTimeframe: false,
        multiSymbol: false,
        subPanes: 0,
        symInfoFields: new Set(),
        maxDrawingsPerScript: { lines: 10, labels: 10, boxes: 10, polylines: 10, other: 10 },
        maxLookback: 5_000,
        maxTickHz: 10,
    };
}

function manifest(name: string): ScriptManifest {
    return {
        apiVersion: 1,
        kind: "indicator",
        name,
        inputs: {},
        capabilities: ["indicators"],
        requestedIntervals: [],
        userPickableInterval: false,
        seriesCapacities: { ohlcv: 32 },
        maxLookback: 10,
    };
}

function bar(index = 0): Bar {
    const close = index + 1;
    const open = close - 0.25;
    const high = close + 0.5;
    const low = close - 0.5;
    return {
        time: 1_700_000_000_000 + index * 60_000,
        open,
        high,
        low,
        close,
        hl2: (high + low) / 2,
        hlc3: (high + low + close) / 3,
        ohlc4: (open + high + low + close) / 4,
        hlcc4: (high + low + close + close) / 4,
        volume: close * 100,
        symbol: "X",
        interval: "1m",
    };
}

function source(name: string, compute: string): { manifest: ScriptManifest; moduleSource: string } {
    const m = manifest(name);
    return {
        manifest: m,
        moduleSource: `
export default {
    manifest: ${JSON.stringify(m)},
    compute: ${compute},
};
`,
    };
}

const NO_EMISSIONS: RunnerEmissions = {
    plots: [],
    drawings: [],
    alerts: [],
    alertConditions: [],
    orders: [],
    logs: [],
    diagnostics: [],
    fromBar: 0,
    toBar: 0,
};

async function run(
    name: string,
    compute: string,
    opts: {
        readonly maxHeapBytes?: number;
        readonly maxStepMs?: number;
        readonly maxSteps?: number;
    } = {},
): Promise<RunResult> {
    const hostErrors: string[] = [];
    const compiled = source(name, compute);
    const host = createQuickJsHost({
        capabilities: makeCapabilities(),
        limits: opts,
        onHostError: (message) => {
            hostErrors.push(message);
        },
    });
    await host.load(compiled);
    await host.push({ kind: "close", bar: bar() });
    // A step the runtime ABORTED leaves `ta` state truncated, so the host
    // refuses to drain it. That is the contract under test in
    // "refuses to drain after an aborted step" — here it only has to not mask
    // the host errors the hostile-script assertions look at.
    let emissions = NO_EMISSIONS;
    try {
        emissions = await host.drain();
    } catch (err) {
        if (!(err instanceof QuickJsStepAbortedError)) throw err;
        hostErrors.push(`drain refused: ${err.message}`);
    }
    host.dispose();
    return { emissions, hostErrors };
}

function makeHost(hostErrors: string[]): ReturnType<typeof createQuickJsHost> {
    return createQuickJsHost({
        capabilities: makeCapabilities(),
        onHostError: (message) => {
            hostErrors.push(message);
        },
    });
}

function makeExternalSeriesHost(hostErrors: string[]): ReturnType<typeof createQuickJsHost> {
    return createQuickJsHost({
        capabilities: { ...makeCapabilities(), inputs: new Set(["external-series"]) },
        onHostError: (message) => {
            hostErrors.push(message);
        },
    });
}

function expectNoNonTimingHostErrors(hostErrors: ReadonlyArray<string>): void {
    expect(hostErrors.filter((message) => !message.startsWith("step overshoot "))).toEqual([]);
}

describe("host-quickjs sandbox escapes", () => {
    it("blocks top-level Function constructor reach while loading compiled modules", async () => {
        const hostErrors: string[] = [];
        const host = makeExternalSeriesHost(hostErrors);
        const m = manifest("top-level function");

        await host.load({
            manifest: m,
            moduleSource: `
const escaped = typeof Function === "function" ? Function("return 1")() : 0;
export default {
    manifest: ${JSON.stringify(m)},
    compute: ({ plot }) => {
        plot("sandbox.top-level:1:1#0", escaped, {});
    },
};
`,
        });
        await host.push({ kind: "close", bar: bar() });
        const out = await host.drain();

        expectNoNonTimingHostErrors(hostErrors);
        expect(out.plots[0]).toMatchObject({
            slotId: "sandbox.top-level:1:1#0",
            value: 0,
        });
        host.dispose();
    });

    it("blocks Function constructor reach", async () => {
        const result = await run(
            "function constructor",
            `() => {
                const F = (0, eval)("Function");
                F("return 1")();
            }`,
        );

        expect(result.hostErrors.join("\n")).toMatch(
            /eval|ReferenceError|not defined|not a function/i,
        );
        expect(result.emissions.plots).toEqual([]);
        expect(result.emissions.alerts).toEqual([]);
    });

    it("blocks eval", async () => {
        const result = await run("eval", `() => { eval("1"); }`);

        expect(result.hostErrors.join("\n")).toMatch(
            /eval|ReferenceError|not defined|not a function/i,
        );
        expect(result.emissions.plots).toEqual([]);
    });

    it("removes Function and eval from the guest global after hardening", async () => {
        const result = await run(
            "global hardening",
            `({ plot }) => {
                const fnGone = typeof Function === "undefined" ? 1 : 0;
                const evalGone = typeof eval === "undefined" ? 1 : 0;
                plot("sandbox.hardening:1:1#0", fnGone + evalGone, {});
            }`,
        );

        expectNoNonTimingHostErrors(result.hostErrors);
        expect(result.emissions.plots[0]).toMatchObject({
            slotId: "sandbox.hardening:1:1#0",
            value: 2,
        });
    });

    it("blocks dynamic import", async () => {
        const result = await run(
            "dynamic import",
            `async () => {
                await import("./malicious");
            }`,
        );

        expect(result.hostErrors.join("\n")).toMatch(/import|module|malicious/i);
        expect(result.emissions.plots).toEqual([]);
    });

    it("blocks globalThis access from leaking to the host realm", async () => {
        Reflect.deleteProperty(globalThis, "leaked");
        const result = await run(
            "globalThis containment",
            `({ plot }) => {
                globalThis.leaked = 1;
                plot("sandbox.global:1:1#0", globalThis.leaked, {});
            }`,
        );

        expect(Reflect.get(globalThis, "leaked")).toBeUndefined();
        expectNoNonTimingHostErrors(result.hostErrors);
        expect(result.emissions.plots[0]).toMatchObject({ value: 1 });
    });

    it("blocks host-object capture through non-JsonValue alert meta", async () => {
        const result = await run(
            "structured clone capture",
            `({ alert, bar }) => {
                alert("sandbox.clone:1:1#0", "capture", { meta: { bar, fn: () => 1 } });
            }`,
        );

        expectNoNonTimingHostErrors(result.hostErrors);
        expect(result.emissions.alerts).toEqual([]);
        expect(result.emissions.diagnostics[0]).toMatchObject({
            code: "malformed-emission",
            slotId: "sandbox.clone:1:1#0",
        });
        // `bar` is a host object, not JSON: it carries the `bar.point(...)`
        // method and — when the host supplied no venue close for this bar — an
        // `undefined` `bar.closeTime` or `bar.vwap`. The membrane rejects
        // whichever it walks into first, before it ever reaches the bare `fn`.
        // The offending FIELD is incidental; that a host-object capture is
        // blocked, named by path, is the contract.
        expect(result.emissions.diagnostics[0]?.message).toMatch(
            /^alert\.meta\.bar\.(closeTime|vwap|point)\b/,
        );
    });

    it("blocks infinite-loop DoS", async () => {
        const result = await run(
            "infinite loop",
            `() => {
                while (true) {}
            }`,
            { maxStepMs: 1 },
        );

        expect(result.hostErrors.join("\n")).toMatch(/interrupted|interrupt|step overshoot/i);
        expect(result.emissions.plots).toEqual([]);
    });

    it("blocks a module whose TOP LEVEL never returns", async () => {
        const hostErrors: string[] = [];
        const m = manifest("slow load");
        const host = createQuickJsHost({
            capabilities: makeCapabilities(),
            limits: { maxLoadTimeoutMs: 50 },
            onHostError: (message) => {
                hostErrors.push(message);
            },
        });

        const startedAt = performance.now();
        // Bounded rather than infinite: if the load budget were NOT enforced,
        // this test would still finish — it would just take the full 3s, which
        // the elapsed assertion below catches. An infinite loop would instead
        // wedge the runner with no way back.
        const loading = host.load({
            manifest: m,
            moduleSource: `
const until = Date.now() + 3000;
while (Date.now() < until) {}
export default {
    manifest: ${JSON.stringify(m)},
    compute: ({ plot }) => { plot("sandbox.slow-load:1:1#0", 1, {}); },
};
`,
        });

        await expect(loading).rejects.toBeInstanceOf(QuickJsStepAbortedError);
        expect(performance.now() - startedAt).toBeLessThan(1_500);
        host.dispose();
    });

    it("bounds a heavy loop by maxSteps, independent of the wall clock", async () => {
        // A one-minute wall-clock budget: time can never be the cause here, so
        // whether the loop finishes depends only on the deterministic step
        // count — the same answer on a fast laptop and a loaded CI runner. One
        // million iterations need a few hundred interrupt polls.
        const heavy = `({ plot }) => {
            let s = 0;
            for (let i = 0; i < 1000000; i += 1) { s += i; }
            plot("sandbox.heavy-loop:1:1#0", s, {});
        }`;

        const tight = await run("heavy loop tight", heavy, {
            maxStepMs: 60_000,
            maxSteps: 100 * QUICKJS_STEPS_PER_INTERRUPT_POLL,
        });
        expect(tight.hostErrors[0]).toMatch(/^step budget exceeded \(maxSteps 1000000\)/);
        expect(tight.hostErrors.join("\n")).toMatch(/drain refused/);
        expect(tight.emissions.plots).toEqual([]);

        const roomy = await run("heavy loop roomy", heavy, {
            maxStepMs: 60_000,
            maxSteps: 2_000 * QUICKJS_STEPS_PER_INTERRUPT_POLL,
        });
        expect(roomy.hostErrors).toEqual([]);
        expect(roomy.emissions.plots.map((p) => p.value)).toEqual([499_999_500_000]);
    });

    it("reports the steps reason on the refusals of a step-aborted host", async () => {
        const host = createQuickJsHost({
            capabilities: makeCapabilities(),
            limits: { maxStepMs: 60_000, maxSteps: 10 * QUICKJS_STEPS_PER_INTERRUPT_POLL },
        });
        await host.load(source("endless", "() => { for (;;) {} }"));
        await host.push({ kind: "close", bar: bar() });

        await expect(host.drain()).rejects.toMatchObject({
            name: "QuickJsStepAbortedError",
            reason: "steps",
        });
        host.dispose();
    });

    it("refuses to drain after an aborted step, and still disposes", async () => {
        const hostErrors: string[] = [];
        const host = createQuickJsHost({
            capabilities: makeCapabilities(),
            limits: { maxStepMs: 1 },
            onHostError: (message) => {
                hostErrors.push(message);
            },
        });

        await host.load(source("aborted step", "() => { while (true) {} }"));
        await host.push({ kind: "close", bar: bar() });

        // Truncated `ta` state must never be served as if it were a result.
        await expect(host.drain()).rejects.toBeInstanceOf(QuickJsStepAbortedError);
        // A further push is refused too — reported, not thrown, because `push`
        // returns void and swallows by contract.
        await host.push({ kind: "close", bar: bar(1) });
        expect(hostErrors.join("\n")).toMatch(/host is unusable/i);

        // Teardown must work on a poisoned host, or nothing could be cleaned up.
        expect(() => {
            host.dispose();
        }).not.toThrow();
    });

    it("blocks OOM exhaustion", async () => {
        const result = await run(
            "oom",
            `() => {
                Array(50_000_000).fill(0);
            }`,
            { maxHeapBytes: 16 * 1024 * 1024 },
        );

        expect(result.hostErrors.join("\n")).toMatch(/quickjs-oom|out of memory|memory/i);
        expect(result.emissions.plots).toEqual([]);
    });

    it("blocks realm leak via Reflect", async () => {
        const result = await run(
            "reflect realm",
            `({ alert }) => {
                const proto = Reflect.getPrototypeOf(Reflect);
                alert("sandbox.reflect:1:1#0", "realm", {
                    meta: { hasHostMethod: typeof proto?.postMessage },
                });
            }`,
        );

        expectNoNonTimingHostErrors(result.hostErrors);
        expect(result.emissions.alerts[0]?.meta).toEqual({ hasHostMethod: "undefined" });
    });

    it("blocks Symbol.iterator hijack from breaking emission serialization", async () => {
        const result = await run(
            "iterator hijack",
            `({ bar, plot }) => {
                Object.defineProperty(Object.prototype, Symbol.iterator, {
                    get() { throw new Error("hijacked"); },
                    configurable: true,
                });
                plot("sandbox.iterator:1:1#0", bar.close, {});
            }`,
        );

        expectNoNonTimingHostErrors(result.hostErrors);
        expect(result.emissions.plots[0]).toMatchObject({
            slotId: "sandbox.iterator:1:1#0",
            value: 1,
        });
    });

    it("permits the runtime-installed __chartlang_depOutput global to flow through the guest realm", async () => {
        // §22.10 indicator-composition: the bundler synthesises a
        // top-of-bundle shim `const __chartlang_depOutput =
        // globalThis.__chartlang_depOutput ?? …` and the runtime
        // installs the global before bundle evaluation. A guest module
        // referencing the global through the shim must NOT trip a
        // sandbox-escape diagnostic — the global is supplied by the
        // host realm via the runtime's `installDepOutputGlobal()` and
        // simply prefixes a fallback throw when absent.
        const hostErrors: string[] = [];
        const host = makeHost(hostErrors);
        const m = manifest("dep-output-shim");
        await host.load({
            manifest: m,
            moduleSource: `
const __chartlang_depOutput = globalThis.__chartlang_depOutput ?? (() => { throw new Error("missing"); });
export default {
    manifest: ${JSON.stringify(m)},
    compute: ({ plot }) => {
        // The shim's identifier is reachable at runtime; pin that the
        // sandbox neither rejects the binding name nor silently nukes
        // it. Using \`typeof\` keeps the plot value a clean number.
        const reachable = typeof __chartlang_depOutput === "function" ? 1 : 0;
        plot("sandbox.dep-shim:1:1#0", reachable, {});
    },
};
`,
        });
        await host.push({ kind: "close", bar: bar() });
        const out = await host.drain();

        expectNoNonTimingHostErrors(hostErrors);
        expect(out.plots[0]).toMatchObject({
            slotId: "sandbox.dep-shim:1:1#0",
            value: 1,
        });
        host.dispose();
    });

    it("delivers setPlotOverrides as plain JSON — getter/Function-shaped values are dropped, compute state untouched", async () => {
        const hostErrors: string[] = [];
        const host = makeHost(hostErrors);
        const m = manifest("plot-override-wire");
        await host.load({
            manifest: m,
            moduleSource: `
export default {
    manifest: ${JSON.stringify(m)},
    compute: ({ bar, plot }) => {
        plot("sandbox.override:1:1#0", bar.close, { color: "#000" });
    },
};
`,
        });

        // A malicious host-side override payload carrying a live getter and a
        // Function-shaped value. JSON.stringify on the host membrane drops the
        // function and resolves the getter to its plain value before the
        // payload ever reaches the guest — no live reference crosses.
        const malicious: Record<string, unknown> = {
            "sandbox.override:1:1#0": {
                color: "#0f0",
                get visible() {
                    return false;
                },
                evil: () => "pwned",
            },
        };
        host.setPlotOverrides(malicious as never);

        await host.push({ kind: "close", bar: bar() });
        const out = await host.drain();

        expectNoNonTimingHostErrors(hostErrors);
        const plot = out.plots[0];
        // Plain JSON fields applied; the override is presentation-only and did
        // not corrupt the computed value (bar.close === 1 for index 0).
        expect(plot).toMatchObject({
            slotId: "sandbox.override:1:1#0",
            value: 1,
            color: "#0f0",
            visible: false,
        });
        // No live function reached the guest — the override carried no callable
        // surface into the realm (the emission is plain data only).
        expect(typeof (plot as unknown as { evil?: unknown }).evil).toBe("undefined");
        host.dispose();
    });

    it("delivers setExternalSeries as plain JSON — getter/Function-shaped values are dropped", async () => {
        const hostErrors: string[] = [];
        const host = makeExternalSeriesHost(hostErrors);
        const m: ScriptManifest = {
            ...manifest("external-series-wire"),
            inputs: {
                feed: {
                    kind: "external-series",
                    name: "feed",
                    schema: { kind: "external-series-schema" },
                },
            },
        };
        await host.load({
            manifest: m,
            moduleSource: `
export default {
    manifest: ${JSON.stringify(m)},
    compute: ({ inputs, plot }) => {
        plot("sandbox.external:1:1#0", inputs.feed.current, {});
    },
};
`,
        });

        const malicious: Record<string, unknown> = {
            feed: {
                get values() {
                    return [42];
                },
                evil: () => "pwned",
            },
            fn: () => "dropped",
        };
        host.setExternalSeries(malicious as never);

        await host.push({ kind: "close", bar: bar() });
        const out = await host.drain();

        expectNoNonTimingHostErrors(hostErrors);
        const plot = out.plots[0];
        expect(plot).toMatchObject({
            slotId: "sandbox.external:1:1#0",
            value: 42,
        });
        expect(typeof (plot as unknown as { evil?: unknown }).evil).toBe("undefined");
        host.dispose();
    });

    it("blocks Proxy revoke after emit from corrupting drain output", async () => {
        const result = await run(
            "proxy revoke",
            `({ alert }) => {
                const pair = Proxy.revocable({ ok: true }, {});
                alert("sandbox.proxy:1:1#0", "proxy", { meta: pair.proxy });
                pair.revoke();
            }`,
        );

        expectNoNonTimingHostErrors(result.hostErrors);
        expect(result.emissions.alerts[0]).toMatchObject({
            slotId: "sandbox.proxy:1:1#0",
            message: "proxy",
            meta: { ok: true },
        });
    });
});

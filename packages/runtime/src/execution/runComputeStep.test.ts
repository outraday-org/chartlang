// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { capabilities } from "@invinite-org/chartlang-adapter-kit";
import type { Capabilities } from "@invinite-org/chartlang-adapter-kit";
import { defineIndicator } from "@invinite-org/chartlang-core";
import type { Bar } from "@invinite-org/chartlang-core";
import { afterEach, describe, expect, it } from "vitest";

import { createScriptRunner } from "../createScriptRunner.js";
import { ACTIVE_RUNTIME_CONTEXT } from "../runtimeContext.js";
import { resetBarEmissions, runComputeBody } from "./runComputeStep.js";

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
        subPanes: 0,
        symInfoFields: new Set(),
        maxDrawingsPerScript: {
            lines: 0,
            labels: 0,
            boxes: 0,
            polylines: 0,
            other: 0,
        },
        maxLookback: 5000,
        maxTickHz: 10,
    };
}

function makeBar(close = 1): Bar {
    return {
        time: 0,
        open: close,
        high: close,
        low: close,
        close,
        volume: 1,
        symbol: "X",
        interval: "1m",
    };
}

describe("runComputeStep — invoked via onBarClose", () => {
    afterEach(() => {
        ACTIVE_RUNTIME_CONTEXT.current = null;
    });

    it("returns ok and forwards the plot when compute completes", async () => {
        const compiled = defineIndicator({
            name: "p",
            apiVersion: 1,
            compute: ({ plot }) => {
                plot("p:1:1#0", 1, { title: "out" });
            },
        });
        const runner = createScriptRunner({ compiled, capabilities: makeCapabilities() });
        await runner.onBarClose(makeBar());
        expect(runner.drain().plots).toHaveLength(1);
        await runner.dispose();
    });

    it("clears ACTIVE_RUNTIME_CONTEXT in finally on success", async () => {
        const compiled = defineIndicator({
            name: "p",
            apiVersion: 1,
            compute: () => undefined,
        });
        const runner = createScriptRunner({ compiled, capabilities: makeCapabilities() });
        await runner.onBarClose(makeBar());
        expect(ACTIVE_RUNTIME_CONTEXT.current).toBeNull();
        await runner.dispose();
    });

    it("clears ACTIVE_RUNTIME_CONTEXT in finally on halt", async () => {
        const compiled = defineIndicator({
            name: "p",
            apiVersion: 1,
            compute: ({ runtime }) => {
                runtime.error("boom");
            },
        });
        const runner = createScriptRunner({ compiled, capabilities: makeCapabilities() });
        await runner.onBarClose(makeBar());
        expect(ACTIVE_RUNTIME_CONTEXT.current).toBeNull();
        const drained = runner.drain();
        const halt = drained.diagnostics.find((d) => d.code === "runtime-error-thrown");
        expect(halt).toBeDefined();
        expect(drained.plots).toHaveLength(0);
        await runner.dispose();
    });

    it("a halt discards the bar's orders and its pending records", async () => {
        // Orders are signals rather than visuals, which is why they survive
        // DEDUP — but a halted bar's intents are not trustworthy, so they go
        // with the visual queues. `pendingOrders` must go too, or the
        // confirmed-step fold would apply an order that never reached the wire.
        const compiled = defineIndicator({
            name: "p",
            apiVersion: 1,
            compute: ({ order, runtime }) => {
                (order.buy as unknown as (slotId: string) => void)("p:1:1#0");
                runtime.error("boom");
            },
        });
        const runner = createScriptRunner({
            compiled,
            capabilities: { ...makeCapabilities(), orders: true },
        });
        await runner.onBarClose(makeBar());

        const drained = runner.drain();
        expect(drained.orders).toEqual([]);
        expect(drained.diagnostics.map((d) => d.code)).toContain("runtime-error-thrown");
        await runner.dispose();
    });

    it("keeps the order queue across a normal run and drains it frozen", async () => {
        const compiled = defineIndicator({
            name: "p",
            apiVersion: 1,
            compute: ({ order }) => {
                (order.buy as unknown as (slotId: string) => void)("p:1:1#0");
            },
        });
        const runner = createScriptRunner({
            compiled,
            capabilities: { ...makeCapabilities(), orders: true },
        });
        await runner.onBarClose(makeBar());

        const drained = runner.drain();
        expect(Object.isFrozen(drained)).toBe(true);
        expect(drained.orders).toHaveLength(1);
        // A second drain sees the fresh container `drain()` installed.
        expect(runner.drain().orders).toEqual([]);
        await runner.dispose();
    });

    it("re-throws non-halt errors from compute", async () => {
        const compiled = defineIndicator({
            name: "p",
            apiVersion: 1,
            compute: () => {
                throw new Error("not a halt");
            },
        });
        const runner = createScriptRunner({ compiled, capabilities: makeCapabilities() });
        await expect(runner.onBarClose(makeBar())).rejects.toThrow("not a halt");
        await runner.dispose();
    });

    it("commits state slots on close but not on tick", async () => {
        const compiled = defineIndicator({
            name: "p",
            apiVersion: 1,
            compute: ({ bar, state }) => {
                const slot = state.float("p.chart.ts:1:1#0", 0);
                slot.value = bar.close.current;
            },
        });
        const runner = createScriptRunner({ compiled, capabilities: makeCapabilities() });
        const committed = (): unknown =>
            runner.exportSnapshot()?.primary.slots["p.chart.ts:1:1#0:state"];
        await runner.onBarClose({ ...makeBar(5), time: 1 });
        await runner.onBarTick({ ...makeBar(7), time: 2 });
        expect(committed()).toMatchObject({ committed: 5 });
        await runner.onBarClose({ ...makeBar(9), time: 2 });
        expect(committed()).toMatchObject({ committed: 9 });
        await runner.dispose();
    });
});

describe("runComputeBody — direct callability", () => {
    it("is exported as a callable function", () => {
        expect(runComputeBody).toBeTypeOf("function");
    });

    it("resetBarEmissions is exported", () => {
        expect(resetBarEmissions).toBeTypeOf("function");
    });
});

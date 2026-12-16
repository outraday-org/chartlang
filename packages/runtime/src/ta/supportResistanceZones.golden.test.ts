// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import { readFileSync } from "node:fs";
import {
    SUPPORT_RESISTANCE_DEFAULTS,
    SUPPORT_RESISTANCE_LIMITS,
} from "@invinite-org/chartlang-core";
import { expect, it } from "vitest";
import type { Capabilities } from "@invinite-org/chartlang-adapter-kit";
import { createQuickJsHost } from "../../../host-quickjs/src/createQuickJsHost.js";
import { compile } from "../../../compiler/src/api.js";
import { createScriptRunner } from "../createScriptRunner.js";
import { buildBundleFromModule, type CompiledModuleExport } from "../loadBundle.js";
import { normalizeSupportResistanceOptions } from "../structures/options.js";
import { zoneFixture } from "../structures/__fixtures__/zones.js";
import { createSupportResistanceEngine } from "../structures/structures.js";
import {
    createSupportResistanceSlot,
    assignSupportResistanceSelectors,
} from "./supportResistanceZones.js";

// Golden emission parity is semantic conformance, not default-limit availability.
const GOLDEN_SEMANTIC_STEP_BUDGET_MS = 1000;

it("primitive documentation derives the exact defaults and inclusive option bounds", () => {
    const page = readFileSync(
        new URL("../../../../docs/primitives/ta/supportResistanceZones.md", import.meta.url),
        "utf8",
    );
    const percentageOptions = normalizeSupportResistanceOptions({ mode: "percent" });
    if (percentageOptions.mode !== "percent") throw new Error("Expected percentage options");
    const defaults = {
        ...SUPPORT_RESISTANCE_DEFAULTS,
        tolerancePercent: percentageOptions.tolerancePercent,
    };
    for (const [key, value] of Object.entries(defaults)) {
        const row = page.split("\n").find((line) => line.startsWith(`| ${key} |`));
        expect(row, key).toBeDefined();
        expect(row?.split("|")[3]?.trim(), key).toBe(String(value));
        const boundKey = key === "leftBars" || key === "rightBars" ? "pivot" : key;
        const bounds = Object.entries(SUPPORT_RESISTANCE_LIMITS).find(
            ([limitName]) => limitName === boundKey,
        )?.[1];
        if (Array.isArray(bounds)) expect(row, key).toContain(`${bounds[0]}..${bounds[1]}`);
    }
    expect(page).toContain("ready does not imply a zone");
    expect(page).toContain("replacement and disappearance are initialization");
    expect(page).toContain("Missing, malformed or incompatible zone state");
});

it("the canonical close-entry and guarded-break example runs on Node and shipped QuickJS, including warmup", async () => {
    const source = readFileSync(
        new URL(
            "../../../../examples/scripts/support-resistance-zone-alert.chart.ts",
            import.meta.url,
        ),
        "utf8",
    );
    const compiled = await compile(source, {
        apiVersion: 1,
        sourcePath: "support-resistance-zone-alert.chart.ts",
    });
    const loaded: CompiledModuleExport = await import(
        `data:text/javascript;base64,${Buffer.from(compiled.moduleSource).toString("base64")}`
    );
    const caps: Capabilities = {
        plots: new Set(),
        drawings: new Set(),
        alerts: new Set(["default"]),
        inputs: new Set(),
        intervals: [],
        alertConditions: true,
        logs: false,
        multiTimeframe: false,
        multiSymbol: false,
        subPanes: 0,
        symInfoFields: new Set(),
        maxLookback: 5000,
        maxTickHz: 10,
        maxDrawingsPerScript: { lines: 0, labels: 0, boxes: 0, polylines: 0, other: 0 },
    };
    const node = createScriptRunner({
        compiled: buildBundleFromModule(loaded),
        capabilities: caps,
    });
    const failures: string[] = [];
    const quick = createQuickJsHost({
        capabilities: caps,
        limits: { maxStepMs: GOLDEN_SEMANTIC_STEP_BUDGET_MS },
        onHostError: (message) => failures.push(message),
    });
    const bars = Array.from({ length: 400 }, (_, index) => {
        const close = 100 + 10 * Math.sin((index * 2 * Math.PI) / 40);
        return {
            time: index * 60_000,
            open: close,
            high: close + 1,
            low: close - 1,
            close,
            closed: true,
        };
    });
    const engine = createSupportResistanceEngine();
    for (const entry of bars) engine.push(entry);
    const zone = engine.frame().support[0];
    if (zone === undefined) throw new Error("Default synthetic fixture has no support zone");
    for (const close of [(zone.lower + zone.upper) / 2, zone.lower - 10]) {
        bars.push({
            time: bars.length * 60_000,
            open: close,
            high: close + 1,
            low: close - 1,
            close,
            closed: true,
        });
    }
    const fired: Array<{ conditionId: string; bar: number }> = [];
    try {
        await quick.load(compiled);
        for (const [index, entry] of bars.entries()) {
            const { closed: _closed, ...raw } = entry;
            const event = {
                kind: "close",
                bar: { ...raw, symbol: "FIXTURE", interval: "1m", volume: 1 },
            } as const;
            await node.push(event);
            await quick.push(event);
            const expected = node.drain();
            const actual = await quick.drain();
            expect(actual.diagnostics).toEqual([]);
            expect(actual).toEqual(expected);
            if (index < 252)
                expect(actual.alertConditions.every((condition) => !condition.fired)).toBe(true);
            for (const condition of actual.alertConditions)
                if (condition.fired) fired.push({ conditionId: condition.conditionId, bar: index });
        }
        // No timeout, dropped signal, diagnostic or slow-step warning is accepted
        // by this semantic arm; unchanged-default availability is measured separately.
        expect(failures).toEqual([]);
        console.info(
            JSON.stringify({
                measurement: "canonical-zone-alert-functional-parity",
                closedBars: bars.length,
                hostNotices: failures,
                budgetCertification: false,
            }),
        );
        expect(fired).toContainEqual({ conditionId: "support-entry", bar: 400 });
        expect(fired).toContainEqual({ conditionId: "support-break", bar: 401 });
    } finally {
        await node.dispose();
        await quick.dispose();
    }
}, 30_000);

it("pins the first causally available support/resistance channels, without backdating", () => {
    const slot = createSupportResistanceSlot(
        createSupportResistanceEngine({
            lookback: 64,
            leftBars: 1,
            rightBars: 1,
            atrLength: 3,
            minTouches: 2,
            touchSpacing: 4,
            minSpan: 4,
        }),
        16,
    );
    const rows: unknown[] = [];
    for (const bar of zoneFixture(12)) {
        slot.engine.push(bar);
        assignSupportResistanceSelectors(slot);
        rows.push([
            slot.outputs.support1.lower.current,
            slot.outputs.support1.generation.current,
            slot.outputs.resistance1.upper.current,
            slot.outputs.resistance1.generation.current,
        ]);
    }
    expect(rows).toEqual([
        [Number.NaN, Number.NaN, Number.NaN, Number.NaN],
        [Number.NaN, Number.NaN, Number.NaN, Number.NaN],
        [Number.NaN, Number.NaN, Number.NaN, Number.NaN],
        [Number.NaN, Number.NaN, Number.NaN, Number.NaN],
        [Number.NaN, Number.NaN, Number.NaN, Number.NaN],
        [Number.NaN, Number.NaN, Number.NaN, Number.NaN],
        [Number.NaN, Number.NaN, 112.5, 1],
        [Number.NaN, Number.NaN, 112.5, 1],
        [87.5, 2, 112.5, 1],
        [87.5, 2, 112.5, 1],
        [87.5, 2, 112.5, 1],
        [87.5, 2, 112.5, 1],
    ]);
});

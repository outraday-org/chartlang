// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ZONE_HOST_SOURCE } from "../../runtime/src/structures/__fixtures__/zone-script.js";
import { zoneFixture } from "../../runtime/src/structures/__fixtures__/zones.js";
import { DISPATCHER_SOURCE } from "../../host-quickjs/src/dispatcherSource.generated.js";
import { compiled } from "./__fixtures__/scripts.js";
import { snapshotFidelityOf } from "./fidelity.js";
import { createAlertRunner } from "./runner.js";

const dispatcherPath = new URL("../../host-quickjs/dist/dispatcher.js", import.meta.url);
const artifactReady =
    DISPATCHER_SOURCE.includes("ta.supportResistanceZones") &&
    existsSync(dispatcherPath) &&
    readFileSync(dispatcherPath, "utf8").includes("ta.supportResistanceZones");

describe("supportResistanceZones alert runner", () => {
    it("admits draw-free zones only; drawings, external feeds and secondary expressions remain lossy", async () => {
        const base = await compiled(ZONE_HOST_SOURCE, "zones-host.chart.ts");
        expect(snapshotFidelityOf(base)).toBe("exact");
        expect(snapshotFidelityOf(base, { externalSeries: true })).toBe("lossy");
        expect(
            snapshotFidelityOf({
                ...base,
                manifest: {
                    ...base.manifest,
                    securityExpressions: [{ slotId: "x", interval: "1D", paramName: "bar" }],
                },
            }),
        ).toBe("lossy");
        expect(
            snapshotFidelityOf({
                ...base,
                moduleSource: `${base.moduleSource}\ndraw.rectangle("x.chart.ts:1:1#0", {}, {});`,
            }),
        ).toBe("lossy");
    }, 60000);
    it.skipIf(!artifactReady)(
        "built dispatcher: real import/export, pre-close scratch and corrupt-state replay",
        async () => {
            const base = await compiled(ZONE_HOST_SOURCE, "zones-host.chart.ts");
            const opts = {
                compiled: base,
                interval: "1m",
                frequency: "every_time",
                symInfo: { ticker: "X" },
            } as const;
            const first = await createAlertRunner(opts);
            const history = zoneFixture(140).map((entry) => ({ ...entry, volume: 1 }));
            await first.warmUp(history.slice(0, 120));
            const stored = await first.exportSnapshot();
            if (stored === null) throw new Error("zone runner snapshot missing");
            const resumed = await createAlertRunner({
                ...opts,
                snapshot: JSON.parse(JSON.stringify(stored)),
            });
            const refused = await createAlertRunner({
                ...opts,
                snapshot: { ...stored, state: { ...stored.state, primary: { slots: {} } } },
            });
            try {
                expect(resumed.snapshotStatus).toBe("restored");
                expect(refused.snapshotStatus).toBe("invalid");
                expect(refused.needsWarmUp()).toBe(true);
                await refused.warmUp(history.slice(0, 120));
                const breaking = {
                    ...history[120],
                    open: 80,
                    high: 81,
                    low: 79,
                    close: 80,
                    closeTime: history[120].time + 60000,
                };
                const before = await first.exportSnapshot();
                await first.onPreClose(breaking, 0);
                expect((await first.exportSnapshot())?.state.primary).toEqual(
                    before?.state.primary,
                );
                const expected = await first.onBarClose(breaking);
                expect(expected.length).toBeGreaterThan(0);
                expect(await resumed.onBarClose(breaking)).toEqual(expected);
                expect(await refused.onBarClose(breaking)).toEqual(expected);
            } finally {
                first.dispose();
                resumed.dispose();
                refused.dispose();
            }
        },
        60000,
    );
});

// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { describe, expect, it } from "vitest";

import { HOUR, T0, compiled, walk } from "./__fixtures__/scripts.js";
import { createAlertRunner } from "./runner.js";

// Alerts on every bar with the profile of the first twenty.
const SCRIPT = `import { defineIndicator } from "@invinite-org/chartlang-core";

export default defineIndicator({
    name: "Range",
    apiVersion: 1,
    overlay: true,
    compute({ ta, alert }) {
        const range = ta.fixedRangeVolumeProfile({ from: ${T0}, to: ${T0 + 19 * HOUR}, rowSize: 8 });
        alert("range", { meta: { poc: range.poc.current, high: range.valHigh.current, low: range.valLow.current } });
    },
});
`;

// More bars than the 1,500 the script's ring holds: the range is long gone.
const WARM_UP = 1_600;

describe("a finished volume profile in the alert runner", () => {
    it("is restored from a stored snapshot", async () => {
        const opts = {
            compiled: await compiled(SCRIPT, "range.chart.ts"),
            interval: "1h",
            frequency: "every_time",
            symInfo: { ticker: "X" },
        } as const;
        const bars = walk(WARM_UP + 1);
        const next = { ...bars[WARM_UP], closeTime: bars[WARM_UP].time + HOUR };

        const first = await createAlertRunner(opts);
        expect(first.snapshotFidelity).toBe("exact");
        await first.warmUp(bars.slice(0, WARM_UP));
        const stored = JSON.parse(JSON.stringify(await first.exportSnapshot()));
        const resumed = await createAlertRunner({ ...opts, snapshot: stored });
        try {
            expect(resumed.snapshotStatus).toBe("restored");
            const expected = await first.onBarClose(next);
            expect(expected).toHaveLength(1);
            expect(JSON.stringify(expected[0])).toMatch(/"poc":\d/);
            expect(await resumed.onBarClose(next)).toEqual(expected);
        } finally {
            first.dispose();
            resumed.dispose();
        }
    }, 60_000);
});

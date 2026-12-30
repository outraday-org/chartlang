// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type {
    Adapter,
    AdapterSymInfo,
    CandleEvent,
    Capabilities,
} from "@invinite-org/chartlang-adapter-kit";
import { capabilities } from "@invinite-org/chartlang-adapter-kit";
import type { Bar } from "@invinite-org/chartlang-core";
import { describe, expect, it } from "vitest";

import { type Scenario, runConformanceSuite } from "../runConformanceSuite.js";
import { TA_SESSION_VOLUME_PROFILE_SCENARIO } from "./taSessionVolumeProfile.scenario.js";
import { TA_SESSION_VOLUME_PROFILE_NO_SESSION_SCENARIO } from "./taSessionVolumeProfileNoSession.scenario.js";

const TEST_CAPABILITIES: Capabilities = {
    plots: capabilities.allPhase5Plots(),
    drawings: new Set(),
    alerts: new Set(),
    alertConditions: false,
    logs: false,
    inputs: new Set(),
    intervals: [{ value: "1m", label: "1 minute", group: "minute" }],
    multiTimeframe: false,
    subPanes: 0,
    symInfoFields: new Set(["ticker", "type", "mintick", "session", "timezone"]),
    maxDrawingsPerScript: { lines: 0, labels: 0, boxes: 0, polylines: 0, other: 0 },
    maxLookback: 1000,
    maxTickHz: 30,
};

function adapter(symInfo: AdapterSymInfo = {}): Adapter {
    return {
        id: "test",
        name: "Session VP test adapter",
        capabilities: TEST_CAPABILITIES,
        symInfo: {
            ticker: "TEST",
            type: "equity",
            mintick: 0.01,
            session: "0930-1600",
            ...symInfo,
        },
        resolveInputs(): Readonly<Record<string, unknown>> {
            return {};
        },
        candles(): AsyncIterable<CandleEvent> {
            return {
                async *[Symbol.asyncIterator](): AsyncIterator<CandleEvent> {
                    /* empty */
                },
            };
        },
        onEmissions(): void {
            /* no-op */
        },
        dispose(): void {
            /* no-op */
        },
    };
}

const MINUTE_MS = 60_000;

/** Two days of one-minute bars, 09:00 to 10:00 New York time. */
function newYorkMorning(firstOpen: number): ReadonlyArray<Bar> {
    const out: Bar[] = [];
    for (const open of [firstOpen, firstOpen + 1440 * MINUTE_MS]) {
        for (let minute = -30; minute <= 30; minute += 1) {
            const close = 100 + ((out.length * 7) % 23) * 0.25;
            const [high, low] = [close + 0.5, close - 0.5];
            out.push({
                time: open + minute * MINUTE_MS,
                open: close,
                high,
                low,
                close,
                hl2: (high + low) / 2,
                hlc3: (high + low + close) / 3,
                ohlc4: (close + high + low + close) / 4,
                hlcc4: (high + low + close + close) / 4,
                volume: 1_000 + out.length,
                symbol: "TEST",
                interval: "1m",
            });
        }
    }
    return out;
}

function newYorkScenario(sha256: string): Scenario {
    return {
        id: "ta-session-volume-profile-new-york",
        title: "TA session volume profile in New York time",
        inlineSource: TA_SESSION_VOLUME_PROFILE_NO_SESSION_SCENARIO.inlineSource,
        intervalCount: 1,
        assertions: [
            { kind: "plot-hash", sha256 },
            { kind: "diagnostic-code-absent", code: "session-info-missing" },
            { kind: "diagnostic-code-absent", code: "tz-dst-unsupported" },
        ],
    };
}

describe("TA_SESSION_VOLUME_PROFILE_SCENARIO", () => {
    it("passes both session metadata and fallback scenarios", async () => {
        const report = await runConformanceSuite(adapter(), {
            scenarios: [
                TA_SESSION_VOLUME_PROFILE_SCENARIO,
                TA_SESSION_VOLUME_PROFILE_NO_SESSION_SCENARIO,
            ],
        });
        expect(report.failures).toEqual([]);
        expect(report.failed).toBe(0);
        expect(report.passed).toBe(2);
    }, 30_000);
});

describe("session volume profile in New York time", () => {
    // Bars at the same New York clock times in both seasons give the same plot;
    // boundaries fixed in UTC would give two different ones.
    const SHA256 = "3ad0c41cb7322caf0acee2b13eb3fd5eef7a366c6fdf507f9ac08b1ef0cdbebb";

    it.each([
        ["January", Date.UTC(2026, 0, 14, 14, 30)],
        ["July", Date.UTC(2026, 6, 14, 13, 30)],
    ])(
        "resets at 09:30 local time in %s",
        async (_month, open) => {
            const report = await runConformanceSuite(adapter({ timezone: "America/New_York" }), {
                scenarios: [newYorkScenario(SHA256)],
                candles: newYorkMorning(open),
            });
            expect(report.failures).toEqual([]);
            expect(report.passed).toBe(1);
        },
        30_000,
    );
});

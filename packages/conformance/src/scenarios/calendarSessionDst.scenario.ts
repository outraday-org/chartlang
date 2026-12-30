// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { Scenario, ScenarioAssertion } from "../runConformanceSuite.js";

/**
 * Inline source: `time.hour` and `session.isOpen` in New York time. Every
 * golden bar is stamped 22:13:20 UTC, which is 17:13 in New York in winter and
 * 18:13 in summer, so the hour and the membership of `"1800-1900"` both change
 * with daylight saving.
 */
const SOURCE = `import { defineIndicator, plot } from "@invinite-org/chartlang-core";

export default defineIndicator({
    name: "Calendar session DST",
    apiVersion: 1,
    overlay: true,
    compute({ bar, time, session, plot }) {
        const t = bar.time;
        const open = session.isOpen(t, "1800-1900", "America/New_York");
        plot(time.hour(t, "America/New_York"), { title: "Hour" });
        plot(open ? bar.close : 0, { title: "Session" });
    },
});
`;

// Re-pin only if the golden bars change. A hash that differs between adapters
// or hosts means the timezone lookup is no longer deterministic.
const HOUR_HASH = "8cb3df2f14a39b7ec3501743795958d9033ba0f01489fa0d848df571a2ae4a49";
const SESSION_HASH = "606ec4154a6b586f1116aed20ec8ad3972ae1662b3e71acfa1d9c2ef91761021";

const ASSERTIONS: ReadonlyArray<ScenarioAssertion> = Object.freeze([
    {
        kind: "plot-hash",
        slotId: "<inline:calendar-session-dst>.chart.ts:10:9#0",
        sha256: HOUR_HASH,
    },
    {
        kind: "plot-hash",
        slotId: "<inline:calendar-session-dst>.chart.ts:11:9#0",
        sha256: SESSION_HASH,
    },
    { kind: "diagnostic-code-absent", code: "tz-dst-unsupported" },
]);

/**
 * Daylight-saving conformance scenario: `time.hour` and `session.isOpen` with
 * `"America/New_York"` over the first 400 golden bars (2023-11-14 to
 * 2024-12-17), which include the clock changes of 2024-03-10 and 2024-11-03.
 * Both plots pin to a SHA-256 and `tz-dst-unsupported` is asserted absent. The
 * limit keeps the hashes independent of the table's last year, 2050.
 *
 * @since 1.8
 * @stable
 * @example
 *     import { CALENDAR_SESSION_DST_SCENARIO } from "@invinite-org/chartlang-conformance";
 *     // CALENDAR_SESSION_DST_SCENARIO.id === "calendar-session-dst"
 *     void CALENDAR_SESSION_DST_SCENARIO;
 */
export const CALENDAR_SESSION_DST_SCENARIO: Scenario = Object.freeze({
    id: "calendar-session-dst",
    title: "time.* and session.isOpen follow daylight saving in America/New_York",
    inlineSource: SOURCE,
    intervalCount: 1,
    candleLimit: 400,
    assertions: ASSERTIONS,
});

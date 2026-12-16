// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

/** Shared source for the Node/Worker/QuickJS and alert-runner conformance cells. */
export const ZONE_HOST_SOURCE = `import { defineIndicator, ta, plot, alert } from "@invinite-org/chartlang-core";
export default defineIndicator({ name: "Zone host", apiVersion: 1, compute({ bar, barstate, ta, plot, alert }) {
    const sr = ta.supportResistanceZones({ lookback: 64, leftBars: 1, rightBars: 1, atrLength: 3, minTouches: 2, touchSpacing: 4, minSpan: 4 });
    plot(sr.support1.lower, { title: "lower" }); plot(sr.support1.lower[1], { title: "prior" });
    plot(sr.support1.generation, { title: "generation" }); plot(sr.support1.terminal, { title: "terminal" });
    if (barstate.isconfirmed && sr.support1.terminal.current === 1 && sr.support1.generation.current === sr.support1.generation[1] && bar.close.current < sr.support1.lower[1]) alert("Support boundary broken");
} });`;

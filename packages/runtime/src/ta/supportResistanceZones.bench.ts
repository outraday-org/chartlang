// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import { bench } from "vitest";
import { replayZonePrimitive } from "./__fixtures__/bench-support-resistance.js";

bench("supportResistanceZones: 1000 confirmed bars with default settings", () => {
    replayZonePrimitive();
});

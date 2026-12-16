# S/R Zone Entry and Boundary Break

Close-only live support1 band entry and boundary crossing, guarded by prior known bounds and the same historical generation; birth, replacement and disappearance are not transitions.

[Try it live](https://chartlang.invinite.com/?script=support-resistance-zone-alert#demo)

```ts
// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { defineAlertCondition, ta } from "@invinite-org/chartlang-core";

// Live support1 selector, not a pinned historical identity. Close-only V1.
// A birth/replacement/expiry cannot be interpreted as a price transition.
export default defineAlertCondition({
    name: "S/R Zone Entry and Boundary Break",
    apiVersion: 1,
    conditions: {
        "support-entry": {
            title: "Close entered the live support band",
            description:
                "Close entered the previous known support1 bounds, not an intrabar wick touch",
            defaultMessage: "{{ticker}} closed inside its live support zone",
        },
        "support-break": {
            title: "Support zone lower boundary crossed at close",
            description: "Live support1 with prior-bound and identity continuity at the close",
            defaultMessage: "{{ticker}} crossed its live support zone lower boundary at close",
        },
    },
    compute({ bar, barstate, ta, signal }) {
        const sr = ta.supportResistanceZones();
        const lower = sr.support1.lower;
        const upper = sr.support1.upper;
        const generation = sr.support1.generation;
        const active = sr.support1.active;
        const sameZone =
            Number.isFinite(generation[1]) &&
            generation.current === generation[1] &&
            active[1] === 1;
        const wasInside = bar.close[1] >= lower[1] && bar.close[1] <= upper[1];
        const nowInside = bar.close.current >= lower[1] && bar.close.current <= upper[1];
        signal?.(
            "support-entry",
            barstate.isconfirmed && sameZone && active.current === 1 && !wasInside && nowInside,
        );
        const crossed = bar.close[1] >= lower[1] && bar.close.current < lower[1];
        // Terminal reservations retain the prior identity for its one confirmed break.
        // The buffer's retirement rule and a boundary crossing are different facts.
        signal?.(
            "support-break",
            barstate.isconfirmed &&
                sameZone &&
                crossed &&
                (sr.support1.active.current === 1 || sr.support1.terminal.current === 1),
        );
    },
});
```

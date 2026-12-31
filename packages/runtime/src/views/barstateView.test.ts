// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type { BarStateView } from "@invinite-org/chartlang-core";
import { describe, expect, it } from "vitest";

import { makeBarStateView, type EventKind } from "./barstateView.js";

// The forming close differs from a close in `isrealtime` alone.
const VIEWS: Record<
    EventKind,
    Pick<BarStateView, "isnew" | "ishistory" | "isrealtime" | "isconfirmed">
> = {
    history: { isnew: true, ishistory: true, isrealtime: false, isconfirmed: false },
    close: { isnew: true, ishistory: false, isrealtime: false, isconfirmed: true },
    forming: { isnew: true, ishistory: false, isrealtime: true, isconfirmed: true },
    tick: { isnew: false, ishistory: false, isrealtime: true, isconfirmed: false },
};

describe("makeBarStateView", () => {
    it("derives every boolean from event kind, bar index, and latest-bar status", () => {
        const eventKinds: EventKind[] = ["history", "close", "forming", "tick"];
        const barIndexes = [0, 5];
        const lastFlags = [true, false];

        for (const eventKind of eventKinds) {
            for (const barIndex of barIndexes) {
                for (const isLastBar of lastFlags) {
                    const view = makeBarStateView({ eventKind, barIndex, isLastBar });
                    expect(view).toEqual({
                        isfirst: barIndex === 0,
                        islast: isLastBar,
                        ...VIEWS[eventKind],
                    });
                    expect(Object.isFrozen(view)).toBe(true);
                }
            }
        }
    });
});

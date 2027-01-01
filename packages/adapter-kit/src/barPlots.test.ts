// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { describe, expect, it } from "vitest";

import { type LatestOfBar, isTakenBack, putBarPoint, putLatest } from "./barPlots.js";
import type { PlotEmission } from "./types.js";

const plot = (rest: Partial<PlotEmission>): PlotEmission => rest as PlotEmission;

describe("isTakenBack", () => {
    it("is a plot without a value and without a colour", () => {
        expect(isTakenBack(plot({ value: null, colorValue: null }))).toBe(true);
        expect(isTakenBack(plot({ value: null }))).toBe(false);
        expect(isTakenBack(plot({ value: 1, colorValue: null }))).toBe(false);
    });
});

describe("putBarPoint", () => {
    it("keeps one point per bar", () => {
        const points = [{ bar: 0, value: 1 }];
        expect(putBarPoint(points, { bar: 1, value: 2 }, false)).toBe(true);
        expect(putBarPoint(points, { bar: 1, value: 3 }, false)).toBe(true);
        expect(points).toEqual([
            { bar: 0, value: 1 },
            { bar: 1, value: 3 },
        ]);
    });

    it("removes a point that is taken back", () => {
        const points = [{ bar: 1, value: 2 }];
        expect(putBarPoint(points, { bar: 1, value: 0 }, true)).toBe(false);
        expect(points).toEqual([]);
        expect(putBarPoint(points, { bar: 2, value: 0 }, true)).toBe(true);
        expect(points).toEqual([{ bar: 2, value: 0 }]);
    });
});

describe("putLatest", () => {
    it("shows the older bar's value again when the newest is taken back", () => {
        const store = new Map<string, LatestOfBar<number>>();
        putLatest(store, "a", 0, 50);
        putLatest(store, "a", 1, 60);
        putLatest(store, "a", 2, 70);
        putLatest(store, "a", 2, 71);
        expect(store.get("a")).toEqual({ bar: 2, now: 71, before: { bar: 1, now: 60 } });
        putLatest(store, "a", 2, null);
        expect(store.get("a")).toEqual({ bar: 1, now: 60 });
    });

    it("forgets a slot that had nothing before, and ignores an empty new bar", () => {
        const store = new Map<string, LatestOfBar<number>>();
        putLatest(store, "a", 1, null);
        putLatest(store, "a", 1, 5);
        putLatest(store, "a", 2, null);
        expect(store.get("a")?.now).toBe(5);
        putLatest(store, "a", 1, null);
        expect(store.size).toBe(0);
    });
});

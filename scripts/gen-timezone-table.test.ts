// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
    TZDATA_VERSION,
    ZONES,
    deriveTransitions,
    findTableProblems,
    generateTimezoneTable,
} from "./gen-timezone-table";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const COMMITTED = join(REPO_ROOT, "packages/runtime/src/time-accessors/tzTable.generated.ts");
const OTHER_TZDATA = "1999z";

let dir = "";
let output = "";
let committed = "";

beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "tz-table-"));
    output = join(dir, "tzTable.generated.ts");
    committed = await readFile(COMMITTED, "utf8");
});

afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
});

/** Recompute the embedded hash, as someone hiding an edit would. */
function rehash(contents: string): string {
    const body = contents.slice(contents.indexOf("\n\n") + 1);
    const hash = createHash("sha256").update(body).digest("hex");
    return contents.replace(/sha256 [0-9a-f]{64}/, `sha256 ${hash}`);
}

describe("gen-timezone-table", () => {
    it("refuses to write with another tzdata version, naming both", async () => {
        await writeFile(output, "untouched", "utf8");
        const run = generateTimezoneTable({ output, localTzdata: OTHER_TZDATA });
        await expect(run).rejects.toThrow(TZDATA_VERSION);
        await expect(run).rejects.toThrow(OTHER_TZDATA);
        await expect(readFile(output, "utf8")).resolves.toBe("untouched");
    });

    it("--check passes on the committed table with the local tzdata", async () => {
        await expect(generateTimezoneTable({ check: true })).resolves.toBeUndefined();
    });

    it("--check passes on the committed table with another tzdata", async () => {
        await expect(
            generateTimezoneTable({ check: true, localTzdata: OTHER_TZDATA }),
        ).resolves.toBeUndefined();
    });

    it("--check fails on a tampered file", async () => {
        const tampered = committed.replace('"ASIA/TOKYO": "f0|0|"', '"ASIA/TOKYO": "go|0|"');
        expect(tampered).not.toBe(committed);
        await writeFile(output, tampered, "utf8");
        await expect(
            generateTimezoneTable({ check: true, output, localTzdata: OTHER_TZDATA }),
        ).rejects.toThrow("content hash does not match");
    });

    it("reports a changed zone list and version even when the hash was redone", () => {
        const renamed = rehash(committed.replace('"ASIA/TOKYO":', '"ASIA/OSAKA":'));
        expect(findTableProblems(renamed)).toEqual([
            "zone ASIA/TOKYO is missing",
            "zone ASIA/OSAKA is not in the generator's list",
        ]);
        const relabelled = committed.replace(`tzdata ${TZDATA_VERSION}`, `tzdata ${OTHER_TZDATA}`);
        expect(findTableProblems(relabelled)).toHaveLength(1);
    });

    it("finds transitions to the minute, including Cairo's three-week pause", () => {
        const newYork = deriveTransitions("America/New_York");
        expect(newYork.transitions).toContain(Date.UTC(2015, 2, 8, 7) / 60_000);
        const { transitions } = deriveTransitions("Africa/Cairo");
        const gaps = transitions.slice(1).map((at, i) => at - transitions[i]);
        expect(Math.min(...gaps) / 1440).toBeLessThan(22);
    });

    it("lists each zone once", () => {
        expect(new Set(ZONES).size).toBe(ZONES.length);
    });
});

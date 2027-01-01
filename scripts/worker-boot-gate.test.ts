// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { describe, expect, it } from "vitest";

import {
    readInlinedPackages,
    readWorkspaceVersion,
    renderWorkerBootStamp,
} from "../packages/host-worker/scripts/workerBootStamp";
import { findWorkerBootProblems } from "./worker-boot-gate";

const RUNTIME = "@invinite-org/chartlang-runtime";
const CORE = "@invinite-org/chartlang-core";

const exact = { [RUNTIME]: "workspace:*", [CORE]: "workspace:*" };
const built = `// Bundled: ${RUNTIME}@1.17.0, ${CORE}@1.17.0\nself.onmessage = 1;\n`;

describe("worker-boot gate", () => {
    it("passes a bundle of the workspace's versions", () => {
        expect(findWorkerBootProblems(built, exact, () => "1.17.0")).toEqual([]);
    });

    it("fails a bundle built from an older runtime", () => {
        const problems = findWorkerBootProblems(built, exact, (name) =>
            name === RUNTIME ? "1.18.0" : "1.17.0",
        );
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain("chartlang-runtime@1.17.0");
        expect(problems[0]).toContain("chartlang-runtime@1.18.0");
    });

    it("fails a bundle without a stamp", () => {
        expect(findWorkerBootProblems("self.onmessage = 1;\n", exact, () => "1.17.0")).toHaveLength(
            1,
        );
    });

    it("fails a range, by which a release would leave host-worker behind", () => {
        const problems = findWorkerBootProblems(
            built,
            { ...exact, [RUNTIME]: "workspace:^" },
            () => "1.17.0",
        );
        expect(problems).toEqual([expect.stringContaining(`${RUNTIME} as "workspace:^"`)]);
    });

    it("names every workspace package host-worker ships", () => {
        const inlined = readInlinedPackages();
        expect(Object.keys(inlined)).toEqual([
            "@invinite-org/chartlang-adapter-kit",
            CORE,
            RUNTIME,
        ]);
        expect(new Set(Object.values(inlined))).toEqual(new Set(["workspace:*"]));
        expect(renderWorkerBootStamp(Object.keys(inlined), readWorkspaceVersion)).toMatch(
            /chartlang-runtime@\d+\.\d+\.\d+$/,
        );
    });
});

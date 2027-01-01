// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
/**
 * `packages/host-worker/dist/worker-boot.js` carries the code of the runtime,
 * core and adapter-kit. This gate reads the stamp in the BUILT file and fails
 * when it names other versions than the workspace has, and when host-worker
 * asks for one of them by a range: Changesets then leaves host-worker out of a
 * release that raises it, and the published worker keeps the older code
 * (host-worker 1.8.2 shipped runtime 1.17.0 beside 1.18).
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import {
    type InlinedPackages,
    readInlinedPackages,
    readWorkspaceVersion,
    renderWorkerBootStamp,
} from "../packages/host-worker/scripts/workerBootStamp";

const BUNDLE = new URL("../packages/host-worker/dist/worker-boot.js", import.meta.url);

/** Every reason the bundle may not ship. Empty: it is current and stays so. */
export function findWorkerBootProblems(
    bundle: string,
    inlined: InlinedPackages,
    versionOf: (name: string) => string,
): ReadonlyArray<string> {
    const ranges = Object.entries(inlined)
        .filter(([, range]) => range !== "workspace:*")
        .map(
            ([name, range]) =>
                `packages/host-worker/package.json asks for ${name} as "${range}". Its code is in worker-boot.js, so it has to be "workspace:*".`,
        );
    const found = bundle.slice(0, bundle.indexOf("\n"));
    const expected = renderWorkerBootStamp(Object.keys(inlined), versionOf);
    return found === expected
        ? ranges
        : [
              ...ranges,
              `packages/host-worker/dist/worker-boot.js was built from other versions. Run pnpm build.\n  built:     ${found}\n  workspace: ${expected}`,
          ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const bundle = await readFile(BUNDLE, "utf8").catch(() => "(not built)\n");
    const problems = findWorkerBootProblems(bundle, readInlinedPackages(), readWorkspaceVersion);
    for (const problem of problems) console.error(problem);
    if (problems.length > 0) process.exitCode = 1;
}

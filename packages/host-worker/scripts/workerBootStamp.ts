// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { readFileSync } from "node:fs";

/** The packages inlined into `dist/worker-boot.js`, by the range host-worker asks for. */
export type InlinedPackages = Readonly<Record<string, string>>;

const SCOPE = "@invinite-org/chartlang-";

const readJson = (url: URL): unknown => JSON.parse(readFileSync(url, "utf8"));

/** host-worker's own workspace dependencies: each one's code is in the worker bundle. */
export function readInlinedPackages(): InlinedPackages {
    const { dependencies } = readJson(new URL("../package.json", import.meta.url)) as {
        readonly dependencies: InlinedPackages;
    };
    return Object.fromEntries(
        Object.entries(dependencies).filter(([name]) => name.startsWith(SCOPE)),
    );
}

/** The version a workspace package has in its `package.json` now. */
export function readWorkspaceVersion(name: string): string {
    const folder = name.slice(SCOPE.length);
    const { version } = readJson(new URL(`../../${folder}/package.json`, import.meta.url)) as {
        readonly version: string;
    };
    return version;
}

/** The first line of `dist/worker-boot.js`: what is in it. */
export function renderWorkerBootStamp(
    names: ReadonlyArray<string>,
    versionOf: (name: string) => string,
): string {
    return `// Bundled: ${names.map((name) => `${name}@${versionOf(name)}`).join(", ")}`;
}

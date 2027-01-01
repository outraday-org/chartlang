// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { readFile } from "node:fs/promises"
import { type Server, createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { compile } from "@invinite-org/chartlang-compiler"
import { expect, test } from "@playwright/test"
import { build } from "esbuild"

// Every engine writes an error's stack in its own form, so the line a script
// error is reported with can only be proven in a real browser: the shipped
// worker, a script that throws, and the line the author wrote.

const SCRIPT = `import { defineIndicator } from "@invinite-org/chartlang-core";

// Types vanish in JavaScript, and the lines below them move up.
type Settings = {
    readonly length: number;
};

const settings: Settings | undefined = undefined;

function lengthOf(value: Settings | undefined): number {
    const length = value!.length;
    return length;
}

export default defineIndicator({
    name: "lines",
    apiVersion: 1,
    compute: ({ bar }) => {
        if (bar.close.current === 1) {
            throw new Error("in compute");
        }
        const length = lengthOf(settings);
        void length;
    },
});
`
const COMPUTE_LINE = 20
const HELPER_LINE = 11

const hostDist = dirname(
  createRequire(import.meta.url).resolve("@invinite-org/chartlang-host-worker"),
)

// Bundled as a module beside `worker-boot.js`, as an app's bundler leaves it.
const PAGE = `
import { createWorkerHost } from "@invinite-org/chartlang-host-worker";
window.errorOf = (compiled, close) => new Promise((resolve, reject) => {
  const host = createWorkerHost({
    capabilities: {
      plots: new Set(), drawings: new Set(), alerts: new Set(), alertConditions: false, logs: false,
      inputs: new Set(), intervals: [], multiTimeframe: false, multiSymbol: false, subPanes: 0,
      symInfoFields: new Set(), maxLookback: 100, maxTickHz: 1,
      maxDrawingsPerScript: { lines: 0, labels: 0, boxes: 0, polylines: 0, other: 0 },
    },
    onScriptError: (error) => { host.dispose(); resolve(error); },
    onWorkerError: (message) => reject(new Error(message)),
  });
  host.load(compiled).then(() => host.push({ kind: "close", bar: {
    time: 60000, open: close, high: close, low: close, close, volume: 1, symbol: "X", interval: "1m",
  } }), reject);
});
`

let server: Server
let origin = ""

test.beforeAll(async () => {
  const page = await build({
    stdin: { contents: PAGE, resolveDir: process.cwd() },
    bundle: true,
    format: "esm",
    write: false,
  })
  const files: Readonly<Record<string, readonly [type: string, text: string]>> = {
    "/": ["text/html", '<script type="module" src="/page.js"></script>'],
    "/page.js": ["text/javascript", page.outputFiles[0].text],
    "/worker-boot.js": [
      "text/javascript",
      await readFile(join(hostDist, "worker-boot.js"), "utf8"),
    ],
  }
  server = createServer((request, response) => {
    const file = files[request.url ?? ""]
    response.writeHead(file === undefined ? 404 : 200, { "content-type": file?.[0] ?? "text/plain" })
    response.end(file?.[1])
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
})

test.afterAll(() => {
  server.close()
})

test("a script error names the line its author wrote", async ({ page }) => {
  const { moduleSource, manifest, sourcemap } = await compile(SCRIPT, {
    apiVersion: 1,
    sourcePath: "lines.chart.ts",
    sourcemap: "external",
  })
  await page.goto(origin)
  await page.waitForFunction(() => "errorOf" in window)
  const errorOf = (close: number): Promise<unknown> =>
    page.evaluate(
      ([compiled, value]) =>
        (window as unknown as { errorOf: (c: unknown, v: number) => Promise<unknown> }).errorOf(
          compiled,
          value,
        ),
      [{ moduleSource, manifest, sourcemap }, close] as const,
    )

  expect(await errorOf(1)).toMatchObject({
    message: "in compute",
    source: "lines.chart.ts",
    line: COMPUTE_LINE,
  })
  expect(await errorOf(2)).toMatchObject({ source: "lines.chart.ts", line: HELPER_LINE })
})

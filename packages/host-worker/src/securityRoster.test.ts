// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

// What a roster does is tested in `host-quickjs/src/securityRoster.test.ts`, over
// both hosts. Here: the host posts it and the boot hands it to the runner.

import type { Capabilities } from "@invinite-org/chartlang-adapter-kit";
import type { ScriptManifest } from "@invinite-org/chartlang-core";
import type { SecurityRoster } from "@invinite-org/chartlang-runtime";
import { describe, expect, it } from "vitest";

import { createWorkerBoot } from "./createWorkerBoot.js";
import { createWorkerHost } from "./createWorkerHost.js";
import type { HostToWorker, WorkerToHost } from "./protocol.js";

const ROSTER: SecurityRoster = {
    feeds: [{ symbol: "QQQ", interval: "", barInterval: "1D" }],
    ownSymbols: [],
};

const CAPABILITIES: Capabilities = {
    plots: new Set(["line"]),
    drawings: new Set(),
    alerts: new Set(),
    alertConditions: false,
    logs: false,
    inputs: new Set(),
    intervals: [],
    multiTimeframe: true,
    multiSymbol: true,
    subPanes: 0,
    symInfoFields: new Set(),
    maxDrawingsPerScript: { lines: 0, labels: 0, boxes: 0, polylines: 0, other: 0 },
    maxLookback: 100,
    maxTickHz: 10,
};

const MANIFEST: ScriptManifest = {
    apiVersion: 1,
    kind: "indicator",
    name: "roster",
    inputs: {},
    capabilities: ["indicators"],
    requestedIntervals: [],
    userPickableInterval: false,
    seriesCapacities: {},
    // Not 0: a loader takes that for a manifest the compiler never saw.
    maxLookback: 1,
};

const SOURCE = `export default {
    manifest: ${JSON.stringify(MANIFEST)},
    compute: ({ request, plot }) =>
        plot("p#0", request.security("s#0", { symbol: "QQQ", interval: "" }).close.current, {}),
};`;

function posted(securityRoster?: SecurityRoster): Extract<HostToWorker, { kind: "load" }> {
    const sent: HostToWorker[] = [];
    const host = createWorkerHost({
        capabilities: CAPABILITIES,
        workerLike: {
            addEventListener: () => undefined,
            postMessage: (message) => sent.push(message as HostToWorker),
            terminate: () => undefined,
        },
        ...(securityRoster === undefined ? {} : { securityRoster }),
    });
    void host.load({ moduleSource: SOURCE, manifest: MANIFEST });
    const [frame] = sent;
    if (frame?.kind !== "load") throw new Error("no load frame posted");
    return frame;
}

async function valueAfter(load: HostToWorker): Promise<number | null> {
    const replies: WorkerToHost[] = [];
    let deliver: (data: HostToWorker) => unknown = () => undefined;
    createWorkerBoot({
        addEventListener(_type, listener) {
            deliver = (data) => listener({ data } as MessageEvent<HostToWorker>);
        },
        postMessage: (message) => replies.push(message as WorkerToHost),
    });
    const bar = { time: 1, open: 7, high: 7, low: 7, close: 7, volume: 1, symbol: "S" };
    await deliver(load);
    for (const message of [
        { kind: "candleEvent", event: { kind: "close", bar, streamKey: "QQQ@" } },
        { kind: "candleEvent", event: { kind: "close", bar } },
        { kind: "drain", nonce: 1 },
    ]) {
        await deliver(message as HostToWorker);
    }
    for (const reply of replies) {
        if (reply.kind === "emissions") return reply.emissions.plots[0]?.value ?? null;
    }
    throw new Error(JSON.stringify(replies));
}

describe("securityRoster", () => {
    it("reaches the runner", async () => {
        expect(posted(ROSTER).securityRoster).toEqual(ROSTER);
        expect(await valueAfter(posted(ROSTER))).toBe(7);
    });

    it("is left out of the frame when the option is", async () => {
        expect("securityRoster" in posted()).toBe(false);
        expect(await valueAfter(posted())).toBeNull();
    });
});

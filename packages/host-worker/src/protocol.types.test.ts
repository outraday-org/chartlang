// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type {
    AdapterSymInfo,
    CandleEvent,
    Capabilities,
    DiagnosticCode,
    RunnerEmissions,
    RuntimeDiagnostic,
    ExternalSeriesFeedMap,
} from "@invinite-org/chartlang-adapter-kit";
import type {
    ScriptManifest,
    SessionCalendarDay,
    StateSnapshot,
    StateStoreKey,
} from "@invinite-org/chartlang-core";
import type { SecurityRoster } from "@invinite-org/chartlang-runtime";
import { describe, expect, expectTypeOf, it } from "vitest";

import type { HostToWorker, WorkerToHost } from "./protocol.js";
import type { ScriptPosition } from "./scriptError.js";
import type { HostCompiledScript, HostLimits, WorkerPersistence } from "./types.js";

describe("HostToWorker", () => {
    it("is a discriminated union over `kind`", () => {
        expectTypeOf<HostToWorker["kind"]>().toEqualTypeOf<
            | "load"
            | "candleEvent"
            | "setPlotOverrides"
            | "setExternalSeries"
            | "drain"
            | "exportSnapshot"
            | "importSnapshot"
            | "dispose"
        >();
    });

    it("load carries compiled / capabilities / sym-info / limits", () => {
        type Load = Extract<HostToWorker, { kind: "load" }>;
        // The map stays on the page.
        expectTypeOf<Load["compiled"]>().toEqualTypeOf<Omit<HostCompiledScript, "sourcemap">>();
        expectTypeOf<Load["capabilities"]>().toEqualTypeOf<Capabilities>();
        expectTypeOf<Load["symInfo"]>().toEqualTypeOf<AdapterSymInfo | undefined>();
        expectTypeOf<Load["externalSeriesFeeds"]>().toEqualTypeOf<
            ExternalSeriesFeedMap | undefined
        >();
        expectTypeOf<Load["limits"]>().toEqualTypeOf<HostLimits>();
    });

    it("load carries the optional snapshot identity + persistence descriptor", () => {
        type Load = Extract<HostToWorker, { kind: "load" }>;
        expectTypeOf<Load["stateStoreKey"]>().toEqualTypeOf<StateStoreKey | undefined>();
        expectTypeOf<Load["persistence"]>().toEqualTypeOf<WorkerPersistence | undefined>();
    });

    it("load carries the optional exchange-calendar ROWS (no frame kind of its own)", () => {
        type Load = Extract<HostToWorker, { kind: "load" }>;
        expectTypeOf<Load["sessionCalendar"]>().toEqualTypeOf<
            ReadonlyArray<SessionCalendarDay> | undefined
        >();
    });

    it("load carries the optional feed list of request.security", () => {
        type Load = Extract<HostToWorker, { kind: "load" }>;
        expectTypeOf<Load["securityRoster"]>().toEqualTypeOf<SecurityRoster | undefined>();
    });

    it("exportSnapshot carries only a nonce", () => {
        type Frame = Extract<HostToWorker, { kind: "exportSnapshot" }>;
        expectTypeOf<Frame>().toEqualTypeOf<{
            readonly kind: "exportSnapshot";
            readonly nonce: number;
        }>();
    });

    it("importSnapshot carries the snapshot and the key it was captured under", () => {
        type Frame = Extract<HostToWorker, { kind: "importSnapshot" }>;
        expectTypeOf<Frame["nonce"]>().toEqualTypeOf<number>();
        expectTypeOf<Frame["snapshot"]>().toEqualTypeOf<StateSnapshot>();
        expectTypeOf<Frame["key"]>().toEqualTypeOf<StateStoreKey | null>();
    });

    it("candleEvent carries the adapter-kit CandleEvent", () => {
        type Frame = Extract<HostToWorker, { kind: "candleEvent" }>;
        expectTypeOf<Frame["event"]>().toEqualTypeOf<CandleEvent>();
    });

    it("drain carries a numeric nonce", () => {
        type Frame = Extract<HostToWorker, { kind: "drain" }>;
        expectTypeOf<Frame["nonce"]>().toEqualTypeOf<number>();
    });

    it("setExternalSeries carries a complete feed map", () => {
        type Frame = Extract<HostToWorker, { kind: "setExternalSeries" }>;
        expectTypeOf<Frame["feeds"]>().toEqualTypeOf<ExternalSeriesFeedMap>();
    });
});

describe("WorkerToHost", () => {
    it("is a discriminated union over `kind`", () => {
        expectTypeOf<WorkerToHost["kind"]>().toEqualTypeOf<
            | "loaded"
            | "loadError"
            | "emissions"
            | "snapshot"
            | "snapshotImported"
            | "snapshotError"
            | "step-overshoot"
            | "fatal"
        >();
    });

    it("snapshot echoes the nonce, the payload, and the key", () => {
        type Frame = Extract<WorkerToHost, { kind: "snapshot" }>;
        expectTypeOf<Frame["nonce"]>().toEqualTypeOf<number>();
        expectTypeOf<Frame["snapshot"]>().toEqualTypeOf<StateSnapshot | null>();
        expectTypeOf<Frame["key"]>().toEqualTypeOf<StateStoreKey | null>();
    });

    it("snapshotImported acks with the last folded bar index", () => {
        type Frame = Extract<WorkerToHost, { kind: "snapshotImported" }>;
        expectTypeOf<Frame>().toEqualTypeOf<{
            readonly kind: "snapshotImported";
            readonly nonce: number;
            readonly barIndex: number;
        }>();
    });

    it("snapshotError is nonce-addressed, unlike fatal", () => {
        type Frame = Extract<WorkerToHost, { kind: "snapshotError" }>;
        expectTypeOf<Frame>().toEqualTypeOf<{
            readonly kind: "snapshotError";
            readonly nonce: number;
            readonly message: string;
        }>();
        type Fatal = Extract<WorkerToHost, { kind: "fatal" }>;
        expectTypeOf<Fatal>().toEqualTypeOf<{
            readonly kind: "fatal";
            readonly message: string;
            readonly positions?: ReadonlyArray<ScriptPosition>;
        }>();
    });

    it("emissions carries the host's nonce + RunnerEmissions", () => {
        type Frame = Extract<WorkerToHost, { kind: "emissions" }>;
        expectTypeOf<Frame["nonce"]>().toEqualTypeOf<number>();
        expectTypeOf<Frame["emissions"]>().toEqualTypeOf<RunnerEmissions>();
    });

    it("step-overshoot is workload-aware and does not carry a nonce", () => {
        type Frame = Extract<WorkerToHost, { kind: "step-overshoot" }>;
        expectTypeOf<Frame>().toEqualTypeOf<
            | {
                  readonly kind: "step-overshoot";
                  readonly eventKind: "history";
                  readonly observedMs: number;
                  readonly barCount: number;
              }
            | {
                  readonly kind: "step-overshoot";
                  readonly eventKind: "close" | "tick";
                  readonly observedMs: number;
              }
        >();
    });
});

describe("HostCompiledScript", () => {
    it("pins moduleSource + manifest", () => {
        expectTypeOf<HostCompiledScript["moduleSource"]>().toEqualTypeOf<string>();
        expectTypeOf<HostCompiledScript["manifest"]>().toEqualTypeOf<ScriptManifest>();
    });
});

describe("RuntimeDiagnostic — Phase-7 dep-* codes", () => {
    // §22.10 indicator-composition: the host-worker round-trips every
    // `dep-*` diagnostic code through the postMessage wire (structured
    // clone of `RunnerEmissions.diagnostics`). The type-level coverage
    // here pins the contract so a future narrowing of the union breaks
    // the build instead of silently dropping codes.
    it("accepts `dep-error`", () => {
        const code: DiagnosticCode = "dep-error";
        const d: RuntimeDiagnostic = {
            kind: "diagnostic",
            severity: "error",
            code,
            message: "boom",
            slotId: "dep:trend/inner:1:1#0",
            bar: 3,
        };
        expectTypeOf(d.code).toMatchTypeOf<DiagnosticCode>();
    });

    it("accepts `dep-cycle`", () => {
        const code: DiagnosticCode = "dep-cycle";
        expectTypeOf(code).toMatchTypeOf<DiagnosticCode>();
    });

    it("accepts `dep-unknown-output`", () => {
        const code: DiagnosticCode = "dep-unknown-output";
        expectTypeOf(code).toMatchTypeOf<DiagnosticCode>();
    });

    it("accepts `dep-invalid-input-override`", () => {
        const code: DiagnosticCode = "dep-invalid-input-override";
        expectTypeOf(code).toMatchTypeOf<DiagnosticCode>();
    });

    it("accepts `dep-dynamic`", () => {
        const code: DiagnosticCode = "dep-dynamic";
        expectTypeOf(code).toMatchTypeOf<DiagnosticCode>();
    });

    it("accepts `dep-output-not-titled`", () => {
        const code: DiagnosticCode = "dep-output-not-titled";
        expectTypeOf(code).toMatchTypeOf<DiagnosticCode>();
    });
});

describe("WorkerToHost.emissions — dep-* round-trip via structuredClone", () => {
    // structuredClone is the postMessage wire boundary. Any field that
    // survives the clone survives the worker boundary. Pin every Phase-7
    // `dep-*` code with the wider-message smoke test from task §3.
    const depCodes = [
        "dep-error",
        "dep-cycle",
        "dep-unknown-output",
        "dep-invalid-input-override",
        "dep-dynamic",
        "dep-output-not-titled",
    ] as const;
    for (const code of depCodes) {
        it(`round-trips a '${code}' diagnostic byte-identically`, () => {
            const dx: RuntimeDiagnostic = {
                kind: "diagnostic",
                severity: "error",
                code,
                message: "boom",
                slotId: "dep:trend/inner-slot:1:1#0",
                bar: 3,
            };
            expect(structuredClone(dx)).toEqual(dx);
        });
    }
});

// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

export {
    DEFAULT_ALERT_RUNNER_LIMITS,
    DEFAULT_MIN_WARM_UP_BARS,
    createAlertRunner,
    requiredHistoryFor,
} from "./runner.js";
export { createSeriesRunner } from "./series.js";
export { createBarAggregator } from "./aggregate.js";
export type {
    AggregatedBarSource,
    BarAggregator,
    BarAggregatorOpts,
    BarAggregatorResult,
} from "./aggregate.js";
export { feedKey } from "@invinite-org/chartlang-core";
export type { SecurityFeed } from "@invinite-org/chartlang-host-quickjs";
export { snapshotFidelityOf } from "./fidelity.js";
export type { SnapshotFidelity, SnapshotFidelityOpts } from "./fidelity.js";
export { createFrequencyGate } from "./frequency.js";
export type { FrequencyGate, GateCandidate, GateVerdict } from "./frequency.js";
export { AlertRunnerError } from "./errors.js";
export type { AlertRunnerErrorCode } from "./errors.js";
export { alertRunnerCapabilities, DEFAULT_ALERT_RUNNER_MAX_LOOKBACK } from "./capabilities.js";
export { validateAlertInputs } from "./inputs.js";
export type { ValidateAlertInputsOpts } from "./inputs.js";
export { intervalMs } from "./interval.js";
export type {
    AlertBar,
    AlertFrequency,
    AlertRunner,
    AlertRunnerCompiledScript,
    AlertRunnerDiagnostic,
    AlertRunnerEvent,
    AlertRunnerLimits,
    AlertRunnerPhase,
    AlertRunnerSnapshot,
    AlertSuppression,
    AlertSuppressionReason,
    BarCloseOpts,
    CreateAlertRunnerOpts,
    CreateSeriesRunnerOpts,
    ExternalSeriesOpts,
    FrequencyGateState,
    PreCloseOpts,
    PreCloseResult,
    SeriesBarCloseResult,
    SeriesPlotValues,
    SeriesPreCloseResult,
    SeriesRunner,
    SeriesWarmUpResult,
    SnapshotStatus,
    WarmUpOpts,
} from "./types.js";

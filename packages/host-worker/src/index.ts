// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

export { createWorkerHost } from "./createWorkerHost.js";
export type { CreateWorkerHostOpts } from "./createWorkerHost.js";
export { createWorkerBoot } from "./createWorkerBoot.js";
export type { WorkerBootScope } from "./createWorkerBoot.js";
export { createScriptPositionMapper, readScriptErrorPositions } from "./scriptError.js";
export type { ScriptError, ScriptPosition, ScriptSourcePosition } from "./scriptError.js";
export { DEFAULT_LIMITS } from "./limits.js";
export type {
    HostCompiledScript,
    HostLimits,
    HostSnapshot,
    ScriptHost,
    StepOvershoot,
    WorkerLike,
    WorkerPersistence,
} from "./types.js";
export type { HostToWorker, WorkerToHost } from "./protocol.js";

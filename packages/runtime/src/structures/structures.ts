// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import { SUPPORT_RESISTANCE_LIMITS as LIMITS } from "@invinite-org/chartlang-core";
import type {
    NormalizedSupportResistanceOptions,
    SupportResistanceBar,
    SupportResistanceEngine,
    SupportResistanceFrame,
    SupportResistanceOptions,
    SupportResistancePushOutcome,
    SupportResistanceSnapshot,
    SupportResistanceState,
} from "@invinite-org/chartlang-core";
import { RingBuffer } from "../ringBuffer.js";
import { normalizeSupportResistanceOptions, SupportResistanceError } from "./options.js";
import { freezePublic, readBar, readSnapshot } from "./snapshot.js";
import { advance, emptyState, frameOf, sameBar } from "./transition.js";

export { SUPPORT_RESISTANCE_DECISIONS } from "./decisions.js";
export {
    SUPPORT_RESISTANCE_DEFAULTS,
    SupportResistanceError,
    normalizeSupportResistanceOptions,
} from "./options.js";
export type { SupportResistanceErrorCode } from "./options.js";
export { SUPPORT_RESISTANCE_LIMITS } from "@invinite-org/chartlang-core";
export type {
    NormalizedSupportResistanceOptions,
    SupportResistanceBar,
    SupportResistanceCandidate,
    SupportResistanceCorrectionOutcome,
    SupportResistanceEngine,
    SupportResistanceFrame,
    SupportResistanceOptions,
    SupportResistancePushOutcome,
    SupportResistanceReadiness,
    SupportResistanceSnapshot,
    SupportResistanceState,
    SupportResistanceTerminalEvent,
    SupportResistanceTouch,
    SupportResistanceZone,
} from "@invinite-org/chartlang-core";

function inputBar(input: SupportResistanceBar): SupportResistanceBar | null {
    try {
        return readBar(input);
    } catch (error) {
        if (error instanceof SupportResistanceError) return null;
        throw error;
    }
}
function barWindow(
    bars: readonly SupportResistanceBar[],
    capacity: number,
): RingBuffer<SupportResistanceBar> {
    const window = new RingBuffer<SupportResistanceBar>(capacity);
    for (const incoming of bars) window.append(incoming);
    return window;
}
function chronologicalBars(window: RingBuffer<SupportResistanceBar>): SupportResistanceBar[] {
    const bars: SupportResistanceBar[] = [];
    for (let age = window.length - 1; age >= 0; age -= 1) {
        const retained = window.at(age);
        if (retained === undefined) throw new Error("support-resistance-history-missing");
        bars.push(retained);
    }
    return bars;
}
function engineFrom(snapshot: SupportResistanceSnapshot): SupportResistanceEngine {
    const options = snapshot.options;
    const checkpointBars = barWindow(snapshot.checkpoint.bars, options.lookback);
    let checkpoint: SupportResistanceState = { ...snapshot.checkpoint, bars: [] };
    let suffix = [...snapshot.suffix];
    let stateBars = barWindow(snapshot.checkpoint.bars, options.lookback);
    let state = suffix.reduce<SupportResistanceState>(
        (current, bar) => advance(current, bar, options, stateBars),
        checkpoint,
    );
    const currentFrame = (): SupportResistanceFrame =>
        freezePublic(frameOf(state, options, stateBars.at(0)));
    return Object.freeze({
        options,
        frame: currentFrame,
        push(input: SupportResistanceBar) {
            const bar = inputBar(input);
            if (bar === null) return { kind: "invalid-input" } as const;
            if (!bar.closed) return { kind: "forming" } as const;
            const latest = stateBars.at(0);
            if (latest !== undefined && bar.time <= latest.time) {
                const retained =
                    suffix.find((entry) => entry.time === bar.time) ??
                    chronologicalBars(checkpointBars).find((entry) => entry.time === bar.time);
                if (retained !== undefined) {
                    if (sameBar(retained, bar))
                        return { kind: "duplicate", frame: currentFrame() } as const;
                    return {
                        kind: suffix.some((entry) => entry.time === bar.time)
                            ? "correction-required"
                            : "reset-required",
                    } as const;
                }
                return { kind: "out-of-order" } as const;
            }
            if (state.index + 1 >= LIMITS.maxBars) return { kind: "history-limit" } as const;
            state = advance(state, bar, options, stateBars);
            suffix.push(bar);
            if (suffix.length > options.correctionBars) {
                checkpoint = advance(checkpoint, suffix[0], options, checkpointBars);
                suffix.shift();
            }
            return { kind: "committed", frame: currentFrame() } as const;
        },
        snapshot(): SupportResistanceSnapshot {
            // Materialize only at the public boundary. The engine's live and
            // checkpoint rings remain private and cannot mutate this snapshot.
            return freezePublic({
                version: 1,
                options,
                checkpoint: { ...checkpoint, bars: chronologicalBars(checkpointBars) },
                suffix: [...suffix],
            });
        },
        correct(input: SupportResistanceBar) {
            const bar = inputBar(input);
            if (bar === null) return { kind: "invalid-input" } as const;
            if (!bar.closed) return { kind: "forming" } as const;
            const position = suffix.findIndex((entry) => entry.time === bar.time);
            if (position < 0)
                return {
                    kind:
                        bar.time <= (checkpointBars.at(0)?.time ?? -1)
                            ? "reset-required"
                            : "not-found",
                } as const;
            if (sameBar(suffix[position], bar)) return { kind: "duplicate" } as const;
            const replacement = suffix.map((entry, index) => (index === position ? bar : entry));
            const frames: SupportResistanceFrame[] = [];
            const replayBars = barWindow(chronologicalBars(checkpointBars), options.lookback);
            let replayed = checkpoint;
            for (const entry of replacement) {
                replayed = advance(replayed, entry, options, replayBars);
                frames.push(freezePublic(frameOf(replayed, options, replayBars.at(0))));
            }
            suffix = replacement;
            state = replayed;
            stateBars = replayBars;
            return freezePublic({
                kind: "corrected",
                frames: frames.slice(position),
                frame: currentFrame(),
            } as const);
        },
    });
}
/** Cold replay starts a new identity/ATR history; it is never exact correction continuation.
 * @since 1.16
 * @example
 * ```ts
 * const engine = createSupportResistanceEngine();
 * const emptyFrame = engine.frame();
 * ```
 */
export function createSupportResistanceEngine(
    options?: SupportResistanceOptions,
): SupportResistanceEngine {
    return engineFrom({
        version: 1,
        options: normalizeSupportResistanceOptions(options),
        checkpoint: emptyState(),
        suffix: [],
    });
}
/** Restore validates every budget before constructing replay state.
 * @since 1.16
 * @example
 * ```ts
 * const engine = createSupportResistanceEngine();
 * const resumed = restoreSupportResistanceEngine(JSON.parse(JSON.stringify(engine.snapshot())));
 * ```
 */
export function restoreSupportResistanceEngine(
    snapshot: unknown,
    options?: SupportResistanceOptions,
): SupportResistanceEngine {
    const expected: NormalizedSupportResistanceOptions | undefined =
        options === undefined ? undefined : normalizeSupportResistanceOptions(options);
    return engineFrom(readSnapshot(snapshot, expected));
}
/** Bounded output is caller-owned; this convenience folds exactly the public push.
 * @since 1.16
 * @example
 * ```ts
 * const replay = replaySupportResistance([]);
 * const emptyFrame = replay.engine.frame();
 * ```
 */
export function replaySupportResistance(
    bars: readonly SupportResistanceBar[],
    options?: SupportResistanceOptions,
): {
    readonly engine: SupportResistanceEngine;
    readonly frames: readonly SupportResistanceFrame[];
    readonly outcomes: readonly SupportResistancePushOutcome[];
} {
    const engine = createSupportResistanceEngine(options);
    const frames: SupportResistanceFrame[] = [];
    const outcomes: SupportResistancePushOutcome[] = [];
    for (const bar of bars) {
        const outcome = engine.push(bar);
        outcomes.push(outcome);
        if (outcome.kind === "committed") frames.push(outcome.frame);
    }
    return { engine, frames, outcomes };
}

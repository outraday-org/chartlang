// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
import { isMainThread } from "node:worker_threads";
import { expect, it } from "vitest";
import {
    BENCH_BAR_COUNT,
    BENCH_REPLAY_SCALE,
    replayZonePrimitive,
    replayZonePrimitiveResult,
} from "./__fixtures__/bench-support-resistance.js";

const SCALING_HEADROOM = 2;
const MAX_CPU_SCALING_RATIO = BENCH_REPLAY_SCALE * SCALING_HEADROOM;
const WARMUP_PAIRS = 3;
const MEASUREMENT_PAIRS = 9;
// Historical laptop measurement, not a portable CI or production host budget.
// CI run 49712970718 measured 21.90–62.55 ms under its covered matrix workload.
const HISTORICAL_LOCAL_MEDIAN_MS = 6.275541;
const HISTORICAL_LOCAL_BOUND_MS = 19;

type Measurement = Readonly<{
    cpuUs: number;
    wallMs: number;
    outputCount: number;
    lastLower: number;
}>;

function assertCpuScaling(shortCpuUs: number, longCpuUs: number): number {
    expect(Number.isFinite(shortCpuUs)).toBe(true);
    expect(Number.isFinite(longCpuUs)).toBe(true);
    expect(shortCpuUs).toBeGreaterThan(0);
    expect(longCpuUs).toBeGreaterThan(0);
    const ratio = longCpuUs / shortCpuUs;
    expect(ratio).toBeLessThanOrEqual(MAX_CPU_SCALING_RATIO);
    return ratio;
}

function measureReplay(barCount: number): Measurement {
    const startedCpu = process.cpuUsage();
    const startedWall = performance.now();
    const result = replayZonePrimitiveResult(barCount);
    const wallMs = performance.now() - startedWall;
    const usedCpu = process.cpuUsage(startedCpu);
    const cpuUs = usedCpu.user + usedCpu.system;
    expect(result.outputCount).toBe(barCount);
    expect(Number.isFinite(result.lastLower)).toBe(true);
    expect(Number.isFinite(cpuUs)).toBe(true);
    expect(cpuUs).toBeGreaterThan(0);
    expect(Number.isFinite(wallMs)).toBe(true);
    expect(wallMs).toBeGreaterThan(0);
    return { cpuUs, wallMs, ...result };
}

function median(samples: readonly number[]): number {
    const sorted = [...samples].sort((first, second) => first - second);
    const result = sorted[Math.floor(sorted.length / 2)];
    if (result === undefined) throw new Error("zone-benchmark-samples-missing");
    return result;
}

function recordField(value: unknown, key: string): unknown {
    return typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
}

it("guards default TA replay CPU scaling and records absolute timings separately", () => {
    // Vitest 2's configured/default forks run this in an isolated process. A
    // threads-pool run would charge other workers to process.cpuUsage and is refused.
    expect(isMainThread).toBe(true);
    const longBarCount = BENCH_BAR_COUNT * BENCH_REPLAY_SCALE;
    for (let warmup = 0; warmup < WARMUP_PAIRS; warmup += 1) {
        const first = replayZonePrimitiveResult(BENCH_BAR_COUNT);
        const second = replayZonePrimitiveResult(longBarCount);
        expect(first.outputCount).toBe(BENCH_BAR_COUNT);
        expect(second.outputCount).toBe(longBarCount);
        expect(Number.isFinite(first.lastLower)).toBe(true);
        expect(second.lastLower).toBe(first.lastLower);
    }
    const shortSamples: Measurement[] = [];
    const longSamples: Measurement[] = [];
    for (let pair = 0; pair < MEASUREMENT_PAIRS; pair += 1) {
        const shortFirst = pair % 2 === 0;
        const first = measureReplay(shortFirst ? BENCH_BAR_COUNT : longBarCount);
        const second = measureReplay(shortFirst ? longBarCount : BENCH_BAR_COUNT);
        const shortSample = shortFirst ? first : second;
        const longSample = shortFirst ? second : first;
        expect(longSample.lastLower).toBe(shortSample.lastLower);
        shortSamples.push(shortSample);
        longSamples.push(longSample);
    }
    const shortCpuMedianUs = median(shortSamples.map((sample) => sample.cpuUs));
    const longCpuMedianUs = median(longSamples.map((sample) => sample.cpuUs));
    const workerState: unknown = Reflect.get(globalThis, "__vitest_worker__");
    const workerConfig = recordField(workerState, "config");
    const coverage = recordField(workerConfig, "coverage");
    const coverageEnabled = recordField(coverage, "enabled");
    const coverageProvider = recordField(coverage, "provider");
    const pool = recordField(workerConfig, "pool");
    expect(pool).toBe("forks");
    console.info(
        JSON.stringify({
            measurement: "unit-ta-same-process-cpu-scaling-not-a-host-budget",
            claim: "bounds superlinear scaling; not absolute constant-factor regression or 1ms availability",
            shortBars: BENCH_BAR_COUNT,
            longBars: longBarCount,
            warmupPairs: WARMUP_PAIRS,
            measurementPairs: MEASUREMENT_PAIRS,
            alternatingOrder: true,
            cpuClock: "process.cpuUsage user+system microseconds in isolated Vitest fork",
            shortCpuMedianUs,
            longCpuMedianUs,
            cpuScalingRatio: longCpuMedianUs / shortCpuMedianUs,
            maximumCpuScalingRatio: MAX_CPU_SCALING_RATIO,
            shortWallMedianMs: median(shortSamples.map((sample) => sample.wallMs)),
            longWallMedianMs: median(longSamples.map((sample) => sample.wallMs)),
            historicalLocalMedianMs: HISTORICAL_LOCAL_MEDIAN_MS,
            historicalLocalBoundMs: HISTORICAL_LOCAL_BOUND_MS,
            historicalCiRun: 49712970718,
            platform: process.platform,
            arch: process.arch,
            node: process.version,
            ci: process.env.CI ?? null,
            pool,
            coverageEnabled: typeof coverageEnabled === "boolean" ? coverageEnabled : "uncaptured",
            coverageProvider:
                typeof coverageProvider === "string" ? coverageProvider : "uncaptured",
        }),
    );
    // Four times the work permits twice linear cost, but rejects 16x quadratic
    // scaling. Absolute wall times remain observations, never portable ceilings.
    assertCpuScaling(shortCpuMedianUs, longCpuMedianUs);
}, 30_000);

it("validates scaling guard arithmetic, not a real algorithm mutation", () => {
    expect(assertCpuScaling(1000, 4000)).toBe(4);
    expect(() => assertCpuScaling(1000, 16000)).toThrow();
    expect(() => assertCpuScaling(0, 4000)).toThrow();
    expect(() => assertCpuScaling(1000, Number.NaN)).toThrow();
});

it("keeps the canonical 1000-bar benchmark and refuses invalid workload counts", () => {
    expect(replayZonePrimitive()).toBe(replayZonePrimitiveResult(BENCH_BAR_COUNT).lastLower);
    for (const invalidCount of [
        0,
        -1,
        1.5,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        BENCH_BAR_COUNT * BENCH_REPLAY_SCALE + 1,
    ]) {
        expect(() => replayZonePrimitiveResult(invalidCount)).toThrow(
            "invalid-zone-benchmark-bar-count",
        );
    }
});

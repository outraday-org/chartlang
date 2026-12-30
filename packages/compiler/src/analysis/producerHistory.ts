// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type ts from "typescript";

import type { DepConsumesEntry, DepGraph, ResolveProducer } from "./extractDependencyGraph.js";

/**
 * How deep a script indexes the shared bar buffers: the two history fields of
 * a manifest.
 *
 * @since 1.21
 * @stable
 * @example
 *     const need: HistoryNeed = { maxLookback: 10, seriesCapacities: {} };
 *     void need;
 */
export type HistoryNeed = Readonly<{
    maxLookback: number;
    seriesCapacities: Readonly<Record<string, number>>;
}>;

/**
 * Raise `own` to the deepest of `others`. Only `maxLookback` and
 * `dynamicFallback` are taken over: an `sr:<callsite>` entry pins snapshot
 * state of the script that makes the call, not buffer depth.
 *
 * @since 1.21
 * @stable
 * @example
 *     const need = mergeHistory({ maxLookback: 1, seriesCapacities: {} }, [
 *         { maxLookback: 10, seriesCapacities: {} },
 *     ]);
 *     void need.maxLookback; // 10
 */
export function mergeHistory(own: HistoryNeed, others: ReadonlyArray<HistoryNeed>): HistoryNeed {
    let { maxLookback } = own;
    let dynamicFallback = own.seriesCapacities.dynamicFallback ?? 0;
    for (const other of others) {
        maxLookback = Math.max(maxLookback, other.maxLookback);
        dynamicFallback = Math.max(dynamicFallback, other.seriesCapacities.dynamicFallback ?? 0);
    }
    return Object.freeze({
        maxLookback,
        seriesCapacities: Object.freeze({
            ...own.seriesCapacities,
            ...(dynamicFallback === 0 ? {} : { dynamicFallback }),
        }),
    });
}

/**
 * The history needs of every producer reachable from `consumes`. Producers run
 * on their consumer's bar buffers, and a private one has no manifest of its own
 * at run time, so its consumer's manifest has to ask for the depth.
 *
 * `ownHistory` measures one same-file `define*` call. A cross-file producer
 * answers through `resolveProducer`, whose manifest already includes the
 * producers it consumes itself.
 *
 * @since 1.21
 * @stable
 * @example
 *     // const needs = collectProducerHistory(drawn.consumes, depGraph, measure, resolve);
 *     const fn: typeof collectProducerHistory = collectProducerHistory;
 *     void fn;
 */
export function collectProducerHistory(
    consumes: ReadonlyArray<DepConsumesEntry>,
    depGraph: DepGraph,
    ownHistory: (defineCall: ts.CallExpression) => HistoryNeed,
    resolveProducer: ResolveProducer,
): ReadonlyArray<HistoryNeed> {
    const needs: HistoryNeed[] = [];
    const seen = new Set<string>();
    const walk = (entries: ReadonlyArray<DepConsumesEntry>): void => {
        for (const { producerRef } of entries) {
            if (producerRef.kind === "cross-file") {
                const snapshot = resolveProducer(producerRef.sourcePath, producerRef.exportName);
                needs.push({
                    maxLookback: snapshot?.maxLookback ?? 0,
                    seriesCapacities: snapshot?.seriesCapacities ?? {},
                });
                continue;
            }
            const { bindingName } = producerRef;
            if (seen.has(bindingName)) continue;
            seen.add(bindingName);
            for (const producer of [...depGraph.privateDeps, ...depGraph.drawn]) {
                const name = "localId" in producer ? producer.localId : producer.bindingName;
                if (name !== bindingName || producer.defineCall === null) continue;
                needs.push(ownHistory(producer.defineCall));
                walk(producer.consumes);
            }
        }
    };
    walk(consumes);
    return needs;
}

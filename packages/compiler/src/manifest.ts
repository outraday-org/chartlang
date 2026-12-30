// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import type {
    AlertConditionDefinition,
    CapabilityId,
    DependencyDeclaration,
    DrawingCounts,
    OutputDeclaration,
    PlotSlotDescriptor,
    RequestedFeed,
    ScriptManifest,
    SecurityExpressionDescriptor,
    WarmupDeclaration,
    WarmupExpr,
} from "@invinite-org/chartlang-core";

import { COMPILER_VERSION } from "./version.generated.js";

type ValueFormat = "price" | "volume" | "percent" | "compact";
type ScaleAxis = "price" | "left" | "right" | "new";
type ManifestInputDescriptors = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

function freezeWarmupExpr(expr: WarmupExpr): WarmupExpr {
    if (typeof expr === "number") return expr;
    if (expr.op === "input") return Object.freeze({ op: expr.op, key: expr.key });
    if (expr.op === "mul") {
        return Object.freeze({ op: expr.op, by: expr.by, arg: freezeWarmupExpr(expr.arg) });
    }
    return Object.freeze({ op: expr.op, args: Object.freeze(expr.args.map(freezeWarmupExpr)) });
}

/**
 * Build a recursively-frozen `ScriptManifest` from the compiler's
 * extraction passes. Every array, every nested record, and the outer
 * object itself are frozen so the runtime can structurally clone the
 * manifest without worrying about post-build mutation.
 *
 * @since 0.1
 * @example
 *     // const manifest = buildManifest({
 *     //     name: "EMA(20)", kind: "indicator",
 *     //     capabilities: ["alerts", "indicators"],
 *     //     requestedIntervals: [], userPickableInterval: false,
 *     //     seriesCapacities: {}, maxLookback: 0, inputs: {},
 *     // });
 *     const fn: typeof buildManifest = buildManifest;
 *     void fn;
 */
export function buildManifest(args: {
    readonly name: string;
    readonly kind: "indicator" | "drawing" | "alert" | "alertCondition";
    readonly capabilities: ReadonlyArray<CapabilityId>;
    readonly requestedIntervals: ReadonlyArray<string>;
    readonly requestedFeeds?: ReadonlyArray<RequestedFeed>;
    readonly userPickableInterval: boolean;
    readonly seriesCapacities: Readonly<Record<string, number>>;
    readonly maxLookback: number;
    /** Omit only when the script was not analysed: absent means unknown. */
    readonly warmup?: WarmupDeclaration;
    readonly inputs: ManifestInputDescriptors;
    readonly overlay?: boolean;
    readonly maxDrawings?: DrawingCounts;
    readonly maxBarsBack?: number;
    readonly format?: ValueFormat;
    readonly precision?: number;
    readonly scale?: ScaleAxis;
    readonly requiresIntervals?: ReadonlyArray<string>;
    readonly shortName?: string;
    readonly alertConditions?: ReadonlyArray<AlertConditionDefinition>;
    readonly dependencies?: ReadonlyArray<DependencyDeclaration>;
    readonly outputs?: ReadonlyArray<OutputDeclaration>;
    readonly plots?: ReadonlyArray<PlotSlotDescriptor>;
    readonly securityExpressions?: ReadonlyArray<SecurityExpressionDescriptor>;
    readonly exportName?: string;
    readonly isDrawn?: boolean;
    readonly siblings?: ReadonlyArray<ScriptManifest>;
}): ScriptManifest {
    const capabilities = Object.freeze(args.capabilities.slice());
    const requestedIntervals = Object.freeze(args.requestedIntervals.slice());
    const seriesCapacities = Object.freeze({ ...args.seriesCapacities });
    const inputEntries = Object.entries(args.inputs).map(
        ([key, value]) => [key, Object.freeze({ ...value })] as const,
    );
    const inputs = Object.freeze(Object.fromEntries(inputEntries));
    const scriptInputs = inputs as ScriptManifest["inputs"];
    const requiresIntervals =
        args.requiresIntervals === undefined
            ? undefined
            : Object.freeze(args.requiresIntervals.slice());
    const alertConditions =
        args.alertConditions === undefined
            ? undefined
            : Object.freeze(
                  args.alertConditions.map((condition) =>
                      Object.freeze({
                          id: condition.id,
                          title: condition.title,
                          description: condition.description,
                          defaultMessage: condition.defaultMessage,
                      }),
                  ),
              );
    const dependencies =
        args.dependencies === undefined || args.dependencies.length === 0
            ? undefined
            : Object.freeze(
                  args.dependencies.map((dep) =>
                      Object.freeze({
                          localId: dep.localId,
                          producerName: dep.producerName,
                          producerSourcePath: dep.producerSourcePath,
                          producerExportName: dep.producerExportName,
                          effectiveInputs: Object.freeze({ ...dep.effectiveInputs }),
                          outputs: Object.freeze(
                              dep.outputs.map((o) =>
                                  Object.freeze({ title: o.title, kind: o.kind }),
                              ),
                          ),
                          isDrawn: dep.isDrawn,
                      }),
                  ),
              );
    const outputs =
        args.outputs === undefined || args.outputs.length === 0
            ? undefined
            : Object.freeze(
                  args.outputs.map((o) => Object.freeze({ title: o.title, kind: o.kind })),
              );
    const plots =
        args.plots === undefined || args.plots.length === 0
            ? undefined
            : Object.freeze(args.plots.map((s) => Object.freeze({ ...s })));
    const securityExpressions =
        args.securityExpressions === undefined || args.securityExpressions.length === 0
            ? undefined
            : Object.freeze(
                  args.securityExpressions
                      .slice()
                      .sort((a, b) => a.slotId.localeCompare(b.slotId))
                      .map((s) => Object.freeze({ ...s })),
              );
    const requestedFeeds =
        args.requestedFeeds === undefined || args.requestedFeeds.length === 0
            ? undefined
            : Object.freeze(args.requestedFeeds.map((f) => Object.freeze({ ...f })));
    const siblings =
        args.siblings === undefined || args.siblings.length === 0
            ? undefined
            : Object.freeze(args.siblings.slice());
    return Object.freeze({
        apiVersion: 1 as const,
        kind: args.kind,
        name: args.name,
        inputs: scriptInputs,
        capabilities,
        requestedIntervals,
        userPickableInterval: args.userPickableInterval,
        seriesCapacities,
        maxLookback: args.maxLookback,
        // Unconditional and not caller-supplied: the compiler build is the only
        // thing that can answer this, and a `buildManifest` arg would let a
        // caller forge it. Absent on a manifest therefore always means "not
        // built by this compiler", never "the caller forgot".
        compilerVersion: COMPILER_VERSION,
        ...(args.warmup === undefined
            ? {}
            : {
                  warmup: Object.freeze({
                      offset: freezeWarmupExpr(args.warmup.offset),
                      complete: args.warmup.complete,
                  }),
              }),
        ...(args.overlay === undefined ? {} : { overlay: args.overlay }),
        ...(args.maxDrawings === undefined
            ? {}
            : { maxDrawings: Object.freeze({ ...args.maxDrawings }) }),
        ...(args.maxBarsBack === undefined ? {} : { maxBarsBack: args.maxBarsBack }),
        ...(args.format === undefined ? {} : { format: args.format }),
        ...(args.precision === undefined ? {} : { precision: args.precision }),
        ...(args.scale === undefined ? {} : { scale: args.scale }),
        ...(requiresIntervals === undefined ? {} : { requiresIntervals }),
        ...(args.shortName === undefined ? {} : { shortName: args.shortName }),
        ...(alertConditions === undefined ? {} : { alertConditions }),
        ...(dependencies === undefined ? {} : { dependencies }),
        ...(outputs === undefined ? {} : { outputs }),
        ...(plots === undefined ? {} : { plots }),
        ...(securityExpressions === undefined ? {} : { securityExpressions }),
        ...(requestedFeeds === undefined ? {} : { requestedFeeds }),
        ...(args.exportName === undefined ? {} : { exportName: args.exportName }),
        ...(args.isDrawn === undefined ? {} : { isDrawn: args.isDrawn }),
        ...(siblings === undefined ? {} : { siblings }),
    });
}

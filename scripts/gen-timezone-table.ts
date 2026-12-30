// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
/**
 * Emits `packages/runtime/src/time-accessors/tzTable.generated.ts`: the UTC
 * offset transitions of the exchange timezones the runtime supports. The
 * runtime must not call `Intl` (its answers follow the host's tzdata), so the
 * table is derived here once, from one pinned tzdata release, and committed.
 *
 * Writing needs a Node that ships exactly `TZDATA_VERSION`. `--check` (the
 * `tz:gate`) runs on any Node: it verifies the header, content hash and zone
 * list, and re-derives the table only when the local tzdata matches.
 */
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUTPUT = join(REPO_ROOT, "packages/runtime/src/time-accessors/tzTable.generated.ts");

/** The tzdata release the table is cut from. Node 22.23.5 ships it. */
export const TZDATA_VERSION = "2026e";
export const FIRST_YEAR = 1970;
export const LAST_YEAR = 2050;

export const ZONES: readonly string[] = [
    "America/New_York",
    "America/Chicago",
    "America/Denver",
    "America/Los_Angeles",
    "America/Toronto",
    "America/Vancouver",
    "America/Halifax",
    "America/Mexico_City",
    "America/Sao_Paulo",
    "America/Argentina/Buenos_Aires",
    "America/Santiago",
    "America/Bogota",
    "America/Lima",
    "Europe/London",
    "Europe/Dublin",
    "Europe/Lisbon",
    "Europe/Paris",
    "Europe/Brussels",
    "Europe/Amsterdam",
    "Europe/Berlin",
    "Europe/Zurich",
    "Europe/Vienna",
    "Europe/Madrid",
    "Europe/Rome",
    "Europe/Stockholm",
    "Europe/Oslo",
    "Europe/Copenhagen",
    "Europe/Helsinki",
    "Europe/Warsaw",
    "Europe/Prague",
    "Europe/Budapest",
    "Europe/Athens",
    "Europe/Istanbul",
    "Europe/Moscow",
    "Asia/Tokyo",
    "Asia/Hong_Kong",
    "Asia/Shanghai",
    "Asia/Singapore",
    "Asia/Seoul",
    "Asia/Taipei",
    "Asia/Kolkata",
    "Asia/Karachi",
    "Asia/Bangkok",
    "Asia/Jakarta",
    "Asia/Kuala_Lumpur",
    "Asia/Manila",
    "Asia/Ho_Chi_Minh",
    "Asia/Dubai",
    "Asia/Riyadh",
    "Asia/Qatar",
    "Asia/Jerusalem",
    "Australia/Sydney",
    "Pacific/Auckland",
    "Africa/Johannesburg",
    "Africa/Cairo",
];

/** Extra accepted names, each pointing at an entry of {@link ZONES}. */
export const EXTRA_ALIASES: Readonly<Record<string, string>> = {
    "US/Eastern": "America/New_York",
    "US/Central": "America/Chicago",
    "US/Mountain": "America/Denver",
    "US/Pacific": "America/Los_Angeles",
    "Asia/Calcutta": "Asia/Kolkata",
};

const MINUTE_MS = 60_000;
/**
 * Must stay at or below 7 days: the closest two transitions in the list are 21
 * days apart (Cairo suspending DST for Ramadan).
 */
const SAMPLE_STEP_MIN = 5 * 24 * 60;
/** Two base-36 digits address the gap list. */
const MAX_GAPS = 36 * 36;
const LINE_WIDTH = 100;

/** `offsets[i]` applies before `transitions[i]`; both in whole minutes. */
export type ZoneTransitions = Readonly<{
    transitions: readonly number[];
    offsets: readonly number[];
}>;

function offsetReader(zone: string): (utcMin: number) => number {
    const format = new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        hourCycle: "h23",
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
        second: "numeric",
    });
    return (utcMin) => {
        const parts = new Map<string, number>();
        for (const { type, value } of format.formatToParts(utcMin * MINUTE_MS)) {
            parts.set(type, Number(value));
        }
        const part = (type: string): number => parts.get(type) ?? Number.NaN;
        const localMs = Date.UTC(
            part("year"),
            part("month") - 1,
            part("day"),
            part("hour"),
            part("minute"),
            part("second"),
        );
        const offset = localMs / MINUTE_MS - utcMin;
        if (!Number.isInteger(offset)) {
            throw new Error(`${zone}: offset ${offset} at minute ${utcMin} is not a whole minute.`);
        }
        return offset;
    };
}

/** Find every offset change of `zone` in the table's year range. */
export function deriveTransitions(zone: string): ZoneTransitions {
    const offsetAt = offsetReader(zone);
    const end = Date.UTC(LAST_YEAR + 1, 0, 1) / MINUTE_MS;
    let from = Date.UTC(FIRST_YEAR, 0, 1) / MINUTE_MS;
    let current = offsetAt(from);
    const transitions: number[] = [];
    const offsets = [current];
    while (from < end) {
        const to = Math.min(from + SAMPLE_STEP_MIN, end);
        if (offsetAt(to) === current) {
            from = to;
            continue;
        }
        let before = from;
        let after = to;
        while (after - before > 1) {
            const middle = Math.floor((before + after) / 2);
            if (offsetAt(middle) === current) before = middle;
            else after = middle;
        }
        // A change exactly at `end` belongs to the first year after the range.
        if (after < end) {
            transitions.push(after);
            offsets.push(offsetAt(after));
        }
        current = offsetAt(after);
        from = after;
    }
    return { transitions, offsets };
}

/**
 * Encode one zone as `offsets|states|gaps`; the generated file documents the
 * format. `gapIndex` hands out indexes into the shared gap list.
 */
function encodeZone(table: ZoneTransitions, gapIndex: (gap: number) => number): string {
    const distinct = [...new Set(table.offsets)];
    if (distinct.length > 36) throw new Error("A zone has more than 36 distinct offsets.");
    const states = table.offsets.map((offset) => distinct.indexOf(offset));
    // Drop the tail the decoder rebuilds by repeating the state two back.
    let keep = states.length;
    while (keep > 2 && states[keep - 1] === states[keep - 3]) keep -= 1;
    const gaps = table.transitions.map((at, i) => at - (i === 0 ? 0 : table.transitions[i - 1]));
    return [
        distinct.map((offset) => offset.toString(36)).join(" "),
        states
            .slice(0, keep)
            .map((state) => state.toString(36))
            .join(""),
        gaps.map((gap) => gapIndex(gap).toString(36).padStart(2, "0")).join(""),
    ].join("|");
}

/** Biome's layout: a string that overflows the line moves below its name. */
function assign(left: string, separator: string, value: string, end: string): string {
    const literal = JSON.stringify(value);
    const oneLine = `${left}${separator} ${literal}${end}`;
    if (oneLine.length <= LINE_WIDTH) return oneLine;
    const indent = left.length - left.trimStart().length + 4;
    return `${left}${separator}\n${" ".repeat(indent)}${literal}${end}`;
}

function renderBody(): string {
    const gaps: number[] = [];
    const gapIndex = (gap: number): number => {
        const known = gaps.indexOf(gap);
        if (known !== -1) return known;
        if (gaps.length === MAX_GAPS) throw new Error(`More than ${MAX_GAPS} distinct gaps.`);
        return gaps.push(gap) - 1;
    };
    const zoneByTable = new Map<string, string>();
    const aliases: [string, string][] = [];
    for (const zone of ZONES) {
        const encoded = encodeZone(deriveTransitions(zone), gapIndex);
        const twin = zoneByTable.get(encoded);
        if (twin === undefined) zoneByTable.set(encoded, zone);
        else aliases.push([zone, twin]);
    }
    const shared = new Map(aliases);
    for (const [alias, zone] of Object.entries(EXTRA_ALIASES)) {
        aliases.push([alias, shared.get(zone) ?? zone]);
    }
    return `${[
        "",
        "/**",
        " * Distinct distances between consecutive transitions, in minutes, base 36,",
        " * space-separated. {@link TZ_TABLES} refers to them by position.",
        " *",
        " * @since 1.19",
        " * @stable",
        " * @example",
        ' *     const minutes = TZ_GAPS.split(" ").map((gap) => Number.parseInt(gap, 36));',
        " *     void minutes;",
        " */",
        assign(
            "export const TZ_GAPS: string",
            " =",
            gaps.map((gap) => gap.toString(36)).join(" "),
            ";",
        ),
        "",
        "/**",
        " * Offset transitions per upper-cased zone name, as `offsets|states|gaps`:",
        " *",
        " * - `offsets`: the zone's distinct UTC offsets in minutes, base 36.",
        " * - `states`: one base-36 digit per period, indexing `offsets`. Period 0 ends",
        " *   at the first transition. Periods beyond the string repeat the state two",
        " *   periods earlier.",
        " * - `gaps`: two base-36 digits per transition, indexing {@link TZ_GAPS}. The",
        " *   first distance counts from 1970-01-01T00:00Z.",
        " *",
        " * @since 1.19",
        " * @stable",
        " * @example",
        ' *     const [offsets] = TZ_TABLES["ASIA/TOKYO"].split("|");',
        " *     void offsets;",
        " */",
        "export const TZ_TABLES: Readonly<Record<string, string>> = {",
        ...[...zoneByTable].map(([encoded, zone]) =>
            assign(`    ${JSON.stringify(zone.toUpperCase())}`, ":", encoded, ","),
        ),
        "};",
        "",
        "/**",
        " * Upper-cased zone names that share another zone's entry in {@link TZ_TABLES}.",
        " *",
        " * @since 1.19",
        " * @stable",
        " * @example",
        ' *     const zone = TZ_ALIASES["US/EASTERN"]; // "AMERICA/NEW_YORK"',
        " *     void zone;",
        " */",
        "export const TZ_ALIASES: Readonly<Record<string, string>> = {",
        ...aliases.map(([alias, zone]) =>
            assign(`    ${JSON.stringify(alias.toUpperCase())}`, ":", zone.toUpperCase(), ","),
        ),
        "};",
    ].join("\n")}\n`;
}

function hashOf(body: string): string {
    return createHash("sha256").update(body).digest("hex");
}

function renderHeader(body: string): string {
    return `${[
        "// Copyright (c) 2026 Invinite. Licensed under the MIT License.",
        "// See the LICENSE file in the repo root for full license text.",
        "// GENERATED by pnpm tz:generate — DO NOT EDIT.",
        `// Source of truth: tzdata ${TZDATA_VERSION}, years ${FIRST_YEAR}-${LAST_YEAR}.`,
        `// Content hash: sha256 ${hashOf(body)}`,
    ].join("\n")}\n`;
}

/** Render the generated module from the local tzdata. */
export function renderTimezoneModule(): string {
    const body = renderBody();
    return renderHeader(body) + body;
}

/** Every problem `--check` can find without the pinned tzdata. */
export function findTableProblems(contents: string): readonly string[] {
    const problems: string[] = [];
    // The header is the leading run of `//` lines; the body starts at the blank line.
    const bodyStart = contents.indexOf("\n\n") + 1;
    const body = contents.slice(bodyStart);
    const header = contents.slice(0, bodyStart);
    const source = `tzdata ${TZDATA_VERSION}, years ${FIRST_YEAR}-${LAST_YEAR}.`;
    if (!header.includes(source)) problems.push(`header does not name "${source}"`);
    if (!header.includes(`sha256 ${hashOf(body)}\n`)) problems.push("content hash does not match");

    const present = new Set([...body.matchAll(/^ {4}"([^"]+)":/gm)].map((match) => match[1]));
    const expected = new Set(
        [...ZONES, ...Object.keys(EXTRA_ALIASES)].map((zone) => zone.toUpperCase()),
    );
    for (const zone of expected) if (!present.has(zone)) problems.push(`zone ${zone} is missing`);
    for (const zone of present) {
        if (!expected.has(zone)) problems.push(`zone ${zone} is not in the generator's list`);
    }
    return problems;
}

/**
 * Write the table, or verify it with `check: true`. `output` and
 * `localTzdata` exist for the tests.
 */
export async function generateTimezoneTable(
    opts: Readonly<{ check?: boolean; output?: string; localTzdata?: string | undefined }> = {},
): Promise<void> {
    const output = opts.output ?? OUTPUT;
    const localTzdata = opts.localTzdata ?? process.versions.tz;

    if (opts.check === true) {
        const committed = await readFile(output, "utf8");
        const problems = [...findTableProblems(committed)];
        if (localTzdata === TZDATA_VERSION && committed !== renderTimezoneModule()) {
            problems.push(`content differs from a fresh render with tzdata ${TZDATA_VERSION}`);
        }
        if (problems.length > 0) {
            throw new Error(
                `${relative(REPO_ROOT, output)} failed verification:\n${problems
                    .map((problem) => `  - ${problem}`)
                    .join("\n")}\nRun pnpm tz:generate and commit.`,
            );
        }
        return;
    }

    if (localTzdata !== TZDATA_VERSION) {
        throw new Error(
            `The timezone table is pinned to tzdata ${TZDATA_VERSION}, but Node ${process.version} ships ${localTzdata ?? "none"}. Run this with a Node that ships ${TZDATA_VERSION}.`,
        );
    }
    await writeFile(output, renderTimezoneModule(), "utf8");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const check = process.argv.includes("--check");
    generateTimezoneTable({ check }).catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        console.error(message);
        process.exitCode = 1;
    });
}

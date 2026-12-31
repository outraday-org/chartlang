# Rollout note: Data API on chartlang 1.20 (task 13)

Not deployed. Deployment needs the owner's go-ahead.

> **`main` of invinite-data-api contains this change (since `d89754d2`, 2026-12-31). Deploying `main`, API or
> `invinite-alerts`, brings chartlang 1.20 live.** Until the owner approves it, deploy only a build without it. The
> session that ships 21.4.0 (company history) plans such a build, based on `4a88f737`; commit and Fly versions follow
> after its deploy.

## What changes for existing alerts

| Change | Who is affected | Size (measured) |
|---|---|---|
| New York time and session 09:30-16:00, half days and holidays | US stock scripts that read `time.`, `session.` or `syminfo.` without a zone, stored versions included | Intended |
| Zones with daylight saving time work | Scripts on any instrument that name such a zone (was UTC) | Intended |
| `ta.sessionVolumeProfile` starts at 09:30 New York, not midnight UTC | Intraday US stock alerts | Table below |
| History sized from the script and its inputs | Only versions compiled after the upgrade | `ta.sma(close, 1500)` loads 1,500 bars |
| `ta.vwap`, `ta.anchoredVwap` | Nobody: stored `vwap` is not passed on | 0 differences on 23,136 bars |
| TSI, PMO and SMI conditions use the chosen smoothing lengths (the generated option names did not exist, the runtime used its defaults) | `indicator` alerts created or saved again after the deploy; a stored version keeps the defaults | Only alerts with lengths other than the runtime's defaults |

| Zone conditions with a long filter load more history (TRIX 30 with a zone lookback of 64: 97 bars, was 71) | Zone alerts created or saved again after the deploy; the zones can differ, and an instrument with fewer bars reports `insufficient-history` | One example measured. Confirmed by the owner on 2026-12-31 |

## Measurements

Bars: 28 days of recorded BTC minutes (2025-10-20 to 2025-11-16) with real turnover, so each bar has a true VWAP. No
recorded US stock minutes with VWAP are available locally. For the volume profile the same minutes were put on a US
stock's clock (weekdays 04:00-20:00 New York). Old = alert-runner 1.2.4, new = 1.3.0. 1 bp = 0.01 %.

**VWAP if stored `vwap` were passed on** (not done). "Crossings" are bars where the close crosses the line.

| Interval | Warm vs. all history: median / p95 / max | Crossings lost + new | Warm vs. restarted at 12:00 UTC, bars after it: median / max | Crossings lost + new |
|---|---|---|---|---|
| 1m (10 days) | 0.2 / 0.7 / 5.2 bp | 54 + 50 of 443 | 0.06 / 0.6 bp | 13 + 5 of 187 |
| 5m | 0.5 / 1.8 / 8.8 bp | 50 + 40 of 558 | 0.19 / 1.2 bp | 6 + 8 of 186 |
| 1h | 1.9 / 7.4 / 25.7 bp | 10 + 10 of 139 | 1.1 / 5.6 bp | 0 + 0 of 50 |

**Session volume profile, point of control, old vs. new**

| Interval | Built-in indicator alert: bars that differ | p95 / max | Crossings lost + new | Script with 500 bars of buffer: bars that differ | Median / max |
|---|---|---|---|---|---|
| 5m | 1.9 % | 0 / 151 bp | 30 + 15 of 1,477 | 85.8 % | 41 / 465 bp |
| 30m | 11.1 % | 32 / 269 bp | 33 + 18 of 228 | 85.5 % | 54 / 442 bp |
| 1h | 21.6 % | 64 / 302 bp | 17 + 27 of 116 | 85.0 % | 40 / 409 bp |
| 1d | 0 % | 0 | 0 | 0 % | 0 |

The built-in alert differs little because it hardly works: chartlang keeps `maxLookback + 1` bars, the generated script
declares 2, so its "session" profile covers the last 3 bars. That is an older defect in chartlang, not part of this
change. A bar that starts exactly at 09:30 has no value (`NaN`), once per session.

**Longest warm-up** (one thread, load average 31-41): 1,500 bars 0.5-0.9 s; 5,000 bars 0.9-1.9 s; chain at the 4,995-bar
cap 0.7-7.8 s. Limits: 5 s late mark for `1m`, 15 s for `5m`, 120 s from `1h`, 120 s job timeout. Four slow windows of 2,500
bars in one script failed the 250 ms budget in two of three runs under that load. Three such failures in a row
disable an alert.

## Load at deploy

The number of reads and the deployed reader mode are **not measured**: both need production access. Run the query and the two
`fly` commands below before the go-ahead. For scale, `docs/alerts-capacity.md`: 300 instruments × 2 intervals take about 2
minutes from the provider.

- Every deploy restarts the runners, and a cold start reads its history even when a snapshot exists. This release adds
  no read; discarded state only costs a replay on the CPU.
- Reads = distinct (instrument, interval) pairs, plus one per `request.security` interval. In shadow mode with sample 1 each
  is read once from the provider and once from the database. Count them (read only):

```sql
select count(*) as series, sum(alerts) as alerts from (
  select condition ->> 'asset_class', condition ->> 'symbol', condition ->> 'interval', count(*) as alerts
  from alerts.alerts
  where type in ('script', 'indicator') and status = 'active' and deleted_at is null
  group by 1, 2, 3) s;
```

- Check the deployed reader mode, not only the file: `fly config show -a invinite-alerts` and
  `fly secrets list -a invinite-alerts`; look for `ALERTS_CANDLE_READER` and `ALERTS_CANDLE_SHADOW_SAMPLE`.
- New: one `market_holidays` read per script machine every 6 h, about 10 rows.

## Snapshots

`script_state` rows written from now on carry `exchangeTime: true`. A row without it is ignored once for versions whose
source reads `time`, `session` or `syminfo` (also through the whole context, `ctx.session`); that computation warms up from history. All others restore as before
(checked with a snapshot written by 1.2.4). **No SQL is needed for the rollout.**

## Watch

- `alerts_script_late_jobs_total`, `alerts_script_strikes_total{error_class="time"}`,
  `alerts_script_disabled_total`, `alerts_script_cold_starts_total{snapshot}`.
- `alerts_script_session_calendar_ok`: now 1 on every machine with a US stock script. 0 there means pre-close alerts do not
  fire and newly built stock runners know no holidays until their next rebuild.
- The backend rule `AlertsPreCloseCalendarDown` needs a review: it still looks only at machines with pre-close
  computations. Suggested second rule: `increase(alerts_script_failures_total{step="calendar"}[1h]) > 3` (one failed
  read per 5 minutes).

## Roll back

Deploying the previous image restores UTC sessions. State built under New York time would then continue under UTC. To
avoid that: stop the `script` machines, run the statement, deploy the previous image, start them.

```sql
delete from alerts.script_state s using alerts.script_versions v
where s.snapshot -> 'key' ->> 'scriptHash' = encode(sha256(convert_to(v.compiled, 'UTF8')), 'hex')
  and v.source ~ '\m(session|syminfo)\M|(?<!\mbar\s*\??\.\s*)\mtime\M';
```

The statement was run on a throwaway Postgres 18 only. Versions compiled by 1.20 stay in the database, and the old runner
does not read their `warmup`: a `ta.sma(close, 1500)` gets 1,000 bars again and stays silent for the next 500. List them after
a rollback (not run yet):

```sql
select id, compiler_version from alerts.script_versions where manifest ? 'warmup';
```

## Before the commit

`reference/*` was exported from HEAD `38af569d` plus this change alone. If other uncommitted work goes in first, run
`pnpm reference:export`, `pnpm exec tsx scripts/export-mcp-consumer-fixtures.ts` and `pnpm sdk:contract` again. The
public contract gained one optional response field (`unsupported_reason`) and one description; an SDK release follows the
repo's own rules.

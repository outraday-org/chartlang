# Time and sessions

Scripts read the bar timestamp from `bar.time` and break it into calendar
fields — year, month, day, weekday, hour, minute, second — through the
[`time.*`](../primitives/time.md) accessor namespace, and test session-window
membership through [`session.*`](../primitives/session.md). This page documents
the **determinism contract** these accessors hold and the Pine conventions
they follow.

## `bar.time` is a UTC ms epoch

`bar.time` is the bar's open timestamp as **milliseconds since the Unix epoch,
in UTC** — a plain `number`. It is a scalar (unlike `bar.close`, which is a
series), so you pass it straight to the accessors:

```ts
compute({ bar, time, session }) {
    const t = bar.time;

    const y   = time.year(t);        // 2024
    const mo  = time.month(t);       // 1..12
    const d   = time.dayofmonth(t);  // 1..31
    const dow = time.dayofweek(t);   // 1=Sun .. 7=Sat (Pine convention)
    const hh  = time.hour(t);        // 0..23
    const mm  = time.minute(t);      // 0..59
    const ss  = time.second(t);      // 0..59

    const inRTH = session.isOpen(t, "0930-1600");
    void [y, mo, d, dow, hh, mm, ss, inRTH];
}
```

`time.timestamp(year, month, day, hour?, minute?, second?, tz?)` builds an
epoch from calendar fields, and `time.timeClose(t)` returns the **close**
timestamp of the bar that opens at `t` (Pine's no-arg `time_close()`). When `t`
is the **current** bar and the host stated that bar's real close instant on
`Bar.closeTime`, that instant is returned — so a `1D` NASDAQ bar reports its
16:00 America/New_York close and a half day reports 13:00, with no timezone or
DST maths inside the runtime. Otherwise, and for any historical `t`, it falls
back to `t + the current bar's interval`. `time.now()` returns the host-injected
wall-clock epoch at call time; tests and deterministic replays should inject a
fixed clock when they depend on it.

## Do not use `Date` or `Intl`

`Date` and `Intl` are **forbidden hostile globals** on the script path — they
read the host clock / host ICU tables and break replay determinism. Use
`time.now()` for the explicit host-provided wall clock instead of `Date.now`.
The compiler rejects `Date` (and pins `lib: ["lib.es2022.d.ts"]` so `Intl` is not
even in scope). The host owns the epoch math; the script only ever names
`bar.time` and the `time.*` / `session.*` accessors. See
[Forbidden constructs](./forbidden-constructs.md).

## Timezones

Every accessor takes an optional trailing `tz` argument. The default is
`syminfo.timezone` (falling back to `"UTC"` when that is empty). Three kinds of
name resolve:

- **UTC**: `"UTC"`, `"Etc/UTC"`, `"GMT"`.
- **Fixed offsets**: `"+05:30"`, `"UTC-3"`, `"Etc/GMT-5"` (the `Etc/GMT` sign is
  inverted, so this is UTC+5).
- **Exchange zones**: the IANA zones of the major exchanges, listed below, for
  example `"America/New_York"`. Their daylight-saving changes apply at the exact
  minute.

```ts
// 14:30 to 21:00 UTC in January, 13:30 to 20:00 UTC in July.
session.isOpen(bar.time, "0930-1600", "America/New_York");
```

The runtime reads exchange zones from a table bundled with it, never from
`Intl`, whose answer depends on the host's timezone data. The output is therefore
**byte-reproducible across hosts**.

The bundled zones, by the part before the slash:

| Area | Zones |
| --- | --- |
| `America/` | `New_York`, `Chicago`, `Denver`, `Los_Angeles`, `Toronto`, `Vancouver`, `Halifax`, `Mexico_City`, `Sao_Paulo`, `Argentina/Buenos_Aires`, `Santiago`, `Bogota`, `Lima` |
| `Europe/` | `London`, `Dublin`, `Lisbon`, `Paris`, `Brussels`, `Amsterdam`, `Berlin`, `Zurich`, `Vienna`, `Madrid`, `Rome`, `Stockholm`, `Oslo`, `Copenhagen`, `Helsinki`, `Warsaw`, `Prague`, `Budapest`, `Athens`, `Istanbul`, `Moscow` |
| `Asia/` | `Tokyo`, `Hong_Kong`, `Shanghai`, `Singapore`, `Seoul`, `Taipei`, `Kolkata`, `Karachi`, `Bangkok`, `Jakarta`, `Kuala_Lumpur`, `Manila`, `Ho_Chi_Minh`, `Dubai`, `Riyadh`, `Qatar`, `Jerusalem` |
| `Australia/` | `Sydney` |
| `Pacific/` | `Auckland` |
| `Africa/` | `Johannesburg`, `Cairo` |

`US/Eastern`, `US/Central`, `US/Mountain`, `US/Pacific` and `Asia/Calcutta` are
accepted as other names for the matching zone.

**Dates outside 1970-2050.** The table covers these years. Earlier dates use the
zone's first offset and later dates its last, without clock changes.

**Clock changes in `time.timestamp`.** A local time that is skipped moves forward
by the skipped amount: 02:30 on 2026-03-08 in New York becomes 03:30. A local
time that occurs twice resolves to its first occurrence.

**Any other name**, such as `"Antarctica/Troll"`, counts as UTC and raises a
`tz-dst-unsupported` diagnostic once per name.

`ta.sessionVolumeProfile` uses the same rules: it resets at the start of
`syminfo.session` in `syminfo.timezone`. If the host supplies no usable session,
it resets each UTC day, even when a timezone is set.

## `dayofweek` follows Pine's `1=Sun .. 7=Sat`

`time.dayofweek(t)` returns Pine's convention — **`1` is Sunday and `7` is
Saturday** — NOT the ISO `1=Monday` convention. A Monday-through-Friday filter
is `dow >= 2 && dow <= 6`.

## Sessions

`session.isOpen(t, spec, tz?)` is `true` when `t` falls inside the daily
session window `spec`, an `"HH:MM-HH:MM"` (or `"HHMM-HHMM"`) intraday window
such as `"0930-1600"`. The window is interpreted in `tz` under the
rules above, so it follows daylight saving, and an exchange calendar supplied by
the host applies holidays and half days by the local date. The spec can be a script setting via
[`input.session`](../primitives/input/session.md):

```ts
inputs: {
    sess: input.session("0930-1600", { title: "Session" }),
},
compute({ bar, session, inputs, plot }) {
    plot(session.isOpen(bar.time, inputs.sess as string) ? bar.close : Number.NaN);
}
```

See the [Versioning spec](../spec/versioning.md) for the reproducibility
guarantees.

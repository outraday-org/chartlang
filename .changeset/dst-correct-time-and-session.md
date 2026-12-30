---
"@invinite-org/chartlang-runtime": minor
"@invinite-org/chartlang-conformance": minor
"@invinite-org/chartlang-core": patch
"@invinite-org/chartlang-adapter-kit": patch
"@invinite-org/chartlang-host-quickjs": patch
"@invinite-org/chartlang-host-worker": patch
"@invinite-org/chartlang-language-service": patch
---

`time.*` and `session.isOpen` follow daylight saving in 55 bundled exchange timezones (plus 5 aliases). **Scripts that name one of them, or run with it as `syminfo.timezone`, now return different, correct results**: `session.isOpen(bar.time, "0930-1600", "America/New_York")` used to test 09:30-16:00 UTC and now tests New York time, including holidays and half days from the session calendar. `time.timestamp` moves a skipped local time forward and takes the first of a repeated one. UTC and fixed offsets are unchanged. `tz-dst-unsupported` now fires only for names outside the table, with a new message. The conformance suite gains `CALENDAR_SESSION_DST_SCENARIO`.

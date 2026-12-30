---
"@invinite-org/chartlang-runtime": minor
"@invinite-org/chartlang-core": patch
"@invinite-org/chartlang-adapter-kit": patch
"@invinite-org/chartlang-host-quickjs": patch
"@invinite-org/chartlang-host-worker": patch
"@invinite-org/chartlang-language-service": patch
---

`ta.sessionVolumeProfile` resets at the start of `syminfo.session` in `syminfo.timezone`, daylight saving included. **Hosts that supply a parseable `session` together with a timezone get different session boundaries**, whether the timezone is a bundled exchange zone or a fixed offset such as `"+05:30"`: `"0930-1600"` in `America/New_York` used to reset at 09:30 UTC and now resets at 09:30 New York time. A timezone outside the table counts as UTC and raises `tz-dst-unsupported` once. Hosts that supply no timezone, or no usable session, get the same output as before.

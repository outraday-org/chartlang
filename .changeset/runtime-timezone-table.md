---
"@invinite-org/chartlang-runtime": minor
---

The runtime bundles the UTC-offset transitions of 55 exchange timezones (plus 5 aliases) for 1970-2050, pinned to tzdata 2026e, and never asks `Intl`, so every host computes the same local time. `time.*`, `session.isOpen` and `ta.sessionVolumeProfile` use the table in this release. Dates after 2050 have no clock changes.

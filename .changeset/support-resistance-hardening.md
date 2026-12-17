---
"@invinite-org/chartlang-core": minor
"@invinite-org/chartlang-adapter-kit": minor
"@invinite-org/chartlang-runtime": patch
"@invinite-org/chartlang-compiler": patch
"@invinite-org/chartlang-host-worker": patch
"@invinite-org/chartlang-host-quickjs": patch
"@invinite-org/chartlang-language-service": patch
---

Harden Support & Resistance Zones.

- core: export `SUPPORT_RESISTANCE_DEFAULT_TOLERANCE_PERCENT` (0.5 percent), the
  shared percent-mode default the engine now reads instead of a literal.
- adapter-kit: two new diagnostic codes, `support-resistance-bar-skipped` and
  `support-resistance-reset`.
- runtime: `ta.supportResistanceZones` no longer throws on a close the engine
  refuses. Invalid, forming, out-of-order or history-limit closes are skipped
  (previous outputs kept) with a `support-resistance-bar-skipped` warning; a
  changed close at an already committed time resets the slot with a
  `support-resistance-reset` warning. Option comparison is field by field, and
  engine/snapshot/slot restore boundaries relabel only engine refusals, so
  foreign failures are no longer reported as malformed input or snapshots. The
  candidate expiry decision text now says "at or older than lookback", matching
  the transition. Internal refactors keep output byte-identical.
- compiler: the ambient core shim declares the new constant.
- host-worker, host-quickjs: rebuild the bundled runtime to pick these changes up.

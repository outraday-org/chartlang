---
"@invinite-org/chartlang-runtime": patch
"@invinite-org/chartlang-alert-runner": patch
"@invinite-org/chartlang-host-worker": patch
"@invinite-org/chartlang-host-quickjs": patch
---

`ta.fixedRangeVolumeProfile` keeps its finished profile across a state snapshot. Until now a restored runner built it again from the bars it still held, and showed an empty or partial profile once the range was older than those. Snapshots written before still restore, and older runtimes accept the new ones; in both cases the profile is rebuilt as before.

The alert runner now stores and restores scripts that use it, instead of warming them up at every start.

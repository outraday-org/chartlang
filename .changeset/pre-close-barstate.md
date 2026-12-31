---
"@invinite-org/chartlang-adapter-kit": minor
"@invinite-org/chartlang-runtime": minor
"@invinite-org/chartlang-alert-runner": minor
"@invinite-org/chartlang-core": patch
"@invinite-org/chartlang-host-quickjs": patch
"@invinite-org/chartlang-host-worker": patch
---

A script now sees `barstate.isrealtime` as `true` in the alert runner's `onPreClose`. **Scripts that check `isrealtime` can now fire before the close, where they were silent until now.** `barstate.isconfirmed` stays `true` there, so scripts guarded by it fire as before. Bar closes, history and ticks are unchanged.

A `close` candle event takes the new optional `forming: true` for this: the bar is evaluated and committed like a close, but reported as still forming, and no automatic state snapshot is saved for it. Use it only on a throwaway copy of a runner, before the bar's real close.

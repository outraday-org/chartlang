---
"@invinite-org/chartlang-compiler": minor
"@invinite-org/chartlang-runtime": minor
"@invinite-org/chartlang-conformance": patch
"@invinite-org/chartlang-host-quickjs": patch
"@invinite-org/chartlang-host-worker": patch
"@invinite-org/chartlang-language-service": patch
---

**`ta.sessionVolumeProfile`, `ta.anchoredVolumeProfile`, `ta.fixedRangeVolumeProfile` and `ta.visibleRangeVolumeProfile` return different, correct results once a script is recompiled.** They read their window from the bar buffer, which was sized for the script's own lookback, so a script that never looks back profiled a single bar. The compiler now adds the window to `maxLookback`: 100 bars for the visible range, 1,500 for the others (a full day of 1-minute bars). Longer windows cover the latest 1,500 bars.

What this costs: the bar buffers and series of such a script hold up to 1,500 values (12 KB each), and the alert runner asks for 1,500 bars of warm-up. The runtime adds a new bar to the existing profile instead of recomputing the window, unless the price range changes or the window is longer than the buffer. In QuickJS, a bar that recomputes 1,500 bars takes a few milliseconds and exceeds the host's default `maxStepMs` of 1 ms; set a larger one, as the alert runner does (250 ms).

`Float64RingBuffer.latest(count)` is new: the newest values as an array, oldest first.

The compiler also knows `buckets` on the result of `ta.visibleRangeVolumeProfile`; it was documented but rejected.

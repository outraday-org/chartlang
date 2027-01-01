---
"@invinite-org/chartlang-pine-converter": minor
"@invinite-org/chartlang-cli": patch
---

`bar_index` in a converted Pine script now counts the bars: 0 on the first loaded bar, then 1, 2 and so on. Until now it was 1 on every bar, so `plot(bar_index)`, `bar_index % 10 == 0` or `bar_index > 50` were wrong.

`chart.point.from_index(i, price)` in a `polyline.new` now lands on bar number `i`. Until now it was placed `i` bars before the current one.

**Scripts you converted earlier keep the fault in their text.** Convert the Pine source again if it uses `bar_index` as a number or `chart.point.from_index`. In a converted script `let barCount = 0;` (or `barCount2` and so on) marks the first; the second has no mark. Drawings placed at `bar_index`, `bar_index - 5` or `bar_index + 5` with `line.new`, `label.new` and `box.new` were right and have not changed.

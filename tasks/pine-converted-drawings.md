# Converted Pine drawings follow their conditions

> **Status: OPEN.** Written 01.01.2027, during the review of the live-bar release. Nothing here is part of that release.

Package: `packages/pine-converter`.

## Goal

A converted Pine script draws, moves and deletes what the Pine script does, or the converter says that it cannot.

## Current behaviour (converted and run)

Both scripts convert without a warning; `drawing-only-script` (info) is the only diagnostic.

### 1. A drawing under a condition loses the condition

```pine
//@version=6
indicator("cond", overlay=true)
var line l = na
if close == 12
    l := line.new(bar_index, low, bar_index + 1, high)
if close == 14
    line.delete(l)
```

becomes

```ts
const l = useDrawingHandleSlot<"line">();
if (l.current() === null) { l.set(draw.line(bar.point(0, bar.low), bar.point((1), bar.high))); }
l.current()?.remove();
l.set(null);
```

The line is made and removed on every bar, so nobody ever sees it. Without the `line.delete` it is drawn on every bar. An
`if` with an unbound `line.new(…)` in it keeps its condition.

Decided in `src/transform/`: `campA.ts` writes the create and the delete without their condition (`collectBranches` keeps
the statements of a branch and drops what it tests); `other.ts` drops the assignment, and `controlFlow.ts` then drops the
empty `if`.

### 2. `line.new` on every bar gives one line that moves

```pine
//@version=6
indicator("every", overlay=true)
line.new(bar_index - 1, close[1], bar_index, close)
```

becomes `draw.line(bar.point(-(1), bar.close[1]), bar.point(0, bar.close));`. In chartlang a call site owns one drawing and
updates it on the next bar. Pine makes a new line per bar and keeps the newest (50 without `max_lines_count`).

Decided in `semantic/drawingCamp.ts` (`camp-a-standalone`) and `transform/other.ts::emitStandaloneDrawing`. The runtime is
right: one call, one drawing.

## Requirements

1. A create, a setter and a delete keep the condition they stand under: `if`, `else`, nested, and a ternary.
2. Decide for case 2: a bounded ring of handles (the converter has one for arrays of drawings, `campB.ts`), sized by
   `max_lines_count`, `max_labels_count` and `max_boxes_count`; or a warning that only the newest is kept. Never silence.
3. What cannot be converted gets a diagnostic that names the line in the Pine source.
4. Run the tests as `packages/conformance/src/convertedBarIndex.test.ts` does: convert, compile, run bars, compare the
   drawings left on the chart. Comparing the converted text alone let both faults through.
5. Changeset for pine-converter and cli. Say how to recognise an already converted script, because a release does not
   repair it.

## Found in the same review, each older than the release

Do them here or in a task of their own. All were run.

| Pine | Result today |
| --- | --- |
| `var int first = na`, set once under a condition | a plain `let` in `compute`: the value is lost on the next bar, without a diagnostic (`transform/other.ts`, `emitDeclaration`). The same for `var` inside a function |
| `line.new(chart.point.from_index(1, 5), …)`, `label.new(chart.point…)`, `line.set_first_point` | the point is taken for the x and the y argument; the drawing is rejected at run time, or the script does not compile (`coordinates.ts::resolvePair`) |
| `chart.point.from_index(a, close)` with `var int a` | `a` instead of `a.value`; does not compile |
| `line.new(1, low, 3, high)`, or `x1 = bar_index - 2` as the x | both ends land on the current bar. The warnings `unresolved-bar-index` and `dynamic-bar-index` are made and thrown away: every caller takes only `.anchors` |
| `plot(bar_index[1])` | does not compile; `b = bar_index` and `b[1]` works |
| `bar_index` inside `request.security` | does not compile; the converter says nothing |
| one `na` point in a polyline, or one more than about 5,000 bars back | the whole polyline is rejected |
| `last_bar_index` | reported as unknown, which is right, but it could be supported |

## Acceptance criteria

- [ ] Case 1 leaves one line from the bar where `close == 12` until the bar where `close == 14`.
- [ ] Case 2 leaves the lines Pine leaves, or warns.
- [ ] Each row of the table is fixed, reported by the converter, or listed in `docs/converter/supported.md`.

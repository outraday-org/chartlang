// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.

import { expect, test } from "@playwright/test"

// Smoke test for the Pine → chartlang converter playground. Conversion
// runs entirely client-side (no /api/compile), so the output appearing is
// proof the browser-safe `convert()` ran. The "Compile & preview" step then
// posts the converted output to the real `/api/compile` route and renders
// the chart, exercising the full Pine → chartlang → compile → render path.
test("converter converts live, compiles the output, and flags rejects", async ({ page }) => {
  // A live convert, a server compile, then a chart render exceed the 30s
  // default test timeout.
  test.setTimeout(120_000)
  await page.goto("/converter")

  await expect(page.getByRole("heading", { name: /Pine Script/ })).toBeVisible({
    timeout: 30_000,
  })

  const converter = page.locator(".cl-converter")

  // The Pine input editor mounts (left pane) and the default EMA-cross sample
  // converts to an indicator — the read-only output pane shows the generated
  // chartlang `defineIndicator(...)`. That text appearing is end-user proof
  // the in-browser `convert()` ran with no server round-trip.
  await expect(converter.locator(".pane-editor .cm-content")).toBeVisible({ timeout: 30_000 })
  const output = converter.locator(".output-editor .cm-content")
  await expect(output).toContainText("defineIndicator", { timeout: 30_000 })

  // Full pipeline on the clean default sample: compile the converted output
  // through the real /api/compile route and render it. The canvas mounting
  // and painting a non-empty bitmap proves the converted chartlang compiled
  // and reached a renderable chart.
  await converter.locator("button.compile-button").click()
  const canvas = converter.locator("canvas.chart-canvas")
  await expect(canvas).toBeVisible({ timeout: 60_000 })
  await expect
    .poll(() => canvas.evaluate((node) => (node as HTMLCanvasElement).toDataURL().length), {
      timeout: 30_000,
    })
    .toBeGreaterThan(1000)

  // Switch to a hard-reject sample. The Sample switcher is now a "Browse
  // examples" dialog with a category sidebar: open it, pick the Rejections
  // category, then the for…in reject. That re-converts and lands the
  // playground on that sample — its trigger reflects the new selection and
  // the reject-specific description renders. The dialog portals to <body>,
  // so its category / item buttons are queried via `page`, not `converter`.
  await converter.locator("button.example-browser-trigger").click()
  await page.locator(".example-browser-category", { hasText: "Rejections" }).click()
  await page.locator(".example-browser-item", { hasText: "for…in over handles" }).click()
  await expect(converter.locator("button.example-browser-trigger")).toContainText(
    "for…in over handles",
    { timeout: 30_000 },
  )
  await expect(
    converter.getByText("refused with a structured diagnostic", { exact: false }),
  ).toBeVisible({ timeout: 30_000 })

  // The diagnostics pane surfaces the structured reject: the error-severity
  // `unsupported-for-in` diagnostic and the partial-output banner render, so
  // the rejection is visible on-screen rather than only in the sample blurb.
  const diagnostics = converter.locator(".converter-diagnostics")
  await expect(diagnostics).toBeVisible({ timeout: 30_000 })
  await expect(diagnostics.locator(".diagnostic.is-error")).toBeVisible()
  await expect(diagnostics.getByText("unsupported-for-in")).toBeVisible()
  await expect(diagnostics.getByText("This Pine construct is rejected", { exact: false })).toBeVisible()

  // The error-severity diagnostic disables "Compile & preview": the output is
  // a partial best-effort lowering, so compiling it would render a misleading
  // chart. The button is disabled and the reason is shown in its place.
  await expect(converter.locator("button.compile-button")).toBeDisabled()
  await expect(
    converter.getByText("Fix the rejected construct reported below before compiling", {
      exact: false,
    }),
  ).toBeVisible()
})

// The `?script=<id>` deep-link now round-trips: the read path still resolves
// the param on load, and `syncConverterParam` (mirroring the demo's
// `syncDemoParam`) writes the resolved selection back via
// `history.replaceState` — on select and once on mount, so a bare/unknown
// load self-heals. These three tests prove read, write-back, and the seed.

test("?script= deep-links straight to the requested converter sample", async ({ page }) => {
  await page.goto("/converter?script=macd")

  const converter = page.locator(".cl-converter")
  // The Pine input mounts and the deep-linked MACD sample converts: the
  // read-only output pane shows its generated `defineIndicator("MACD", …)`,
  // proving `?script=macd` resolved the right sample on load.
  await expect(converter.locator(".pane-editor .cm-content")).toBeVisible({ timeout: 30_000 })
  await expect(converter.locator(".output-editor .cm-content")).toContainText("MACD", {
    timeout: 30_000,
  })
})

test("selecting a converter sample writes ?script= back to the URL", async ({ page }) => {
  await page.goto("/converter")

  const converter = page.locator(".cl-converter")
  await expect(converter.locator(".pane-editor .cm-content")).toBeVisible({ timeout: 30_000 })

  // Open the Browse examples dialog and pick a non-default TA sample. The
  // dialog portals to <body>, so its category / item buttons are queried via
  // `page`, not `converter`.
  await converter.locator("button.example-browser-trigger").click()
  await page.locator(".example-browser-category", { hasText: "TA indicators" }).click()
  await page.locator(".example-browser-item", { hasText: "Bollinger Bands" }).click()

  // Selecting it writes the id back to the URL via `history.replaceState`
  // (no router nav), so the deep-link is now shareable.
  await expect
    .poll(() => new URL(page.url()).searchParams.get("script"), { timeout: 30_000 })
    .toBe("bollinger-bands")
})

test("a bare /converter self-heals ?script= to the first sample", async ({ page }) => {
  await page.goto("/converter")

  const converter = page.locator(".cl-converter")
  await expect(converter.locator(".pane-editor .cm-content")).toBeVisible({ timeout: 30_000 })

  // With no `?script=`, the resolved selection falls back to the first
  // PINE_SCRIPTS entry ("ema-cross", see pineScripts.ts); the mount seed
  // writes that fallback id back so the URL always reflects what is shown.
  await expect
    .poll(() => new URL(page.url()).searchParams.get("script"), { timeout: 30_000 })
    .toBe("ema-cross")
})

test("converter Browse examples dialog is centered and supports search", async ({ page }) => {
  await page.goto("/converter")

  const converter = page.locator(".cl-converter")
  await expect(converter.locator(".pane-editor .cm-content")).toBeVisible({ timeout: 30_000 })

  await converter.locator("button.example-browser-trigger").click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toBeVisible()

  // Verify the dialog is centered in the viewport (both X and Y).
  const box = await dialog.boundingBox()
  const viewport = page.viewportSize()
  expect(box).not.toBeNull()
  expect(viewport).not.toBeNull()
  if (box && viewport) {
    const centerX = box.x + box.width / 2
    const centerY = box.y + box.height / 2
    expect(Math.abs(centerX - viewport.width / 2)).toBeLessThan(8)
    expect(Math.abs(centerY - viewport.height / 2)).toBeLessThan(8)
  }

  // Search across categories for a rejection sample and pick it.
  const search = dialog.getByRole("searchbox", { name: "Search examples" })
  await expect(search).toBeVisible()
  await search.fill("for…in")

  const result = dialog.locator(".example-browser-item", { hasText: "for…in over handles" })
  await expect(result).toBeVisible()
  await result.click()

  await expect(dialog).toBeHidden()
  await expect(converter.locator("button.example-browser-trigger")).toContainText(
    "for…in over handles",
    { timeout: 30_000 },
  )
})

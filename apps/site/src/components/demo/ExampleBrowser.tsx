// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
//
// "Browse examples" dialog for the live demo. Delegates to the shared
// centered `ExampleBrowserDialog` (shadcn/Base UI) with a top search bar,
// category sidebar, and example list.

import type { ReactElement } from "react"

import { ExampleBrowserDialog } from "@/components/ui/example-browser-dialog"

import { CATEGORY_LABELS, CATEGORY_ORDER, type DemoScript } from "./scripts"

type ExampleBrowserProps = Readonly<{
  scripts: ReadonlyArray<DemoScript>
  activeId: string
  onSelect: (id: string) => void
}>

/**
 * The categorized example picker for the live demo.
 */
export function ExampleBrowser(props: ExampleBrowserProps): ReactElement {
  return (
    <ExampleBrowserDialog
      activeId={props.activeId}
      categoryLabels={CATEGORY_LABELS}
      categoryOrder={CATEGORY_ORDER}
      onSelect={props.onSelect}
      scripts={props.scripts}
    />
  )
}

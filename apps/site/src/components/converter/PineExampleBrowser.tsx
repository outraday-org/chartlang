// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
//
// "Browse examples" dialog for the Pine converter playground. Delegates to
// the shared centered `ExampleBrowserDialog` (shadcn/Base UI) with a top
// search bar, category sidebar, and sample list.

import type { ReactElement } from "react"

import { ExampleBrowserDialog } from "@/components/ui/example-browser-dialog"

import { CATEGORY_LABELS, CATEGORY_ORDER, type PineScript } from "./pineScripts"

type PineExampleBrowserProps = Readonly<{
  scripts: ReadonlyArray<PineScript>
  activeId: string
  onSelect: (id: string) => void
}>

/**
 * The categorized Pine-sample picker for the converter playground.
 */
export function PineExampleBrowser(props: PineExampleBrowserProps): ReactElement {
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

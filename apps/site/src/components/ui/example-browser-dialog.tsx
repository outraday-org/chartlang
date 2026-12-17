// Copyright (c) 2026 Invinite. Licensed under the MIT License.
// See the LICENSE file in the repo root for full license text.
//
// Shared centered "Browse examples" dialog used by both the live demo
// (`ExampleBrowser`) and the Pine converter playground (`PineExampleBrowser`).
// Built on `@/components/ui/dialog` (Base UI) so every example dialog is
// centered in the viewport, traps focus, closes on Esc / backdrop click,
// and exposes a top search bar that filters across all categories.

import { Search, X } from "lucide-react"
import { type ReactElement, useMemo, useRef, useState } from "react"

import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"

export type ExampleBrowserItem<TCategory extends string> = Readonly<{
  id: string
  label: string
  description: string
  category: TCategory
}>

type ExampleBrowserDialogProps<TCategory extends string> = Readonly<{
  scripts: ReadonlyArray<ExampleBrowserItem<TCategory>>
  categoryOrder: ReadonlyArray<TCategory>
  categoryLabels: Readonly<Record<TCategory, string>>
  activeId: string
  onSelect: (id: string) => void
}>

export function ExampleBrowserDialog<TCategory extends string>(
  props: ExampleBrowserDialogProps<TCategory>,
): ReactElement {
  const { scripts, categoryOrder, categoryLabels, activeId, onSelect } = props
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [searchCategory, setSearchCategory] = useState<TCategory | null>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  const activeScript = scripts.find((s) => s.id === activeId) ?? scripts[0]
  const fallbackCategory: TCategory = activeScript?.category ?? categoryOrder[0]
  const [activeCategory, setActiveCategory] = useState<TCategory>(fallbackCategory)

  // Non-empty categories in categoryOrder with the count the sidebar shows.
  const categories = useMemo(
    () =>
      categoryOrder
        .map((category) => ({
          category,
          count: scripts.filter((s) => s.category === category).length,
        }))
        .filter((entry) => entry.count > 0),
    [categoryOrder, scripts],
  )

  const trimmedQuery = query.trim()
  const isSearching = trimmedQuery.length > 0

  const matchingScripts = useMemo(() => {
    if (!isSearching) return scripts
    const tokens = trimmedQuery.toLowerCase().split(/\s+/)
    return scripts.filter((script) => {
      const haystack =
        `${script.label} ${script.description} ${script.id} ${categoryLabels[script.category]}`.toLowerCase()
      return tokens.every((token) => haystack.includes(token))
    })
  }, [categoryLabels, isSearching, scripts, trimmedQuery])

  const searchCategories = useMemo(() => {
    if (!isSearching) return categories
    return categoryOrder
      .map((category) => ({
        category,
        count: matchingScripts.filter((s) => s.category === category).length,
      }))
      .filter((entry) => entry.count > 0)
  }, [categories, categoryOrder, isSearching, matchingScripts])

  // If the user narrowed to a category while searching and then edited the
  // query so that category has 0 hits, fall back to "All results".
  const effectiveSearchCategory =
    searchCategory !== null && searchCategories.some((c) => c.category === searchCategory)
      ? searchCategory
      : null

  const visibleExamples = isSearching
    ? effectiveSearchCategory === null
      ? matchingScripts
      : matchingScripts.filter((s) => s.category === effectiveSearchCategory)
    : scripts.filter((s) => s.category === activeCategory)

  const handleOpenChange = (next: boolean): void => {
    // Re-derive from the live active script (covers deep-links + prior
    // selections) so the dialog always opens on the active category with a
    // clean search input.
    if (next) setActiveCategory(fallbackCategory)
    setQuery("")
    setSearchCategory(null)
    setOpen(next)
  }

  const pick = (id: string): void => {
    onSelect(id)
    setQuery("")
    setSearchCategory(null)
    setOpen(false)
  }

  const clearSearch = (): void => {
    setQuery("")
    setSearchCategory(null)
    searchInputRef.current?.focus()
  }

  return (
    <Dialog onOpenChange={handleOpenChange} open={open}>
      <DialogTrigger aria-label="Browse examples" className="example-browser-trigger">
        <span className="example-browser-trigger-label">{activeScript?.label ?? "Examples"}</span>
        <span className="example-browser-trigger-count">· {scripts.length} examples</span>
      </DialogTrigger>

      <DialogContent
        aria-label="Browse examples"
        className="cl-demo w-[min(820px,92vw)] max-w-[92vw] gap-0 overflow-hidden p-0"
        showCloseButton={false}
      >
        <div className="example-browser">
          <header className="example-browser-header">
            <DialogTitle className="example-browser-title">Browse examples</DialogTitle>
            <DialogClose aria-label="Close" className="example-browser-close">
              ✕
            </DialogClose>
          </header>

          <div className="example-browser-search">
            <Search aria-hidden="true" className="example-browser-search-icon" size={14} />
            <input
              aria-label="Search examples"
              autoFocus
              className="example-browser-search-input"
              onChange={(event) => {
                setQuery(event.target.value)
                setSearchCategory(null)
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape" && query.length > 0) {
                  event.stopPropagation()
                  clearSearch()
                }
              }}
              placeholder="Search examples..."
              ref={searchInputRef}
              type="search"
              value={query}
            />
            {query.length > 0 ? (
              <button
                aria-label="Clear search"
                className="example-browser-search-clear"
                onClick={clearSearch}
                type="button"
              >
                <X aria-hidden="true" size={14} />
              </button>
            ) : null}
          </div>

          <div className="example-browser-body">
            <nav aria-label="Categories" className="example-browser-categories">
              {isSearching ? (
                <>
                  <button
                    aria-current={effectiveSearchCategory === null ? "true" : undefined}
                    className="example-browser-category"
                    onClick={() => setSearchCategory(null)}
                    type="button"
                  >
                    <span className="example-browser-category-label">All results</span>
                    <span className="example-browser-category-count">{matchingScripts.length}</span>
                  </button>
                  {searchCategories.map(({ category, count }) => (
                    <button
                      aria-current={category === effectiveSearchCategory ? "true" : undefined}
                      className="example-browser-category"
                      key={category}
                      onClick={() => setSearchCategory(category)}
                      type="button"
                    >
                      <span className="example-browser-category-label">
                        {categoryLabels[category]}
                      </span>
                      <span className="example-browser-category-count">{count}</span>
                    </button>
                  ))}
                </>
              ) : (
                categories.map(({ category, count }) => (
                  <button
                    aria-current={category === activeCategory ? "true" : undefined}
                    className="example-browser-category"
                    key={category}
                    onClick={() => setActiveCategory(category)}
                    type="button"
                  >
                    <span className="example-browser-category-label">
                      {categoryLabels[category]}
                    </span>
                    <span className="example-browser-category-count">{count}</span>
                  </button>
                ))
              )}
            </nav>

            {visibleExamples.length > 0 ? (
              <ul className="example-browser-list">
                {visibleExamples.map((script) => (
                  <li key={script.id}>
                    <button
                      aria-current={script.id === activeId ? "true" : undefined}
                      className="example-browser-item"
                      onClick={() => pick(script.id)}
                      type="button"
                    >
                      <span className="example-browser-item-head">
                        <span className="example-browser-item-label">{script.label}</span>
                        {isSearching && effectiveSearchCategory === null ? (
                          <span className="example-browser-item-category">
                            {categoryLabels[script.category]}
                          </span>
                        ) : null}
                      </span>
                      <span className="example-browser-item-desc">{script.description}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="example-browser-empty">
                <p className="example-browser-empty-text">No examples match “{trimmedQuery}”.</p>
                <button
                  className="example-browser-empty-reset"
                  onClick={clearSearch}
                  type="button"
                >
                  Clear search
                </button>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// lib/reader-scroll/editor-reveal.ts
type Extent = { top: number; bottom: number }

/**
 * How far the reader scrolls to show an inline editor's row: down until its bottom, Save included,
 * is in view; else, with `showTop`, up to its top as far as the room under the row allows.
 */
export function editorRevealDelta(row: Extent, view: Extent, showTop: boolean): number {
  const hiddenBelow = row.bottom - view.bottom
  if (hiddenBelow > 0) return hiddenBelow
  const hiddenAbove = view.top - row.top
  return showTop && hiddenAbove > 0 ? -Math.min(hiddenAbove, -hiddenBelow) : 0
}

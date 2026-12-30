// lib/reader-scroll/editor-reveal.ts
type Extent = { top: number; bottom: number }

/**
 * How far the reader scrolls to show an inline editor. The caret's line comes first, then the
 * row's bottom with Save, then its top: where they don't all fit, the later ones stay out.
 */
export function editorRevealDelta({
  row,
  caretTop,
  view,
}: {
  row: Extent
  caretTop: number
  view: Extent
}): number {
  const toTop = Math.min(0, row.top - view.top)
  const toBottom = Math.max(toTop, row.bottom - view.bottom)
  return Math.min(toBottom, caretTop - view.top)
}

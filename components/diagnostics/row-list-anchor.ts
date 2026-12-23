/** The scroll offset that keeps the anchor row where it was, given its old and new start. */
export function anchoredScrollTop({
  scrollTop,
  anchorStartBefore,
  anchorStartAfter,
}: {
  scrollTop: number
  anchorStartBefore: number
  anchorStartAfter: number
}): number {
  return Math.max(0, scrollTop + anchorStartAfter - anchorStartBefore)
}

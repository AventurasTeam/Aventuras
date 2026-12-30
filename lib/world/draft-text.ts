import { cleanTerm } from '@/lib/keyword-terms'

/**
 * Each value through `cleanTerm`, blanks dropped, a repeat of one cleaned string dropped (first
 * kept). Exact, as an exact-match list compares: `Brave` beside `brave` stays two.
 */
export function cleanList(values: readonly string[] | undefined): string[] {
  return [...new Set((values ?? []).map(cleanTerm))].filter((value) => value !== '')
}

export function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, i) => value === b[i])
}

/**
 * What a save writes over `stored`: `draft` through `fold`, or null when there is nothing to write.
 * A list still as stored is untouched however uncleanly that is; an edit counts by its folded form
 * against the stored terms, so re-spacing one is an edit, and so is dropping one of two twins.
 */
export function editedList(
  draft: readonly string[],
  stored: readonly string[],
  fold: (list: readonly string[]) => string[],
): string[] | null {
  if (sameList(draft, stored)) return null
  const next = fold(draft)
  return sameList(next, stored) ? null : next
}

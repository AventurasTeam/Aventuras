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
 * What a save writes over `stored`: `draft` through `fold`, or null when the user left the list
 * alone. Terms compare one to one, unfolded, so dropping one of two stored twins is an edit; the
 * pair stays until there is one.
 */
export function editedList(
  draft: readonly string[],
  stored: readonly string[],
  fold: (list: readonly string[]) => string[],
): string[] | null {
  const was = stored.map(cleanTerm)
  if (sameList(draft.map(cleanTerm), was)) return null
  const next = fold(draft)
  return sameList(next, was) ? null : next
}

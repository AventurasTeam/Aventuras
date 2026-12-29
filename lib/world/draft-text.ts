import { cleanTerm, dedupeTerms } from '@/lib/keyword-terms'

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
 * The tags a save writes over `stored`, one per term whatever its case, or null when the user left
 * the list alone. Two stored case twins compare apart, so dropping one of them is an edit; the pair
 * stays until there is one.
 */
export function editedTags(draft: readonly string[], stored: readonly string[]): string[] | null {
  const was = cleanList(stored)
  if (sameList(cleanList(draft), was)) return null
  const tags = dedupeTerms(draft)
  return sameList(tags, was) ? null : tags
}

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

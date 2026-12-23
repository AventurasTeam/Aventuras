import type { Entity } from '@/lib/db'
import { cleanTerm, dedupeTerms, normalizeTerm } from '@/lib/keyword-terms'

import { cleanList } from './draft-text'

type TermSide = Pick<Entity, 'name' | 'tags' | 'keywords'>

export type MergeDeselections = {
  /** Tags the user dropped, matched by `cleanTerm`. */
  deselectedTags: readonly string[]
  /** Keywords the user dropped, matched by `normalizeTerm`. */
  deselectedKeywords: readonly string[]
}

export type MergeTermChoices = MergeDeselections & {
  /** The merged row takes the other row's name. */
  nameFromOther: boolean
}

export type MergedTerms = { tags: string[]; keywords: string[] }

function union(
  own: readonly string[],
  other: readonly string[],
  deselected: readonly string[],
  keyOf: (term: string) => string,
): string[] {
  const ownKeys = new Set(own.map(keyOf))
  const dropped = new Set(deselected.map(keyOf))
  const kept = (term: string) => !dropped.has(keyOf(term))
  const added = other.filter((term) => !ownKeys.has(keyOf(term)) && kept(term)).sort()
  return [...own.filter(kept), ...added]
}

/**
 * The name the merge doesn't keep, cleaned, as a keyword (world.md → Merge); null when the names
 * match or the merged row already answers to it (kept name, or either row's keywords).
 */
export function addedNameKeyword(
  rows: { canonical: TermSide; other: TermSide },
  nameFromOther: boolean,
): string | null {
  const { canonical, other } = rows
  const kept = nameFromOther ? other.name : canonical.name
  const notKept = cleanTerm(nameFromOther ? canonical.name : other.name)
  const key = normalizeTerm(notKept)
  if (key === '' || key === normalizeTerm(kept)) return null
  const keywords = [...canonical.keywords, ...other.keywords]
  return keywords.some((keyword) => normalizeTerm(keyword) === key) ? null : notKept
}

/**
 * The canonical's tags and keywords as the merge's union builds them, for "did the merge change
 * it": a legacy spelling alone is no change.
 */
export function mergeBaselineTerms(canonical: Pick<Entity, 'tags' | 'keywords'>): MergedTerms {
  return { tags: cleanList(canonical.tags), keywords: dedupeTerms(canonical.keywords) }
}

/**
 * collision-resolve.md → Resolution shape: canonical's terms minus the deselected, then the other
 * row's additions (the unkept name among them), sorted as the dialog offers them.
 */
export function mergedTerms(
  rows: { canonical: TermSide; other: TermSide },
  choices: MergeTermChoices,
): MergedTerms {
  const { canonical, other } = rows
  const own = mergeBaselineTerms(canonical)
  const name = addedNameKeyword(rows, choices.nameFromOther)
  const otherKeywords = dedupeTerms(other.keywords)
  return {
    tags: union(own.tags, cleanList(other.tags), choices.deselectedTags, cleanTerm),
    keywords: union(
      own.keywords,
      name == null ? otherKeywords : [...otherKeywords, name],
      choices.deselectedKeywords,
      normalizeTerm,
    ),
  }
}

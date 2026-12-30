import type { Entity, EntityKind, InjectionMode } from '@/lib/db'
import { dedupeTerms, normalizeTerm } from '@/lib/keyword-terms'
import {
  addedNameKeyword,
  MERGE_SCALARS,
  mergedTerms,
  type MergeDeselections,
  type MergeOverlap,
  type MergeScalar,
} from '@/lib/world'

export type ScalarField = MergeScalar

export type TermPartition = { onlyInA: string[]; onlyInB: string[]; both: string[] } | null

export type EntitySummary = {
  id: string
  kind: EntityKind
  createdAt: string // ISO
  name: string
  description?: string
  status: Entity['status']
  retiredReason?: string
  injectionMode: InjectionMode
  priority: number
  tags: string[]
  keywords: string[]
  state: Record<string, unknown>
  relationCounts: {
    awarenessRows: number
    involvements: number
    /** This side's relationship rows except the one joining the pair, which the merge drops. */
    relationships: number
    /** A relationship row joins the two rows; the merge drops it rather than moving it. */
    joiningRelationship: boolean
    inverseRefs: number
    embeddings: 0 | 1
    /** Dropped with the merge: the entity's translations and its relationships'. */
    translationRows: number
    /** Items this side carries that nothing else holds or places; a merge leaves them unheld. */
    unheldItems: number
    /** What gives way when this side merges into the partner. */
    overlap: MergeOverlap
  }
}

export type DiffPayload = {
  divergentScalars: ScalarField[]
  tags: TermPartition
  keywords: TermPartition
  stateDivergent: boolean
}

export type MergeResolution = {
  mode: 'merge'
  canonicalId: string
  /** Divergent fields the merged row takes from the non-canonical row, in `SCALAR_FIELDS` order. */
  fromOther: readonly ScalarField[]
} & MergeDeselections

export type Resolution =
  | MergeResolution
  | {
      mode: 'rename'
      renames: { id: string; newName: string }[]
    }
  | { mode: 'keep' }

export const SCALAR_FIELDS = MERGE_SCALARS

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  // `==` catches both null and undefined; falls back to strict so
  // null vs undefined returns false.
  if (a == null || b == null) return a === b
  if (typeof a !== typeof b) return false
  if (typeof a !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false
    return a.every((v, i) => deepEqual(v, b[i]))
  }
  const aKeys = Object.keys(a as Record<string, unknown>)
  const bKeys = Object.keys(b as Record<string, unknown>)
  if (aKeys.length !== bKeys.length) return false
  return aKeys.every((k) =>
    deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
  )
}

/** `normalizeTerm` key → the spelling the merge writes: `dedupeTerms`' clean first spelling. */
function firstSpellings(terms: readonly string[]): Map<string, string> {
  return new Map(dedupeTerms(terms).map((term) => [normalizeTerm(term), term]))
}

/**
 * By `normalizeTerm`: a case variant is one term, in A's spelling when shared. Null when the two
 * sides hold the same set, order aside, which leaves nothing to choose between.
 */
function partition(a: readonly string[], b: readonly string[]): TermPartition {
  const inA = firstSpellings(a)
  const inB = firstSpellings(b)
  const only = (side: Map<string, string>, other: Map<string, string>) =>
    [...side].filter(([key]) => !other.has(key)).map(([, term]) => term)
  const onlyInA = only(inA, inB).sort()
  const onlyInB = only(inB, inA).sort()
  if (onlyInA.length === 0 && onlyInB.length === 0) return null
  const both = [...inA]
    .filter(([key]) => inB.has(key))
    .map(([, term]) => term)
    .sort()
  return { onlyInA, onlyInB, both }
}

export type MergeChips = { tags: string[]; keywords: string[] }

const NO_DESELECTIONS: MergeDeselections = { deselectedTags: [], deselectedKeywords: [] }

/**
 * The chips a merge offers, in write order. A list the two rows agree on offers none, except that
 * keywords show when the merge adds the name it doesn't keep.
 */
export function mergeChips(
  diff: DiffPayload,
  canonical: EntitySummary,
  other: EntitySummary,
  nameFromOther: boolean,
): MergeChips {
  const rows = { canonical, other }
  const all = mergedTerms(rows, { ...NO_DESELECTIONS, nameFromOther })
  const addsName = addedNameKeyword(rows, nameFromOther) != null
  return {
    tags: diff.tags == null ? [] : all.tags,
    keywords: diff.keywords == null && !addsName ? [] : all.keywords,
  }
}

export function computeDivergence(a: EntitySummary, b: EntitySummary): DiffPayload {
  return {
    divergentScalars: SCALAR_FIELDS.filter((f) => a[f] !== b[f]),
    tags: partition(a.tags, b.tags),
    keywords: partition(a.keywords, b.keywords),
    stateDivergent: !deepEqual(a.state, b.state),
  }
}

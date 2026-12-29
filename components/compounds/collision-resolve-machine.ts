import { normalizeTerm } from '@/lib/keyword-terms'

import type {
  DiffPayload,
  MergeChips,
  MergeResolution,
  ScalarField,
} from './collision-resolve-diff'

export type MergeState = {
  canonicalId: string
  /** Fields the merged row takes from the non-canonical; every other one keeps the canonical's. */
  fromOther: ReadonlySet<ScalarField>
  /** `normalizeTerm` keys: a chip's spelling follows the canonical, the deselect follows the term. */
  deselectedTags: string[]
  deselectedKeywords: string[]
}

export type MergeAction =
  | { type: 'pick-canonical'; id: string }
  | { type: 'pick-field'; field: ScalarField; fromOther: boolean }
  | { type: 'toggle-tag'; tag: string }
  | { type: 'toggle-keyword'; keyword: string }
  | { type: 'reset'; defaultCanonicalId: string }

const NONE: ReadonlySet<ScalarField> = new Set()

export function initMergeState(defaultCanonicalId: string): MergeState {
  return {
    canonicalId: defaultCanonicalId,
    fromOther: NONE,
    deselectedTags: [],
    deselectedKeywords: [],
  }
}

function toggled(keys: readonly string[], term: string): string[] {
  const key = normalizeTerm(term)
  return keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]
}

export function mergeReducer(state: MergeState, action: MergeAction): MergeState {
  switch (action.type) {
    case 'pick-canonical': {
      // Both deselect sets are kept: chip choices are independent of the pick.
      return { ...state, canonicalId: action.id, fromOther: NONE }
    }
    case 'pick-field': {
      const fromOther = new Set(state.fromOther)
      if (action.fromOther) fromOther.add(action.field)
      else fromOther.delete(action.field)
      return { ...state, fromOther }
    }
    case 'toggle-tag': {
      return { ...state, deselectedTags: toggled(state.deselectedTags, action.tag) }
    }
    case 'toggle-keyword': {
      return { ...state, deselectedKeywords: toggled(state.deselectedKeywords, action.keyword) }
    }
    case 'reset': {
      return initMergeState(action.defaultCanonicalId)
    }
  }
}

/** What the merge submits: the user's choices among the fields and chips the dialog shows now. */
export function mergeResolution(
  state: MergeState,
  diff: DiffPayload,
  chips: MergeChips,
): MergeResolution {
  const shown = (keys: readonly string[], terms: readonly string[]) => {
    const shownKeys = new Set(terms.map(normalizeTerm))
    return keys.filter((key) => shownKeys.has(key))
  }
  return {
    mode: 'merge',
    canonicalId: state.canonicalId,
    fromOther: diff.divergentScalars.filter((field) => state.fromOther.has(field)),
    deselectedTags: shown(state.deselectedTags, chips.tags),
    deselectedKeywords: shown(state.deselectedKeywords, chips.keywords),
  }
}

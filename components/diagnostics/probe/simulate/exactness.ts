import { t } from '@/lib/i18n'
import type { UnfaithfulReason } from '@/lib/probe'
import { RETRIEVAL_TYPES, type RetrievalType } from '@/lib/retrieval'

import type { SimulatedOutcome } from './outcome'
import type { SectionMarks } from '../sections/section-strip'

export type TypeExactness = { kind: 'exact' } | { kind: 'approximate'; sentence: string }
export type Exactness = Readonly<Record<RetrievalType, TypeExactness>>

const EXACT: TypeExactness = { kind: 'exact' }

export const ALL_EXACT: Exactness = {
  entities: EXACT,
  lore: EXACT,
  happenings: EXACT,
  threads: EXACT,
  chapters: EXACT,
}

function approximateSentence(reason: UnfaithfulReason): string {
  switch (reason) {
    case 'keyword-seats':
      return t('diagnostics:probe.simulate.exact.keywordSeats')
    case 'chapter-boost':
      return t('diagnostics:probe.simulate.exact.chapterBoost')
  }
}

export function exactnessOf({ result }: SimulatedOutcome): Exactness {
  const read = (type: RetrievalType): TypeExactness => {
    const simulation = result.types[type]
    if (simulation.faithful) return EXACT
    return { kind: 'approximate', sentence: approximateSentence(simulation.reason) }
  }
  return {
    entities: read('entities'),
    lore: read('lore'),
    happenings: read('happenings'),
    threads: read('threads'),
    chapters: read('chapters'),
  }
}

export function sectionMarks(exactness: Exactness): SectionMarks {
  const marks: SectionMarks = {}
  for (const type of RETRIEVAL_TYPES) {
    if (exactness[type].kind === 'exact') continue
    marks[type] = { label: t('diagnostics:probe.simulate.marks.approximate') }
  }
  return marks
}

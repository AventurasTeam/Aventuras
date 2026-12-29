import { t } from '@/lib/i18n'
import type { UnfaithfulReason } from '@/lib/probe'
import { RETRIEVAL_TYPES, type RetrievalType } from '@/lib/retrieval'

import type { SimulatedOutcome } from './outcome'
import type { SectionMarks } from '../sections/section-strip'
import { typeLabel } from '../sections/type-label'

export type TypeExactness =
  | { kind: 'exact' }
  | { kind: 'approximate'; sentence: string }
  | { kind: 'refused'; sentence: string }
export type Exactness = Readonly<Record<RetrievalType, TypeExactness>>

const EXACT: TypeExactness = { kind: 'exact' }

export const ALL_EXACT: Exactness = {
  entities: EXACT,
  lore: EXACT,
  happenings: EXACT,
  threads: EXACT,
  chapters: EXACT,
}

function approximateSentence(reason: UnfaithfulReason, refused: readonly RetrievalType[]): string {
  switch (reason) {
    case 'keyword-seats':
      return t('diagnostics:probe.simulate.exact.keywordSeats')
    case 'chapter-boost':
      // A refused Chapters has no simulated selection, so nothing shows the captured one changed.
      return refused.includes('chapters')
        ? t('diagnostics:probe.simulate.exact.chapterBoostUnknown')
        : t('diagnostics:probe.simulate.exact.chapterBoost')
  }
}

function refusedSentence(
  type: RetrievalType,
  refused: readonly RetrievalType[],
  approximate: readonly RetrievalType[],
): string {
  const sentences = [t('diagnostics:probe.simulate.exact.refused')]
  const others = refused.filter((other) => other !== type)
  if (others.length > 0) {
    const types = others.map(typeLabel).join(t('diagnostics:probe.simulate.exact.separator'))
    sentences.push(t('diagnostics:probe.simulate.exact.alsoRefused', { types }))
  }
  // Happenings is the one type another's refusal reaches, so it gets a line of its own.
  const reachesHappenings = refused.includes('chapters') && !refused.includes('happenings')
  if (reachesHappenings) {
    const happenings = typeLabel('happenings')
    sentences.push(t('diagnostics:probe.simulate.exact.capturedChapters', { happenings }))
  }
  const rest = RETRIEVAL_TYPES.filter(
    (other) => !refused.includes(other) && !(reachesHappenings && other === 'happenings'),
  )
  // Calling the rest exact beside a tab marked approximate would contradict the mark.
  if (rest.length > 0 && !rest.some((other) => approximate.includes(other))) {
    sentences.push(t('diagnostics:probe.simulate.exact.othersExact'))
  }
  return sentences.join(' ')
}

/** Each sentence is built from the whole result: one edit can mark and refuse several types. */
export function exactnessOf({ result }: SimulatedOutcome): Exactness {
  const refused = RETRIEVAL_TYPES.filter((type) => result.types[type].status === 'refused')
  const approximate = RETRIEVAL_TYPES.filter((type) => {
    const simulation = result.types[type]
    return simulation.status === 'simulated' && !simulation.faithful
  })
  const read = (type: RetrievalType): TypeExactness => {
    const simulation = result.types[type]
    if (simulation.status === 'refused') {
      return { kind: 'refused', sentence: refusedSentence(type, refused, approximate) }
    }
    if (simulation.faithful) return EXACT
    return { kind: 'approximate', sentence: approximateSentence(simulation.reason, refused) }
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
    const { kind } = exactness[type]
    if (kind === 'exact') continue
    marks[type] = { kind, label: t(`diagnostics:probe.simulate.marks.${kind}`) }
  }
  return marks
}

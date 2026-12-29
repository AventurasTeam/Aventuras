import { describe, expect, it } from 'vitest'

import type { ProbeCapturePayload } from '@/lib/db'
import type { SimulationEdit } from '@/lib/probe'
import { RETRIEVAL_TYPES, type RetrievalType } from '@/lib/retrieval'
import diagnostics from '@/locales/en/diagnostics.json'

import { ALL_EXACT, exactnessOf, sectionMarks, type Exactness } from './exactness'
import { outcomeOf, type SimulatedOutcome } from './outcome'
import { buildFixtureCapture } from '../fixtures/build-capture'
import { even, wordsOf } from '../fixtures/captures'
import { SIM_CASES } from '../fixtures/simulate-cases'

const KEYWORD_SEATS =
  "This turn had keyword matches. How many of them get a seat depends on the budget, and the capture can't recompute that."
const CHAPTERS_MOVED =
  'The edit changes which chapters are selected, and those decide which happenings are boosted. This result still uses the captured chapters.'
const CHAPTERS_UNKNOWN =
  "Which chapters this edit would select isn't known, and those decide which happenings are boosted. This result uses the captured chapters."
const LIFTED =
  'The edit could bring in a row that was cut before ranking, and the capture holds no text or token cost for it.'
const HAPPENINGS_KEPT = 'Happenings still uses the captured chapters.'
const OTHERS_EXACT = "The other types' results are exact."

const INEXACT_CASES = [
  'keywordSeatsOne',
  'keywordSeatsBoth',
  'chapterBoost',
  'threeMarked',
  'refusedOne',
  'refusedChapters',
  'refusedChaptersAndHappenings',
  'refusedEntitiesAndHappenings',
  'refusedAll',
] as const
type CaseName = (typeof INEXACT_CASES)[number] | 'dropTwo'

function outcomeFrom(payload: ProbeCapturePayload, edit: SimulationEdit): SimulatedOutcome {
  const outcome = outcomeOf(payload, edit)
  if (outcome.kind !== 'result') throw new Error(`no result: ${outcome.kind}`)
  return outcome
}

const outcomeFor = (name: CaseName): SimulatedOutcome =>
  outcomeFrom(SIM_CASES[name].payload(), SIM_CASES[name].edit)

/** Past the ranker's cut of 200, so a keyword boost lifts the last row out of the cut tail. */
const PAST_THE_CUT = 229
const tail = (id: string, name: string) => ({ id, name, sims: even(0), keywordHit: true })

const LORE_MATCH = {
  mode: 'inject',
  matches: [
    {
      type: 'lore',
      id: 'lo_match',
      name: 'The river rights',
      terms: ['accord'],
      priority: 60,
      text: wordsOf(40),
    },
  ],
} as const

/** How the simulator answered each type, before any sentence is built. */
const answers = ({ result }: SimulatedOutcome) =>
  Object.fromEntries(
    RETRIEVAL_TYPES.map((type) => {
      const simulation = result.types[type]
      if (simulation.status === 'refused') return [type, 'refused']
      return [type, simulation.faithful ? 'exact' : simulation.reason]
    }),
  )

/** The sentence of each type of that kind; the exact ones and the other kind are left out. */
const sentences = (
  exactness: Exactness,
  kind: 'approximate' | 'refused',
): Partial<Record<RetrievalType, string>> =>
  Object.fromEntries(
    RETRIEVAL_TYPES.flatMap((type) => {
      const read = exactness[type]
      return read.kind !== 'exact' && read.kind === kind ? [[type, read.sentence] as const] : []
    }),
  )

const readCase = (name: CaseName) => {
  const exactness = exactnessOf(outcomeFor(name))
  return {
    approximate: sentences(exactness, 'approximate'),
    refused: sentences(exactness, 'refused'),
  }
}

describe('exactnessOf', () => {
  it('has nothing to say of a faithful result', () => {
    expect(exactnessOf(outcomeFor('dropTwo'))).toEqual(ALL_EXACT)
  })

  it('says keyword seats on one type, or on both', () => {
    expect(readCase('keywordSeatsOne')).toEqual({
      approximate: { entities: KEYWORD_SEATS },
      refused: {},
    })
    expect(readCase('keywordSeatsBoth')).toEqual({
      approximate: { entities: KEYWORD_SEATS, lore: KEYWORD_SEATS },
      refused: {},
    })
  })

  it('says the selection changed only when the chapters were simulated', () => {
    expect(readCase('chapterBoost')).toEqual({
      approximate: { happenings: CHAPTERS_MOVED },
      refused: {},
    })
    expect(readCase('refusedChapters').approximate).toEqual({ happenings: CHAPTERS_UNKNOWN })
  })

  it('says three marked types each for its own reason', () => {
    expect(readCase('threeMarked')).toEqual({
      approximate: { entities: KEYWORD_SEATS, lore: KEYWORD_SEATS, happenings: CHAPTERS_MOVED },
      refused: {},
    })
  })

  it('calls the other results exact beside one refused type', () => {
    expect(readCase('refusedOne')).toEqual({
      approximate: {},
      refused: { happenings: `${LIFTED} ${OTHERS_EXACT}` },
    })
  })

  it('says what a refused Chapters leaves Happenings with', () => {
    expect(readCase('refusedChapters').refused).toEqual({
      chapters: `${LIFTED} ${HAPPENINGS_KEPT} ${OTHERS_EXACT}`,
    })
  })

  it('claims nothing about Happenings when it is refused beside Chapters', () => {
    expect(readCase('refusedChaptersAndHappenings')).toEqual({
      approximate: {},
      refused: {
        chapters: `${LIFTED} Also can't be simulated: Happenings. ${OTHERS_EXACT}`,
        happenings: `${LIFTED} Also can't be simulated: Chapter summaries. ${OTHERS_EXACT}`,
      },
    })
  })

  it('names the other of two refused types on each', () => {
    expect(readCase('refusedEntitiesAndHappenings').refused).toEqual({
      entities: `${LIFTED} Also can't be simulated: Happenings. ${OTHERS_EXACT}`,
      happenings: `${LIFTED} Also can't be simulated: Entities. ${OTHERS_EXACT}`,
    })
  })

  it('names the four others, and no rest, when every type is refused', () => {
    expect(readCase('refusedAll')).toEqual({
      approximate: {},
      refused: {
        entities: `${LIFTED} Also can't be simulated: Lore, Happenings, Threads, Chapter summaries.`,
        lore: `${LIFTED} Also can't be simulated: Entities, Happenings, Threads, Chapter summaries.`,
        happenings: `${LIFTED} Also can't be simulated: Entities, Lore, Threads, Chapter summaries.`,
        threads: `${LIFTED} Also can't be simulated: Entities, Lore, Happenings, Chapter summaries.`,
        chapters: `${LIFTED} Also can't be simulated: Entities, Lore, Happenings, Threads.`,
      },
    })
  })

  it('never counts Happenings as exact on a type refused beside Chapters', () => {
    const outcome = outcomeFor('refusedChapters')
    const types = {
      ...outcome.result.types,
      entities: { status: 'refused', reason: 'pre-filtered-row' },
    } as const
    const both = exactnessOf({ ...outcome, result: { mode: 'deep', types } })
    expect(sentences(both, 'refused')).toEqual({
      entities: `${LIFTED} Also can't be simulated: Chapter summaries. ${HAPPENINGS_KEPT} ${OTHERS_EXACT}`,
      chapters: `${LIFTED} Also can't be simulated: Entities. ${HAPPENINGS_KEPT} ${OTHERS_EXACT}`,
    })
  })

  it('leaves no rest when Happenings is the one type four refusals spare', () => {
    const outcome = outcomeFor('refusedChapters')
    const refused = { status: 'refused', reason: 'pre-filtered-row' } as const
    const types = { ...outcome.result.types, entities: refused, lore: refused, threads: refused }
    const four = exactnessOf({ ...outcome, result: { mode: 'deep', types } })
    expect(sentences(four, 'refused').chapters).toBe(
      `${LIFTED} Also can't be simulated: Entities, Lore, Threads. ${HAPPENINGS_KEPT}`,
    )
  })

  it('keeps the chapters reasons to a result that refuses Chapters', () => {
    const outcome = outcomeFor('chapterBoost')
    const types = {
      ...outcome.result.types,
      entities: { status: 'refused', reason: 'pre-filtered-row' },
    } as const
    const mixed = exactnessOf({ ...outcome, result: { mode: 'deep', types } })
    expect(sentences(mixed, 'refused')).toEqual({ entities: LIFTED })
    expect(sentences(mixed, 'approximate')).toEqual({ happenings: CHAPTERS_MOVED })
  })

  it('claims no other exact result beside a moved chapter selection', () => {
    // 95 to 110 tokens each: the captured budget seats both, 150 the first alone.
    const chapter = (id: string, name: string, chapterNumber: number, similarity: number) => ({
      id,
      name,
      chapterNumber,
      sims: even(similarity),
      text: wordsOf(90),
    })
    const payload = buildFixtureCapture({
      mode: 'deep',
      pools: { entities: PAST_THE_CUT },
      rows: {
        entities: [tail('en_tail', 'The first harbourmaster')],
        chapters: [
          chapter('ch_first', 'The first flood', 1, 0.8),
          chapter('ch_second', 'The long siege', 2, 0.6),
        ],
      },
    })
    const outcome = outcomeFrom(payload, { ranker: { kwBoost: 1 }, budgets: { chapters: 150 } })
    expect(answers(outcome)).toEqual({
      entities: 'refused',
      lore: 'exact',
      happenings: 'chapter-boost',
      threads: 'exact',
      chapters: 'exact',
    })

    const exactness = exactnessOf(outcome)
    expect(sentences(exactness, 'refused')).toEqual({ entities: LIFTED })
    expect(sentences(exactness, 'approximate')).toEqual({ happenings: CHAPTERS_MOVED })
  })

  it('claims no other exact result beside keyword seats', () => {
    const payload = buildFixtureCapture({
      mode: 'deep',
      pools: { happenings: PAST_THE_CUT },
      rows: { happenings: [tail('hp_tail', 'The oldest vow')] },
      keyword: LORE_MATCH,
    })
    const outcome = outcomeFrom(payload, { ranker: { kwBoost: 1 }, budgets: { lore: 340 } })
    expect(answers(outcome)).toEqual({
      entities: 'exact',
      lore: 'keyword-seats',
      happenings: 'refused',
      threads: 'exact',
      chapters: 'exact',
    })

    const exactness = exactnessOf(outcome)
    expect(sentences(exactness, 'refused')).toEqual({ happenings: LIFTED })
    expect(sentences(exactness, 'approximate')).toEqual({ lore: KEYWORD_SEATS })
  })

  // Happenings has its own line here, and Lore is among the rest.
  it('claims no other exact result beside keyword seats and a refused Chapters', () => {
    const payload = buildFixtureCapture({
      mode: 'deep',
      pools: { chapters: PAST_THE_CUT },
      rows: { chapters: [{ ...tail('ch_tail', 'Before the wall'), chapterNumber: 230 }] },
      keyword: LORE_MATCH,
    })
    const outcome = outcomeFrom(payload, { ranker: { kwBoost: 1 }, budgets: { lore: 340 } })
    expect(answers(outcome)).toEqual({
      entities: 'exact',
      lore: 'keyword-seats',
      happenings: 'chapter-boost',
      threads: 'exact',
      chapters: 'refused',
    })

    const exactness = exactnessOf(outcome)
    expect(sentences(exactness, 'refused')).toEqual({ chapters: `${LIFTED} ${HAPPENINGS_KEPT}` })
    expect(sentences(exactness, 'approximate')).toEqual({
      lore: KEYWORD_SEATS,
      happenings: CHAPTERS_UNKNOWN,
    })
  })

  it('calls a rest of one type exact', () => {
    const outcome = outcomeFor('refusedChapters')
    const refused = { status: 'refused', reason: 'pre-filtered-row' } as const
    const types = { ...outcome.result.types, entities: refused, lore: refused }
    const three = exactnessOf({ ...outcome, result: { mode: 'deep', types } })
    expect(sentences(three, 'refused').chapters).toBe(
      `${LIFTED} Also can't be simulated: Entities, Lore. ${HAPPENINGS_KEPT} ${OTHERS_EXACT}`,
    )
  })

  it.each(INEXACT_CASES)("says %s in the locale file's own words", (name) => {
    const { exact } = diagnostics.probe.simulate
    const starts = [
      exact.keywordSeats,
      exact.chapterBoost,
      exact.chapterBoostUnknown,
      exact.refused,
    ]
    const { approximate, refused } = readCase(name)
    const said = [...Object.values(approximate), ...Object.values(refused)]
    expect(said.length).toBeGreaterThan(0)
    for (const sentence of said) {
      expect(
        starts.some((start) => sentence.startsWith(start)),
        sentence,
      ).toBe(true)
      // A missing key comes back as its own path, and a missing value as its braces.
      expect(sentence).not.toMatch(/probe\.|\{\{/)
    }
  })
})

describe('sectionMarks', () => {
  it('marks each inexact type in words, and no other section', () => {
    expect(sectionMarks(ALL_EXACT)).toEqual({})
    expect(sectionMarks(exactnessOf(outcomeFor('refusedChapters')))).toEqual({
      happenings: { kind: 'approximate', label: 'approximate' },
      chapters: { kind: 'refused', label: "can't simulate" },
    })
  })
})

import { describe, expect, it } from 'vitest'

import { RETRIEVAL_TYPES, type RetrievalType } from '@/lib/retrieval'
import diagnostics from '@/locales/en/diagnostics.json'

import { ALL_EXACT, exactnessOf, sectionMarks, type Exactness } from './exactness'
import { outcomeOf, type SimulatedOutcome } from './outcome'
import { SIM_CASES } from '../fixtures/simulate-cases'

const KEYWORD_SEATS =
  "This turn had keyword matches. How many of them get a seat depends on the budget, and the capture can't recompute that."
const CHAPTERS_MOVED =
  'The edit changes which chapters are selected, and those decide which happenings are boosted. This result still uses the captured chapters.'
const CHAPTERS_UNKNOWN =
  "Which chapters this edit would select isn't known, and those decide which happenings are boosted. This result uses the captured chapters."
const LIFTED =
  'The edit brings in a row that was cut before ranking, and the capture holds no text or token cost for it.'
const HAPPENINGS_KEPT = 'Happenings still uses the captured chapters.'
const UNAFFECTED = 'The other types are unaffected.'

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

function outcomeFor(name: CaseName): SimulatedOutcome {
  const { payload, edit } = SIM_CASES[name]
  const outcome = outcomeOf(payload(), edit)
  if (outcome.kind !== 'result') throw new Error(`${name} gave no result: ${outcome.kind}`)
  return outcome
}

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

  it('leaves the other types unaffected by one refused type', () => {
    expect(readCase('refusedOne')).toEqual({
      approximate: {},
      refused: { happenings: `${LIFTED} ${UNAFFECTED}` },
    })
  })

  it('says what a refused Chapters leaves Happenings with', () => {
    expect(readCase('refusedChapters').refused).toEqual({
      chapters: `${LIFTED} ${HAPPENINGS_KEPT} ${UNAFFECTED}`,
    })
  })

  it('claims nothing about Happenings when it is refused beside Chapters', () => {
    expect(readCase('refusedChaptersAndHappenings')).toEqual({
      approximate: {},
      refused: {
        chapters: `${LIFTED} Also can't be simulated: Happenings. ${UNAFFECTED}`,
        happenings: `${LIFTED} Also can't be simulated: Chapter summaries. ${UNAFFECTED}`,
      },
    })
  })

  it('names the other of two refused types on each', () => {
    expect(readCase('refusedEntitiesAndHappenings').refused).toEqual({
      entities: `${LIFTED} Also can't be simulated: Happenings. ${UNAFFECTED}`,
      happenings: `${LIFTED} Also can't be simulated: Entities. ${UNAFFECTED}`,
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

  it('never calls Happenings unaffected on a type refused beside Chapters', () => {
    const outcome = outcomeFor('refusedChapters')
    const types = {
      ...outcome.result.types,
      entities: { status: 'refused', reason: 'pre-filtered-row' },
    } as const
    const both = exactnessOf({ ...outcome, result: { mode: 'deep', types } })
    expect(sentences(both, 'refused')).toEqual({
      entities: `${LIFTED} Also can't be simulated: Chapter summaries. ${HAPPENINGS_KEPT} ${UNAFFECTED}`,
      chapters: `${LIFTED} Also can't be simulated: Entities. ${HAPPENINGS_KEPT} ${UNAFFECTED}`,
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
    expect(sentences(mixed, 'refused')).toEqual({ entities: `${LIFTED} ${UNAFFECTED}` })
    expect(sentences(mixed, 'approximate')).toEqual({ happenings: CHAPTERS_MOVED })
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

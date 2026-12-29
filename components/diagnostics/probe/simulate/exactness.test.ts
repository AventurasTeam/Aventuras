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

const INEXACT_CASES = [
  'keywordSeatsOne',
  'keywordSeatsBoth',
  'chapterBoost',
  'threeMarked',
] as const
type CaseName = (typeof INEXACT_CASES)[number] | 'dropTwo'

function outcomeFor(name: CaseName): SimulatedOutcome {
  const { payload, edit } = SIM_CASES[name]
  const outcome = outcomeOf(payload(), edit)
  if (outcome.kind !== 'result') throw new Error(`no result: ${outcome.kind}`)
  return outcome
}

/** The sentence of each type that has one; the exact ones are left out. */
const sentences = (exactness: Exactness): Partial<Record<RetrievalType, string>> =>
  Object.fromEntries(
    RETRIEVAL_TYPES.flatMap((type) => {
      const read = exactness[type]
      return read.kind === 'exact' ? [] : [[type, read.sentence] as const]
    }),
  )

const readCase = (name: CaseName) => sentences(exactnessOf(outcomeFor(name)))

describe('exactnessOf', () => {
  it('has nothing to say of a faithful result', () => {
    expect(exactnessOf(outcomeFor('dropTwo'))).toEqual(ALL_EXACT)
  })

  it('says keyword seats on one type, or on both', () => {
    expect(readCase('keywordSeatsOne')).toEqual({ entities: KEYWORD_SEATS })
    expect(readCase('keywordSeatsBoth')).toEqual({ entities: KEYWORD_SEATS, lore: KEYWORD_SEATS })
  })

  it('says that the chapter selection changed', () => {
    expect(readCase('chapterBoost')).toEqual({ happenings: CHAPTERS_MOVED })
  })

  it('says three marked types each for its own reason', () => {
    expect(readCase('threeMarked')).toEqual({
      entities: KEYWORD_SEATS,
      lore: KEYWORD_SEATS,
      happenings: CHAPTERS_MOVED,
    })
  })

  it.each(INEXACT_CASES)("says %s in the locale file's own words", (name) => {
    const { exact } = diagnostics.probe.simulate
    const known: string[] = [exact.keywordSeats, exact.chapterBoost]
    const said = Object.values(readCase(name))
    expect(said.length).toBeGreaterThan(0)
    for (const sentence of said) expect(known).toContain(sentence)
  })
})

describe('sectionMarks', () => {
  it('marks each inexact type in words, and no other section', () => {
    expect(sectionMarks(ALL_EXACT)).toEqual({})
    expect(sectionMarks(exactnessOf(outcomeFor('threeMarked')))).toEqual({
      entities: { label: 'approximate' },
      lore: { label: 'approximate' },
      happenings: { label: 'approximate' },
    })
  })
})

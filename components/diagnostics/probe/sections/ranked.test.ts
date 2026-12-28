import { describe, expect, it } from 'vitest'

import type { CaptureFailureStage, ProbeCapturePayload } from '@/lib/db'
import type { RetrievalType } from '@/lib/retrieval'

import { rankedTypes } from './ranked'
import { buildFixtureCapture, type CaptureBuildOptions } from '../fixtures/build-capture'
import { CAPTURES } from '../fixtures/captures'

const ALL_FIVE = ['entities', 'lore', 'happenings', 'threads', 'chapters']
const RANKED_TOGETHER: readonly RetrievalType[] = ['entities', 'lore', 'happenings', 'threads']
const NO_BUDGET = { entities: 0, lore: 0, happenings: 0, threads: 0, chapters: 0 }

/** Every pool empty and every budget 0, but for those named. */
const failedOverNothing = (
  stage: CaptureFailureStage,
  {
    afterRanking = false,
    budgets = {},
    pools = {},
  }: { afterRanking?: boolean } & Pick<CaptureBuildOptions, 'budgets' | 'pools'> = {},
) =>
  buildFixtureCapture({
    pools,
    budgets: { ...NO_BUDGET, ...budgets },
    failure: { stage, reason: 'unexpected', detail: 'The database is locked.', afterRanking },
  })

describe('rankedTypes', () => {
  it.each<[string, () => ProbeCapturePayload, string[]]>([
    ['a good capture', () => CAPTURES.light(), ALL_FIVE],
    ['a good capture whose pools are all empty', () => CAPTURES.firstTurn(), ALL_FIVE],
    ['a good capture with a budget of 0', () => CAPTURES.zeroBudget(), ALL_FIVE],
    ['a pass that failed once ranking had finished', () => CAPTURES.failedAfterRanking(), ALL_FIVE],
    ['a pass that failed in rank_all', () => CAPTURES.failedAt('rank_all'), ['chapters']],
    [
      'a pass that failed at happenings_pool',
      () => CAPTURES.failedAt('happenings_pool'),
      ['chapters'],
    ],
    ['a pass that failed at rank_chapters', () => CAPTURES.failedAt('rank_chapters'), []],
    ['a pass that failed at knn', () => CAPTURES.failedAt('knn'), []],
    ['a pass that never started', () => CAPTURES.failedAt('resolve'), []],
  ])('of %s', (_label, capture, expected) => {
    expect([...rankedTypes(capture())]).toEqual(expected)
  })

  it('counts all five of a good pass over empty pools on budgets of 0', () => {
    expect([...rankedTypes(buildFixtureCapture({ budgets: NO_BUDGET }))]).toEqual(ALL_FIVE)
  })

  it.each<[CaptureFailureStage, string[]]>([
    ['knn', []],
    ['rank_chapters', []],
    ['happenings_pool', ['chapters']],
    ['rank_all', ['chapters']],
  ])('tells empty chapters on a budget of 0 by the stage: %s', (stage, expected) => {
    expect([...rankedTypes(failedOverNothing(stage))]).toEqual(expected)
  })

  // The four are stored together, so one figure proves them all.
  describe.each(RANKED_TOGETHER)('counts all five by %s', (type) => {
    it('with a budget over an empty pool', () => {
      const payload = failedOverNothing('rank_all', {
        afterRanking: true,
        budgets: { [type]: 100 },
      })
      expect([...rankedTypes(payload)]).toEqual(ALL_FIVE)
    })

    it('with a row on a budget of 0', () => {
      const payload = failedOverNothing('rank_all', { afterRanking: true, pools: { [type]: 1 } })
      expect([...rankedTypes(payload)]).toEqual(ALL_FIVE)
    })
  })

  it("can't tell the four apart from never ranked when none has a figure", () => {
    const payload = failedOverNothing('rank_all', { afterRanking: true })
    expect([...rankedTypes(payload)]).toEqual(['chapters'])
  })
})

import { describe, expect, it } from 'vitest'

import type { ProbeCapturePayload } from '@/lib/db'

import { rankedTypes } from './ranked'
import { buildFixtureCapture } from '../fixtures/build-capture'
import { CAPTURES } from '../fixtures/captures'

const ALL_FIVE = ['entities', 'lore', 'happenings', 'threads', 'chapters']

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

  it('counts a type a good pass ranked with an empty pool and a budget of 0', () => {
    expect([...rankedTypes(buildFixtureCapture({ budgets: { threads: 0 } }))]).toEqual(ALL_FIVE)
  })

  it('counts a type a failed pass ranked over an empty pool, by its budget', () => {
    const payload = buildFixtureCapture({
      failure: { stage: 'rank_all', reason: 'unexpected', detail: 'The database is locked.' },
    })
    expect(payload.pools.chapters).toEqual([])
    expect([...rankedTypes(payload)]).toEqual(['chapters'])
  })

  it('counts a type a failed pass ranked on a budget of 0, by its pool', () => {
    const payload = buildFixtureCapture({
      pools: { chapters: 1 },
      budgets: { chapters: 0 },
      failure: { stage: 'rank_all', reason: 'unexpected', detail: 'The database is locked.' },
    })
    expect([...rankedTypes(payload)]).toEqual(['chapters'])
  })
})

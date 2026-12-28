import { describe, expect, it } from 'vitest'

import type { CaptureFailureStage, ProbeCapturePayload } from '@/lib/db'

import { capturedParts, capturedSentence, type CapturedPart } from './failed-notice-model'
import { CAPTURES } from '../fixtures/captures'

const EARLY: CapturedPart[] = ['buffer', 'scan']
const ASKED: CapturedPart[] = ['buffer', 'floor', 'queries', 'scan']

const PARTS: Record<CaptureFailureStage, CapturedPart[]> = {
  resolve: [],
  pre_read: EARLY,
  sync: EARLY,
  source_load: EARLY,
  floor_queries: ['buffer', 'floor', 'scan'],
  query_embed: ASKED,
  knn: ASKED,
  rank_chapters: [...ASKED, 'keyword'],
  happenings_pool: [...ASKED, 'keyword', 'chapters'],
  rank_all: [...ASKED, 'keyword', 'chapters'],
}

describe('capturedParts', () => {
  it.each(Object.entries(PARTS))('lists what a failure at %s left', (stage, parts) => {
    expect(capturedParts(CAPTURES.failedAt(stage as CaptureFailureStage))).toEqual(parts)
  })

  it('lists all five types when the fault came after the ranking', () => {
    expect(capturedParts(CAPTURES.failedAfterRanking()).slice(-5)).toEqual([
      'entities',
      'lore',
      'happenings',
      'threads',
      'chapters',
    ])
  })

  // Its type was never ranked: the match is all that type's section has to show.
  it.each<[CaptureFailureStage, CapturedPart[]]>([
    ['rank_chapters', [...ASKED, 'keyword']],
    ['happenings_pool', [...ASKED, 'keyword', 'chapters']],
    ['rank_all', [...ASKED, 'keyword', 'chapters']],
  ])('names a lone match the budget cut before a failure at %s', (stage, parts) => {
    const failed = CAPTURES.failedAt(stage)
    const cut = failed.keyword_injections.filter((match) => !match.seated)
    expect(cut).toHaveLength(1)
    expect(capturedParts({ ...failed, keyword_injections: cut })).toEqual(parts)
  })

  it('names no keyword match where none was found', () => {
    const failed = CAPTURES.failedAt('happenings_pool')
    expect(capturedParts({ ...failed, keyword_injections: [] })).toEqual([...ASKED, 'chapters'])
  })

  it('names a cut match once its type was ranked', () => {
    const failed = CAPTURES.failedAfterRanking()
    const cut = failed.keyword_injections.filter((match) => !match.seated)
    expect(cut).toHaveLength(1)
    expect(capturedParts({ ...failed, keyword_injections: cut })).toContain('keyword')
  })

  it('leaves out a type ranked over an empty pool', () => {
    const failed = CAPTURES.failedAt('happenings_pool')
    expect(failed.funnels.chapters.type_budget).toBeGreaterThan(0)
    const noChapters: ProbeCapturePayload = { ...failed, pools: { ...failed.pools, chapters: [] } }
    expect(capturedParts(noChapters)).toEqual([...ASKED, 'keyword'])
  })
})

describe('capturedSentence', () => {
  it('says so when nothing was captured', () => {
    expect(capturedSentence([])).toBe('Nothing was captured before it failed.')
  })

  it('names one part, and two', () => {
    expect(capturedSentence(['scan'])).toBe('Captured before it failed: the keyword scan text.')
    expect(capturedSentence(['buffer', 'scan'])).toBe(
      'Captured before it failed: the recent buffer and the keyword scan text.',
    )
  })

  it('folds the recent buffer into what is always sent', () => {
    expect(capturedSentence(['buffer', 'floor', 'queries'])).toBe(
      'Captured before it failed: what is always sent and the queries.',
    )
  })

  it('sets a comma before the last of three', () => {
    expect(capturedSentence(ASKED)).toBe(
      'Captured before it failed: what is always sent, the queries, and the keyword scan text.',
    )
  })

  it('names the ranked types last', () => {
    expect(capturedSentence([...ASKED, 'keyword', 'chapters'])).toBe(
      'Captured before it failed: what is always sent, the queries, the keyword scan text, ' +
        'keyword matches, and ranked chapter summaries.',
    )
  })
})

import { describe, it, expect } from 'vitest'
import type { StoryEntry, StyleReview, StyleReviewUsed } from '#lib/types/index.ts'
import {
  guidanceFor,
  narrationsSinceReview,
  newestNarration,
  responseReview,
} from './styleReviewSelection'

type PathEntry = Pick<StoryEntry, 'id' | 'type'>

/** `n1`..`nN` narrations, each after a user action `a1`..`aN`. */
function turns(count: number, prefix = 'n'): PathEntry[] {
  return Array.from({ length: count }, (_, i) => [
    { id: `a-${prefix}${i + 1}`, type: 'user_action' as const },
    { id: `${prefix}${i + 1}`, type: 'narration' as const },
  ]).flat()
}

function review(entryId: string, failed = false): StyleReview {
  const base = {
    id: `r-${entryId}`,
    storyId: 's1',
    entryId,
    overallAssessment: '',
    reviewedEntryCount: 32,
    createdAt: 0,
  }
  return failed
    ? { ...base, phrases: null, failure: 'provider down' }
    : { ...base, phrases: [], failure: null }
}

const schedule = { triggerInterval: 6, recentEntriesCount: 32 }

describe('when a review is due', () => {
  it('counts every narration when nothing has been reviewed', () => {
    expect(narrationsSinceReview(turns(4), [])).toBe(4)
  })

  it('counts from the newest review on the path', () => {
    expect(narrationsSinceReview(turns(22), [review('n10'), review('n16')])).toBe(6)
  })

  it('counts from a failed review too', () => {
    expect(narrationsSinceReview(turns(22), [review('n10'), review('n16', true)])).toBe(6)
  })

  it('counts from the earlier review when the newest one was regenerated away', () => {
    // n22 was regenerated: its review went with it, and the new narration takes its place.
    const path = [
      ...turns(21),
      { id: 'a-n22', type: 'user_action' },
      { id: 'n22b', type: 'narration' },
    ] as PathEntry[]
    expect(narrationsSinceReview(path, [review('n16'), review('n22')])).toBe(6)
  })

  it('does not count turns on another branch', () => {
    const branchA = turns(14)
    const branchB = [...turns(10), ...turns(4, 'b')]
    const reviews = [review('n10')]

    expect(narrationsSinceReview(branchB, reviews)).toBe(4)
    expect(narrationsSinceReview(branchA, reviews)).toBe(4)
  })

  it('stores a new review on the newest narration', () => {
    expect(newestNarration([...turns(3), { id: 'a-last', type: 'user_action' }])).toBe('n3')
  })
})

describe('the guidance the narrator receives', () => {
  it('uses the newest successful review on the path', () => {
    expect(guidanceFor(turns(22), [review('n10'), review('n16')], schedule)?.entryId).toBe('n16')
  })

  it('keeps the earlier guidance when the newest review failed', () => {
    expect(guidanceFor(turns(22), [review('n10'), review('n16', true)], schedule)?.entryId).toBe(
      'n10',
    )
  })

  it("does not use another branch's review", () => {
    const branchA = turns(12)
    const reviews = [review('b2')]
    expect(guidanceFor(branchA, reviews, schedule)).toBeNull()
  })

  it('inherits a review from before the fork', () => {
    const branchB = [...turns(10), ...turns(2, 'b')]
    expect(guidanceFor(branchB, [review('n10')], schedule)?.entryId).toBe('n10')
  })

  it('drops guidance more than half the reviewed window old', () => {
    expect(guidanceFor(turns(26), [review('n10')], schedule)?.entryId).toBe('n10')
    expect(guidanceFor(turns(27), [review('n10')], schedule)).toBeNull()
  })

  it('never expires guidance before a long interval comes round', () => {
    const long = { triggerInterval: 20, recentEntriesCount: 32 }
    expect(guidanceFor(turns(28), [review('n10')], long)?.entryId).toBe('n10')
  })

  it('treats a review with no phrases as clean, not as missing', () => {
    expect(guidanceFor(turns(12), [review('n6'), review('n10')], schedule)?.phrases).toEqual([])
  })
})

describe('the review the last response had', () => {
  type Recorded = Pick<StoryEntry, 'id' | 'type' | 'metadata'>

  /** `turns(count)` with `used` recorded on the last narration. */
  function recorded(count: number, used?: StyleReviewUsed): Recorded[] {
    const path: Recorded[] = turns(count).map((entry) => ({ ...entry, metadata: null }))
    const last = path.length - 1
    path[last] = { ...path[last], metadata: used ? { styleReviewUsed: used } : null }
    return path
  }
  function lastResponseReview(path: Recorded[], reviews: StyleReview[]) {
    return responseReview(path, reviews, newestNarration(path))
  }
  const applied = (entryId: string): StyleReviewUsed => ({
    status: 'applied',
    reviewId: `r-${entryId}`,
  })

  it('shows the recorded review, not one stored on the newest narration', () => {
    const result = lastResponseReview(recorded(8, applied('n2')), [review('n2'), review('n8')])
    expect(result).toMatchObject({ status: 'applied', guidance: { entryId: 'n2' } })
    expect(result).toMatchObject({ newerFailure: null })
  })

  it('shows the recorded review even after it would have expired', () => {
    const result = lastResponseReview(recorded(30, applied('n2')), [review('n2')])
    expect(result).toMatchObject({ status: 'applied', guidance: { entryId: 'n2' } })
  })

  it('gives a newer failure beside the review in effect', () => {
    const result = lastResponseReview(recorded(8, applied('n2')), [
      review('n2'),
      review('n5', true),
    ])
    expect(result).toMatchObject({ status: 'applied', newerFailure: 'provider down' })
  })

  it('gives no failure older than the review in effect', () => {
    const result = lastResponseReview(recorded(8, applied('n5')), [
      review('n2', true),
      review('n5'),
    ])
    expect(result).toMatchObject({ status: 'applied', newerFailure: null })
  })

  it('gives a failure when no review was in effect', () => {
    const result = lastResponseReview(recorded(8, { status: 'none' }), [review('n5', true)])
    expect(result).toEqual({ status: 'none', newerFailure: 'provider down' })
  })

  it('says the reviewer was off, or the prompts did not use it, and shows no review', () => {
    for (const status of ['off', 'unused'] as const) {
      expect(lastResponseReview(recorded(8, { status }), [review('n2')])).toEqual({ status })
    }
  })

  it('says the recorded review is missing when it is not loaded', () => {
    expect(lastResponseReview(recorded(8, applied('n2')), [])).toEqual({ status: 'missing' })
  })

  it('says nothing was recorded for an older narration or none at all', () => {
    expect(lastResponseReview(recorded(8), [review('n2')])).toEqual({ status: 'unrecorded' })
    expect(lastResponseReview([], [])).toEqual({ status: 'unrecorded' })
  })

  it('gives an older narration its own review, and only a failure from before it', () => {
    const path = recorded(8, applied('n6'))
    path[7] = { ...path[7], metadata: { styleReviewUsed: applied('n2') } }
    const reviews = [review('n2'), review('n4', true), review('n6')]
    expect(responseReview(path, reviews, 'n4')).toMatchObject({
      status: 'applied',
      guidance: { entryId: 'n2' },
      newerFailure: null,
    })
    expect(responseReview(path, [...reviews, review('n3', true)], 'n4')).toMatchObject({
      newerFailure: 'provider down',
    })
  })

  it('gives a turn in progress its own status, not the last narration’s', () => {
    const path = [...recorded(8, { status: 'off' }), { id: 'a9', type: 'user_action' as const }]
    const reviews = [review('n2'), review('n8', true)]
    expect(responseReview(path as Recorded[], reviews, 'n9', applied('n2'))).toMatchObject({
      status: 'applied',
      guidance: { entryId: 'n2' },
      newerFailure: 'provider down',
    })
  })
})

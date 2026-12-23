import type { StoryEntry, StyleGuidance, StyleReview } from '#lib/types/index.ts'
import { styleReviewVariables, type StylePatternVar } from '../sdk/schemas/style'

type PathEntry = Pick<StoryEntry, 'id' | 'type'>

/** The newest of `reviews` on the path and the narrations after it; all of them when none is. */
function newestOnPath<R extends StyleReview>(
  path: readonly PathEntry[],
  reviews: readonly R[],
): { review: R | null; narrationsAfter: number } {
  const byEntry = new Map(reviews.map((review) => [review.entryId, review]))
  let narrationsAfter = 0
  for (let i = path.length - 1; i >= 0; i--) {
    const review = byEntry.get(path[i].id)
    if (review) return { review, narrationsAfter }
    if (path[i].type === 'narration') narrationsAfter++
  }
  return { review: null, narrationsAfter }
}

/** Narrations since the newest review on the path, failed or not: what decides the next one. */
export function narrationsSinceReview(
  path: readonly PathEntry[],
  reviews: readonly StyleReview[],
): number {
  return newestOnPath(path, reviews).narrationsAfter
}

/** The narration a review starting now is stored on. */
export function newestNarration(path: readonly PathEntry[]): string | null {
  return path.findLast((entry) => entry.type === 'narration')?.id ?? null
}

/**
 * The newest successful review on the path, unless more narrations than
 * `max(triggerInterval, recentEntriesCount / 2)` follow it.
 */
export function guidanceFor(
  path: readonly PathEntry[],
  reviews: readonly StyleReview[],
  { triggerInterval, recentEntriesCount }: { triggerInterval: number; recentEntriesCount: number },
): StyleGuidance | null {
  const guidance = reviews.filter((review): review is StyleGuidance => review.failure === null)
  const { review, narrationsAfter } = newestOnPath(path, guidance)
  return review && narrationsAfter <= Math.max(triggerInterval, recentEntriesCount / 2)
    ? review
    : null
}

/** What the narrator got from the Style Reviewer for the last response. */
export type LastResponseReview =
  | {
      status: 'applied'
      guidance: StyleGuidance
      /** `guidance`'s phrases with the severities the narrator templates read. */
      patterns: StylePatternVar[]
      /** Why the newest review before that response failed, when it is newer than `guidance`. */
      newerFailure: string | null
    }
  | { status: 'none'; newerFailure: string | null }
  /** The recorded review is no longer loaded. */
  | { status: 'missing' }
  | { status: 'off' }
  | { status: 'unused' }
  /** The response predates the record. */
  | { status: 'unrecorded' }

/**
 * Read from the status recorded on the newest narration, not worked out again: the switch and the
 * expiry settings may have changed since. A review stored on that narration is for the response
 * after it, so the newer failure is looked for only before it.
 */
export function lastResponseReview(
  entries: readonly Pick<StoryEntry, 'id' | 'type' | 'metadata'>[],
  reviews: readonly StyleReview[],
): LastResponseReview {
  const last = entries.findLastIndex((entry) => entry.type === 'narration')
  const used = last === -1 ? undefined : entries[last].metadata?.styleReviewUsed
  if (!used) return { status: 'unrecorded' }
  if (used.status === 'off' || used.status === 'unused') return used

  const newerFailure = newestOnPath(entries.slice(0, last), reviews).review?.failure ?? null
  if (used.status === 'none') return { status: 'none', newerFailure }

  const guidance = reviews.find(
    (review): review is StyleGuidance => review.id === used.reviewId && review.failure === null,
  )
  return guidance
    ? {
        status: 'applied',
        guidance,
        patterns: styleReviewVariables(guidance).stylePatterns,
        newerFailure,
      }
    : { status: 'missing' }
}

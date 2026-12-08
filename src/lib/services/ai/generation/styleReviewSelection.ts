import type { StoryEntry, StyleGuidance, StyleReview } from '#lib/types/index.ts'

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

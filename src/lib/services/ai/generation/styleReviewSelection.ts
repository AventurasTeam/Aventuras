import type { StoryEntry, StyleGuidance, StyleReview } from '#lib/types/index.ts'

type PathEntry = Pick<StoryEntry, 'id' | 'type'>

/** The newest review whose entry is on `path`, among those `keep` accepts. */
function newestOnPath<R extends StyleReview>(
  path: readonly PathEntry[],
  reviews: readonly StyleReview[],
  keep: (review: StyleReview) => review is R,
): R | null {
  const byEntry = new Map(reviews.filter(keep).map((review) => [review.entryId, review]))
  for (let i = path.length - 1; i >= 0; i--) {
    const review = byEntry.get(path[i].id)
    if (review) return review
  }
  return null
}

const anyReview = (_review: StyleReview): _review is StyleReview => true
const isGuidance = (review: StyleReview): review is StyleGuidance => review.failure === null

/** Narrations on `path` after `entryId`; every narration on it when there is none. */
export function narrationsAfter(path: readonly PathEntry[], entryId: string | null): number {
  const from = entryId === null ? -1 : path.findIndex((entry) => entry.id === entryId)
  return path.slice(from + 1).filter((entry) => entry.type === 'narration').length
}

/** Narrations since the newest review on the path, failed or not: what decides the next one. */
export function narrationsSinceReview(
  path: readonly PathEntry[],
  reviews: readonly StyleReview[],
): number {
  return narrationsAfter(path, newestOnPath(path, reviews, anyReview)?.entryId ?? null)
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
  const guidance = newestOnPath(path, reviews, isGuidance)
  if (!guidance) return null
  const staleAfter = Math.max(triggerInterval, recentEntriesCount / 2)
  return narrationsAfter(path, guidance.entryId) <= staleAfter ? guidance : null
}

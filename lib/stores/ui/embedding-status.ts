import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

/** Each story's stale-row total. A story with none has no key, so absent and zero read alike. */
type EmbeddingStatusState = { staleByStory: Readonly<Record<string, number>> }

const INITIAL: EmbeddingStatusState = { staleByStory: {} }

const store = createStore<EmbeddingStatusState>()(() => INITIAL)

// Own keys only: a story id can't reach Object.prototype's members.
function countOf(s: EmbeddingStatusState, storyId: string): number {
  return Object.hasOwn(s.staleByStory, storyId) ? s.staleByStory[storyId] : 0
}

function without(
  counts: Readonly<Record<string, number>>,
  storyId: string,
): Record<string, number> {
  const { [storyId]: _dropped, ...rest } = counts
  return rest
}

export const embeddingStatusStore = {
  useEmbeddingStatus: <T>(selector: (s: EmbeddingStatusState) => T): T => useStore(store, selector),
  getState: (): EmbeddingStatusState => store.getState(),
  /** A zero count drops the story's key, so the map holds only stories with pending rows. */
  setStatus: (storyId: string, staleTotal: number): void =>
    store.setState((s) => {
      if (countOf(s, storyId) === staleTotal) return s
      if (staleTotal === 0) return { staleByStory: without(s.staleByStory, storyId) }
      return { staleByStory: { ...s.staleByStory, [storyId]: staleTotal } }
    }),
  /** Count only. Lint keeps it to lib/embedder-swap: `forgetEmbeddingStatus` also ends the refresh. */
  forget: (storyId: string): void =>
    store.setState((s) =>
      Object.hasOwn(s.staleByStory, storyId)
        ? { staleByStory: without(s.staleByStory, storyId) }
        : s,
    ),
  /** 0 for a story with no count and for `null` (no story open), so callers need no guard. */
  staleTotalFor: (s: EmbeddingStatusState, storyId: string | null): number =>
    storyId == null ? 0 : countOf(s, storyId),
  __reset: (): void => store.setState(INITIAL),
}

export type { EmbeddingStatusState }

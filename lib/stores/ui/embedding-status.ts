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

// Each story's newest refresh, so the most recent wins and a forgotten story's can't publish.
// Outside the state: subscribers never re-render for it. One sequence, so no stale call matches.
let requestSequence = 0
const latestRequest = new Map<string, number>()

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
  /** Starts a refresh of the story's count; its generation supersedes every earlier one. */
  beginRequest: (storyId: string): number => {
    const generation = ++requestSequence
    latestRequest.set(storyId, generation)
    return generation
  },
  /** False once a later refresh began for the story, or the story was forgotten. */
  isLatestRequest: (storyId: string, generation: number): boolean =>
    latestRequest.get(storyId) === generation,
  endRequest: (storyId: string, generation: number): void => {
    if (latestRequest.get(storyId) === generation) latestRequest.delete(storyId)
  },
  /** Drops the count and ends the refresh in flight, so it can't publish one after. */
  forget: (storyId: string): void => {
    latestRequest.delete(storyId)
    store.setState((s) =>
      Object.hasOwn(s.staleByStory, storyId)
        ? { staleByStory: without(s.staleByStory, storyId) }
        : s,
    )
  },
  /** 0 for a story with no count and for `null` (no story open), so callers need no guard. */
  staleTotalFor: (s: EmbeddingStatusState, storyId: string | null): number =>
    storyId == null ? 0 : countOf(s, storyId),
  __reset: (): void => {
    latestRequest.clear()
    store.setState(INITIAL)
  },
}

export type { EmbeddingStatusState }

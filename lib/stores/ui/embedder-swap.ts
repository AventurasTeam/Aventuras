import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

type SwapDialogState = { storyId: string; preselectModelId?: string } | null

/**
 * `cancelRequested` lives INSIDE the progress entry, not beside it: a cancel is
 * only meaningful against a staging loop that is actually running, so clearing
 * the entry necessarily clears the flag and none can outlive its run. A relabel
 * moves no vectors one by one, so it carries no counts.
 */
type SwapProgress = { storyId: string; cancelRequested: boolean } & (
  | { kind: 'reindex'; done: number; total: number }
  | { kind: 'relabel' }
)

type SwapCounts = { storyId: string; done: number; total: number }

type EmbedderSwapState = {
  dialog: SwapDialogState
  /**
   * Keyed by story because the swap lock is per-story (`runExclusive`), so two
   * stories can legitimately stage at once and must not share one run's counts
   * or its cancel flag.
   */
  progress: Record<string, SwapProgress>
  /**
   * Story whose resume prompt the user deferred with "Later". A single slot, not
   * a set: one story is in view at a time, so deferring another simply replaces
   * this one — no id can linger to suppress a prompt for a story the user came
   * back to. The marker survives regardless; deferring hides the modal, not the
   * condition.
   */
  resumeDeferredFor: string | null
  /** Session-scoped per retrieval.md; `deleteStory` prunes a deleted story's entry. */
  upgradeDeferred: ReadonlySet<string>
  /** Last staging failure per story, shown on the resume surfaces; `deleteStory` prunes it. */
  lastErrorByStory: ReadonlyMap<string, string>
}

const INITIAL: EmbedderSwapState = {
  dialog: null,
  progress: {},
  resumeDeferredFor: null,
  upgradeDeferred: new Set<string>(),
  lastErrorByStory: new Map<string, string>(),
}

const store = createStore<EmbedderSwapState>()(() => INITIAL)

/** The single named action that opens the model-swap dialog for a story. */
export function openEmbedderSwapDialog(storyId: string, preselectModelId?: string): void {
  store.setState({
    dialog: preselectModelId == null ? { storyId } : { storyId, preselectModelId },
  })
}

export const embedderSwapStore = {
  useSwap: <T>(selector: (s: EmbedderSwapState) => T): T => useStore(store, selector),
  getState: (): EmbedderSwapState => store.getState(),
  closeDialog: (): void => store.setState({ dialog: null }),
  /** This story's live run, or null — the read every consumer scopes through. */
  progressFor: (s: EmbedderSwapState, storyId: string | null): SwapProgress | null =>
    storyId == null ? null : (s.progress[storyId] ?? null),
  /** Opens a fresh run's progress entry — necessarily un-cancelled. */
  beginProgress: (storyId: string, kind: SwapProgress['kind']): void =>
    store.setState((s) => ({
      progress: {
        ...s.progress,
        [storyId]:
          kind === 'reindex'
            ? { storyId, kind, done: 0, total: 0, cancelRequested: false }
            : { storyId, kind, cancelRequested: false },
      },
    })),
  /**
   * Per-batch counts. Preserves a cancel already requested against this run; a no-op with no
   * re-index running, so a count can't open an entry nothing will clear.
   */
  setProgress: ({ storyId, done, total }: SwapCounts): void =>
    store.setState((s) => {
      const run = s.progress[storyId]
      return run?.kind === 'reindex'
        ? { progress: { ...s.progress, [storyId]: { ...run, done, total } } }
        : { progress: s.progress }
    }),
  clearProgress: (storyId: string): void =>
    store.setState((s) => {
      if (s.progress[storyId] == null) return { progress: s.progress }
      const next = { ...s.progress }
      delete next[storyId]
      return { progress: next }
    }),
  /** No-op with no run in flight — there is nothing to cancel, and nothing to leak. */
  requestCancel: (storyId: string): void =>
    store.setState((s) => {
      const run = s.progress[storyId]
      return run == null
        ? { progress: s.progress }
        : { progress: { ...s.progress, [storyId]: { ...run, cancelRequested: true } } }
    }),
  isCancelRequested: (storyId: string): boolean =>
    store.getState().progress[storyId]?.cancelRequested ?? false,
  deferResume: (storyId: string): void => store.setState({ resumeDeferredFor: storyId }),
  /** Cleared on resume/cancel so a later interruption prompts again. */
  clearDeferredResume: (): void => store.setState({ resumeDeferredFor: null }),
  clearDeferredResumeFor: (storyId: string): void =>
    store.setState((s) => ({
      resumeDeferredFor: s.resumeDeferredFor === storyId ? null : s.resumeDeferredFor,
    })),
  expireDeferredResume: (storyId: string | null, target: string | null): void =>
    store.setState((s) => ({
      resumeDeferredFor:
        s.resumeDeferredFor != null && (s.resumeDeferredFor !== storyId || target == null)
          ? null
          : s.resumeDeferredFor,
    })),
  /** "Later" on the upgrade prompt. */
  deferUpgrade: (storyId: string): void =>
    store.setState((s) =>
      s.upgradeDeferred.has(storyId)
        ? s
        : { upgradeDeferred: new Set(s.upgradeDeferred).add(storyId) },
    ),
  clearDeferredUpgradeFor: (storyId: string): void =>
    store.setState((s) => {
      if (!s.upgradeDeferred.has(storyId)) return s
      const next = new Set(s.upgradeDeferred)
      next.delete(storyId)
      return { upgradeDeferred: next }
    }),
  lastErrorFor: (s: EmbedderSwapState, storyId: string | null): string | null =>
    storyId == null ? null : (s.lastErrorByStory.get(storyId) ?? null),
  setLastError: (storyId: string, message: string): void =>
    store.setState((s) => ({
      lastErrorByStory: new Map(s.lastErrorByStory).set(storyId, message),
    })),
  clearLastError: (storyId: string): void =>
    store.setState((s) => {
      if (!s.lastErrorByStory.has(storyId)) return s
      const next = new Map(s.lastErrorByStory)
      next.delete(storyId)
      return { lastErrorByStory: next }
    }),
  __reset: (): void => store.setState(INITIAL),
}

export type { SwapProgress }

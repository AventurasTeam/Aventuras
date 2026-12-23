import type { DbCtx } from '@/lib/db'
import type { BranchRow, HubReads } from '@/lib/stores'

/** What the three hub reads answer from: each story's current branch, and every branch's story. */
export type HubStoryFixture = {
  stories: readonly { id: string; currentBranchId: string | null }[]
  branches: readonly (BranchRow & { storyId: string })[]
}

/** Stands in for `db` where the port is swapped in; the port never reads it. */
export const HUB_STORY_DB = Object.freeze({}) as unknown as DbCtx['db']

// The real read's order: `created_at`, then `id`.
function byCreation(a: BranchRow, b: BranchRow): number {
  if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/**
 * The hub store's reads answered from `fixture`, for stories, which have no database. `hold()`
 * makes every read that starts after it wait until the release it returns is called.
 */
export function createHubStoryReads(
  fixture: HubStoryFixture,
): HubReads & { hold: () => () => void } {
  let gate: Promise<void> = Promise.resolve()
  const settle = async <T>(answer: () => T): Promise<T> => {
    await gate
    return answer()
  }
  return {
    readStoryBranches: (_db, storyId) =>
      settle(() =>
        fixture.branches
          .filter((branch) => branch.storyId === storyId)
          .map(({ storyId: _storyId, ...row }) => row)
          .sort(byCreation),
      ),
    readStoryCurrentBranchId: (_db, storyId) =>
      settle(() => fixture.stories.find((story) => story.id === storyId)?.currentBranchId ?? null),
    readBranchStoryId: (_db, branchId) =>
      settle(() => fixture.branches.find((branch) => branch.id === branchId)?.storyId ?? null),
    hold: () => {
      let release: () => void = () => {}
      const held = new Promise<void>((resolve) => {
        release = resolve
      })
      gate = Promise.all([gate, held]).then(() => undefined)
      return () => release()
    },
  }
}

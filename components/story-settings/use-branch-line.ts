import { skipToken, useQuery } from '@tanstack/react-query'

import { readBranchCounts, type DbCtx } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { readStoryBranches } from '@/lib/stores'
import { attempt, messageOf } from '@/lib/thrown'

export type BranchLine =
  | { status: 'loading' }
  | { status: 'failed' }
  | {
      status: 'ready'
      /** How many branches the story has. */
      branches: number
      /** Null when the story names no branch it has. */
      current: { name: string; entries: number; chapters: number } | null
    }

export type BranchLineInput = {
  storyId: string | undefined
  /** The story's current branch, as its row names it. */
  branchId: string | null
  /** The Advanced tab is shown and the screen focused. */
  active: boolean
  db: DbCtx['db']
}

type BranchFigures = Omit<Extract<BranchLine, { status: 'ready' }>, 'status'>

async function readFigures(
  db: DbCtx['db'],
  storyId: string,
  branchId: string | null,
): Promise<BranchFigures> {
  const rows = await readStoryBranches(db, storyId)
  const current = rows.find((row) => row.id === branchId)
  if (current === undefined) return { branches: rows.length, current: null }
  const counts = await readBranchCounts(current.id, db)
  return { branches: rows.length, current: { name: current.name, ...counts } }
}

// The signal aborts once nothing waits for the read: its branch changed, or the screen has gone.
async function readOrLog(
  db: DbCtx['db'],
  storyId: string,
  branchId: string | null,
  signal: AbortSignal,
): Promise<BranchFigures> {
  const read = await attempt(() => readFigures(db, storyId, branchId))
  if (read.ok) return read.value
  if (!signal.aborted) {
    logger.error('action_layer.story_settings_branch_line_failed', {
      storyId,
      branchId,
      error: messageOf(read.error),
    })
  }
  throw read.error
}

/** The Advanced tab's branch rows. Reads the database, so the story needn't be open. */
export function useBranchLine({ storyId, branchId, active, db }: BranchLineInput): BranchLine {
  const { data, status } = useQuery({
    queryKey: ['story-branch-line', storyId, branchId],
    queryFn:
      storyId === undefined ? skipToken : ({ signal }) => readOrLog(db, storyId, branchId, signal),
    // Turns and closes move the counts while the tab is hidden, and nothing tells it.
    staleTime: 0,
    enabled: active,
  })
  if (status === 'error') return { status: 'failed' }
  return data === undefined ? { status: 'loading' } : { status: 'ready', ...data }
}

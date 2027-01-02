import { skipToken, useQuery, type QueryClient } from '@tanstack/react-query'

import { useInvalidateOnFocus } from '@/hooks/use-invalidate-on-focus'
import { storyHasTurns } from '@/lib/actions'
import type { DbCtx } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { generationStore } from '@/lib/stores'
import { messageOf } from '@/lib/thrown'

const TURNS_KEY = 'story-has-turns'

async function readLogged(storyId: string, db: DbCtx['db']): Promise<boolean> {
  try {
    return await storyHasTurns(storyId, db)
  } catch (error) {
    logger.error('action_layer.story_has_turns_failed', { storyId, error: messageOf(error) })
    throw error
  }
}

/**
 * Whether any branch of the story has a turn, read again on every focus and whenever a run or a
 * reversal settles. Null while that isn't known: the read is out or failed, or a `false` is being
 * read again.
 */
export function useStoryHasTurns(storyId: string | undefined, db: DbCtx['db']): boolean | null {
  const settleCount = generationStore.useGeneration((s) => s.settleCount)
  useInvalidateOnFocus([TURNS_KEY, storyId])
  const { data, status, isFetching } = useQuery({
    queryKey: [TURNS_KEY, storyId, settleCount],
    queryFn: storyId === undefined ? skipToken : () => readLogged(storyId, db),
    staleTime: 0,
  })
  if (status !== 'success') return null
  return data || !isFetching ? data : null
}

/** Reads it again, for a save refused over a turn the screen didn't know of. */
export function refreshStoryTurns(client: QueryClient): Promise<void> {
  return client.invalidateQueries({ queryKey: [TURNS_KEY] })
}

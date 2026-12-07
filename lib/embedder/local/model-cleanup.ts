import { logger } from '@/lib/diagnostics'
import type { EmbedderDeletePartialOutcome } from '@/types/embedder-bridge'

import { sanitizeModelDirName } from './sanitize'

// Keyed by folder, as the removal mark is: ids differing in case share one folder.
const pending = new Map<string, Set<Promise<boolean>>>()

/**
 * Runs `cleanup` (a partial folder's delete) as the model's registered cleanup, resolving whether the
 * folder is gone. Never rejects: a failure or a kept folder is logged, resolves false, and the next
 * attempt still starts. `earlier` settles once the folder's cleanups pending at registration have;
 * awaiting it orders deletes without waiting on this one.
 */
export function runModelCleanup(
  modelId: string,
  cleanup: (earlier: Promise<void>) => Promise<EmbedderDeletePartialOutcome>,
): Promise<boolean> {
  const key = sanitizeModelDirName(modelId)
  const earlier = Promise.all([...(pending.get(key) ?? [])]).then(() => {})
  const run = (async () => {
    try {
      const outcome = await cleanup(earlier)
      if (outcome === 'deleted' || outcome === 'absent') return true
      logger.warn('embedder.model_cleanup_kept', { modelId, outcome })
      return false
    } catch (err) {
      logger.warn('embedder.model_cleanup_failed', {
        modelId,
        error: err instanceof Error ? err.message : String(err),
      })
      return false
    }
  })()
  let runs = pending.get(key)
  if (runs === undefined) {
    runs = new Set()
    pending.set(key, runs)
  }
  const registered = runs
  registered.add(run)
  void run.then(() => {
    registered.delete(run)
    if (registered.size === 0 && pending.get(key) === registered) pending.delete(key)
  })
  return run
}

/** Settles once no cleanup of the model's folder is pending, a cleanup begun meanwhile included. */
export async function awaitModelCleanup(modelId: string): Promise<void> {
  const key = sanitizeModelDirName(modelId)
  for (;;) {
    const runs = pending.get(key)
    if (runs === undefined || runs.size === 0) return
    await Promise.all([...runs])
  }
}

export function __resetModelCleanupsForTest(): void {
  pending.clear()
}

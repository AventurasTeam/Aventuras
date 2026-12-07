import { logger } from '@/lib/diagnostics'

import { sanitizeModelDirName } from './sanitize'

// Keyed by folder, as the removal mark is: ids differing in case share one folder.
const pending = new Map<string, Set<Promise<void>>>()

/**
 * Runs `cleanup` (a partial folder's delete) as the model's registered cleanup and returns its
 * settlement. It never rejects: a failure is logged, and the next attempt still starts.
 * `earlier` settles once every cleanup of the folder pending at registration has; awaiting it
 * keeps deletes in registration order without waiting on this cleanup itself.
 */
export function runModelCleanup(
  modelId: string,
  cleanup: (earlier: Promise<void>) => Promise<void>,
): Promise<void> {
  const key = sanitizeModelDirName(modelId)
  const earlier = Promise.all([...(pending.get(key) ?? [])]).then(() => {})
  const run = (async () => {
    try {
      await cleanup(earlier)
    } catch (err) {
      logger.warn('embedder.model_cleanup_failed', {
        modelId,
        error: err instanceof Error ? err.message : String(err),
      })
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

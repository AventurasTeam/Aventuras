import { sanitizeModelDirName } from './sanitize'
import { EmbedderInitError } from '../types'

// Keyed by folder: a story's catalog id and a damaged row's derived id differ in case only.
const marked = new Set<string>()
const holds = new Map<string, number>()

export function isLocalModelRemovalMarked(modelId: string): boolean {
  return marked.has(sanitizeModelDirName(modelId))
}

/**
 * Counts `fn` as one call in flight on the model for its whole duration, so a remove is
 * refused until it settles; refuses outright while a remove of the model is under way.
 */
export async function withLocalModelHold<T>(modelId: string, fn: () => Promise<T>): Promise<T> {
  const key = sanitizeModelDirName(modelId)
  if (marked.has(key)) {
    throw new EmbedderInitError(`Can't use ${modelId}: a remove of this model is under way.`)
  }
  holds.set(key, (holds.get(key) ?? 0) + 1)
  try {
    return await fn()
  } finally {
    const remaining = (holds.get(key) ?? 1) - 1
    if (remaining > 0) holds.set(key, remaining)
    else holds.delete(key)
  }
}

/** The remove's side: one synchronous step that refuses while a call holds the model. */
export function tryMarkLocalModelForRemoval(
  modelId: string,
): { ok: true; release: () => void } | { ok: false; reason: 'held' | 'marked' } {
  const key = sanitizeModelDirName(modelId)
  if (marked.has(key)) return { ok: false, reason: 'marked' }
  if ((holds.get(key) ?? 0) > 0) return { ok: false, reason: 'held' }
  marked.add(key)
  let released = false
  return {
    ok: true,
    release: () => {
      // A stale handle must not clear the mark of a remove that started after it.
      if (released) return
      released = true
      marked.delete(key)
    },
  }
}

/** Test seam: clears every mark and count. */
export function __resetRemovalMarksForTest(): void {
  marked.clear()
  holds.clear()
}

import { sanitizeModelDirName } from './paths'

/**
 * In-flight downloads' abort handles, one per model folder, each with the window that began it: ids
 * differing in case only write one folder. A window's document going takes its downloads with it:
 * the dialog that would cancel them and clean up is gone.
 */
export function createDownloadAborts(): {
  /** Registers a download, aborting the model's older one; `end` once it settles. */
  begin(modelId: string, senderId: number): { signal: AbortSignal; end: () => void }
  cancel(modelId: string): void
  cancelFor(senderId: number): void
} {
  const running = new Map<string, { senderId: number; controller: AbortController }>()

  return {
    begin(modelId, senderId) {
      const folder = sanitizeModelDirName(modelId)
      // The dialog downloads a model's files in series, so a later file replaces its predecessor.
      running.get(folder)?.controller.abort()
      const entry = { senderId, controller: new AbortController() }
      running.set(folder, entry)
      return {
        signal: entry.controller.signal,
        end: () => {
          if (running.get(folder) === entry) running.delete(folder)
        },
      }
    },
    cancel(modelId) {
      running.get(sanitizeModelDirName(modelId))?.controller.abort()
    },
    cancelFor(senderId) {
      for (const entry of running.values()) {
        if (entry.senderId === senderId) entry.controller.abort()
      }
    },
  }
}

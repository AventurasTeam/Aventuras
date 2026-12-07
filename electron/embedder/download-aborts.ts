/**
 * In-flight downloads' abort handles, one per model, each with the window that began it. A window's
 * document going takes its downloads with it: the dialog that would cancel them and clean up is gone.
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
      // The dialog downloads a model's files in series, so a later file replaces its predecessor.
      running.get(modelId)?.controller.abort()
      const entry = { senderId, controller: new AbortController() }
      running.set(modelId, entry)
      return {
        signal: entry.controller.signal,
        end: () => {
          if (running.get(modelId) === entry) running.delete(modelId)
        },
      }
    },
    cancel(modelId) {
      running.get(modelId)?.controller.abort()
    },
    cancelFor(senderId) {
      for (const entry of running.values()) {
        if (entry.senderId === senderId) entry.controller.abort()
      }
    },
  }
}

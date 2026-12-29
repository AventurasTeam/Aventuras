import type { DbBridge } from '@/types/db-bridge'

/**
 * Lets the app's writes land in a story, where every one fails otherwise: `commit` stands for the
 * transaction. It lands some tasks after the press, as over IPC, when a confirm has closed and
 * handed its focus back. Returns the undo.
 */
export function installWrites(commit: () => void): () => void {
  const previous = window.aventurasDb
  const unavailable = async () => {
    throw new Error('This bridge only lands transactions')
  }
  const bridge: DbBridge = {
    query: unavailable,
    exec: unavailable,
    batch: unavailable,
    transaction: async () => {
      await new Promise((resolve) => setTimeout(resolve, 100))
      commit()
      return { ok: true }
    },
  }
  window.aventurasDb = bridge
  return () => {
    window.aventurasDb = previous
  }
}

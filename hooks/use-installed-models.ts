import { useCallback, useEffect } from 'react'

import type { InstalledModelInfo } from '@/lib/embedder'
import { refreshInstalledModels } from '@/lib/embedder-swap'
import { installedModelsStore, type InstalledModelsState } from '@/lib/stores'

export type { InstalledModelInfo } from '@/lib/embedder'
export type { InstalledModelsState } from '@/lib/stores'

/**
 * The installed local models, from the one store every surface reads. Mounting joins the
 * default scan in flight; `refresh` always scans anew. A failed listing reads as `error`,
 * never as empty. `listInstalled` is a story/test seam that refreshes the same store.
 */
export function useInstalledModels(listInstalled?: () => Promise<InstalledModelInfo[]>): {
  installed: InstalledModelInfo[] | null
  state: InstalledModelsState
  refresh: () => void
} {
  const state = installedModelsStore.useInstalledModels((s) => s)

  useEffect(() => {
    void refreshInstalledModels(listInstalled, { coalesce: true })
  }, [listInstalled])

  const refresh = useCallback(() => {
    void refreshInstalledModels(listInstalled)
  }, [listInstalled])

  return { installed: state.status === 'ready' ? state.models : null, state, refresh }
}

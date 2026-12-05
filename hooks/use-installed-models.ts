import { useCallback, useEffect, useState } from 'react'

import type { InstalledModelInfo } from '@/lib/embedder'
import { refreshInstalledModels } from '@/lib/embedder-swap'
import { installedModelsStore, type InstalledModelsState } from '@/lib/stores'

export type { InstalledModelInfo } from '@/lib/embedder'
export type { InstalledModelsState } from '@/lib/stores'

const LOADING: InstalledModelsState = { status: 'loading' }

/**
 * The installed local models, from the one store every surface reads. Mounting joins the
 * default scan in flight; `refresh` always scans anew. A failed listing reads as `error`,
 * never as empty. `listInstalled` is a story/test seam that refreshes the same store.
 */
export function useInstalledModels(listInstalled?: () => Promise<InstalledModelInfo[]>): {
  installed: readonly InstalledModelInfo[] | null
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

/**
 * The installed models as of story open number `openSeq`: each open starts a fresh scan and reads
 * `loading` until a scan begun after the open lands, so no listing from before the open answers
 * for it. A failed scan reads `error` for that open; the next open scans again. `openSeq` 0 (no
 * open yet) starts no scan.
 */
export function useInstalledModelsForOpen(
  openSeq: number,
  listInstalled?: () => Promise<InstalledModelInfo[]>,
): InstalledModelsState {
  const state = installedModelsStore.useInstalledModels((s) => s)
  const { newest, landed } = installedModelsStore.useRefreshes()
  const [open, setOpen] = useState(() => ({ openSeq, newestAtOpen: newest }))
  if (open.openSeq !== openSeq) setOpen({ openSeq, newestAtOpen: newest })

  useEffect(() => {
    if (openSeq > 0) void refreshInstalledModels(listInstalled)
  }, [openSeq, listInstalled])

  return open.openSeq === openSeq && landed > open.newestAtOpen ? state : LOADING
}

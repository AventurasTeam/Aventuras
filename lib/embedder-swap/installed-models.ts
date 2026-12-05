import { logger } from '@/lib/diagnostics'
import {
  isLocalModelRemovalMarked,
  listInstalledLocal,
  type InstalledModelInfo,
} from '@/lib/embedder'
import { installedModelsStore } from '@/lib/stores'
import { messageOf } from '@/lib/thrown'

type InstalledLister = () => Promise<InstalledModelInfo[]>

// The default lister's newest scan, which a passive mount refresh may join while it can
// still land. Every other refresh scans afresh so one begun after a delete or a write can never be overtaken.
let defaultScan: { token: number; done: Promise<void> } | null = null

async function scan(listInstalled: InstalledLister, token: number): Promise<void> {
  try {
    const models = await listInstalled()
    installedModelsStore.settleRefresh(
      token,
      models.filter((model) => !isLocalModelRemovalMarked(model.id)),
    )
  } catch (error) {
    const message = messageOf(error)
    logger.error('embedder.list_installed_failed', { error: message })
    installedModelsStore.failRefresh(token, message)
  }
}

/** Re-reads the installed local models into the store; never rejects (a failure lands as `error`). */
export function refreshInstalledModels(
  listInstalled: InstalledLister = listInstalledLocal,
  opts: { coalesce?: boolean } = {},
): Promise<void> {
  const usesDefault = listInstalled === listInstalledLocal
  if (
    opts.coalesce === true &&
    usesDefault &&
    defaultScan !== null &&
    installedModelsStore.isNewestRefresh(defaultScan.token)
  ) {
    return defaultScan.done
  }
  const token = installedModelsStore.beginRefresh()
  const done = scan(listInstalled, token)
  if (usesDefault) {
    defaultScan = { token, done }
    void done.finally(() => {
      if (defaultScan?.token === token) defaultScan = null
    })
  }
  return done
}

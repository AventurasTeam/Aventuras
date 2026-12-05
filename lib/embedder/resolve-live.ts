import type { InstalledModelInfo } from './installed'
import { isLocalModelRemovalMarked } from './local/removal-mark'
import { listInstalledLocal } from './local/runtime'
import {
  embedderBackendOf,
  resolveEmbedderConfig,
  type EmbedderAppDefaults,
  type EmbedderConfigResolution,
  type EmbedderResolveOpts,
} from './resolve-config'

/**
 * `resolveEmbedderConfig` against a fresh listing for a local backend, and against none
 * for a provider (no disk or IPC work). A folder being removed reads as not installed. A
 * failed listing rejects rather than reading as "nothing installed".
 */
export async function resolveEmbedderConfigLive(
  story: Parameters<typeof resolveEmbedderConfig>[0],
  app: EmbedderAppDefaults,
  opts: Omit<EmbedderResolveOpts, 'installedLocal'>,
  listInstalled: () => Promise<InstalledModelInfo[]> = listInstalledLocal,
): Promise<EmbedderConfigResolution> {
  if (embedderBackendOf(story, app) !== 'local') {
    return resolveEmbedderConfig(story, app, { ...opts, installedLocal: [] })
  }
  const listed = await listInstalled()
  const installedLocal = listed.filter((model) => !isLocalModelRemovalMarked(model.id))
  return resolveEmbedderConfig(story, app, { ...opts, installedLocal })
}

import { EMBEDDER_CATALOG, type CatalogModelEntry } from './catalog'
import type { InstalledModelInfo } from './installed'
import { isLocalModelRemovalMarked } from './local/removal-mark'
import { sanitizeModelDirName } from './local/sanitize'

export type InstallCollision = { kind: 'installed' } | { kind: 'catalog'; entry: CatalogModelEntry }

/**
 * What an HF-id or import install under `id` would collide with, by folder name: an install the
 * listing holds (damaged ones included) or a remove is deleting, then a catalog entry. The scan
 * lists only folders holding meta.json, so a leftover partial is no collision.
 */
export function findInstallCollision(
  id: string,
  installed: readonly InstalledModelInfo[],
): InstallCollision | null {
  const dirName = sanitizeModelDirName(id)
  if (isLocalModelRemovalMarked(id) || installed.some((model) => model.dirName === dirName)) {
    return { kind: 'installed' }
  }
  const entry = EMBEDDER_CATALOG.models.find((model) => sanitizeModelDirName(model.id) === dirName)
  return entry ? { kind: 'catalog', entry } : null
}

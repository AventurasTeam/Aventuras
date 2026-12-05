import { getCatalogEntry } from '../catalog'
import { CORE_LOCAL_FILES, type InstalledModelInfo, type ReadyInstalledModel } from '../installed'
import { sanitizeModelDirName } from '../local/sanitize'

type ParsedInstall = Extract<InstalledModelInfo, { corruptMeta: false }>

/**
 * An install of `id` whose manifest parsed: a catalog id takes the catalog's dim and files, any
 * other id 384 and the four core files. Ready unless `overrides` makes it otherwise.
 */
export function installedModel(id: string, overrides: Partial<ParsedInstall> = {}): ParsedInstall {
  const entry = getCatalogEntry(id)
  return {
    id,
    dirName: sanitizeModelDirName(id),
    sizeBytes: 1_000_000,
    corruptMeta: false,
    source: entry === undefined ? 'custom-import' : 'catalog',
    installedAt: 1_700_000_000_000,
    dim: entry?.dim ?? 384,
    files: entry === undefined ? [...CORE_LOCAL_FILES] : Object.keys(entry.files),
    missingFiles: [],
    ...overrides,
  }
}

/** `installedModel` with nothing missing, typed as the readiness guard proves it. */
export function readyInstalledModel(
  id: string,
  overrides: Partial<Omit<ReadyInstalledModel, 'missingFiles'>> = {},
): ReadyInstalledModel {
  return { ...installedModel(id, overrides), missingFiles: [] }
}

/** A folder with unusable metadata (corruptMeta), listed under the id derived from its name. */
export function corruptInstalledModel(dirName: string): InstalledModelInfo {
  return {
    id: dirName.replaceAll('--', '/'),
    dirName,
    sizeBytes: 1_000_000,
    corruptMeta: true,
    source: null,
    installedAt: null,
    dim: null,
    files: [],
    missingFiles: [],
  }
}

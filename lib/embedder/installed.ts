import { z } from 'zod'

import type {
  EmbedderInstalledFolder,
  EmbedderLastTestOutcome,
  EmbedderManifestInput,
} from '@/types/embedder-bridge'

import { getCatalogEntry } from './catalog'
import { sanitizeModelDirName } from './local/sanitize'

export const CORE_LOCAL_FILES = [
  'model.onnx',
  'config.json',
  'tokenizer.json',
  'tokenizer_config.json',
] as const

export type LocalModelSource = EmbedderManifestInput['source']

// Keyed by the source union: a new member fails to compile until it is listed here.
const LOCAL_MODEL_SOURCES = {
  catalog: 'catalog',
  'hf-id': 'hf-id',
  'custom-import': 'custom-import',
} as const satisfies { [S in LocalModelSource]: S }

export type LocalModelMeta = {
  id: string
  source: LocalModelSource
  installedAt: number
  dim: number
  files: string[]
  documentPrefix?: string
  queryPrefix?: string
}

export const localModelMetaSchema: z.ZodType<LocalModelMeta> = z.object({
  id: z.string().min(1),
  source: z.enum(LOCAL_MODEL_SOURCES),
  installedAt: z.number(),
  dim: z.number().int().positive(),
  files: z.array(z.string()),
  documentPrefix: z.string().optional(),
  queryPrefix: z.string().optional(),
})

// Exactly the two keys the pre-manifest writers stored: anything carrying a current field
// is judged as a current manifest, never backfilled over.
const legacyCuratedMetaSchema = z.object({ id: z.string(), installedAt: z.number() }).strict()

export type RuntimeEp = { ep: string; source: 'catalog' | 'user' }

const runtimeEpSchema = z.object({
  ep: z.string().min(1),
  source: z.enum(['catalog', 'user']),
})

export type LastTestOutcome = EmbedderLastTestOutcome

const lastTestSchema = z.union([
  z.object({ at: z.number(), ok: z.literal(true) }),
  z.object({ at: z.number(), ok: z.literal(false), message: z.string() }),
])

type InstalledModelBase = {
  id: string
  dirName: string
  sizeBytes: number
  runtimeEp?: RuntimeEp
  lastTest?: LastTestOutcome
}

export type InstalledModelInfo =
  | (InstalledModelBase & {
      corruptMeta: false
      source: LocalModelSource
      installedAt: number
      dim: number
      files: readonly string[]
      documentPrefix?: string
      queryPrefix?: string
      missingFiles: readonly string[]
    })
  | (InstalledModelBase & {
      corruptMeta: true
      source: null
      installedAt: null
      dim: null
      files: readonly []
      missingFiles: readonly []
    })

/** A manifest-valid install with no missing file, as `isInstalledModelReady` proves. The
 *  `missingFiles: []` member keeps the guard's false branch holding both arms. */
export type ReadyInstalledModel = Extract<InstalledModelInfo, { corruptMeta: false }> & {
  missingFiles: readonly []
}

export function parseLastTest(value: unknown): LastTestOutcome | undefined {
  const parsed = lastTestSchema.safeParse(value)
  return parsed.success ? parsed.data : undefined
}

function parseRuntimeEp(value: unknown): RuntimeEp | undefined {
  const parsed = runtimeEpSchema.safeParse(value)
  return parsed.success ? parsed.data : undefined
}

function manifestOf(meta: EmbedderInstalledFolder['meta']): LocalModelMeta | null {
  if (!meta.ok) return null
  const current = localModelMetaSchema.safeParse(meta.value)
  if (current.success) return current.data
  const legacy = legacyCuratedMetaSchema.safeParse(meta.value)
  if (!legacy.success) return null
  const entry = getCatalogEntry(legacy.data.id)
  if (!entry) return null
  return {
    id: entry.id,
    source: 'catalog',
    installedAt: legacy.data.installedAt,
    dim: entry.dim,
    files: Object.keys(entry.files),
  }
}

function deriveInstalledModel(folder: EmbedderInstalledFolder): InstalledModelInfo {
  const runtimeEp = parseRuntimeEp(folder.runtime)
  const lastTest = parseLastTest(folder.lastTest)
  const base = {
    dirName: folder.dirName,
    sizeBytes: folder.sizeBytes,
    ...(runtimeEp ? { runtimeEp } : {}),
    ...(lastTest ? { lastTest } : {}),
  }
  const meta = manifestOf(folder.meta)
  // The runtime loads a model from the folder its id names, so a manifest naming another
  // folder describes files that are never loaded from this one.
  if (!meta || sanitizeModelDirName(meta.id) !== folder.dirName) {
    return {
      ...base,
      id: folder.dirName.replaceAll('--', '/'),
      corruptMeta: true,
      source: null,
      installedAt: null,
      dim: null,
      files: [],
      missingFiles: [],
    }
  }
  const required = new Set<string>([...CORE_LOCAL_FILES, ...meta.files])
  const present = new Set(folder.fileNames)
  return {
    ...base,
    id: meta.id,
    corruptMeta: false,
    source: meta.source,
    installedAt: meta.installedAt,
    dim: meta.dim,
    files: meta.files,
    ...(meta.documentPrefix !== undefined ? { documentPrefix: meta.documentPrefix } : {}),
    ...(meta.queryPrefix !== undefined ? { queryPrefix: meta.queryPrefix } : {}),
    missingFiles: [...required].filter((name) => !present.has(name)),
  }
}

/** Each folder is derived alone: a damaged one never affects another. */
export function deriveInstalledModels(
  folders: readonly EmbedderInstalledFolder[],
): InstalledModelInfo[] {
  return folders.map(deriveInstalledModel)
}

/** Canon's readiness: a valid manifest, a positive integer dim and no missing file. */
export function isInstalledModelReady(model: InstalledModelInfo): model is ReadyInstalledModel {
  return (
    !model.corruptMeta &&
    model.missingFiles.length === 0 &&
    Number.isInteger(model.dim) &&
    model.dim > 0
  )
}

/** Exact id, or the corrupt entry in the folder `modelId` sanitizes to: its derived id (the
 *  folder name, `--` → `/`) can differ from `modelId` in case. */
export function findInstalledModel(
  installed: readonly InstalledModelInfo[],
  modelId: string,
): InstalledModelInfo | undefined {
  const dirName = sanitizeModelDirName(modelId)
  return (
    installed.find((model) => model.id === modelId) ??
    installed.find((model) => model.corruptMeta && model.dirName === dirName)
  )
}

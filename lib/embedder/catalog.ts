import { z } from 'zod'

import catalogData from './catalog-data.json'
import { isWritableSidecar } from './download/import-set'
import { PLATFORM_EXECUTION_PROVIDERS } from './execution-providers'
import { sanitizeModelDirName } from './local/sanitize'

// One entry per file rather than parallel path/hash maps: a file can't exist
// without its digest, so the download plan is total and verification can't be
// skipped by a key that's present in one map and absent from the other.
const catalogFileSchema = z
  .object({
    repoPath: z.string().min(1),
    sha256: z.string().regex(/^[0-9a-f]{64}$/, 'expected a lowercase 64-char SHA-256 digest'),
  })
  .strict()

// config.json is required because the desktop transformers.js loader reads it.
const CORE_FILE_SCHEMAS = {
  'model.onnx': catalogFileSchema,
  'config.json': catalogFileSchema,
  'tokenizer.json': catalogFileSchema,
  'tokenizer_config.json': catalogFileSchema,
}

// Any other key is a sidecar: main downloads no other name (electron/embedder/paths.ts).
const catalogFilesSchema = z
  .object(CORE_FILE_SCHEMAS)
  .catchall(catalogFileSchema)
  .superRefine((files, ctx) => {
    for (const name of Object.keys(files)) {
      if (!Object.hasOwn(CORE_FILE_SCHEMAS, name) && !isWritableSidecar(name)) {
        ctx.addIssue({
          code: 'custom',
          path: [name],
          message: `${name} is neither a core model file nor an .onnx_data sidecar`,
        })
      }
    }
  })

// Each platform's default is one its runtime runs: a typo would quietly run CPU in its place.
const catalogDefaultEpSchema = z
  .object({
    android: z.enum(PLATFORM_EXECUTION_PROVIDERS.android),
    ios: z.enum(PLATFORM_EXECUTION_PROVIDERS.ios),
    linux: z.enum(PLATFORM_EXECUTION_PROVIDERS.linux),
    macos: z.enum(PLATFORM_EXECUTION_PROVIDERS.macos),
    windows: z.enum(PLATFORM_EXECUTION_PROVIDERS.windows),
  })
  .strict()

export const catalogModelEntrySchema = z
  .object({
    id: z.string(),
    displayName: z.string(),
    shortDescription: z.string(),
    size_bytes: z.number().int().positive(),
    dim: z.number().int().positive(),
    /**
     * The tokenizer's `model_max_length`, mirrored here because the picker must show it before
     * anything is installed. Text past it is dropped at embed time, and the vector can't be told
     * apart from one whose tail was never written (retrieval.md → What gets embedded per type).
     */
    maxInputTokens: z.number().int().positive(),
    huggingfaceRevision: z.string(),
    files: catalogFilesSchema,
    default_ep: catalogDefaultEpSchema,
    tags: z.array(z.string()),
  })
  .strict()

export const embedderCatalogSchema = z
  .object({
    version: z.string(),
    models: z.array(catalogModelEntrySchema),
  })
  .strict()
  .superRefine((catalog, ctx) => {
    // getDefaultCatalogEntry picks the first match, so two defaults would make
    // the app's starting model depend on array order.
    const defaults = catalog.models.filter((model) => model.tags.includes('default'))
    if (defaults.length !== 1) {
      ctx.addIssue({
        code: 'custom',
        message: `catalog must tag exactly one model "default" (found ${defaults.length})`,
      })
    }
  })

export type CatalogModelEntry = z.infer<typeof catalogModelEntrySchema>
export type EmbedderCatalog = z.infer<typeof embedderCatalogSchema>

export const EMBEDDER_CATALOG: EmbedderCatalog = embedderCatalogSchema.parse(catalogData)

export function getCatalogEntry(id: string): CatalogModelEntry | undefined {
  return EMBEDDER_CATALOG.models.find((model) => model.id === id)
}

/** The entry whose install folder `id` names: ids that differ in case only share one folder. */
export function getCatalogEntryForFolder(id: string): CatalogModelEntry | undefined {
  const folder = sanitizeModelDirName(id)
  return EMBEDDER_CATALOG.models.find((model) => sanitizeModelDirName(model.id) === folder)
}

export function getDefaultCatalogEntry(): CatalogModelEntry {
  const defaultEntry = EMBEDDER_CATALOG.models.find((model) => model.tags.includes('default'))
  if (!defaultEntry) {
    throw new Error('EMBEDDER_CATALOG has no entry tagged "default"')
  }
  return defaultEntry
}

export function localModelMaxInputTokens(id: string): number | undefined {
  return getCatalogEntry(id)?.maxInputTokens
}

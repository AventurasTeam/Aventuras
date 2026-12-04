import { isJsonObject } from '@/lib/json-object'

/** One catalog row: its id, the window and flags its catalog published, and the id pattern's `embedding`. */
export type CatalogEntry = {
  id: string
  contextWindow?: number
  toolCalling?: boolean
  reasoning?: boolean
  structuredOutput?: boolean
  embedding?: boolean
}

// Safe integers only: the capabilities schema's int() rejects larger ones, failing the whole save.
export function asWindow(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined
}

/** max_model_len, then meta.n_ctx; positive safe integers only (architecture.md → Detection). */
export function readContextWindow(raw: Record<string, unknown>): number | undefined {
  const { meta } = raw
  return asWindow(raw.max_model_len) ?? asWindow(isJsonObject(meta) ? meta.n_ctx : undefined)
}

// OpenRouter lists the request parameters each model accepts.
function supportedParameters(raw: Record<string, unknown>): readonly string[] | undefined {
  const value = raw.supported_parameters
  return Array.isArray(value) && value.every((item) => typeof item === 'string') ? value : undefined
}

/**
 * A catalog's published tool support (architecture.md → Detection); undefined where it publishes
 * none. OpenRouter's `tools` parameter is tool calling; `tool_choice` alone is not.
 */
export function readToolCalling(raw: Record<string, unknown>): boolean | undefined {
  const parameters = supportedParameters(raw)
  if (parameters !== undefined) return parameters.includes('tools')
  const { capabilities } = raw
  const flag = isJsonObject(capabilities) ? capabilities.function_calling : undefined
  return typeof flag === 'boolean' ? flag : undefined
}

// No catalog publishes an embedding flag, so the id pattern is the embedding detection alone.
export function isEmbeddingId(id: string): boolean {
  return /embed/i.test(id)
}

// Matched against whole name parts (architecture.md → Detection), so `med` keeps an id holding
// `medium`. The compound names stand in for families whose ids fuse the part into one word.
export const NIM_EXCLUDED_PARTS: ReadonlySet<string> = new Set([
  'embed',
  'retriever',
  'bge',
  'guard',
  'shield',
  'safety',
  'gliner',
  'reward',
  'vision',
  'multimodal',
  'vl',
  'vlm',
  'nvclip',
  'paligemma',
  'kosmos',
  'deplot',
  'fuyu',
  'neva',
  'vila',
  'parse',
  'video',
  'calibration',
  'code',
  'med',
  'fin',
  'chatqa',
  'starcoder',
  'coder',
  'codellama',
  'codegemma',
  'codestral',
  'nemoretriever',
  'nemoguard',
  'shieldgemma',
  'embedqa',
])

/** False when a name part, less its trailing digits, is excluded: `starcoder2` reads as `starcoder`. */
export function nimKeepsModel(id: string): boolean {
  return !id
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .some((part) => NIM_EXCLUDED_PARTS.has(part.replace(/\d+$/, '')))
}

function compactEntry(id: string, fields: Omit<CatalogEntry, 'id'>): CatalogEntry {
  const { contextWindow, toolCalling, reasoning, structuredOutput, embedding } = fields
  return {
    id,
    ...(contextWindow !== undefined ? { contextWindow } : {}),
    ...(toolCalling !== undefined ? { toolCalling } : {}),
    ...(reasoning !== undefined ? { reasoning } : {}),
    ...(structuredOutput !== undefined ? { structuredOutput } : {}),
    ...(embedding !== undefined ? { embedding } : {}),
  }
}

/** Ids trimmed, empty ones dropped; a repeated id keeps its first entry, a later one filling only its gaps. */
export function dedupeCatalogEntries(entries: readonly CatalogEntry[]): CatalogEntry[] {
  const byId = new Map<string, CatalogEntry>()
  for (const entry of entries) {
    const id = entry.id.trim()
    if (id.length === 0) continue
    const kept = byId.get(id)
    byId.set(
      id,
      compactEntry(id, {
        contextWindow: kept?.contextWindow ?? entry.contextWindow,
        toolCalling: kept?.toolCalling ?? entry.toolCalling,
        reasoning: kept?.reasoning ?? entry.reasoning,
        structuredOutput: kept?.structuredOutput ?? entry.structuredOutput,
        embedding: kept?.embedding ?? entry.embedding,
      }),
    )
  }
  return [...byId.values()]
}

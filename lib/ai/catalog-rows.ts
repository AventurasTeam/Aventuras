import { isJsonObject } from '@/lib/json-object'

import type { ProviderType } from './provider-wire'

/** A catalog row: the window and flags its catalog published, and the id pattern's `embedding`. */
export type CatalogEntry = {
  id: string
  contextWindow?: number
  toolCalling?: boolean
  reasoning?: boolean
  structuredOutput?: boolean
  embedding?: true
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
  'rerank',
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
  'embedcode',
  'rerankqa',
])

/** False when a name part, less trailing digits, is excluded: `starcoder2` reads as `starcoder`. */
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

/** Ids trimmed, empties dropped; a repeated id keeps its first entry, later ones fill only gaps. */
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

/** The next page's cursor, and the query parameter the catalog takes it in. */
export type CatalogCursor = { param: 'after_id' | 'pageToken'; value: string }

/** One catalog page: its entries, and the next page's cursor where the catalog pages. */
export type CatalogPage = { entries: CatalogEntry[]; next?: CatalogCursor }

type RowReader = (row: Record<string, unknown>) => CatalogEntry | undefined

/** A type's deliberate filter over its read rows: a row it drops was still read. */
type RowFilter = (entry: CatalogEntry, row: Record<string, unknown>) => boolean

const GOOGLE_NAME_PREFIX = 'models/'

function flag(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

// Anthropic publishes each capability as an object holding a `supported` boolean.
function supported(capability: unknown): boolean | undefined {
  return isJsonObject(capability) ? flag(capability.supported) : undefined
}

function rowEntry(
  id: unknown,
  fields: Omit<CatalogEntry, 'id' | 'embedding'>,
): CatalogEntry | undefined {
  if (typeof id !== 'string' || id.trim().length === 0) return undefined
  return compactEntry(id, isEmbeddingId(id) ? { ...fields, embedding: true } : fields)
}

function readAnthropicRow(row: Record<string, unknown>): CatalogEntry | undefined {
  const capabilities: Record<string, unknown> = isJsonObject(row.capabilities)
    ? row.capabilities
    : {}
  return rowEntry(row.id, {
    contextWindow: asWindow(row.max_input_tokens),
    reasoning: supported(capabilities.thinking),
    structuredOutput: supported(capabilities.structured_outputs),
  })
}

function readGoogleRow(row: Record<string, unknown>): CatalogEntry | undefined {
  const { name } = row
  if (typeof name !== 'string') return undefined
  const id = name.startsWith(GOOGLE_NAME_PREFIX) ? name.slice(GOOGLE_NAME_PREFIX.length) : name
  return rowEntry(id, {
    contextWindow: asWindow(row.inputTokenLimit),
    reasoning: flag(row.thinking),
  })
}

function googleKeepsRow({ id }: CatalogEntry, row: Record<string, unknown>): boolean {
  const { supportedGenerationMethods: methods } = row
  const generates =
    methods === undefined ||
    methods === null ||
    (Array.isArray(methods) && methods.includes('generateContent'))
  // Image and TTS models list generateContent too.
  return generates && !id.includes('-image') && !id.includes('nano-banana') && !id.includes('-tts')
}

function readOpenRouterRow(row: Record<string, unknown>): CatalogEntry | undefined {
  const parameters = supportedParameters(row)
  return rowEntry(row.id, {
    contextWindow: asWindow(row.context_length),
    toolCalling: readToolCalling(row),
    reasoning: parameters?.includes('reasoning'),
    structuredOutput: parameters?.includes('structured_outputs'),
  })
}

function readNanoGptRow(row: Record<string, unknown>): CatalogEntry | undefined {
  const capabilities: Record<string, unknown> = isJsonObject(row.capabilities)
    ? row.capabilities
    : {}
  return rowEntry(row.id, {
    contextWindow: asWindow(row.context_length),
    toolCalling: flag(capabilities.tool_calling),
    reasoning: flag(capabilities.reasoning),
    structuredOutput: flag(capabilities.structured_output),
  })
}

// Local servers publish context_length as the trained maximum, so these rows never read it.
function readOpenAiRow(row: Record<string, unknown>): CatalogEntry | undefined {
  return rowEntry(row.id, {
    contextWindow: readContextWindow(row),
    toolCalling: readToolCalling(row),
  })
}

function readBareRow(row: Record<string, unknown>): CatalogEntry | undefined {
  return rowEntry(nonEmptyString(row.id) ?? row.name, {
    contextWindow: readContextWindow(row),
    toolCalling: readToolCalling(row),
  })
}

/** Null when there are rows and none reads: they aren't the type's catalog rows. */
function readRows(
  rows: readonly unknown[],
  read: RowReader,
  keeps?: RowFilter,
): CatalogEntry[] | null {
  const entries: CatalogEntry[] = []
  let anyRead = false
  for (const row of rows) {
    if (!isJsonObject(row)) continue
    const entry = read(row)
    if (entry === undefined) continue
    anyRead = true
    if (keeps === undefined || keeps(entry, row)) entries.push(entry)
  }
  return anyRead || rows.length === 0 ? entries : null
}

function pageOf(
  entries: CatalogEntry[] | null,
  param: CatalogCursor['param'],
  value: string | undefined,
): CatalogPage | null {
  if (entries === null) return null
  return value === undefined ? { entries } : { entries, next: { param, value } }
}

function rowsPage(
  rows: readonly unknown[],
  read: RowReader,
  keeps?: RowFilter,
): CatalogPage | null {
  const entries = readRows(rows, read, keeps)
  return entries === null ? null : { entries }
}

function dataPage(body: unknown, read: RowReader, keeps?: RowFilter): CatalogPage | null {
  if (!isJsonObject(body)) return null
  const { data } = body
  return Array.isArray(data) ? rowsPage(data, read, keeps) : null
}

/** One page's rows; null when the body isn't the type's catalog shape. */
export function parseCatalogPage(type: ProviderType, body: unknown): CatalogPage | null {
  switch (type) {
    case 'anthropic': {
      if (!isJsonObject(body)) return null
      const { data } = body
      if (!Array.isArray(data)) return null
      const next = body.has_more === true ? nonEmptyString(body.last_id) : undefined
      return pageOf(readRows(data, readAnthropicRow), 'after_id', next)
    }
    case 'google': {
      if (!isJsonObject(body)) return null
      // Protobuf JSON omits an empty repeated field, so an absent `models` is an empty page.
      const models = body.models ?? []
      if (!Array.isArray(models)) return null
      return pageOf(
        readRows(models, readGoogleRow, googleKeepsRow),
        'pageToken',
        nonEmptyString(body.nextPageToken),
      )
    }
    case 'openrouter':
      return dataPage(body, readOpenRouterRow)
    case 'nanogpt':
      return dataPage(body, readNanoGptRow)
    case 'nvidia-nim':
      return dataPage(body, readOpenAiRow, ({ id }) => nimKeepsModel(id))
    case 'openai':
      return dataPage(body, readOpenAiRow)
    case 'openai-compatible':
      return Array.isArray(body) ? rowsPage(body, readBareRow) : dataPage(body, readOpenAiRow)
  }
}

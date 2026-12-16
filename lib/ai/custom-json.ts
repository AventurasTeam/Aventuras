import { isJsonObject } from '@/lib/json-object'

import type { ProviderInstanceWithStub } from './types'

type ProviderTypeWithStub = ProviderInstanceWithStub['type']
type Json = Readonly<Record<string, unknown>>

// What the app's own bookkeeping reads, per wire: the prompt, the model, the stream, the tools and
// the output limit.
const CHAT_COMPLETIONS = [
  'model',
  'messages',
  'tools',
  'tool_choice',
  'stream',
  'stream_options',
  'max_tokens',
  'max_completion_tokens',
] as const
const MESSAGES = [
  'model',
  'messages',
  'system',
  'tools',
  'tool_choice',
  'stream',
  'max_tokens',
] as const
// `store: false` and the adapter's `include` carry the tool step's replay (R16).
const RESPONSES = [
  'model',
  'input',
  'instructions',
  'tools',
  'tool_choice',
  'stream',
  'max_output_tokens',
  'store',
  'include',
] as const
// Gemini's JSON reads snake_case and camelCase field names alike: each spelling is reserved, and a
// snake_case twin of an object the adapter builds goes whole, so no second config object is sent.
const GEMINI = [
  'contents',
  'systemInstruction',
  'system_instruction',
  'tools',
  'toolConfig',
  'tool_config',
  'generationConfig.maxOutputTokens',
  'generationConfig.max_output_tokens',
  'generation_config',
] as const

/** Per type, the custom JSON paths the merge drops, dotted from the body's root. */
export const RESERVED_CUSTOM_JSON_PATHS: Readonly<Record<ProviderTypeWithStub, readonly string[]>> =
  {
    anthropic: MESSAGES,
    openai: RESPONSES,
    google: GEMINI,
    openrouter: CHAT_COMPLETIONS,
    nanogpt: CHAT_COMPLETIONS,
    'nvidia-nim': CHAT_COMPLETIONS,
    'openai-compatible': CHAT_COMPLETIONS,
    // The dev stub runs on the Anthropic adapter.
    stub: MESSAGES,
  }

function hasPrefix(path: readonly string[], prefix: readonly string[]): boolean {
  return prefix.length <= path.length && prefix.every((key, i) => path[i] === key)
}

function droppedUnder(
  node: Json,
  at: readonly string[],
  reserved: readonly (readonly string[])[],
): string[] {
  return Object.entries(node).flatMap(([key, value]): string[] => {
    const path = [...at, key]
    const ahead = reserved.filter((reservedPath) => hasPrefix(reservedPath, path))
    if (ahead.length === 0) return []
    // Reserved itself, or a value that would replace the object holding a reserved path.
    if (ahead.some((reservedPath) => reservedPath.length === path.length) || !isJsonObject(value)) {
      return [path.join('.')]
    }
    return droppedUnder(value, path, ahead)
  })
}

/**
 * The dotted paths of the `customJson` entries the merge leaves out, in key order. The walk goes key
 * by key, so a root key spelled with a dot is one literal key, never a reserved path.
 */
export function droppedCustomJsonPaths(type: ProviderTypeWithStub, customJson: Json): string[] {
  return droppedUnder(
    customJson,
    [],
    RESERVED_CUSTOM_JSON_PATHS[type].map((path) => path.split('.')),
  )
}

function withoutPaths(node: Json, paths: readonly (readonly string[])[]): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(node).flatMap(([key, value]): [string, unknown][] => {
      const here = paths.filter((path) => path[0] === key)
      if (here.some((path) => path.length === 1)) return []
      if (here.length === 0) return [[key, value]]
      // Only a plain object is walked, so a longer dropped path always sits under one.
      return [
        [
          key,
          withoutPaths(
            value as Json,
            here.map((path) => path.slice(1)),
          ),
        ],
      ]
    }),
  )
}

/** `customJson` less every path `droppedCustomJsonPaths` returns. */
export function keptCustomJson(
  type: ProviderTypeWithStub,
  customJson: Json,
): Record<string, unknown> {
  // A dropped path's keys are reserved ones, and no reserved key holds a dot.
  return withoutPaths(
    customJson,
    droppedCustomJsonPaths(type, customJson).map((path) => path.split('.')),
  )
}

function deepMerge(base: Json, over: Json): Record<string, unknown> {
  const merged = new Map(Object.entries(base))
  for (const [key, value] of Object.entries(over)) {
    const current = merged.get(key)
    merged.set(
      key,
      isJsonObject(value) && isJsonObject(current) ? deepMerge(current, value) : value,
    )
  }
  return Object.fromEntries(merged)
}

/**
 * `body` with `keptCustomJson` merged over it: a plain object merges into a plain object key by key,
 * at any depth; anything else, an array or `null` included, replaces the value.
 */
export function mergeCustomJson(
  type: ProviderTypeWithStub,
  body: Json,
  customJson: Json,
): Record<string, unknown> {
  return deepMerge(body, keptCustomJson(type, customJson))
}

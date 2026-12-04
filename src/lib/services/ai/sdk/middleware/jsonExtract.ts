import type { JSONSchema7 } from 'json-schema'
import { extractJsonMiddleware, type LanguageModelMiddleware } from 'ai'
import { jsonrepair } from 'jsonrepair'
import { createLogger } from '#lib/log.ts'

const log = createLogger('JsonExtract')

type JsonRoot = 'object' | 'array'

const BRACKETS = {
  object: ['{', '}'],
  array: ['[', ']'],
} as const satisfies Record<JsonRoot, readonly [string, string]>

const THINK_BLOCK = /<think>[\s\S]*?<\/think>/g

type ResponseFormat = { type: 'text' } | { type: 'json'; schema?: unknown } | undefined

function jsonRoot(responseFormat: ResponseFormat): JsonRoot | undefined {
  if (responseFormat?.type !== 'json') return undefined
  const type = (responseFormat.schema as JSONSchema7 | undefined)?.type
  return type === 'object' || type === 'array' ? type : undefined
}

function cutToRoot(text: string, root: JsonRoot): string {
  const [open, close] = BRACKETS[root]
  const start = text.indexOf(open)
  const end = text.lastIndexOf(close)
  return start === -1 || end < start ? text : text.slice(start, end + 1)
}

/** The end of the bracketed span opening at `start`, skipping brackets inside strings. */
function spanEnd(text: string, start: number): number {
  let depth = 0
  let inString = false
  for (let i = start; i < text.length; i++) {
    const char = text[i]
    if (inString) {
      if (char === '\\') i++
      else if (char === '"') inString = false
    } else if (char === '"') inString = true
    else if (char === '{' || char === '[') depth++
    else if ((char === '}' || char === ']') && --depth === 0) return i
  }
  return -1
}

/** The first span of the root type that is already valid JSON, so prose with brackets is skipped. */
function firstParsableValue(text: string, root: JsonRoot): string | null {
  const [open] = BRACKETS[root]
  for (let start = text.indexOf(open); start !== -1; start = text.indexOf(open, start + 1)) {
    const end = spanEnd(text, start)
    if (end === -1) continue
    const candidate = text.slice(start, end + 1)
    try {
      const value: unknown = JSON.parse(candidate)
      const isArray = Array.isArray(value)
      if (root === 'array' ? isArray : !isArray && typeof value === 'object' && value !== null) {
        return candidate
      }
    } catch {
      // Not JSON on its own: try the next opening bracket.
    }
  }
  return null
}

/**
 * Strips `<think>` blocks and takes the first valid value of the expected root type; failing that,
 * cuts to the outermost one and repairs. Returns the text unchanged when nothing can be made of it,
 * so the schema check reports the model's own reply.
 */
export function cleanStructuredText(text: string, root: JsonRoot | undefined): string {
  const cleaned = extractJson(text.replace(THINK_BLOCK, ''), root) ?? text
  if (cleaned !== text) log('JSON cleaned before parsing')
  return cleaned
}

function extractJson(text: string, root: JsonRoot | undefined): string | null {
  const parsable = root ? firstParsableValue(text, root) : null
  if (parsable !== null) return parsable
  const candidates = root ? [cutToRoot(text, root), text] : [text]
  for (const candidate of candidates) {
    try {
      return jsonrepair(candidate)
    } catch (e) {
      log('jsonrepair failed:', e)
    }
  }
  return null
}

/** The SDK's JSON extractor, with a transform that knows the root type the request asks for. */
export function jsonExtractMiddleware(): LanguageModelMiddleware {
  return {
    specificationVersion: 'v4',
    wrapGenerate: (options) => {
      const root = jsonRoot(options.params.responseFormat)
      const { wrapGenerate } = extractJsonMiddleware({
        transform: (text) => cleanStructuredText(text, root),
      })
      return wrapGenerate!(options)
    },
  }
}

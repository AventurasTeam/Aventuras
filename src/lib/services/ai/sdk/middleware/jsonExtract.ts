import type { JSONSchema7 } from 'json-schema'
import type { LanguageModelMiddleware } from 'ai'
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
  const unthought = text.replace(THINK_BLOCK, '')
  const parsable = root ? firstParsableValue(unthought, root) : null
  if (parsable !== null) {
    if (parsable !== text) log('JSON cleaned before parsing')
    return parsable
  }
  const candidates = root ? [cutToRoot(unthought, root), unthought] : [unthought]
  for (const candidate of candidates) {
    try {
      const repaired = jsonrepair(candidate)
      if (repaired !== text) log('JSON cleaned before parsing')
      return repaired
    } catch (e) {
      log('jsonrepair failed:', e)
    }
  }
  return text
}

/** Cleans structured replies; reads the expected root type from the request's response format. */
export function jsonExtractMiddleware(): LanguageModelMiddleware {
  return {
    specificationVersion: 'v4',
    wrapGenerate: async ({ doGenerate, params }) => {
      const root = jsonRoot(params.responseFormat)
      const clean = (text: string) => cleanStructuredText(text, root)
      const result = await doGenerate()
      return {
        ...result,
        content: result.content.map((part) =>
          part.type === 'text' ? { ...part, text: clean(part.text) } : part,
        ),
        // Not on the V4 result type, but some providers set it and the SDK reads it first.
        ...('structuredOutputText' in result &&
          typeof result.structuredOutputText === 'string' && {
            structuredOutputText: clean(result.structuredOutputText),
          }),
      }
    },
  }
}

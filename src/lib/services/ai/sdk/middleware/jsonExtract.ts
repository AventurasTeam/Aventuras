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

const LEADING_THINK = /^\s*(?:<think>[\s\S]*?<\/think>\s*)+/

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

/**
 * Strips a leading `<think>` block, cuts to the outermost value of the expected root type, then
 * repairs. Returns the text unchanged when nothing can be made of it, so the schema check reports
 * the model's own reply.
 */
export function cleanStructuredText(text: string, root: JsonRoot | undefined): string {
  const unthought = text.replace(LEADING_THINK, '')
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

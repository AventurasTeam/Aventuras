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

const THINK_OPEN = '<think>'
const THINK_CLOSE = '</think>'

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

/** Removes complete `<think>` blocks outside any bracket, so one inside a JSON string survives. */
function stripReasoning(text: string): string {
  let out = ''
  let depth = 0
  let inString = false
  for (let i = 0; i < text.length; i++) {
    if (depth === 0 && text.startsWith(THINK_OPEN, i)) {
      const close = text.indexOf(THINK_CLOSE, i)
      if (close !== -1) {
        i = close + THINK_CLOSE.length - 1
        continue
      }
    }
    const char = text[i]
    out += char
    if (inString) {
      if (char === '\\' && i + 1 < text.length) out += text[++i]
      else if (char === '"') inString = false
    } else if (depth > 0 && char === '"') inString = true
    else if (char === '{' || char === '[') depth++
    else if ((char === '}' || char === ']') && depth > 0) depth--
  }
  return out
}

function parses(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) }
  } catch {
    return { ok: false }
  }
}

function isRoot(value: unknown, root: JsonRoot): boolean {
  return root === 'array'
    ? Array.isArray(value)
    : typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * The reply among the top-level bracketed spans; a span's children are never taken in its place.
 * Prose spans (`{3}`, `[roughly]`) are skipped; a valid span of the other type that holds values
 * of the root type is the reply in another shape and is passed whole; a span of the root type that
 * fails to parse but has nested values is the reply with a defect, and is repaired.
 */
function topLevelValue(text: string, root: JsonRoot): string | null {
  const [open] = BRACKETS[root]
  for (let start = openerFrom(text, 0); start !== -1;) {
    const end = spanEnd(text, start)
    if (end === -1) {
      start = openerFrom(text, start + 1)
      continue
    }
    const candidate = text.slice(start, end + 1)
    const parsed = parses(candidate)
    if (parsed.ok && (isRoot(parsed.value, root) || holdsRoot(parsed.value, root))) {
      return candidate
    }
    if (!parsed.ok && text[start] === open && openerFrom(candidate, 1) !== -1) {
      try {
        return jsonrepair(candidate)
      } catch (e) {
        log('jsonrepair failed:', e)
      }
    }
    start = openerFrom(text, end + 1)
  }
  return null
}

/** Whether a value of the other kind directly holds values of the requested kind. */
function holdsRoot(value: unknown, root: JsonRoot): boolean {
  if (typeof value !== 'object' || value === null) return false
  const children: unknown[] = Array.isArray(value) ? value : Object.values(value)
  return children.some((child) => isRoot(child, root))
}

function openerFrom(text: string, from: number): number {
  const found = text.slice(from).search(/[[{]/)
  return found === -1 ? -1 : from + found
}

/**
 * Strips `<think>` blocks and takes the reply among the top-level bracketed spans; failing that,
 * cuts to the outermost span of the root type and repairs. Returns the text unchanged when nothing
 * can be made of it, so the schema check reports the model's own reply.
 */
export function cleanStructuredText(text: string, root: JsonRoot | undefined): string {
  const cleaned = extractJson(stripReasoning(text), root) ?? text
  if (cleaned !== text) log('JSON cleaned before parsing')
  return cleaned
}

function extractJson(text: string, root: JsonRoot | undefined): string | null {
  const parsable = root ? topLevelValue(text, root) : null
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

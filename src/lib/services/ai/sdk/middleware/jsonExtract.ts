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

/** The balanced bracketed spans at the top level of `text`, as [start, end] pairs. */
function topLevelSpans(text: string): [number, number][] {
  const spans: [number, number][] = []
  for (let start = openerFrom(text, 0); start !== -1;) {
    const end = spanEnd(text, start)
    if (end === -1) {
      start = openerFrom(text, start + 1)
      continue
    }
    spans.push([start, end])
    start = openerFrom(text, end + 1)
  }
  return spans
}

/** Removes complete `<think>` blocks, except one inside a JSON value, such as in a string. */
function stripReasoning(text: string): string {
  const spans = topLevelSpans(text)
  const insideJson = (at: number) => spans.some(([start, end]) => start < at && at < end)
  let out = ''
  let kept = 0
  for (
    let open = text.indexOf(THINK_OPEN);
    open !== -1;
    open = text.indexOf(THINK_OPEN, open + 1)
  ) {
    if (open < kept || insideJson(open)) continue
    const close = text.indexOf(THINK_CLOSE, open + THINK_OPEN.length)
    if (close === -1) break
    out += text.slice(kept, open)
    kept = close + THINK_CLOSE.length
  }
  return out + text.slice(kept)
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
  for (const [start, end] of topLevelSpans(text)) {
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

/**
 * A reply cut off at the output token limit, repaired whole as before the cut existed: cleaning
 * would take its first complete child for it. Services that must not use a cut-off reply reject
 * it in `generateStructured`.
 */
export function repairCutOff(text: string): string {
  try {
    return jsonrepair(text)
  } catch (e) {
    log('jsonrepair failed on a cut-off reply:', e)
    return text
  }
}

/** The SDK's JSON extractor, with a transform that knows the root type the request asks for. */
export function jsonExtractMiddleware(): LanguageModelMiddleware {
  return {
    specificationVersion: 'v4',
    wrapGenerate: (options) => {
      const root = jsonRoot(options.params.responseFormat)
      let cutOff = false
      const { wrapGenerate } = extractJsonMiddleware({
        transform: (text) => (cutOff ? repairCutOff(text) : cleanStructuredText(text, root)),
      })
      return wrapGenerate!({
        ...options,
        doGenerate: async () => {
          const result = await options.doGenerate()
          cutOff = result.finishReason.unified === 'length'
          return result
        },
      })
    },
  }
}

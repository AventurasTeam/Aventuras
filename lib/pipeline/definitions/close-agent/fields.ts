import { boundVoice, clampEmbeddedText } from '@/lib/classifier'
import { cleanTerm, dedupeTerms } from '@/lib/keyword-terms'
import { boundStateText } from '@/lib/piggyback'
import { CAST_SOFT_CAPS } from '@/lib/wizard'

import { keyedReason } from './reason-key'
import { sameValue } from './tool'

/** A text field as the model sent it, and as it would be stored. */
export type SentText = { readonly sent: string; readonly bounded: string }

/** A list as sent, that list deduped, and the entries it holds, which is what would be stored. */
export type SentList = {
  readonly raw: readonly string[]
  readonly deduped: readonly string[]
  readonly entries: readonly string[]
}

export type BoundedField = 'description' | 'title' | 'voice' | 'standing' | 'condition'

/**
 * Each text as a pass bounds it, trimmed first, so updateEntity's Zod parse can't refuse it and the
 * embedder's ceiling holds (retrieval.md → What gets embedded per type).
 */
export const TEXT_BOUNDS: Readonly<Record<BoundedField, (text: string) => string>> = Object.freeze({
  description: (text: string) =>
    clampEmbeddedText({ name: '', description: text.trim() }).description,
  title: (text: string) => clampEmbeddedText({ name: text, description: '' }).name,
  voice: (text: string) => boundVoice(text.trim()),
  standing: (text: string) => boundStateText(text.trim()).text,
  condition: (text: string) => boundStateText(text.trim()).text,
})

/** A blank text reads as omitted, since a model fills optional fields; else as sent and bounded. */
export function sentText(value: string | undefined, field: BoundedField): SentText | undefined {
  if (value === undefined || value.trim() === '') return undefined
  return { sent: value, bounded: TEXT_BOUNDS[field](value) }
}

function stringList(json: string): string[] | undefined {
  try {
    const parsed: unknown = JSON.parse(json)
    return Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')
      ? parsed
      : undefined
  } catch {
    return undefined
  }
}

const BRACKETED = /^\[[\s\S]*\]$/

/**
 * A list escaped into one string, parsed with its edge quotes and brackets restored and a comma
 * after its last quoted item dropped, then again while an item unescapes. Prose with its own quotes
 * won't parse; a lone quoted entry stays whole unless bracketed; a decoded entry keeps its
 * brackets; a list of blanks holds no entry.
 */
function joinedList(entry: string, bracketed = false): string[] | undefined {
  const trimmed = entry.trim()
  const body = trimmed
    .replace(/^\[/, '')
    .replace(/\]$/, '')
    .trim()
    .replace(/"\s*,$/, '"')
  const open = body.startsWith('"') ? '' : '"'
  const close = body.endsWith('"') && !body.endsWith('\\"') ? '' : '"'
  const list = stringList(`[${open}${body}${close}]`)
  if (list === undefined) return undefined
  // An empty list restores to [""], so it reads as a list of blanks.
  if (list.every((item) => item.trim() === '')) return []
  if (list.length > 1) return list
  const [only] = list
  if (only === undefined) return undefined
  if (only === body) return bracketed ? [trimmed] : undefined
  const inBrackets = bracketed || BRACKETED.test(trimmed)
  // Each pass parses a shorter string, so this ends. An item holding a raw line break won't parse
  // again, so a bracketed one stands as decoded.
  return joinedList(only, inBrackets) ?? (inBrackets ? list : undefined)
}

const LIST_MARKER = /^(?:[-*]|\d+\.)\s+/
const BRACKET_LINE = /^[[\]],?$/

/**
 * A list entry never spans lines; a split entry drops the lines that hold only a list's bracket,
 * and its lines' list markers and trailing commas.
 */
function entryLines(entry: string): string[] {
  const lines = entry.split('\n')
  if (lines.length === 1) return lines
  return lines
    .map((line) => line.trim())
    .filter((line) => !BRACKET_LINE.test(line))
    .map((line) => line.replace(LIST_MARKER, '').replace(/,$/, ''))
}

const heldEntries = (entry: string): string[] =>
  joinedList(entry)?.flatMap(entryLines) ?? entryLines(entry)

/**
 * A list replaces the stored one whole, so an empty one reads as omitted; else as the entries it
 * holds, so the soft cap counts each one a model joined into a string, then deduped.
 */
export function sentList(value: readonly string[] | undefined): SentList | undefined {
  if (value === undefined) return undefined
  const entries = dedupeTerms(value.flatMap(heldEntries))
  return entries.length === 0 ? undefined : { raw: value, deduped: dedupeTerms(value), entries }
}

/** The stored value equals the text as sent or as bounded: a user's longer text is no change. */
export function restatedText(stored: unknown, text: SentText): boolean {
  return sameValue(stored, text.sent) || sameValue(stored, text.bounded)
}

const isStringList = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string')

/**
 * The stored list equals the list as sent, deduped or as the entries it holds, or read cleaned
 * (`cleanTerm`, blanks dropped, repeats kept) equals one of the last two, so a stored joined entry
 * or legacy spelling is no change. A stored list repeating a term by `normalizeTerm` is restated
 * only when resent verbatim: dropping a duplicate is a change.
 */
export function restatedList(stored: unknown, list: SentList): boolean {
  if ([list.raw, list.deduped, list.entries].some((sent) => sameValue(stored, sent))) return true
  if (!isStringList(stored)) return false
  const cleaned = stored.map(cleanTerm).filter((term) => term !== '')
  return sameValue(cleaned, list.deduped) || sameValue(cleaned, list.entries)
}

export type CappedList = 'traits' | 'drives' | 'agenda'
void (CAST_SOFT_CAPS satisfies Readonly<Record<CappedList, number>>)

/** Over its cap and longer than the stored list, so a row already over its cap can shrink or swap. */
export function overSoftCap(sent: readonly string[], stored: unknown, cap: number): boolean {
  const storedLength = Array.isArray(stored) ? stored.length : 0
  return sent.length > cap && sent.length > storedLength
}

/** A rule refusal's reason: the cap, and to replace rather than add. */
export function softCapReason(list: CappedList, sent?: SentList): string {
  const text = `${list} is over its soft cap of ${CAST_SOFT_CAPS[list]}: replace an entry rather than add one`
  if (sent === undefined || sent.entries.length <= sent.deduped.length)
    return keyedReason('over-soft-cap', text)
  return keyedReason(
    'over-soft-cap',
    `${text} (read as ${sent.entries.length} entries: a list joined into one string holds one entry per item)`,
  )
}

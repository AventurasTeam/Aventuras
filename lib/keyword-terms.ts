import { blankToNull, oneLine } from '@/lib/text'

/**
 * The shape every keyword term is compared under: single-spaced, lowercased, NFC. Outside `lib/retrieval` so every
 * producer of terms normalizes identically without dragging the embedder in behind it.
 */
export function normalizeTerm(s: string): string {
  return oneLine(s).toLowerCase().normalize('NFC')
}

/**
 * The one fold for a search: a row's text or the typed words as a substring match compares them.
 * `normalizeTerm`, with a word's last sigma (`ς`) read as any other, or a name's part ending in a
 * capital one finds nothing. Never a stored or a retrieval key.
 */
export function searchTerm(s: string): string {
  return normalizeTerm(s).replaceAll('ς', 'σ')
}

/** A term as stored: whitespace runs collapsed to one space, trimmed, NFC. */
export function cleanTerm(s: string): string {
  return oneLine(s).normalize('NFC')
}

/** An optional label as stored: through `cleanTerm`, null when blank. */
export function cleanLabel(s: string | null): string | null {
  return blankToNull(cleanTerm(s ?? ''))
}

/**
 * The label a save writes over `stored`, or undefined to leave the row alone. A draft still holding
 * the stored text is untouched however uncleanly it is stored; an edit counts by its clean form
 * against that text, so re-spacing a stored label is one.
 */
export function editedLabel(draft: string, stored: string | null): string | null | undefined {
  if (draft === (stored ?? '')) return undefined
  const next = cleanLabel(draft)
  if (next === stored || (next === null && cleanLabel(stored) === null)) return undefined
  return next
}

/**
 * retrieval.md → Keywords schema: longest entity or lore keyword a model may store, by `cleanTerm`.
 * Longer is dropped or refused, never cut (a name or short phrase); user terms are unbounded.
 */
export const MODEL_TERM_MAX = 120

export function modelTermFits(term: string): boolean {
  return cleanTerm(term).length <= MODEL_TERM_MAX
}

/** Terms through `cleanTerm`, one per `normalizeTerm` key, first spelling kept; blanks dropped. */
export function dedupeTerms(terms: readonly string[]): string[] {
  return newTerms([], terms)
}

/** `incoming` terms `current` lacks by `normalizeTerm`: cleaned, first spelling kept, no blanks. */
export function newTerms(current: readonly string[], incoming: readonly string[]): string[] {
  const seen = new Set(current.map(normalizeTerm))
  const added: string[] = []
  for (const term of incoming) {
    const key = normalizeTerm(term)
    if (key === '' || seen.has(key)) continue
    seen.add(key)
    added.push(cleanTerm(term))
  }
  return added
}

/** A stackable key as the prompt shows it and a transfer matches it: one line, single-spaced. */
export function foldStackableKey(raw: string): string {
  return oneLine(normalizeTerm(raw))
}

/**
 * A holder's stackables by `foldStackableKey`, summed: a row can hold "Gold" beside "gold", or a
 * key with a line break, and the balance the writer is shown must be the one a transfer debits.
 */
export function foldStackables(
  stackables: Readonly<Record<string, number>> | undefined,
): Map<string, number> {
  const folded = new Map<string, number>()
  for (const [raw, count] of Object.entries(stackables ?? {})) {
    const key = foldStackableKey(raw)
    if (key !== '' && count > 0) folded.set(key, (folded.get(key) ?? 0) + count)
  }
  return folded
}

// Tried in order. `-s` never strips a double s (`glass`); `-es` only follows a stem that takes it
// (`torch`, `box`, `potato`), so `capes` is not `cap` + `es`.
const PLURAL_ENDINGS: readonly (readonly [plural: string, singular: string, stem?: RegExp])[] = [
  ['ies', 'y'],
  ['es', '', /(?:[sxzo]|ch|sh)$/],
  ['s', ''],
]

// A folded key is trimmed and single-spaced, so its end is its last word's end.
function heldSingular(key: string, held: ReadonlySet<string>): string | undefined {
  for (const [plural, singular, stem] of PLURAL_ENDINGS) {
    if (!key.endsWith(plural) || (plural === 's' && key.endsWith('ss'))) continue
    const base = key.slice(0, -plural.length)
    if (stem !== undefined && !stem.test(base)) continue
    const candidate = base + singular
    if (held.has(candidate)) return candidate
  }
  return undefined
}

/**
 * chapter-close.md → 3c: every record folded by `foldStackables` (a blank key or a count <= 0 is
 * dropped, so a stored `{ gold: 0 }` comes back `{}`), then each plural key moved one step onto
 * the singular some record on the branch holds (`-ies` to `y`, `-es` only after s, x, z, ch, sh or
 * o, then `-s`), counts summed; a key another key folds onto stays put. Every input id gets a
 * record; an absent one comes back empty.
 */
export function normalizeStackables(
  records: ReadonlyMap<string, Readonly<Record<string, number>> | undefined>,
): Map<string, Record<string, number>> {
  const folded = new Map<string, Map<string, number>>()
  const held = new Set<string>()
  for (const [id, record] of records) {
    const keys = foldStackables(record)
    folded.set(id, keys)
    for (const key of keys.keys()) held.add(key)
  }
  const foldsTo = new Map<string, string>()
  for (const key of held) {
    const singular = heldSingular(key, held)
    if (singular !== undefined) foldsTo.set(key, singular)
  }
  // A key that receives a fold stays put, so one pass never chains buses → bus → bu.
  const receivers = new Set(foldsTo.values())
  const normalized = new Map<string, Record<string, number>>()
  for (const [id, keys] of folded) {
    const merged = new Map<string, number>()
    for (const [key, count] of keys) {
      const target = receivers.has(key) ? key : (foldsTo.get(key) ?? key)
      merged.set(target, (merged.get(target) ?? 0) + count)
    }
    normalized.set(id, Object.fromEntries(merged))
  }
  return normalized
}

/** The same keys with the same counts, in any order; an absent record reads as empty. */
export function sameStackables(
  a: Readonly<Record<string, number>> | undefined,
  b: Readonly<Record<string, number>> | undefined,
): boolean {
  const left = Object.entries(a ?? {})
  const right = b ?? {}
  return (
    left.length === Object.keys(right).length &&
    left.every(([key, count]) => Object.hasOwn(right, key) && right[key] === count)
  )
}

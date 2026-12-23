import { cleanTerm, normalizeTerm } from '@/lib/keyword-terms'

function dedupesAgainst(existing: readonly string[], candidate: string): boolean {
  const key = normalizeTerm(candidate)
  return existing.some((t) => normalizeTerm(t) === key)
}

/**
 * The chips with `candidate` added in its clean spelling (`cleanTerm`), cut to `maxTagLength`.
 * `existing` itself comes back when the candidate is blank, matches a chip by `normalizeTerm`,
 * or the chips are at `maxCount`.
 */
export function commitOne(
  existing: readonly string[],
  candidate: string,
  maxCount: number | undefined,
  maxTagLength: number | undefined,
): readonly string[] {
  const cleaned = cleanTerm(candidate)
  if (!cleaned) return existing
  // A cut can land just after the space between two words.
  const capped = maxTagLength != null ? cleaned.slice(0, maxTagLength).trimEnd() : cleaned
  if (dedupesAgainst(existing, capped)) return existing
  if (maxCount != null && existing.length >= maxCount) return existing
  return [...existing, capped]
}

/** Each candidate through `commitOne` in order, so a later one dedupes against an earlier one. */
export function commitMany(
  existing: readonly string[],
  candidates: readonly string[],
  maxCount: number | undefined,
  maxTagLength: number | undefined,
): readonly string[] {
  let next = existing
  for (const c of candidates) {
    next = commitOne(next, c, maxCount, maxTagLength)
  }
  return next
}

/** Pasted or typed text split on commas and newlines, each piece trimmed, empty pieces dropped. */
export function splitIncoming(raw: string): string[] {
  return raw
    .split(/[,\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
}

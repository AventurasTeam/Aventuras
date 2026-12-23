import { cleanTerm, normalizeTerm } from '@/lib/keyword-terms'

function dedupesAgainst(existing: readonly string[], candidate: string): boolean {
  const key = normalizeTerm(candidate)
  return existing.some((t) => normalizeTerm(t) === key)
}

/**
 * The chips with `candidate` added in its clean spelling (`cleanTerm`), cut to `maxTagLength`.
 * Null when the candidate is blank, matches a chip by `normalizeTerm`, or the chips are at
 * `maxCount`.
 */
export function commitOne(
  existing: readonly string[],
  candidate: string,
  maxCount: number | undefined,
  maxTagLength: number | undefined,
): string[] | null {
  const cleaned = cleanTerm(candidate)
  if (!cleaned) return null
  // A cut can land just after the space between two words.
  const capped = maxTagLength != null ? cleaned.slice(0, maxTagLength).trimEnd() : cleaned
  if (dedupesAgainst(existing, capped)) return null
  if (maxCount != null && existing.length >= maxCount) return null
  return [...existing, capped]
}

/**
 * Each candidate through `commitOne` in order, so a later one dedupes against an earlier one; null
 * when none commits.
 */
export function commitMany(
  existing: readonly string[],
  candidates: readonly string[],
  maxCount: number | undefined,
  maxTagLength: number | undefined,
): string[] | null {
  let next: string[] | null = null
  for (const c of candidates) {
    next = commitOne(next ?? existing, c, maxCount, maxTagLength) ?? next
  }
  return next
}

export function splitIncoming(raw: string): string[] {
  return raw
    .split(/[,\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
}

import type { ProviderCapabilities, StorySettings } from '@/lib/db'

// The story length the storage preview is quoted against; ships in the copy so
// the estimate never reads as open-ended.
export const PROJECTED_CHAPTERS = 30

// Midpoint of the 1.5-3k happenings projected for PROJECTED_CHAPTERS
// (docs/memory/retrieval.md#scale-assumptions); they dominate the embedded corpus.
const PROJECTED_ROWS = 2250

const MOBILE_MIN_DIM = 512

/** Sorted, unique rungs, strictly below a known native dim so none duplicates `Native`. */
export function dimLadder(capabilities: ProviderCapabilities | undefined): number[] {
  const nativeDim = capabilities?.embeddingDim
  // Detected rungs are a plain number[]; only an override's are schema-checked integers.
  const rungs = (capabilities?.matryoshkaDims ?? []).filter(
    (dim) => Number.isInteger(dim) && dim > 0 && (nativeDim == null || dim < nativeDim),
  )
  return [...new Set(rungs)].sort((a, b) => a - b)
}

/** What the effective-dim lever needs; `disclosureVisible` also wants a non-empty ladder. */
export type DisclosureCaps = ProviderCapabilities & {
  matryoshkaSupported: true
  embeddingDim: number
}

export function disclosureVisible(
  settings: Pick<StorySettings, 'embeddingBackend'>,
  capabilities: ProviderCapabilities | undefined,
): capabilities is DisclosureCaps {
  return (
    settings.embeddingBackend === 'provider' &&
    capabilities?.matryoshkaSupported === true &&
    capabilities.embeddingDim != null &&
    dimLadder(capabilities).length > 0
  )
}

export function suggestedDim(
  ladder: readonly number[],
  platform: 'mobile' | 'desktop',
): number | null {
  if (platform === 'desktop') return null
  const atOrAboveFloor = ladder.filter((dim) => dim >= MOBILE_MIN_DIM)
  if (atOrAboveFloor.length > 0) return Math.min(...atOrAboveFloor)
  // Every rung is below the mobile floor: the largest is the one nearest it.
  return ladder.length > 0 ? Math.max(...ladder) : null
}

export function storagePreviewBytes(dim: number): number {
  return dim * 4 * PROJECTED_ROWS
}

export type CustomDimResult =
  | { ok: true; dim: number }
  | {
      ok: false
      reason: 'empty' | 'not-integer' | 'not-positive' | 'not-below-native' | 'native-unknown'
    }

/** `nativeDim` is the model's probed `embeddingDim`; until a probe answers it, no dim is valid. */
export function validateCustomDim(raw: string, nativeDim: number | undefined): CustomDimResult {
  const trimmed = raw.trim()
  if (trimmed.length === 0) return { ok: false, reason: 'empty' }
  // Number('12.5') coerces silently, so the regex is what enforces the integer contract.
  if (!/^\d+$/.test(trimmed)) return { ok: false, reason: 'not-integer' }
  const dim = Number(trimmed)
  if (dim < 1) return { ok: false, reason: 'not-positive' }
  if (nativeDim == null) return { ok: false, reason: 'native-unknown' }
  if (dim >= nativeDim) return { ok: false, reason: 'not-below-native' }
  return { ok: true, dim }
}

/**
 * Truncation only shortens, so a dim at or above native describes nothing the embedder produces,
 * and an unprobed native can't be compared: both resolve to `null` (native).
 */
export function clampEffectiveDim(
  effectiveDim: number | null,
  nativeDim: number | undefined,
): number | null {
  if (effectiveDim == null || nativeDim == null) return null
  return effectiveDim < nativeDim ? effectiveDim : null
}

/** wizard.md → Pre-selection hierarchy: the stored dim when the model serves it, else `suggestion`. */
export function preselectedDim(
  stored: number | null | undefined,
  nativeDim: number | undefined,
  suggestion: number | null,
): number | null {
  return clampEffectiveDim(stored ?? null, nativeDim) ?? suggestion
}

export type RungParseResult =
  | { ok: true; rungs: number[] }
  | { ok: false; reason: 'empty' }
  | { ok: false; reason: 'not-integer' | 'not-positive'; token: string }
  | { ok: false; reason: 'not-below-native'; nativeDim: number; offending: number[] }

/** Positive whole rungs, deduped and sorted; with a known native dim, each strictly below it. */
export function parseMatryoshkaRungs(raw: string, nativeDim: number | undefined): RungParseResult {
  const tokens = raw.split(/[\s,]+/).filter((token) => token.length > 0)
  if (tokens.length === 0) return { ok: false, reason: 'empty' }
  const rungs: number[] = []
  for (const token of tokens) {
    // Unsafe integers fail the override schema's `.int()`, so they never reach the writer.
    if (!/^\d+$/.test(token) || !Number.isSafeInteger(Number(token))) {
      return { ok: false, reason: 'not-integer', token }
    }
    const dim = Number(token)
    if (dim < 1) return { ok: false, reason: 'not-positive', token }
    rungs.push(dim)
  }
  const unique = [...new Set(rungs)].sort((a, b) => a - b)
  if (nativeDim != null) {
    const offending = unique.filter((dim) => dim >= nativeDim)
    if (offending.length > 0) return { ok: false, reason: 'not-below-native', nativeDim, offending }
  }
  return { ok: true, rungs: unique }
}

/** The Matryoshka keys of a `CapabilityOverrideChange` (lib/actions). */
export type MatryoshkaOverrideWrite = {
  set?: { matryoshkaSupported?: boolean; matryoshkaDims?: number[] }
  remove?: ('matryoshkaSupported' | 'matryoshkaDims')[]
}

export type MatryoshkaFooterAction =
  | { kind: 'save'; enabled: true; rungs: number[] }
  | { kind: 'save'; enabled: false }
  | { kind: 'reset' } // `Reset to detected` and `Clear` write the same

/**
 * off + Save over detected-on → set { matryoshkaSupported: false }, remove ['matryoshkaDims'];
 * off + Save with nothing detected on → remove both; reset → remove both;
 * on + Save → set { matryoshkaSupported: true, matryoshkaDims: rungs }.
 */
export function planMatryoshkaWrite(
  detected: Pick<ProviderCapabilities, 'matryoshkaSupported'> | undefined,
  action: MatryoshkaFooterAction,
): MatryoshkaOverrideWrite {
  if (action.kind === 'reset') return { remove: ['matryoshkaSupported', 'matryoshkaDims'] }
  if (action.enabled) {
    return { set: { matryoshkaSupported: true, matryoshkaDims: [...action.rungs] } }
  }
  return detected?.matryoshkaSupported === true
    ? { set: { matryoshkaSupported: false }, remove: ['matryoshkaDims'] }
    : { remove: ['matryoshkaSupported', 'matryoshkaDims'] }
}

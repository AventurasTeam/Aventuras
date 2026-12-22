import { windowCopyOf } from '@/components/reader/context-window-copy'
import { cutOffCopyOf } from '@/components/reader/cut-off-copy'
import type { CallRetryError, ProviderReason } from '@/lib/ai'
import { t } from '@/lib/i18n'

declare const DedupeKeyBrand: unique symbol

/**
 * Normalized identity for list dedupe, selection, and the `(already exists)`
 * mark. Branded so the suggestion side and the already-authored side cannot be
 * built by different rules and silently stop matching — the only ways in are
 * `nameKey` and `composeKey`, both of which normalize.
 */
export type DedupeKey = string & { readonly [DedupeKeyBrand]: true }

/** The shape every list-result row renders as, regardless of what produced it. */
export type AssistListItem<P = unknown> = {
  /** Card heading; also the prompt-facing exclusion string on `Generate more`. */
  name: string
  /** Condensed one-line preview under the heading. */
  detail: string
  /**
   * Dedupe/selection identity for callers whose rows are only unique within a
   * scope (name alone is ambiguous). Falls back to the row's name when omitted.
   */
  dedupeKey?: DedupeKey
  /**
   * The producing call site's own row, carried through untouched so importing
   * does not have to reconstruct it from `name` / `detail` — those two are for
   * rendering and deduping only, and would silently drop any third field
   * (lore's `category`, and every per-kind field a cast row carries).
   * Required rather than optional: an omitted payload used to type-check and
   * only fail at import time, spreading `undefined` into the committed row.
   */
  payload: P
}

export type MarkedAssistListItem<P = unknown> = AssistListItem<P> & {
  /** Already present in the wizard's own list — checkbox renders disabled. */
  exists: boolean
}

function normalizeKey(value: string): string {
  return value.trim().toLowerCase()
}

/** Identity for rows whose name alone is unique. */
export function nameKey(name: string): DedupeKey {
  return normalizeKey(name) as DedupeKey
}

/**
 * Build a `dedupeKey` for rows whose name is only unique within a scope (e.g. a
 * cast kind). Each half is normalized separately — normalizing the joined string
 * only would leave a padded name as interior whitespace.
 */
export function composeKey(scope: string, name: string): DedupeKey {
  return `${normalizeKey(scope)}:${normalizeKey(name)}` as DedupeKey
}

/** The identity a list row dedupes, selects, and keys on. */
export function itemKey(item: Pick<AssistListItem, 'name' | 'dedupeKey'>): DedupeKey {
  return normalizeKey(item.dedupeKey ?? item.name) as DedupeKey
}

/**
 * wizard.md → Pagination on list results: `Generate more` preserves already
 * imported rows, and case-insensitive name collisions show `(already exists)`.
 */
export function markExisting<P>(
  items: readonly AssistListItem<P>[],
  existingKeys: readonly DedupeKey[],
): MarkedAssistListItem<P>[] {
  const taken = new Set<string>(existingKeys.map(normalizeKey))
  return items.map((item) => ({
    ...item,
    name: item.name.trim(),
    exists: taken.has(itemKey(item)),
  }))
}

/** Append a fresh page to the accumulated result, first-occurrence wins. */
export function mergePages<P>(
  accumulated: readonly AssistListItem<P>[],
  page: readonly AssistListItem<P>[],
): AssistListItem<P>[] {
  const seen = new Set(accumulated.map(itemKey))
  const merged = [...accumulated]
  for (const item of page) {
    const k = itemKey(item)
    if (seen.has(k)) continue
    seen.add(k)
    merged.push(item)
  }
  return merged
}

function assistWindowReason(error: Extract<CallRetryError, { tier: 'context-window' }>): string {
  const copy = windowCopyOf(error)
  // The check never refuses without a window, so there's no figure to print.
  return copy === null
    ? t('wizard:aiAssist.failureReason.unknown')
    : t(`wizard:aiAssist.contextWindow.${copy.key}`, copy.values)
}

// Exhaustive: a new reason is a type error, not a raw diagnostic in the overlay.
const PROVIDER_REASON_COPY = {
  timeout: 'wizard:aiAssist.failureReason.timeout',
  auth: 'wizard:aiAssist.failureReason.auth',
  network: 'wizard:aiAssist.failureReason.network',
  unknown: 'wizard:aiAssist.failureReason.unknown',
} as const satisfies Record<ProviderReason, string>

/** Failure-state reason, a plain sentence. No trailing period: the `failure` template adds one. */
export function assistFailureReason(error: CallRetryError): string {
  switch (error.tier) {
    case 'context-window':
      return assistWindowReason(error)
    case 'provider':
      return t(PROVIDER_REASON_COPY[error.reason])
    case 'parse':
      return t('wizard:aiAssist.failureReason.parse')
    case 'reply-cut-off': {
      const copy = cutOffCopyOf(error)
      return copy.key === 'unknown'
        ? t('wizard:aiAssist.cutOff.unknown')
        : t(`wizard:aiAssist.cutOff.${copy.key}`, { limit: copy.limit })
    }
  }
}

/** The failure's own line for the Details disclosure, where the sentence can't hold it all. */
export function assistFailureDetail(error: CallRetryError): string | undefined {
  const detail = error.tier === 'provider' || error.tier === 'parse' ? error.detail : undefined
  // A transport that rejects with undefined or '' describes as '', which has nothing to disclose.
  return detail === undefined || detail.trim() === '' ? undefined : detail
}

/** A window failure repeats: nothing in the overlay can change the prompt. */
export function assistCanRetry(error: CallRetryError): boolean {
  return error.tier !== 'context-window'
}

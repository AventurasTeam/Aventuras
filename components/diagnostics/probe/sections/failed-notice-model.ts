import type { ProbeCapturePayload } from '@/lib/db'
import { t } from '@/lib/i18n'
import { RETRIEVAL_TYPES, TYPE_OF_KIND, type RetrievalType } from '@/lib/retrieval'

import { rankedTypes } from './ranked'

export type CapturedPart = 'buffer' | 'floor' | 'queries' | 'scan' | 'keyword' | RetrievalType

/**
 * What a failed capture's sections have to show. A ranked type counts only while its pool holds a
 * row, so the notice can't promise an empty section.
 */
export function capturedParts(payload: ProbeCapturePayload): CapturedPart[] {
  const ranked = rankedTypes(payload)
  const parts: CapturedPart[] = []
  if (payload.prompt_buffer_tokens > 0) parts.push('buffer')
  if (payload.structural_floor.length > 0) parts.push('floor')
  if (payload.queries.some((query) => query.text !== '')) parts.push('queries')
  if (payload.scan_text !== '') parts.push('scan')
  // `Selected` lists the seated ones alone; a cut one shows on its type's section, once ranked.
  const shown = payload.keyword_injections.some(
    (match) => match.seated || ranked.has(TYPE_OF_KIND[match.target_kind]),
  )
  if (shown) parts.push('keyword')
  for (const type of RETRIEVAL_TYPES) {
    // Ranked over an empty pool: a story with no closed chapter.
    if (ranked.has(type) && payload.pools[type].length > 0) parts.push(type)
  }
  return parts
}

export function capturedSentence(parts: readonly CapturedPart[]): string {
  // `Selected` files the recent buffer under what is always sent.
  const named = parts.includes('floor') ? parts.filter((part) => part !== 'buffer') : [...parts]
  const words = named.map((part) => t(`diagnostics:probe.sections.failed.parts.${part}`))
  const last = words.pop()
  if (last === undefined) return t('diagnostics:probe.sections.failed.nothing')
  const list =
    words.length === 0
      ? last
      : t('diagnostics:probe.sections.failed.lastPart', {
          parts: words.join(t('diagnostics:probe.sections.failed.separator')),
          last,
        })
  return t('diagnostics:probe.sections.failed.captured', { parts: list })
}

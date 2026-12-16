import type { ProviderInstance } from '@/lib/db'

import { buildModelSections, inlineRows } from './model-sections'
import type { ProvidersLanding } from './settings-links'

export type ProvidersLandingOutcome =
  | { kind: 'open-editor'; providerId: string; modelId: string; viaViewAll: boolean }
  | { kind: 'highlight-custom-id'; providerId: string }
  | { kind: 'model-not-in-text'; providerId: string; providerName: string; modelId: string }
  | { kind: 'provider-gone' }

/**
 * Where a Providers landing goes, over the stored providers (app-settings.md → Context window →
 * Deep-link routing). `viaViewAll`: only the full list shows the row.
 */
export function resolveProvidersLanding(
  landing: ProvidersLanding,
  providers: readonly ProviderInstance[],
): ProvidersLandingOutcome {
  const provider = providers.find((candidate) => candidate.id === landing.providerId)
  if (provider === undefined) return { kind: 'provider-gone' }
  if (landing.kind === 'highlight-custom-id') {
    return { kind: 'highlight-custom-id', providerId: provider.id }
  }
  const { modelId } = landing
  const isTarget = (row: { id: string }) => row.id === modelId
  const text = buildModelSections(provider).text
  if (!text.rows.some(isTarget)) {
    return {
      kind: 'model-not-in-text',
      providerId: provider.id,
      providerName: provider.displayName,
      modelId,
    }
  }
  return {
    kind: 'open-editor',
    providerId: provider.id,
    modelId,
    viaViewAll: !inlineRows(text).some(isTarget),
  }
}

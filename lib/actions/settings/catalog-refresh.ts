import {
  CatalogFetchError,
  fetchModelCatalog,
  normalizeModelCatalog,
  PROVIDER_WIRE,
  providerBase,
  type CatalogEntry,
  type CatalogFailure,
} from '@/lib/ai'
import type { ProviderInstance } from '@/lib/db'
import { logger, redactSecretsInText } from '@/lib/diagnostics'
import { appSettingsStore } from '@/lib/stores'
import { messageOf } from '@/lib/thrown'

import { storeModelCatalog } from './catalog-store'
import type { DbCtx } from '../types'

export type CatalogRefreshResult =
  | { ok: true; count: number }
  | ({ ok: false } & CatalogFailure)
  | { ok: false; kind: 'superseded' }

function storedProvider(providerId: string): ProviderInstance | undefined {
  return appSettingsStore.getAppSettings().providers.find((p) => p.id === providerId)
}

/**
 * Fetches the stored provider's catalog and stores it through `storeModelCatalog`, with `cachedAt`
 * for an empty list too. A fetch failure writes nothing; a provider gone, or its endpoint changed,
 * before the write is `superseded`; a failed write, a stale store and a configuration error throw.
 */
export async function refreshProviderCatalog(
  providerId: string,
  ctx: DbCtx,
): Promise<CatalogRefreshResult> {
  const provider = storedProvider(providerId)
  if (provider === undefined) return { ok: false, kind: 'superseded' }

  let entries: CatalogEntry[]
  try {
    entries = await fetchModelCatalog(provider)
  } catch (err) {
    if (!(err instanceof CatalogFetchError)) throw err
    logger.warn('provider.catalog_refresh_failed', {
      providerId,
      type: provider.type,
      ...err.failure,
    })
    return { ok: false, ...err.failure }
  }

  // The endpoint read before the fetch: a list from an endpoint replaced since must not land.
  const stored = await storeModelCatalog(
    providerId,
    { endpoint: provider.endpoint, models: normalizeModelCatalog(entries), fetchedAt: Date.now() },
    ctx,
  )
  if (stored === 'endpoint-changed') return { ok: false, kind: 'superseded' }
  logger.debug('provider.catalog_refreshed', {
    providerId,
    type: provider.type,
    count: entries.length,
  })
  return { ok: true, count: entries.length }
}

// A keyless fetch of a catalog that needs a key can only fail auth.
function skipsLaunchRefresh(provider: ProviderInstance): boolean {
  if (providerBase(provider.type, provider.endpoint) === null) return true
  return provider.apiKey === '' && PROVIDER_WIRE[provider.type].catalogKey === 'required'
}

/**
 * The stored providers' catalogs one at a time in stored order, skipping a keyless provider whose
 * catalog needs a key and an OpenAI-compatible one with no endpoint; never rejects.
 */
export async function refreshCatalogsAtLaunch(ctx: DbCtx): Promise<void> {
  const ids = appSettingsStore.getAppSettings().providers.map((p) => p.id)
  for (const id of ids) {
    const provider = storedProvider(id)
    if (provider === undefined || skipsLaunchRefresh(provider)) continue
    try {
      await refreshProviderCatalog(id, ctx)
    } catch (err) {
      logger.warn('provider.catalog_refresh_failed', {
        providerId: id,
        type: provider.type,
        error: redactSecretsInText(messageOf(err)),
      })
    }
  }
}

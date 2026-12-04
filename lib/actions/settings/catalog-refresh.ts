import {
  CatalogFetchError,
  fetchModelCatalog,
  normalizeModelCatalog,
  type CatalogEntry,
  type CatalogFailureKind,
} from '@/lib/ai'
import type { ProviderInstance } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { appSettingsStore } from '@/lib/stores'

import { updateProvider } from './providers'
import type { DbCtx } from '../types'

export type CatalogRefreshResult =
  | { ok: true; count: number }
  | { ok: false; kind: CatalogFailureKind; status?: number }
  | { ok: false; kind: 'superseded' }

function storedProvider(providerId: string): ProviderInstance | undefined {
  return appSettingsStore.getAppSettings().providers.find((p) => p.id === providerId)
}

/**
 * Fetches the stored provider's catalog and stores it with `cachedAt`, an empty list included. A
 * fetch failure writes nothing; a provider gone before the write is `superseded`; a failed write
 * and a configuration error throw.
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
    const status = err.status !== undefined ? { status: err.status } : {}
    logger.warn('provider.catalog_refresh_failed', {
      providerId,
      type: provider.type,
      kind: err.kind,
      ...status,
    })
    return { ok: false, kind: err.kind, ...status }
  }

  // Re-read with no await before updateProvider, whose existence check is synchronous: a provider
  // gone by now is superseded, and a dimension probed while the fetch ran is kept.
  const current = storedProvider(providerId)
  if (current === undefined) return { ok: false, kind: 'superseded' }
  await updateProvider(
    providerId,
    { cachedModels: normalizeModelCatalog(entries, current.cachedModels), cachedAt: Date.now() },
    ctx,
  )
  logger.debug('provider.catalog_refreshed', {
    providerId,
    type: provider.type,
    count: entries.length,
  })
  return { ok: true, count: entries.length }
}

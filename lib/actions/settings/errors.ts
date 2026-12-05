/**
 * A batch committed but the store could not be re-read, so every rendered copy of App Settings is
 * stale; a guarded writer that couldn't read back its row can't tell whether its statement matched.
 * Not a failed save: the caller must not tell the user the write was lost.
 */
export class AppSettingsStaleStoreError extends Error {
  constructor() {
    super('App settings were saved but the store could not be refreshed')
    this.name = 'AppSettingsStaleStoreError'
  }
}

/** A write named a provider or profile that is no longer stored; nothing was written. */
export class AppSettingsStaleReferenceError extends Error {
  readonly missingProviderIds: readonly string[]
  readonly missingProfileIds: readonly string[]

  constructor(
    missing: { providerIds?: readonly string[]; profileIds?: readonly string[] },
    options?: { cause?: unknown },
  ) {
    super(
      `App settings no longer hold ${describeMissing(missing.providerIds ?? [], missing.profileIds ?? [])}`,
      options,
    )
    this.name = 'AppSettingsStaleReferenceError'
    this.missingProviderIds = missing.providerIds ?? []
    this.missingProfileIds = missing.profileIds ?? []
  }
}

function describeMissing(providerIds: readonly string[], profileIds: readonly string[]): string {
  const parts: string[] = []
  if (providerIds.length > 0) parts.push(`provider ${providerIds.join(', ')}`)
  if (profileIds.length > 0) parts.push(`profile ${profileIds.join(', ')}`)
  return parts.join(' and ')
}

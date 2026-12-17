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
    const providerIds = missing.providerIds ?? []
    const profileIds = missing.profileIds ?? []
    super(`App settings no longer hold ${describeMissing(providerIds, profileIds)}`, options)
    this.name = 'AppSettingsStaleReferenceError'
    this.missingProviderIds = providerIds
    this.missingProfileIds = profileIds
  }
}

function describeMissing(providerIds: readonly string[], profileIds: readonly string[]): string {
  const parts: string[] = []
  if (providerIds.length > 0) parts.push(`provider ${providerIds.join(', ')}`)
  if (profileIds.length > 0) parts.push(`profile ${profileIds.join(', ')}`)
  return parts.join(' and ')
}

/**
 * A write would leave a profile under a name another profile has, compared trimmed and ignoring
 * case; nothing was written, and the store was re-read. `names` are the refused ones as written.
 */
export class ProfileNameTakenError extends Error {
  readonly names: readonly string[]

  constructor(names: readonly string[], options?: { cause?: unknown }) {
    super(`Another profile has the name ${names.map((name) => `"${name}"`).join(', ')}`, options)
    this.name = 'ProfileNameTakenError'
    this.names = names
  }
}

/**
 * The row no longer holds what the store showed when the write was built, so the write would
 * act on something the user didn't see; nothing was written, and the store was re-read.
 */
export class AppSettingsStaleViewError extends Error {
  constructor(what: string, options?: { cause?: unknown }) {
    super(`App settings changed since the store was read: ${what}`, options)
    this.name = 'AppSettingsStaleViewError'
  }
}

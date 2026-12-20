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

/**
 * The settings row is missing, so the write's `UPDATE` matched nothing and nothing was saved: a
 * failed save, unlike `AppSettingsStaleStoreError`.
 */
export class AppSettingsNotSavedError extends Error {
  constructor() {
    super('App settings have no row, so nothing was saved')
    this.name = 'AppSettingsNotSavedError'
  }
}

/**
 * A refusal's options. `storeReloaded` is false when the store's re-read after the refusal failed;
 * it defaults to true, which also covers a refusal found in the store before any SQL, since the
 * store already shows its reason.
 */
export type RefusalOptions = { cause?: unknown; storeReloaded?: boolean }

/**
 * A write named a provider or profile that is no longer stored; nothing was written. When
 * `storeReloaded` is false the store may still hold what the row lost, so it can't show why.
 */
export class AppSettingsStaleReferenceError extends Error {
  readonly missingProviderIds: readonly string[]
  readonly missingProfileIds: readonly string[]
  readonly storeReloaded: boolean

  constructor(
    missing: { providerIds?: readonly string[]; profileIds?: readonly string[] },
    options?: RefusalOptions,
  ) {
    const providerIds = missing.providerIds ?? []
    const profileIds = missing.profileIds ?? []
    super(`App settings no longer hold ${describeMissing(providerIds, profileIds)}`, options)
    this.name = 'AppSettingsStaleReferenceError'
    this.missingProviderIds = providerIds
    this.missingProfileIds = profileIds
    this.storeReloaded = options?.storeReloaded ?? true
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
 * case; nothing was written, and the store re-read unless `storeReloaded` is false. `names` are
 * the refused ones as written.
 */
export class ProfileNameTakenError extends Error {
  readonly names: readonly string[]
  readonly storeReloaded: boolean

  constructor(names: readonly string[], options?: RefusalOptions) {
    super(`Another profile has the name ${names.map((name) => `"${name}"`).join(', ')}`, options)
    this.name = 'ProfileNameTakenError'
    this.names = names
    this.storeReloaded = options?.storeReloaded ?? true
  }
}

/**
 * The row no longer holds what the store showed when the write was built, so the write would
 * act on something the user didn't see; nothing was written, and the store re-read unless
 * `storeReloaded` is false.
 */
export class AppSettingsStaleViewError extends Error {
  readonly storeReloaded: boolean

  constructor(what: string, options?: RefusalOptions) {
    super(`App settings changed since the store was read: ${what}`, options)
    this.name = 'AppSettingsStaleViewError'
    this.storeReloaded = options?.storeReloaded ?? true
  }
}

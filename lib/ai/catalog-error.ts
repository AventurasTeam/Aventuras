export type CatalogFailureKind = 'auth' | 'timeout' | 'network' | 'http'

/** A catalog fetch's failure; its message and fields never hold the request URL, which can carry a key. */
export class CatalogFetchError extends Error {
  readonly kind: CatalogFailureKind
  readonly status: number | undefined

  constructor(kind: CatalogFailureKind, status?: number) {
    super(`Model catalog fetch failed: ${kind}${status !== undefined ? ` ${status}` : ''}`)
    this.name = 'CatalogFetchError'
    this.kind = kind
    this.status = status
  }
}

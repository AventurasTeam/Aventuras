/** A catalog fetch's failure: `auth` and `http` carry the status, `timeout` and `network` none. */
export type CatalogFailure =
  | { kind: 'auth' | 'http'; status: number }
  | { kind: 'timeout' | 'network' }

export type CatalogFailureKind = CatalogFailure['kind']

export function isAuthStatus(status: number): boolean {
  return status === 401 || status === 403
}

/** A catalog fetch's failure; its message and fields never hold the URL, which can carry a key. */
export class CatalogFetchError extends Error {
  readonly failure: CatalogFailure

  constructor(kind: 'auth' | 'http', status: number)
  constructor(kind: 'timeout' | 'network')
  constructor(...args: [kind: 'auth' | 'http', status: number] | [kind: 'timeout' | 'network']) {
    const failure: CatalogFailure =
      args.length === 2 ? { kind: args[0], status: args[1] } : { kind: args[0] }
    super(`Model catalog fetch failed: ${args.join(' ')}`)
    this.name = 'CatalogFetchError'
    this.failure = failure
  }

  get kind(): CatalogFailureKind {
    return this.failure.kind
  }

  get status(): number | undefined {
    return 'status' in this.failure ? this.failure.status : undefined
  }
}

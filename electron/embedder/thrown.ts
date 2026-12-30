/** A thrown value's message: an `Error`'s own `message`, anything else stringified. */
export function messageOf(error: unknown): string {
  // eslint-disable-next-line no-restricted-syntax -- electron/ compiles apart from lib/thrown, so this is its copy
  return error instanceof Error ? error.message : String(error)
}

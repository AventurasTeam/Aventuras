/** A thrown value's message: an `Error`'s own `message`, anything else stringified. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

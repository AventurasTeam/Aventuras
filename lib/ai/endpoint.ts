/**
 * The endpoint every comparison reads: trimmed, trailing slashes stripped, a missing one empty
 * (architecture.md → The window figure).
 */
export function normalizeEndpoint(endpoint: string | undefined): string {
  return (endpoint ?? '').trim().replace(/\/+$/, '')
}

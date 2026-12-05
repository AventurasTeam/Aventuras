/**
 * The endpoint every JS-side comparison reads: trimmed, trailing slashes stripped, missing → empty
 * (architecture.md → The window figure). The SQL guards deliberately compare the raw stored value.
 */
export function normalizeEndpoint(endpoint: string | undefined): string {
  return (endpoint ?? '').trim().replace(/\/+$/, '')
}

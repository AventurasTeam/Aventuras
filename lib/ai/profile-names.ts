/** Profile names compare trimmed and ignoring case; whitespace alone is an empty name. */
export function sameProfileName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

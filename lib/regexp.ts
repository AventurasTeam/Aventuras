/** `text` as a RegExp source that matches it literally. Import-free, so `e2e/` can load it. */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

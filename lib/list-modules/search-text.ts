import { searchTerm } from '@/lib/keyword-terms'

/**
 * Whether a field holds the typed search; a blank one matches every row. `searchTerm` normalizes
 * like retrieval does, so a retrieval match is always a search match too.
 */
export function fieldsMatch(
  fields: readonly (string | null | undefined)[],
  search: string,
): boolean {
  const needle = searchTerm(search)
  return (
    needle === '' || fields.some((field) => field != null && searchTerm(field).includes(needle))
  )
}

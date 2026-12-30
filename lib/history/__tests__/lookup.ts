/** A host lookup over literals: null for a key the map lacks. */
export const lookup =
  (map: Readonly<Record<string, string>>) =>
  (key: string): string | null =>
    Object.hasOwn(map, key) ? map[key] : null

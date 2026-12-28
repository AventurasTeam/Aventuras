import type { DiscoveryCard } from './types'

/** Two sources can issue the same card id. */
export function cardKey(card: DiscoveryCard): string {
  return `${card.source}:${card.id}`
}

/**
 * Joins card lists, keeping the first of any repeats. Providers don't guarantee unique ids
 * (RisuRealm has returned the same card twice in one response), and a duplicate `{#each}` key
 * takes down the whole app with a 500 page.
 */
export function mergeCards(...lists: DiscoveryCard[][]): DiscoveryCard[] {
  const byKey = new Map<string, DiscoveryCard>()
  for (const card of lists.flat()) {
    const key = cardKey(card)
    if (!byKey.has(key)) byKey.set(key, card)
  }
  return [...byKey.values()]
}

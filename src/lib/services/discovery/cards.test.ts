import { describe, expect, it } from 'vitest'
import { cardKey, mergeCards } from './cards'
import type { DiscoveryCard } from './types'

function card(source: string, id: string, name = id): DiscoveryCard {
  return {
    id,
    name,
    creator: '',
    description: '',
    avatarUrl: '',
    tags: [],
    source,
    type: 'character',
    nsfw: false,
  }
}

describe('mergeCards', () => {
  it('drops the card RisuRealm returns twice for "goblin"', () => {
    // From RisuRealm's "goblin" results, 2026-12-25.
    const v102 = card(
      'risu_realm',
      'f3287dbf21276793fd8fccf4931bbf984d0fe9349ca5e684c12e80f8f2565e14',
      'Goblin slayer simulator V1.02',
    )
    const v101 = card(
      'risu_realm',
      '77a7f93f7619590d0b47b42ce14694866f6f1bd04e6f9aff7199ba73f3cba7de',
      'Goblin slayer simulator V1.01',
    )
    const original = card(
      'risu_realm',
      '5a8ddd73d9de3c7afa92c434149fca16319ef01d4f1f621349bfa861497873ad',
      'Goblin slayer simulator',
    )

    expect(mergeCards([v102, v101, { ...v101 }, original])).toEqual([v102, v101, original])
  })

  it('keeps the first copy when repeats differ', () => {
    const merged = mergeCards([card('chub', 'a', 'first'), card('chub', 'a', 'second')])

    expect(merged.map((c) => c.name)).toEqual(['first'])
  })

  it('drops a card repeated on a later page', () => {
    const merged = mergeCards(
      [card('chub', 'a'), card('chub', 'b')],
      [card('chub', 'b'), card('chub', 'c')],
    )

    expect(merged.map((c) => c.id)).toEqual(['a', 'b', 'c'])
  })

  it('keeps cards from different sources that share an id, under distinct keys', () => {
    const merged = mergeCards([card('chub', '1'), card('wyvern', '1')])

    expect(merged).toHaveLength(2)
    expect(new Set(merged.map(cardKey)).size).toBe(2)
  })
})

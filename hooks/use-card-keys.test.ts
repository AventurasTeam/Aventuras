import { describe, expect, it } from 'vitest'

import { inShownOrder, matchCards, placeAfterReset, type Card, type CardRow } from './use-card-keys'

const row = (slot: string, id: string | null, link: string): CardRow => ({ slot, id, link })

// Each step is the list as one render holds it.
function keysThrough(...steps: CardRow[][]): string[][] {
  let cards: Card[] = []
  return steps.map((rows) => {
    cards = matchCards(cards, rows)
    return cards.map((card) => card.key)
  })
}

describe('matchCards', () => {
  it('keeps a new card’s key as the save of its row brings an id', () => {
    const [, added, saved] = keysThrough(
      [row('s1', null, '')],
      [row('s1', null, 'kael')],
      [row('s2', 'h1', 'kael')],
    )
    expect(added).toEqual(['s1'])
    expect(saved).toEqual(['s1'])
  })

  it('follows what a card links to, where a save gave its old row to a card added after it', () => {
    const [, edited, saved] = keysThrough(
      [row('s1', 'h1', 'zed')],
      [row('s1', 'h1', 'mira'), row('s2', null, 'zed')],
      [row('s3', 'h1', 'zed'), row('s4', 'h2', 'mira')],
    )
    expect(saved).toEqual([edited![1], edited![0]])
  })

  it('keeps it through a reset that stores nothing yet', () => {
    const [, again] = keysThrough([row('s1', null, 'kael')], [row('s2', null, 'kael')])
    expect(again).toEqual(['s1'])
  })

  it('tells two new cards apart, whatever order the stored rows come in', () => {
    const [, saved] = keysThrough(
      [row('s1', null, 'kael'), row('s2', null, 'mira')],
      [row('s3', 'h2', 'mira'), row('s4', 'h1', 'kael')],
    )
    expect(saved).toEqual(['s2', 's1'])
  })

  it('gives a new card beside a removed one a key of its own', () => {
    const [, removed, added, saved] = keysThrough(
      [row('s1', 'h1', 'kael')],
      [],
      [row('s2', null, 'mira')],
      [row('s3', 'h2', 'mira')],
    )
    expect(removed).toEqual([])
    expect(added).toEqual(['s2'])
    expect(saved).toEqual(['s2'])
  })

  it('leaves committed rows their own when a patch adds or removes one', () => {
    const [first, added, dropped] = keysThrough(
      [row('s1', 'h1', 'kael'), row('s2', 'h2', 'mira')],
      [row('s3', 'h0', 'watch'), row('s4', 'h1', 'kael'), row('s5', 'h2', 'mira')],
      [row('s6', 'h0', 'watch'), row('s7', 'h2', 'mira')],
    )
    expect(first).toEqual(['h1', 'h2'])
    expect(added).toEqual(['h0', 'h1', 'h2'])
    expect(dropped).toEqual(['h0', 'h2'])
  })

  it('keeps the key as a card’s link changes and as that stores a new row', () => {
    const [, picked, saved] = keysThrough(
      [row('s1', 'h1', 'kael')],
      [row('s1', 'h1', 'mira')],
      [row('s2', 'h9', 'mira')],
    )
    expect(picked).toEqual(['h1'])
    expect(saved).toEqual(['h1'])
  })

  it('keeps a committed card through a discard of its changed link', () => {
    const [, , discarded] = keysThrough(
      [row('s1', 'h1', 'kael')],
      [row('s1', 'h1', 'mira')],
      [row('s2', 'h1', 'kael')],
    )
    expect(discarded).toEqual(['h1'])
  })

  it('keeps unpicked cards in order through a reset', () => {
    const [, again] = keysThrough(
      [row('s1', null, ''), row('s2', null, '')],
      [row('s3', null, ''), row('s4', null, '')],
    )
    expect(again).toEqual(['s1', 's2'])
  })

  it('drops the removed one of two unpicked cards, not the other', () => {
    const [, left] = keysThrough([row('s1', null, ''), row('s2', null, '')], [row('s2', null, '')])
    expect(left).toEqual(['s2'])
  })

  it('never hands two cards one key when a stored id comes back beside its old card', () => {
    const [, , both] = keysThrough(
      [row('s1', 'h1', 'kael')],
      [row('s2', 'h9', 'kael')],
      [row('s3', 'h9', 'kael'), row('s4', 'h1', 'mira')],
    )
    expect(both).toEqual(['h1', 's4'])
  })
})

describe('placeAfterReset', () => {
  const now = (id: string | null, link: string) => ({ id, link })
  const drawn = (...rows: CardRow[]) => matchCards([], rows)

  it('finds a card by its stored id, then by its link', () => {
    const cards = drawn(row('s1', 'h1', 'kael'), row('s2', null, 'mira'))
    const sorted = [now('h2', 'mira'), now('h1', 'kael')]
    expect(placeAfterReset(cards, 'h1', sorted)).toBe(1)
    expect(placeAfterReset(cards, 's2', sorted)).toBe(0)
  })

  it('says a card whose row went is gone', () => {
    const cards = drawn(row('s1', 'h1', 'kael'), row('s2', 'h2', 'mira'))
    expect(placeAfterReset(cards, 'h1', [now('h2', 'mira')])).toBe(-1)
  })

  it('tells unpicked cards apart by their order, and by nothing once their number changed', () => {
    const cards = drawn(row('s1', null, ''), row('s2', null, ''))
    expect(placeAfterReset(cards, 's2', [now('h1', 'kael'), now(null, ''), now(null, '')])).toBe(2)
    expect(placeAfterReset(cards, 's2', [now(null, '')])).toBe(-1)
    expect(placeAfterReset(cards, 's1', [now(null, '')])).toBe(-1)
  })
})

describe('inShownOrder', () => {
  const order = (next: string[], shown: string[]) => inShownOrder(next, shown, (name) => name)

  it('keeps the order shown, whatever order the rows come in', () => {
    expect(order(['bran', 'mira', 'vorne'], ['mira', 'vorne', 'bran'])).toEqual([
      'mira',
      'vorne',
      'bran',
    ])
  })

  it('puts what was not shown at the end, in the order it came, and drops what is gone', () => {
    expect(order(['anya', 'bran', 'vorne', 'zed'], ['vorne', 'mira'])).toEqual([
      'vorne',
      'anya',
      'bran',
      'zed',
    ])
  })

  it('finds a stored row by its id where the shown one links elsewhere by now', () => {
    const at = (id: string | null, link: string) => ({ id, link })
    const next = [at('1', 'bran'), at('2', 'mira'), at('3', 'sage')]
    const shown = [at('2', 'vorne'), at(null, 'sage'), at('1', 'bran')]

    const arranged = inShownOrder(
      next,
      shown,
      (r) => r.link,
      (r) => r.id,
    )

    expect(arranged.map((r) => r.id)).toEqual(['2', '3', '1'])
  })

  it('goes by the link first, as a save can give a repicked card’s row to one added after it', () => {
    const at = (id: string | null, link: string) => ({ id, link })
    const next = [at('1', 'zed'), at('2', 'mira')]
    const shown = [at('1', 'mira'), at(null, 'zed')]

    const arranged = inShownOrder(
      next,
      shown,
      (r) => r.link,
      (r) => r.id,
    )

    expect(arranged.map((r) => r.link)).toEqual(['mira', 'zed'])
  })
})

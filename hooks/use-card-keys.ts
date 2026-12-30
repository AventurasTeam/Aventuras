import { useState } from 'react'

export type CardRow = {
  /** The form's id for the row: kept through appends and removals, new at every reset. */
  slot: string
  /** The stored row's id, or null for one not stored yet. */
  id: string | null
  /** What the row links to, one card to a value in its list; '' while unpicked. */
  link: string
}

export type Card = CardRow & { key: string }

// Tried in this order, each over every row still without a card.
const SAME_CARD: readonly ((card: Card, row: CardRow) => boolean)[] = [
  (card, row) => card.slot === row.slot,
  (card, row) => row.id !== null && card.id === row.id,
  (card, row) => row.link !== '' && card.link === row.link,
  // Unpicked rows are never stored, so a reset hands them back in order.
  (card, row) => card.id === null && card.link === '' && row.id === null && row.link === '',
]

export function matchCards(previous: readonly Card[], rows: readonly CardRow[]): Card[] {
  const free = [...previous]
  const found = new Map<CardRow, Card>()
  for (const same of SAME_CARD) {
    for (const row of rows) {
      if (found.has(row)) continue
      const at = free.findIndex((card) => same(card, row))
      if (at < 0) continue
      found.set(row, free[at]!)
      free.splice(at, 1)
    }
  }
  const used = new Set(previous.map((card) => card.key))
  return rows.map((row) => {
    const own = row.id ?? row.slot
    return { ...row, key: found.get(row)?.key ?? (used.has(own) ? row.slot : own) }
  })
}

const sameRows = (cards: readonly Card[], rows: readonly CardRow[]) =>
  cards.length === rows.length &&
  rows.every((row, i) => {
    const card = cards[i]!
    return card.slot === row.slot && card.id === row.id && card.link === row.link
  })

/**
 * A key per row of a link list that outlives the form's resets, which renew its `slot` and give a
 * row just saved its `id`: the card stays mounted, with its focus and what is being typed.
 */
export function useCardKeys(rows: readonly CardRow[]): string[] {
  const [cards, setCards] = useState(() => matchCards([], rows))
  if (sameRows(cards, rows)) return cards.map((card) => card.key)
  const next = matchCards(cards, rows)
  setCards(next)
  return next.map((card) => card.key)
}

export type CardIdentity = Pick<CardRow, 'id' | 'link'>

const unpicked = (row: CardIdentity) => row.id === null && row.link === ''

/** Where the card `key` stands among rows a reset has made anew; -1 once its row is gone. */
export function placeAfterReset(
  cards: readonly Card[],
  key: string,
  now: readonly CardIdentity[],
): number {
  const card = cards.find((c) => c.key === key)
  if (card === undefined) return -1
  // Unpicked rows are told apart by their order alone, so only while none came or went.
  if (unpicked(card) && cards.filter(unpicked).length !== now.filter(unpicked).length) return -1
  const rows = now.map((row, i) => ({ ...row, slot: `now-${i}` }))
  return matchCards(cards, rows).findIndex((c) => c.key === key)
}

/**
 * `next` in the order `shown` holds it, what `shown` lacks at the end, as `next` had it. A row is
 * known by its stored id, and by its link where `shown` has it unstored: an edit can change the link.
 */
export function inShownOrder<Row>(
  next: readonly Row[],
  shown: readonly Row[],
  linkOf: (row: Row) => string,
  idOf: (row: Row) => string | null = () => null,
): Row[] {
  const stored = new Set(next.map(idOf).filter((id) => id !== null))
  const byId = new Map<string, number>()
  const byLink = new Map<string, number>()
  shown.forEach((row, i) => {
    const id = idOf(row)
    if (id !== null && stored.has(id)) byId.set(id, i)
    else byLink.set(linkOf(row), i)
  })
  const place = (row: Row) => byId.get(idOf(row) ?? '') ?? byLink.get(linkOf(row)) ?? shown.length
  return [...next].sort((a, b) => place(a) - place(b))
}

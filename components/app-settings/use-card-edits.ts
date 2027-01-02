import { useState } from 'react'

import {
  holdNothing,
  pickKeys,
  settleEdits,
  type Held,
  type HeldEditsRules,
} from '@/components/settings/use-held-edits'
import { deepEqual } from '@/lib/deep-equal'

import { useAppSettingsSaveSession } from './save-session'

/** One card's edited fields over the card as last stored. */
export type HeldCard<TCard, TDraft extends object> = Held<TDraft, TCard>

export type CardRules<TCard, TDraft extends object> = HeldEditsRules<TDraft, TCard> & {
  /** What an unedited card shows, every field present. */
  draftOf: (card: TCard) => TDraft
}

export type CardEdits<TCard, TDraft extends object> = {
  /** By card id, the cards with an edit held. */
  held: ReadonlyMap<string, HeldCard<TCard, TDraft>>
  draftFor: (card: TCard) => TDraft
  /** Holds the fields `next` changes over the draft as drawn. */
  setDraft: (card: TCard, next: TDraft) => void
  resetDraft: (cardId: string) => void
}

/**
 * A tab's cards, each holding only its edited fields under the rule of `useHeldEditsCore`. Held
 * above the cards, so an edit outlives its card: one still unsaved when its card leaves the store
 * stays, and with it its save section, until Discard (Save refuses it). Pass the store's own cards:
 * one that changes identity on every render never settles.
 */
export function useCardEdits<TCard extends { id: string }, TDraft extends object>(
  stored: readonly TCard[],
  rules: CardRules<TCard, TDraft>,
): CardEdits<TCard, TDraft> {
  const { saving } = useAppSettingsSaveSession()
  const [last, setHeld] = useState<ReadonlyMap<string, HeldCard<TCard, TDraft>>>(() => new Map())
  const held = settleCards(last, stored, saving, rules)
  if (held !== last) setHeld(held)
  const draftFor = (card: TCard): TDraft => ({
    ...rules.draftOf(card),
    ...held.get(card.id)?.edits,
  })

  return {
    held,
    draftFor,
    setDraft: (card, next) => {
      const drawn = draftFor(card)
      const changed = (Object.keys(next) as (keyof TDraft)[]).filter(
        (key) => !deepEqual(next[key], drawn[key]),
      )
      if (changed.length === 0) return
      setHeld((current) => {
        const entry = current.get(card.id) ?? holdNothing<TDraft, TCard>(card)
        const edits = { ...entry.edits, ...pickKeys(next, changed) }
        return new Map(current).set(card.id, { ...entry, edits })
      })
    },
    resetDraft: (cardId) =>
      setHeld((current) => {
        if (!current.has(cardId)) return current
        const next = new Map(current)
        next.delete(cardId)
        return next
      }),
  }
}

/** Each held card settled over its stored one; the same map when nothing moved. */
function settleCards<TCard extends { id: string }, TDraft extends object>(
  held: ReadonlyMap<string, HeldCard<TCard, TDraft>>,
  stored: readonly TCard[],
  saving: boolean,
  rules: CardRules<TCard, TDraft>,
): ReadonlyMap<string, HeldCard<TCard, TDraft>> {
  let next: Map<string, HeldCard<TCard, TDraft>> | null = null
  for (const [id, entry] of held) {
    const live = stored.find((card) => card.id === id)
    const card = live ?? entry.lastSeen
    const settled = settleEdits(entry, card, rules.draftOf(card), saving, rules)
    const drop =
      live === undefined ? settled.unsaved.length === 0 : Object.keys(settled.edits).length === 0
    if (!drop && settled === entry) continue
    next ??= new Map(held)
    if (drop) next.delete(id)
    else next.set(id, settled)
  }
  return next ?? held
}

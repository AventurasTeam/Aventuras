import { useLayoutEffect, useRef } from 'react'
import type {
  ArrayPath,
  FieldValues,
  Path,
  PathValue,
  UseFormGetValues,
  UseFormSetValue,
} from 'react-hook-form'

import { placeAfterReset, useCardKeys, type Card, type CardIdentity } from './use-card-keys'

export type CardForm<Draft extends FieldValues> = {
  getValues: UseFormGetValues<Draft>
  setValue: UseFormSetValue<Draft>
}

type CardListOptions<Draft extends FieldValues, Row> = {
  form: CardForm<Draft>
  list: ArrayPath<Draft>
  /** `useFieldArray`'s ids, and the row drawn under each. */
  slots: readonly string[]
  rows: readonly Row[]
  identify: (row: Row) => CardIdentity
  /** Validates the whole list, for a field whose rule reads more than its own row. */
  revalidate: () => void
}

/**
 * The cards of an editable list. A form field is named by its place, and a save or a store patch
 * can move the rows before the next render: so a card writes where its row stands at the event,
 * never where it was drawn.
 */
export function useCardList<Draft extends FieldValues, Row>({
  form,
  list,
  slots,
  rows,
  identify,
  revalidate,
}: CardListOptions<Draft, Row>) {
  const identities = slots.map((slot, i) => ({ slot, ...identify(rows[i]!) }))
  const keys = useCardKeys(identities)
  const read = () => form.getValues(list as unknown as Path<Draft>) as unknown as Row[]

  // What was drawn, and the row object behind each card: a reset makes every row object anew.
  const drawn = useRef<{ cards: Card[]; rows: Row[] }>({ cards: [], rows: [] })
  useLayoutEffect(() => {
    const cards = identities.map((card, i) => ({ ...card, key: keys[i]! }))
    drawn.current = { cards, rows: [...read()] }
  })

  /** Where the card stands in the form's values now; -1 once its row is gone. */
  const placeOf = (key: string): number => {
    const { cards, rows: held } = drawn.current
    const index = cards.findIndex((card) => card.key === key)
    if (index < 0) return -1
    const now = read()
    const same = now.indexOf(held[index]!)
    if (same >= 0) return same
    const found = placeAfterReset(cards, key, now.map(identify))
    // Kept, as typing into a field that is also the row's link would lose the card by its values.
    if (found >= 0) held[index] = now[found]!
    return found
  }

  /**
   * The change handler of the card's `name` field: `own`, its Controller's, while the row stands
   * where the card was drawn. `whole` for a field whose rule reads the whole list.
   */
  const write =
    <Value>(
      key: string,
      index: number,
      name: keyof Row & string,
      own: (value: Value) => void,
      { whole = false }: { whole?: boolean } = {},
    ) =>
    (value: Value): void => {
      const at = placeOf(key)
      if (at === index) own(value)
      else if (at >= 0) {
        form.setValue(
          `${list}.${at}.${name}` as Path<Draft>,
          value as unknown as PathValue<Draft, Path<Draft>>,
          { shouldDirty: true, shouldValidate: true },
        )
        if (whole) revalidate()
      }
    }

  return { keys, placeOf, write }
}

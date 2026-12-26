import { useState } from 'react'

/** `shown` with each item's newest value; `shown` itself when none changed. */
function withNewest<T>(
  shown: readonly T[],
  items: readonly T[],
  keyOf: (item: T) => string,
): readonly T[] {
  const newest = new Map(items.map((item) => [keyOf(item), item]))
  const next = shown.map((item) => newest.get(keyOf(item)) ?? item)
  return next.every((item, index) => item === shown[index]) ? shown : next
}

function createHold<T>() {
  let shown: readonly T[] | null = null
  return (items: readonly T[], keyOf: (item: T) => string, held: boolean): readonly T[] => {
    shown = held && shown !== null ? withNewest(shown, items, keyOf) : items
    return shown
  }
}

/**
 * While `held`, the keys the list last showed, in their order: an item still in `items` at its
 * newest value, one gone at its last. Otherwise `items` itself.
 */
export function useHeldItems<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
  held: boolean,
): readonly T[] {
  const [hold] = useState(() => createHold<T>())
  return hold(items, keyOf, held)
}

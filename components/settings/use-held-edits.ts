import { useMemo, useState } from 'react'

import { deepEqual } from '@/lib/deep-equal'

export type HeldEdits<T extends object> = {
  /** The stored values under the edits. */
  draft: T
  edits: Readonly<Partial<T>>
  /** Holds the fields `change` returns, given the draft as it stands. */
  edit: (change: (draft: T) => Partial<T>) => void
  /** Replaces the edits held, for a host that drops some of them. */
  setEdits: (next: (edits: Readonly<Partial<T>>) => Partial<T>) => void
  /** Drops every edit, so the draft follows `stored`. */
  reset: () => void
}

export function pickKeys<T extends object>(
  from: Partial<T>,
  keys: readonly (keyof T)[],
): Partial<T> {
  const picked: Partial<T> = {}
  for (const key of keys) picked[key] = from[key]
  return picked
}

export type HeldEditsRules<T extends object, TStored = T> = {
  /** A Save of `edits[key]` would write what `stored` has; pass it where the two can differ as typed. */
  savesSame?: (key: keyof T, edits: Readonly<Partial<T>>, stored: TStored) => boolean
}

/** Edits over stored values, as last settled. */
export type Held<T extends object, TStored = T> = {
  edits: Readonly<Partial<T>>
  lastSeen: TStored
  /** The fields a Save would change. */
  unsaved: readonly (keyof T)[]
  /** The fields the Save that is out writes; null while none is. */
  writing: readonly (keyof T)[] | null
}

export function holdNothing<T extends object, TStored>(stored: TStored): Held<T, TStored> {
  const edits: Partial<T> = {}
  return { edits, lastSeen: stored, unsaved: [], writing: null }
}

/**
 * The edits a Save is for, one it has written since included: what reads the same before and after
 * it unless the user changed something meanwhile.
 */
export function editsToSave<T extends object, TStored>({
  edits,
  unsaved,
  writing,
}: Held<T, TStored>): Partial<T> {
  return pickKeys(edits, [...new Set([...unsaved, ...(writing ?? [])])])
}

/**
 * `held` over what is stored now, `shown` being that as typed; the same object when nothing moved.
 * An edit is dropped once it equals what is stored as typed: judged by what it would save, a
 * trailing space would vanish under the caret. One that only `savesSame` reads clean, so it goes
 * when the stored value under it changes: kept, it would undo that change. A field put back under
 * the Save that writes it stays until that Save ends: once it has landed, the old value is an edit.
 */
export function settleEdits<T extends object, TStored>(
  held: Held<T, TStored>,
  stored: TStored,
  shown: T,
  saving: boolean,
  { savesSame }: HeldEditsRules<T, TStored> = {},
): Held<T, TStored> {
  const { edits, lastSeen } = held
  const savesSameAs = (key: keyof T, over: TStored) => savesSame?.(key, edits, over) === true
  // Also over the render that ends the Save: what it wrote can show in that one.
  const writing = held.writing ?? (saving ? held.unsaved : null)
  const lapsed = (key: keyof T) => {
    const putBack = deepEqual(edits[key], shown[key])
    if (writing?.includes(key) === true) return !saving && putBack
    return putBack || (savesSameAs(key, lastSeen) && !savesSameAs(key, stored))
  }
  const keys = Object.keys(edits) as (keyof T)[]
  const kept = keys.filter((key) => !lapsed(key))
  const next: Held<T, TStored> = {
    edits: kept.length === keys.length ? edits : pickKeys(edits, kept),
    lastSeen: stored,
    unsaved: kept.filter((key) => !savesSameAs(key, stored)),
    writing: saving ? writing : null,
  }
  const settled =
    next.edits === edits &&
    lastSeen === stored &&
    deepEqual(next.unsaved, held.unsaved) &&
    deepEqual(next.writing, held.writing)
  return settled ? held : next
}

/**
 * A section's draft that holds only what was edited, so another save of these fields shows
 * through, and a Save of `edits` doesn't write the old ones back. Pass a stable `stored`, and
 * whether the screen's session has a save out.
 */
export function useHeldEditsCore<T extends object>(
  stored: T,
  saving: boolean,
  rules?: HeldEditsRules<T>,
): HeldEdits<T> {
  const [last, setHeld] = useState(() => holdNothing<T, T>(stored))
  const held = settleEdits(last, stored, stored, saving, rules)
  if (held !== last) setHeld(held)
  const { edits } = held
  const draft = useMemo(() => ({ ...stored, ...edits }), [stored, edits])
  const setEdits: HeldEdits<T>['setEdits'] = (next) =>
    setHeld((prev) => ({ ...prev, edits: next(prev.edits) }))
  return {
    draft,
    edits,
    edit: (change) => setEdits((prev) => ({ ...prev, ...change({ ...stored, ...prev }) })),
    setEdits,
    reset: () => setEdits(() => ({})),
  }
}

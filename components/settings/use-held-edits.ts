import { useMemo, useState } from 'react'

import { deepEqual } from '@/lib/deep-equal'

export type HeldEdits<T extends object> = {
  /** The stored values under the edits. */
  draft: T
  edits: Readonly<Partial<T>>
  /** Holds the fields `change` returns, given the draft as it stands. */
  edit: (change: (draft: T) => Partial<T>) => void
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

export type HeldEditsRules<T extends object> = {
  /** The edit is the stored value as typed. */
  same?: (edit: T[keyof T] | undefined, stored: T[keyof T]) => boolean
  /** A Save of `edits[key]` would write what `stored` has; pass it where `same` can miss that. */
  savesSame?: (key: keyof T, edits: Readonly<Partial<T>>, stored: T) => boolean
}

/** As last rendered; `unsaved` stands still while a Save is out, so it names what that Save writes. */
type Seen<T extends object> = { stored: T; saving: boolean; unsaved: readonly (keyof T)[] }

/**
 * A section's draft that holds only what was edited, so another save of these fields shows
 * through, and a Save of `edits` doesn't write the old ones back. Pass a stable `stored`, and
 * whether the screen's session has a save out. An edit is dropped once it is `same` as what is
 * stored, which judges the draft as typed: by what it would save, a trailing space would vanish
 * under the caret. One that only `savesSame` reads clean, so it goes when the stored value under it
 * changes: kept, it would undo that change. A field put back under the Save that writes it stays
 * until that Save ends: once it has landed, the old value is an edit.
 */
export function useHeldEditsCore<T extends object>(
  stored: T,
  saving: boolean,
  { same = deepEqual, savesSame }: HeldEditsRules<T> = {},
): HeldEdits<T> {
  const [edits, setEdits] = useState<Partial<T>>({})
  const [seen, setSeen] = useState<Seen<T>>({ stored, saving, unsaved: [] })
  const savesSameAs = (key: keyof T, over: T) => savesSame?.(key, edits, over) === true
  const lapsed = (key: keyof T) => {
    const putBack = same(edits[key], stored[key])
    // `seen.saving` too: what the Save wrote can show in the render that ends it.
    if ((saving || seen.saving) && seen.unsaved.includes(key)) return !saving && putBack
    return putBack || (savesSameAs(key, seen.stored) && !savesSameAs(key, stored))
  }
  const held = Object.keys(edits) as (keyof T)[]
  const kept = held.filter((key) => !lapsed(key))
  if (kept.length < held.length) setEdits(pickKeys(edits, kept))
  const unsaved = saving ? seen.unsaved : kept.filter((key) => !savesSameAs(key, stored))
  if (seen.stored !== stored || seen.saving !== saving || !deepEqual(seen.unsaved, unsaved)) {
    setSeen({ stored, saving, unsaved })
  }
  const draft = useMemo(() => ({ ...stored, ...edits }), [stored, edits])
  return {
    draft,
    edits,
    edit: (change) => setEdits((prev) => ({ ...prev, ...change({ ...stored, ...prev }) })),
    reset: () => setEdits({}),
  }
}

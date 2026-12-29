import { useMemo, useState } from 'react'

import { deepEqual } from '@/lib/deep-equal'

import { useStorySettingsSaveSession } from './save-session'

type HeldEdits<T extends object> = {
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

/**
 * A section's draft that holds only what was edited, so another screen's save of the story shows
 * through, and a Save of `edits` doesn't write its old values back. Pass a stable `stored`. An
 * edit is dropped once it is `same` as what is stored, which judges the draft as typed: by what it
 * would save, a trailing space would vanish under the caret. One that only `savesSame` reads clean,
 * so it goes when the stored value under it changes: kept, it would undo that change.
 */
export function useHeldEdits<T extends object>(
  stored: T,
  { same = deepEqual, savesSame }: HeldEditsRules<T> = {},
): HeldEdits<T> {
  const { saving } = useStorySettingsSaveSession()
  const [edits, setEdits] = useState<Partial<T>>({})
  const [seen, setSeen] = useState(stored)
  const held = Object.keys(edits) as (keyof T)[]
  const outlived = (key: keyof T) =>
    savesSame !== undefined && savesSame(key, edits, seen) && !savesSame(key, edits, stored)
  const unsaved = held.filter((key) => !same(edits[key], stored[key]) && !outlived(key))
  // Held through a save: a value put back while the write is out is an edit once it lands.
  if (!saving && unsaved.length < held.length) setEdits(pickKeys(edits, unsaved))
  // Followed through a save too, or what that save wrote would count as changed after it.
  if (seen !== stored) setSeen(stored)
  const draft = useMemo(() => ({ ...stored, ...edits }), [stored, edits])
  return {
    draft,
    edits,
    edit: (change) => setEdits((prev) => ({ ...prev, ...change({ ...stored, ...prev }) })),
    reset: () => setEdits({}),
  }
}

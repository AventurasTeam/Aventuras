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

/**
 * A section's draft that holds only what was edited, so another screen's save of the story shows
 * through, and a Save of `edits` doesn't write its old values back. Pass a stable `stored`.
 */
export function useHeldEdits<T extends object>(stored: T): HeldEdits<T> {
  const { saving } = useStorySettingsSaveSession()
  const [edits, setEdits] = useState<Partial<T>>({})
  const held = Object.keys(edits) as (keyof T)[]
  const unsaved = held.filter((key) => !deepEqual(edits[key], stored[key]))
  // Held through a save: a value put back while the write is out is an edit once it lands.
  if (!saving && unsaved.length < held.length) setEdits(pickKeys(edits, unsaved))
  const draft = useMemo(() => ({ ...stored, ...edits }), [stored, edits])
  return {
    draft,
    edits,
    edit: (change) => setEdits((prev) => ({ ...prev, ...change({ ...stored, ...prev }) })),
    reset: () => setEdits({}),
  }
}

/** A definitional field the save-time confirmation lists (story-settings.md → Flagged fields). */
export type FlaggedField = { key: string; label: string; consequence: string }

export type SectionDirtyState<TTab extends string> = {
  id: string
  tab: TTab
  /** Order among the tab's sections, lowest first; absent reads as 0, and ties fall to `id`. */
  rank?: number
  dirtyFields: readonly string[]
  /** Non-null when the section is dirty but its draft cannot be written. */
  invalidReason?: string
  /** The flagged fields among this section's dirty ones. */
  flaggedFields?: readonly FlaggedField[]
  /** One line the save-time confirmation adds under its fields. */
  confirmNote?: string
}

/**
 * The surface's dirty fields in rail order, plus the reason a save would be
 * refused. Clean is `dirtyFields.length === 0` — the one field, so "clean"
 * and "which fields" can never disagree.
 */
export type SaveSessionSnapshot<TTab extends string> = {
  readonly dirtyFields: readonly string[]
  /**
   * The first dirty section, in rail order, whose draft can't be written. `sectionId` is what logs
   * name: the reason is translated copy.
   */
  readonly invalid?: { readonly reason: string; readonly sectionId: string; readonly tab: TTab }
  /** Dirty flagged fields across every section, in rail order. Empty when none. */
  readonly flaggedFields: readonly FlaggedField[]
  /** The dirty sections' confirm notes, in rail order. Empty when none. */
  readonly confirmNotes: readonly string[]
}

const CLEAN_SNAPSHOT: SaveSessionSnapshot<never> = {
  dirtyFields: [],
  flaggedFields: [],
  confirmNotes: [],
}

function sameFields(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((field, i) => field === b[i])
}

function sameFlagged(
  a: readonly FlaggedField[] | undefined,
  b: readonly FlaggedField[] | undefined,
): boolean {
  const left = a ?? []
  const right = b ?? []
  return (
    left.length === right.length &&
    left.every(
      (field, i) =>
        field.key === right[i]?.key &&
        field.label === right[i]?.label &&
        field.consequence === right[i]?.consequence,
    )
  )
}

/**
 * Rail order: by tab, then rank, then id. It orders the save bar's labels and the parts a save
 * merges; the id tie-break keeps the sequence stable across mounts.
 */
export function railOrdered<TTab extends string>(
  sections: readonly SectionDirtyState<TTab>[],
  tabOrder: (tab: TTab) => number,
): SectionDirtyState<TTab>[] {
  return [...sections].sort(
    (a, b) =>
      tabOrder(a.tab) - tabOrder(b.tab) ||
      (a.rank ?? 0) - (b.rank ?? 0) ||
      a.id.localeCompare(b.id),
  )
}

/** Returns a fresh snapshot per dirty call — derive it (useMemo), never store it in state. */
export function computeSessionSnapshot<TTab extends string>(
  sections: readonly SectionDirtyState<TTab>[],
  tabOrder: (tab: TTab) => number,
): SaveSessionSnapshot<TTab> {
  const dirty = railOrdered(sections, tabOrder).filter((section) => section.dirtyFields.length > 0)
  const dirtyFields = dirty.flatMap((section) => section.dirtyFields)
  if (dirtyFields.length === 0) return CLEAN_SNAPSHOT
  const flaggedFields = dirty.flatMap((section) => section.flaggedFields ?? [])
  const confirmNotes = dirty.flatMap((section) => section.confirmNote ?? [])
  // Gated on the section being dirty: the save skips clean sections entirely,
  // so an invalid draft the user never touched must not refuse the write.
  const invalid = dirty.find((section) => section.invalidReason != null)
  if (invalid?.invalidReason == null) return { dirtyFields, flaggedFields, confirmNotes }
  return {
    dirtyFields,
    flaggedFields,
    confirmNotes,
    invalid: { reason: invalid.invalidReason, sectionId: invalid.id, tab: invalid.tab },
  }
}

// Returns the SAME array reference when nothing changed, so the provider's
// setState is a no-op and a section republishing an unchanged list can't loop.
export function upsertSection<TTab extends string>(
  sections: readonly SectionDirtyState<TTab>[],
  next: SectionDirtyState<TTab>,
): readonly SectionDirtyState<TTab>[] {
  const index = sections.findIndex((s) => s.id === next.id)
  if (index === -1) return [...sections, next]
  const current = sections[index]
  if (
    current.tab === next.tab &&
    current.rank === next.rank &&
    current.invalidReason === next.invalidReason &&
    current.confirmNote === next.confirmNote &&
    sameFields(current.dirtyFields, next.dirtyFields) &&
    sameFlagged(current.flaggedFields, next.flaggedFields)
  ) {
    return sections
  }
  const copy = [...sections]
  copy[index] = next
  return copy
}

export function removeSection<TTab extends string>(
  sections: readonly SectionDirtyState<TTab>[],
  id: string,
): readonly SectionDirtyState<TTab>[] {
  if (!sections.some((s) => s.id === id)) return sections
  return sections.filter((s) => s.id !== id)
}

// Deeper than any section's draft; open-record drafts force a depth cap, not a schema. Past it
// reads as "changed", costing only a stale save bar.
const DRAFT_DEPTH_LIMIT = 12

/**
 * Point-in-time copy of a section's draft. Not held by reference: a section may hand back its
 * own draft object, and a later edit would rewrite what we compare against.
 */
export function cloneDraft(value: unknown, depth = 0): unknown {
  if (depth >= DRAFT_DEPTH_LIMIT || typeof value !== 'object' || value === null) return value
  if (Array.isArray(value)) return value.map((item) => cloneDraft(item, depth + 1))
  const copy: Record<string, unknown> = {}
  for (const key of Object.keys(value)) {
    copy[key] = cloneDraft((value as Record<string, unknown>)[key], depth + 1)
  }
  return copy
}

/**
 * Whether two reads of a section's draft are the same edit. Compares key *presence*, so
 * `{ k: undefined }` and `{}` differ. Don't swap in `JSON.stringify` equality, which drops
 * `undefined`-valued keys: it would agree only while every writer strips them the same way.
 */
export function sameDraft(a: unknown, b: unknown, depth = 0): boolean {
  // Only reached by a cycle or a draft deeper than the cap; both fall to
  // "changed", which skips a reset rather than discarding an edit.
  if (depth >= DRAFT_DEPTH_LIMIT) return false
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const aKeys = Object.keys(a)
  if (aKeys.length !== Object.keys(b).length) return false
  return aKeys.every(
    (key) =>
      Object.hasOwn(b, key) &&
      sameDraft(
        (a as Record<string, unknown>)[key],
        (b as Record<string, unknown>)[key],
        depth + 1,
      ),
  )
}

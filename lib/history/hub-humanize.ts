import type { Delta } from '@/lib/db'
import { relativeTimeLabel, t } from '@/lib/i18n'

import { deltaRowKey } from './delta-key'
import {
  missingRefs,
  worldTimeLabel,
  type DeltaLookups,
  type DeltaRefIds,
} from './delta-log-lookups'
import { deltaTableLabel, targetKey } from './delta-target-names'
import type { DeltaTargetRef } from './delta-target-rows'
import type { DiffOutcome } from './diff-cache'
import { diffProse, type ProseTarget } from './diff-prose'
import type { DiffCacheEntry } from './diff-walk'
import { fieldPathLabel, type DiffTable } from './field-labels'
import { changedPaths, opSummary } from './humanize'
import { chapterIdsOf, entryIdsOf, isDiffTable, refIdsOf } from './prose-fields'

/** DeltaLogRow's `delta` prop for a hub row, whose footer names the entry. */
export type HubDeltaRow = {
  id: string
  op: Delta['op']
  source: Delta['source']
  targetTable: string
  targetDisplayName: string
  fieldPath: string | null
  summary: string
  branchLabel: string | null
  entryId: null
  createdAtRelative: string
  actionId: string
}

export type HubDeltaContext = {
  /** The row's branch's; undefined until its first read lands. */
  lookups: DeltaLookups | undefined
  outcome: DiffOutcome | undefined
  /** The branch's name in All branches; null in one branch. */
  branchLabel: string | null
  nowMs: number
  onMistyped: (path: string) => void
}

/** The ids an entry's prose names. */
const proseRefs = (table: DiffTable, entry: DiffCacheEntry): Omit<DeltaRefIds, 'targets'> => ({
  rows: refIdsOf(table, entry),
  entries: entryIdsOf(table, entry),
  chapters: chapterIdsOf(table, entry),
})

// No tab owns an end of a relationship here, so its views read sideless.
const sideless = (table: DiffTable): ProseTarget => ({ table, side: null })

// deltas.target_table is free text, and the label and prose functions throw on an unknown table.
function displayName(delta: Delta, lookups: DeltaLookups | undefined): string {
  const { targetTable: table, targetId } = delta
  if (!isDiffTable(table)) return table
  return lookups?.targetNames.get(targetKey(table, targetId)) ?? deltaTableLabel(table)
}

function fieldNameSummary(delta: Delta, lookups: DeltaLookups | undefined): string {
  const { targetTable: table, targetId } = delta
  if (!isDiffTable(table))
    return delta.op === 'update'
      ? t('history:summary.modifiedUnknown')
      : opSummary(delta, (path) => path)
  if (table === 'character_relationships') {
    const viewers = lookups?.viewers.get(targetId) ?? null
    return opSummary(delta, (path) => fieldPathLabel(table, path, null, viewers))
  }
  return opSummary(delta, (path) => fieldPathLabel(table, path))
}

// world.md → Change prose: null keeps the field-name summary. Undefined lookups hold no clock yet,
// so a world time would read in raw seconds.
function changeProse(delta: Delta, context: HubDeltaContext): string | null {
  const { lookups, outcome, onMistyped } = context
  const { targetTable: table } = delta
  if (lookups === undefined || outcome?.kind !== 'entry' || !isDiffTable(table)) return null
  const { entry } = outcome
  if (missingRefs({ targets: [], ...proseRefs(table, entry) }, lookups) !== null) return null
  return diffProse(entry, {
    ...sideless(table),
    liveName: (id) => lookups.rowNames.get(id) ?? null,
    entryLabel: (id) => lookups.entryLabels.get(id) ?? null,
    chapterLabel: (id) => lookups.chapterLabels.get(id) ?? null,
    formatWorldTime: (seconds) => worldTimeLabel(lookups.clock, seconds),
    onMistyped,
  })
}

/** Words any delta-logged table's row, from its branch's lookups and its diff outcome. */
export function humanizeHubDelta(delta: Delta, context: HubDeltaContext): HubDeltaRow {
  const paths = changedPaths(delta)
  return {
    id: delta.id,
    op: delta.op,
    source: delta.source,
    targetTable: delta.targetTable,
    targetDisplayName: displayName(delta, context.lookups),
    fieldPath: paths.length === 0 ? null : paths.join(', '),
    summary: changeProse(delta, context) ?? fieldNameSummary(delta, context.lookups),
    branchLabel: context.branchLabel,
    entryId: null,
    createdAtRelative: relativeTimeLabel(delta.createdAt, context.nowMs),
    actionId: delta.actionId,
  }
}

type Collected = {
  readonly targets: Map<string, DeltaTargetRef>
  readonly rows: Set<string>
  readonly entries: Set<string>
  readonly chapters: Set<string>
}

function addRefs(refs: Collected, delta: Delta, outcome: DiffOutcome | undefined): void {
  if (delta.entryId !== null) refs.entries.add(delta.entryId)
  const { targetTable: table, targetId: id } = delta
  if (!isDiffTable(table)) return
  refs.targets.set(targetKey(table, id), { table, id })
  if (outcome?.kind !== 'entry') return
  const named = proseRefs(table, outcome.entry)
  for (const row of named.rows) refs.rows.add(row)
  for (const entry of named.entries) refs.entries.add(entry)
  for (const chapter of named.chapters) refs.chapters.add(chapter)
}

/** By branch id, the ids its rows need answered. `outcomes` is keyed by `deltaRowKey`. */
export function hubRefIds(
  deltas: readonly Delta[],
  outcomes: ReadonlyMap<string, DiffOutcome>,
): ReadonlyMap<string, DeltaRefIds> {
  const byBranch = new Map<string, Collected>()
  for (const delta of deltas) {
    const refs = byBranch.get(delta.branchId) ?? {
      targets: new Map<string, DeltaTargetRef>(),
      rows: new Set<string>(),
      entries: new Set<string>(),
      chapters: new Set<string>(),
    }
    byBranch.set(delta.branchId, refs)
    addRefs(refs, delta, outcomes.get(deltaRowKey(delta)))
  }
  return new Map(
    [...byBranch].map(([branchId, { targets, rows, entries, chapters }]) => [
      branchId,
      {
        targets: [...targets.values()],
        rows: [...rows],
        entries: [...entries],
        chapters: [...chapters],
      },
    ]),
  )
}

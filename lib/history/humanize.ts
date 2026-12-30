import { isPayloadMetaKey } from '@/lib/actions'
import type { Delta } from '@/lib/db'
import { t } from '@/lib/i18n'
import { isJsonObject } from '@/lib/json-object'

import {
  fieldPathLabel,
  linkTableLabel,
  removalTargetLabel,
  SUMMARY_FIELD_SEPARATOR,
  type HistoryTable,
} from './field-labels'
import type { HistoryRow, HistoryVia } from './link-rows'

/** DeltaLogRow's `delta` prop, pre-formatted (patterns/delta-log-row.md → Compound API), with
 * `entryId` folded with the raw anchor its host presses with into `entry`. */
export type HistoryRowView = HumanizedDelta & { createdAtRelative: string }

/** All of a row's words but its time, the one that goes out of date by itself. */
export type HumanizedDelta = {
  id: string
  op: Delta['op']
  source: Delta['source']
  targetTable: string
  targetDisplayName: string
  fieldPath: string | null
  summary: string
  /** The pre-formatted `entry #n` and the raw anchor behind it; null when no label resolved. */
  entry: { label: string; id: string } | null
  actionId: string
}

// Columns whose undo payload is a nested partial (data-model.md → op=update encoding rule).
const NESTED_COLUMNS = new Set(['state', 'metadata'])
const DESCEND = new Set(['state.visual'])

function nestedPaths(prefix: string, value: Record<string, unknown>): string[] {
  return Object.entries(value).flatMap(([key, child]) => {
    const path = `${prefix}.${key}`
    return DESCEND.has(path) && isJsonObject(child) ? nestedPaths(path, child) : [path]
  })
}

/** The field paths an update changed, read off its undo payload's keys, skipping meta keys. */
export function changedPaths(delta: Pick<Delta, 'op' | 'undoPayload'>): string[] {
  if (delta.op !== 'update' || delta.undoPayload == null) return []
  return Object.entries(delta.undoPayload).flatMap(([key, value]) => {
    if (isPayloadMetaKey(key)) return []
    if (!NESTED_COLUMNS.has(key) || !isJsonObject(value)) return [key]
    const inner = nestedPaths(key, value)
    return inner.length > 0 ? inner : [key]
  })
}

export type HumanizeContext = {
  targetTable: HistoryTable
  targetName: string
  /** The other end's display name, or null when it can't be resolved. */
  otherName: (id: string) => string | null
  entryLabel: (entryId: string) => string | null
}

type LinkVia = Extract<HistoryVia, { kind: 'link' }>

// A relationship's labels follow the tab's side; the other link tables have no side.
function linkPathLabel(via: LinkVia, path: string): string {
  return via.table === 'character_relationships'
    ? fieldPathLabel(via.table, path, via.side)
    : fieldPathLabel(via.table, path)
}

/** `Created`, `Deleted`, or `Modified` with each changed field's label once, in payload order. */
export function opSummary(delta: Delta, labelOf: (path: string) => string): string {
  if (delta.op === 'create') return t('history:summary.created')
  if (delta.op === 'delete') return t('history:summary.deleted')
  const labels = [...new Set(changedPaths(delta).map(labelOf))]
  return labels.length === 0
    ? t('history:summary.modifiedUnknown')
    : t('history:summary.modified', { fields: labels.join(SUMMARY_FIELD_SEPARATOR) })
}

function otherEndName(id: string, context: HumanizeContext): string {
  return context.otherName(id) ?? t('history:unknownTarget')
}

// world.md → History tab: a link row names the link and its other end; the tab's row is implied.
function targetDisplayName(via: HistoryVia, context: HumanizeContext): string {
  switch (via.kind) {
    case 'own':
      return context.targetName
    case 'link':
      return t('history:link.target', {
        label: linkTableLabel(via.table),
        name: otherEndName(via.otherId, context),
      })
    case 'removed':
      return removalTargetLabel(via.tables)
  }
}

function removalSummary(otherId: string, context: HumanizeContext): string {
  const name = context.otherName(otherId)
  return name == null
    ? t('history:summary.removedWithUnknown')
    : t('history:summary.removedWith', { name })
}

function summary({ delta, via }: HistoryRow, context: HumanizeContext): string {
  switch (via.kind) {
    case 'own':
      return opSummary(delta, (path) => fieldPathLabel(context.targetTable, path))
    case 'link':
      return opSummary(delta, (path) => linkPathLabel(via, path))
    case 'removed':
      return removalSummary(via.otherId, context)
  }
}

/** Humanizes a union row to a display row, from `undo_payload` keys. */
export function humanizeDelta(row: HistoryRow, context: HumanizeContext): HumanizedDelta {
  const { delta } = row
  const paths = changedPaths(delta)
  const entryLabel = delta.entryId == null ? null : context.entryLabel(delta.entryId)
  return {
    id: delta.id,
    op: delta.op,
    source: delta.source,
    targetTable: delta.targetTable,
    targetDisplayName: targetDisplayName(row.via, context),
    fieldPath: paths.length === 0 ? null : paths.join(', '),
    summary: summary(row, context),
    entry:
      delta.entryId == null || entryLabel == null ? null : { label: entryLabel, id: delta.entryId },
    actionId: delta.actionId,
  }
}

import type { HttpCall, LogEntry, TurnCapture } from '@/lib/diagnostics'
import type { DeltaRowKey } from '@/lib/history'

import { runsOf, type TurnsScope } from './group-turns'
import type { TurnDeltasRead } from './use-turn-deltas'
import type { DeltaRowView } from '../delta-log/use-delta-row-views'

export type PaneSection = 'calls' | 'logs' | 'deltas'

export type PaneItem =
  | { kind: 'reason'; key: string; text: string }
  | { kind: 'timeline'; key: string; runs: readonly TurnCapture[]; grouped: boolean }
  | {
      kind: 'heading'
      key: string
      section: PaneSection
      /** Null until the section's rows are in, and when they couldn't be read. */
      count: number | null
      mayBeMissing: boolean
    }
  | { kind: 'empty'; key: string; section: PaneSection }
  | { kind: 'call'; key: string; call: HttpCall }
  | { kind: 'log'; key: string; entry: LogEntry }
  /** Stands for the Deltas rows while their read is out, or once it failed. */
  | { kind: 'note'; key: string; note: 'loading' | 'failed' }
  | { kind: 'delta'; key: DeltaRowKey; view: DeltaRowView }

export type PaneInput = {
  scope: TurnsScope
  calls: { rows: readonly HttpCall[]; mayBeMissing: boolean }
  logs: { rows: readonly LogEntry[]; mayBeMissing: boolean }
  deltas: {
    status: TurnDeltasRead['status']
    views: readonly DeltaRowView[]
    mayBeMissing: boolean
  }
}

function reasonOf(scope: TurnsScope): string | null {
  const reason = scope.kind === 'run' ? scope.run.outcomeReason : undefined
  return reason === undefined || reason.trim() === '' ? null : reason
}

function deltaItems({ status, views, mayBeMissing }: PaneInput['deltas']): readonly PaneItem[] {
  const heading: PaneItem = {
    kind: 'heading',
    key: 'heading:deltas',
    section: 'deltas',
    count: status === 'ready' ? views.length : null,
    mayBeMissing,
  }
  if (status !== 'ready') return [heading, { kind: 'note', key: 'note:deltas', note: status }]
  if (views.length === 0)
    return [heading, { kind: 'empty', key: 'empty:deltas', section: 'deltas' }]
  return [heading, ...views.map((view): PaneItem => ({ kind: 'delta', key: view.key, view }))]
}

function itemsOf({ scope, calls, logs, deltas }: PaneInput): readonly PaneItem[] {
  const items: PaneItem[] = []
  const reason = reasonOf(scope)
  if (reason !== null) items.push({ kind: 'reason', key: 'reason', text: reason })
  items.push({
    kind: 'timeline',
    key: 'timeline',
    runs: runsOf(scope),
    grouped: scope.kind === 'turn',
  })
  const addSection = (
    section: PaneSection,
    mayBeMissing: boolean,
    rows: readonly PaneItem[],
  ): void => {
    const count = rows.length
    items.push({ kind: 'heading', key: `heading:${section}`, section, count, mayBeMissing })
    if (count === 0) items.push({ kind: 'empty', key: `empty:${section}`, section })
    else items.push(...rows)
  }
  addSection(
    'calls',
    calls.mayBeMissing,
    calls.rows.map((call): PaneItem => ({ kind: 'call', key: `call:${call.id}`, call })),
  )
  addSection(
    'logs',
    logs.mayBeMissing,
    logs.rows.map((entry): PaneItem => ({ kind: 'log', key: `log:${entry.id}`, entry })),
  )
  items.push(...deltaItems(deltas))
  return items
}

/** Arrays by their members: grouping makes a turn's `runs` anew on every capture change. */
function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
  return a.every((value, index) => Object.is(value, b[index]))
}

function sameItem(a: PaneItem, b: PaneItem): boolean {
  const other: Record<string, unknown> = b
  return Object.entries(a).every(([field, value]) => sameValue(value, other[field]))
}

/** One builder per pane: it hands back last time's item while its fields are the same. */
export function createPaneItems(): (input: PaneInput) => readonly PaneItem[] {
  let last: readonly PaneItem[] = []
  let byKey: ReadonlyMap<string, PaneItem> = new Map()
  return (input) => {
    const next = itemsOf(input).map((item) => {
      const held = byKey.get(item.key)
      return held !== undefined && sameItem(held, item) ? held : item
    })
    if (next.length === last.length && next.every((item, index) => item === last[index])) {
      return last
    }
    last = next
    byKey = new Map(next.map((item) => [item.key, item]))
    return next
  }
}

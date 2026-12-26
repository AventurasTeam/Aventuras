import type { HttpCall, LogEntry, TurnCapture } from '@/lib/diagnostics'

import { runsOf, type TurnsScope } from './group-turns'

export type PaneSection = 'calls' | 'logs'

export type PaneItem =
  | { kind: 'reason'; key: string; text: string }
  | { kind: 'timeline'; key: string; runs: readonly TurnCapture[]; grouped: boolean }
  | { kind: 'heading'; key: string; section: PaneSection; count: number; mayBeMissing: boolean }
  | { kind: 'empty'; key: string; section: PaneSection }
  | { kind: 'call'; key: string; call: HttpCall }
  | { kind: 'log'; key: string; entry: LogEntry }

export type PaneInput = {
  scope: TurnsScope
  calls: { rows: readonly HttpCall[]; mayBeMissing: boolean }
  logs: { rows: readonly LogEntry[]; mayBeMissing: boolean }
}

function reasonOf(scope: TurnsScope): string | null {
  const reason = scope.kind === 'run' ? scope.run.outcomeReason : undefined
  return reason === undefined || reason.trim() === '' ? null : reason
}

function itemsOf({ scope, calls, logs }: PaneInput): readonly PaneItem[] {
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

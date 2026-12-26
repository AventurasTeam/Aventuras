import type { Delta } from '@/lib/db'
import type { TurnBoundary } from '@/lib/history'

import type { BoundariesRead } from './use-turn-boundaries'

/** Log positions, both ends inclusive; `to` null runs to the branch's head. */
export type TurnSpan = { from: number; to: number | null }

type CreatedEntry = { entryId: string; isReply: boolean; at: number }

// By create, not by place in the story: an edit's place is its place in the log.
function createdEntries(rows: readonly TurnBoundary[]): readonly CreatedEntry[] {
  return rows
    .flatMap(({ entryId, kind, createPosition }) =>
      kind === 'opening' || createPosition === null
        ? []
        : [{ entryId, isReply: kind === 'ai_reply', at: createPosition }],
    )
    .sort((a, b) => a.at - b.at)
}

const endBefore = (next: CreatedEntry | undefined): number | null =>
  next === undefined ? null : next.at - 1

/** By anchor entry id. The entries after the last reply have no anchor yet, and so no span. */
export function turnSpans(rows: readonly TurnBoundary[]): ReadonlyMap<string, TurnSpan> {
  const created = createdEntries(rows)
  const spans = new Map<string, TurnSpan>()
  const opening = rows.find((row) => row.kind === 'opening')
  if (opening !== undefined) spans.set(opening.entryId, { from: 0, to: endBefore(created.at(0)) })
  let from: number | null = null
  for (const [index, { entryId, isReply, at }] of created.entries()) {
    from ??= at
    if (!isReply) continue
    spans.set(entryId, { from, to: endBefore(created.at(index + 1)) })
    from = null
  }
  return spans
}

/** The turn a log position belongs to; null for one after a user action whose reply isn't in. */
export function turnOfPosition(rows: readonly TurnBoundary[], position: number): string | null {
  for (const [entryId, { from, to }] of turnSpans(rows)) {
    if (position >= from && (to === null || position <= to)) return entryId
  }
  return null
}

// By time too: an older create the read lacks is a removed entry's, or one a redo put back.
function endAmong(
  rows: readonly Delta[],
  { issuedAt, byId }: Pick<BoundariesRead, 'issuedAt' | 'byId'>,
): number | null {
  const newer = rows.filter(
    ({ op, targetTable, targetId, createdAt }) =>
      op === 'create' &&
      targetTable === 'story_entries' &&
      !byId.has(targetId) &&
      createdAt >= issuedAt,
  )
  return newer.length === 0 ? null : Math.min(...newer.map((row) => row.logPosition)) - 1
}

/**
 * `rows` without what others wrote past the turn's end. An open span ends where `rows` show an
 * entry created since `read`, which may be behind them.
 */
export function rowsOfTurn(
  rows: readonly Delta[],
  { span, actionIds }: { span: TurnSpan; actionIds: readonly string[] },
  read: Pick<BoundariesRead, 'issuedAt' | 'byId'>,
): readonly Delta[] {
  const end = span.to ?? endAmong(rows, read)
  if (end === null) return rows
  return rows.filter(
    ({ logPosition, actionId }) => logPosition <= end || actionIds.includes(actionId),
  )
}

import { messageOf } from '@/lib/thrown'

import { parseSqliteFailure, type ParsedSqliteFailure } from './sqlite-failure'

/** A row a delta's transaction was to write: an action's target, or a row its delete cascades to. */
export type PreparedTarget = { readonly table: string; readonly id: string }

/** The transaction refused a delta's writes. Its message is the cause's, which callers log as is. */
export class DeltaWriteError extends Error {
  readonly targets: readonly PreparedTarget[]
  constructor(cause: unknown, targets: readonly PreparedTarget[]) {
    super(messageOf(cause), { cause })
    this.name = 'DeltaWriteError'
    this.targets = targets
  }
}

/** What the pipeline port reads off a DeltaWriteError; empty when SQLite's text didn't parse. */
export type DescribedWriteError =
  | (Extract<ParsedSqliteFailure, { tableName: string }> & { targetId?: string })
  | (Exclude<ParsedSqliteFailure, { tableName: string }> & { targetId?: never })
  | { tableName?: never; targetId?: never; constraintViolated?: never }

/** Undefined for anything but a DeltaWriteError, so no other throw reads as a refused write. */
export function describeDeltaWriteError(e: unknown): DescribedWriteError | undefined {
  if (!(e instanceof DeltaWriteError)) return undefined
  const parsed = parseSqliteFailure(e.message)
  if (parsed === null) return {}
  if (parsed.tableName === undefined) return parsed
  const targetId = soleRowOn(e.targets, parsed.tableName)
  return targetId === undefined ? parsed : { ...parsed, targetId }
}

// Distinct rows, not outcomes: a group can write one row twice, on different columns.
function soleRowOn(targets: readonly PreparedTarget[], table: string): string | undefined {
  const ids = new Set(targets.filter((t) => t.table === table).map((t) => t.id))
  return ids.size === 1 ? [...ids][0] : undefined
}

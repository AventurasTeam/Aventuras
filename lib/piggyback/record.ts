import { and, desc, eq, sql } from 'drizzle-orm'

import { storyEntries, type CutOffMark, type DbCtx } from '@/lib/db'
import { isJsonObject } from '@/lib/json-object'

import { CLASSIFIER_FAILURE_FIELD } from './unapplied'

// classifier.md → Piggyback record.
const READ_REPLIES = 200
export const RECORD_COUNTED_TURNS = 20
const LISTED_TURNS = 5

export type PiggybackRecordRow = {
  entryId: string
  position: number
  model: string | null
  layer: 'piggyback_tagged_block' | 'per_turn_classifier' | null
  /** The report's failed field names, in order. */
  failedFields: readonly string[]
  blockCutOff: boolean
  cutCause: CutOffMark['cause'] | null
}

// json_valid first: json_extract raises on a malformed row, which would fail the whole read.
function metadataAt<T>(path: string) {
  return sql<T>`CASE WHEN json_valid(${storyEntries.metadata}) THEN json_extract(${storyEntries.metadata}, ${path}) END`
}

// json_extract gives a list as its JSON text.
function fieldNames(failedFields: string | null): string[] {
  if (failedFields === null) return []
  let entries: unknown
  try {
    entries = JSON.parse(failedFields)
  } catch {
    return []
  }
  if (!Array.isArray(entries)) return []
  return entries.flatMap((entry: unknown) =>
    isJsonObject(entry) && typeof entry.field === 'string' ? [entry.field] : [],
  )
}

/** The branch's newest 200 AI replies, newest first. */
export async function readPiggybackRecordRows(
  db: DbCtx['db'],
  branchId: string,
): Promise<PiggybackRecordRow[]> {
  const rows = await db
    .select({
      entryId: storyEntries.id,
      position: storyEntries.position,
      model: metadataAt<string | null>('$.model'),
      layer: metadataAt<PiggybackRecordRow['layer']>('$.stateReport.layer'),
      failedFields: metadataAt<string | null>('$.stateReport.failedFields'),
      // json_extract gives a JSON `true` as 1.
      blockCutOff: metadataAt<1 | null>('$.stateReport.blockCutOff'),
      cutCause: metadataAt<PiggybackRecordRow['cutCause']>('$.cutOff.cause'),
    })
    .from(storyEntries)
    .where(and(eq(storyEntries.branchId, branchId), eq(storyEntries.kind, 'ai_reply')))
    .orderBy(desc(storyEntries.position))
    .limit(READ_REPLIES)
  return rows.map((row) => ({
    ...row,
    failedFields: fieldNames(row.failedFields),
    blockCutOff: row.blockCutOff === 1,
  }))
}

export type RecordTurnOutcome = 'parsed' | 'fell-back' | 'cut-off' | 'not-tried'

export type RecordTurnCut = CutOffMark['cause'] | 'in-block'

export type PiggybackRecordLine = {
  /** Null groups the turns that recorded no model. */
  model: string | null
  parsed: number
  fellBack: number
  cutOff: number
}

export type PiggybackRecordFellBack = {
  entryId: string
  position: number
  fields: readonly string[]
  cut: RecordTurnCut | null
}

export type PiggybackRecordData = {
  anyTried: boolean
  lines: readonly PiggybackRecordLine[]
  fellBack: readonly PiggybackRecordFellBack[]
}

type TriedOutcome = Exclude<RecordTurnOutcome, 'not-tried'>
type TriedTurn = { row: PiggybackRecordRow; outcome: TriedOutcome }

const COUNT_OF = {
  parsed: 'parsed',
  'fell-back': 'fellBack',
  'cut-off': 'cutOff',
} as const satisfies Record<TriedOutcome, keyof PiggybackRecordLine>

function narrativeFields(row: PiggybackRecordRow): string[] {
  return row.failedFields.filter((field) => field !== CLASSIFIER_FAILURE_FIELD)
}

export function classifyRecordTurn(row: PiggybackRecordRow): RecordTurnOutcome {
  // Ahead of the layer: a turn whose block and fallback both failed keeps the narrative's.
  if (narrativeFields(row).length > 0)
    return row.cutCause !== null || row.blockCutOff ? 'cut-off' : 'fell-back'
  return row.layer === 'piggyback_tagged_block' ? 'parsed' : 'not-tried'
}

function triedTurns(rows: readonly PiggybackRecordRow[]): TriedTurn[] {
  return rows.flatMap((row) => {
    const outcome = classifyRecordTurn(row)
    return outcome === 'not-tried' ? [] : [{ row, outcome }]
  })
}

function listedTurn({ row }: TriedTurn): PiggybackRecordFellBack {
  return {
    entryId: row.entryId,
    position: row.position,
    fields: [...new Set(narrativeFields(row))],
    cut: row.cutCause ?? (row.blockCutOff ? 'in-block' : null),
  }
}

/** `rows` newest first, as `readPiggybackRecordRows` returns them. */
export function buildPiggybackRecord(rows: readonly PiggybackRecordRow[]): PiggybackRecordData {
  const tried = triedTurns(rows)
  const counted = tried.slice(0, RECORD_COUNTED_TURNS)
  // A Map keeps first-seen order, which over rows newest first is each model's newest turn.
  const lines = new Map<string | null, PiggybackRecordLine>()
  for (const { row, outcome } of counted) {
    const line = lines.get(row.model) ?? { model: row.model, parsed: 0, fellBack: 0, cutOff: 0 }
    line[COUNT_OF[outcome]] += 1
    lines.set(row.model, line)
  }
  const fellBack = counted
    .filter(({ outcome }) => outcome !== 'parsed')
    .slice(0, LISTED_TURNS)
    .map(listedTurn)
  return { anyTried: tried.length > 0, lines: [...lines.values()], fellBack }
}

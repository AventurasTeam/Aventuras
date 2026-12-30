import { DatabaseSync } from 'node:sqlite'

import { expect, type Page } from '@playwright/test'
import { gunzipSync } from 'fflate'

import {
  ensureVecTablesSql,
  vecTableName,
  type EntryMetadata,
  type ProbeCapturePayload,
  type VecTargetKind,
} from '@/lib/db'

// The app's open region (openRegionWhere, lib/db/story-entries/open-region.ts) as raw SQL, for a
// spec's own reads; its one parameter is the branch id.
export const OPEN_REGION_FROM = `FROM story_entries
  WHERE branch_id = ? AND chapter_id IS NULL AND kind <> 'system'`

// Query the running app's own DB connection through the preload bridge
// (window.aventurasDb): the one connection with sqlite-vec loaded, the only one a
// spec may write through, and one that never waits on the app's writer for the
// database lock, which a second handle meets as `database is locked`.
// sqlite-proxy hands rows back as arrays-of-values, read as arrays in main, so two
// columns of one name both come back. See docs/testing.md → Selector strategy, Tier 1.
export async function queryApp(
  page: Page,
  sql: string,
  params: unknown[] = [],
): Promise<unknown[][]> {
  const result = await page.evaluate(
    ({ sql, params }) =>
      (
        window as unknown as {
          aventurasDb: {
            query: (s: string, p: unknown[], m: string) => Promise<{ rows: unknown[][] }>
          }
        }
      ).aventurasDb.query(sql, params, 'all'),
    { sql, params },
  )
  return result.rows
}

/** A closed chapter as the chapter specs read it: its range by entry id and by position. */
export type ChapterRow = {
  id: string
  sequenceNumber: number
  startEntryId: string
  endEntryId: string
  startPosition: number
  endPosition: number
}

/** The one chapter on the branch with this title; none or several fails the read. */
export async function chapterByTitle(
  page: Page,
  branchId: string,
  title: string,
): Promise<ChapterRow> {
  const rows = await queryApp(
    page,
    `SELECT c.id, c.sequence_number, c.start_entry_id, c.end_entry_id,
            s.position AS start_position, e.position AS end_position
       FROM chapters c
       JOIN story_entries s ON s.branch_id = c.branch_id AND s.id = c.start_entry_id
       JOIN story_entries e ON e.branch_id = c.branch_id AND e.id = c.end_entry_id
      WHERE c.branch_id = ? AND c.title = ?`,
    [branchId, title],
  )
  if (rows.length !== 1) throw new Error(`expected one chapter titled ${title}: ${rows.length}`)
  const [id, sequenceNumber, startEntryId, endEntryId, startPosition, endPosition] = rows[0]
  return {
    id: id as string,
    sequenceNumber: Number(sequenceNumber),
    startEntryId: startEntryId as string,
    endEntryId: endEntryId as string,
    startPosition: Number(startPosition),
    endPosition: Number(endPosition),
  }
}

/** The first column of the first row, as a number; no row fails the read rather than reading NaN. */
export async function queryScalar(
  page: Page,
  sql: string,
  params: unknown[] = [],
): Promise<number> {
  const rows = await queryApp(page, sql, params)
  expect(rows.length, `a row from: ${sql}`).toBeGreaterThan(0)
  return Number(rows[0]![0])
}

// A reply streams into the DOM before its row commits, so callers poll. The cardinality assert
// catches a duplicated write that a bare presence check would pass.
export async function entryIdOf(
  page: Page,
  branchId: string,
  marker: string,
): Promise<string | undefined> {
  const rows = await queryApp(
    page,
    `SELECT id FROM story_entries WHERE branch_id = ? AND content LIKE ?`,
    [branchId, `%${marker}%`],
  )
  expect(rows.length, `${marker} row count`).toBeLessThanOrEqual(1)
  return rows[0]?.[0] as string | undefined
}

// Poll until the marker's row exists, then hand back its id: expect.poll returns only pass or fail.
export async function pollEntryIdOf(page: Page, branchId: string, marker: string): Promise<string> {
  await expect.poll(() => entryIdOf(page, branchId, marker), { timeout: 30_000 }).toBeDefined()
  const id = await entryIdOf(page, branchId, marker)
  if (id === undefined) throw new Error(`${marker}: present at the poll, gone on read-back`)
  return id
}

// Branch-scoped because both writers are: the drain warms only the open branch, a
// turn's sync stage only its own — an unscoped total waits on rows nothing drains.
const BRANCH_STALE_TOTAL_SQL = `SELECT (SELECT count(*) FROM entities WHERE branch_id = ? AND embedding_stale = 1)
                              + (SELECT count(*) FROM lore WHERE branch_id = ? AND embedding_stale = 1)
                              + (SELECT count(*) FROM chapters WHERE branch_id = ? AND embedding_stale = 1)
                              + (SELECT count(*) FROM threads WHERE branch_id = ? AND embedding_stale = 1)
                              + (SELECT count(*) FROM happenings WHERE branch_id = ? AND embedding_stale = 1)`

export async function branchStaleTotal(page: Page, branchId: string): Promise<number> {
  const [[total]] = await queryApp(page, BRANCH_STALE_TOTAL_SQL, Array<string>(5).fill(branchId))
  return Number(total)
}

export async function currentBranchId(page: Page, storyId: string): Promise<string> {
  const rows = await queryApp(page, `SELECT current_branch_id FROM stories WHERE id = ?`, [storyId])
  const id = rows[0]?.[0]
  // A missing story throws: every per-branch query after it would read empty and pass.
  if (typeof id !== 'string') throw new Error(`story ${storyId} has no current branch`)
  return id
}

export async function branchName(page: Page, branchId: string): Promise<string> {
  const [[name]] = await queryApp(page, `SELECT name FROM branches WHERE id = ?`, [branchId])
  return name as string
}

export async function entryContent(page: Page, branchId: string, entryId: string): Promise<string> {
  const [[content]] = await queryApp(
    page,
    `SELECT content FROM story_entries WHERE branch_id = ? AND id = ?`,
    [branchId, entryId],
  )
  return content as string
}

export async function createDeltaActionId(
  page: Page,
  branchId: string,
  entryId: string,
): Promise<string> {
  const rows = await queryApp(
    page,
    `SELECT action_id FROM deltas
      WHERE branch_id = ? AND target_table = 'story_entries' AND target_id = ? AND op = 'create'`,
    [branchId, entryId],
  )
  expect(rows.length, `${entryId} create delta count`).toBe(1)
  return rows[0]![0] as string
}

const TAIL_METADATA_SQL = `SELECT metadata FROM story_entries WHERE branch_id = ? AND kind = 'ai_reply'
   ORDER BY position DESC LIMIT 1`

// queryApp is a raw SQL bridge, not drizzle's typed select, so the column's
// `mode: 'json'` transform never runs — parse it here instead.
export async function tailMetadata(page: Page, branchId: string): Promise<EntryMetadata | null> {
  const rows = await queryApp(page, TAIL_METADATA_SQL, [branchId])
  const raw = rows[0]?.[0] as string | null | undefined
  return raw ? (JSON.parse(raw) as EntryMetadata) : null
}

/** An entity's parsed `state`; null when the row is gone. */
export async function entityState(
  page: Page,
  branchId: string,
  id: string,
): Promise<Record<string, unknown> | null> {
  const rows = await queryApp(page, `SELECT state FROM entities WHERE branch_id = ? AND id = ?`, [
    branchId,
    id,
  ])
  const raw = rows[0]?.[0]
  return typeof raw === 'string' ? (JSON.parse(raw) as Record<string, unknown>) : null
}

/** The ids of the branch's rows that carry the lead flag, sorted. */
export async function flaggedLeads(page: Page, branchId: string): Promise<string[]> {
  const rows = await queryApp(
    page,
    `SELECT id FROM entities WHERE branch_id = ? AND is_lead = 1 ORDER BY id`,
    [branchId],
  )
  return rows.map(([id]) => id as string)
}

// The migrations' 384 family plus an 8-dim one seedVectors creates, so a sweep "in every dim
// family" is checked across more than the one a fresh DB has.
export const SEEDED_VEC_DIMS = [384, 8] as const

/**
 * One zero vector for `id` in each SEEDED_VEC_DIMS family. Only for specs with no embedder model
 * installed: with none, nothing auto-drains, so vectors move only through the flow under test.
 */
export async function seedVectors(
  page: Page,
  kind: VecTargetKind,
  branchId: string,
  id: string,
): Promise<void> {
  for (const sql of ensureVecTablesSql(8)) await queryApp(page, sql)
  for (const dim of SEEDED_VEC_DIMS) {
    await queryApp(
      page,
      `INSERT INTO ${vecTableName(kind, dim)} (pk, branch_id, model_id, id, source_hash, embedding) VALUES (?, ?, ?, ?, ?, ?)`,
      [
        `${branchId}:${id}:e2e${dim}`,
        branchId,
        `e2e${dim}`,
        id,
        'h',
        new Uint8Array(new Float32Array(dim).buffer),
      ],
    )
  }
}

/** `id`'s vector count per SEEDED_VEC_DIMS family, keyed by dim. */
export async function vecCounts(
  page: Page,
  kind: VecTargetKind,
  branchId: string,
  id: string,
): Promise<Record<number, number>> {
  const counts: Record<number, number> = {}
  for (const dim of SEEDED_VEC_DIMS) {
    const [[count]] = await queryApp(
      page,
      `SELECT count(*) FROM ${vecTableName(kind, dim)} WHERE branch_id = ? AND id = ?`,
      [branchId, id],
    )
    counts[dim] = Number(count)
  }
  return counts
}

const LATEST_CAPTURE_SQL = `SELECT action_id, summary, payload FROM probe_captures
   WHERE branch_id = ? ORDER BY captured_at DESC, id DESC LIMIT 1`

async function latestCaptureColumns(
  page: Page,
  branchId: string,
): Promise<{ actionId: string; summary: string; payload: Uint8Array } | null> {
  const [row] = await queryApp(page, LATEST_CAPTURE_SQL, [branchId])
  if (row === undefined) return null
  const [actionId, summary, payload] = row as [string, string, Uint8Array]
  return { actionId, summary, payload }
}

// Payload is a gzipped blob; queryApp's evaluate bridge returns the BLOB column as a real
// Uint8Array (Playwright has serialized typed arrays since 1.44), so it gunzips directly.
export async function latestCapture(
  page: Page,
  branchId: string,
): Promise<ProbeCapturePayload | null> {
  const row = await latestCaptureColumns(page, branchId)
  if (row === null) return null
  const json = new TextDecoder().decode(gunzipSync(row.payload))
  return JSON.parse(json) as ProbeCapturePayload
}

// The row's own columns beside latestCapture's payload: `summary` is the raw JSON text.
export async function latestCaptureRow(
  page: Page,
  branchId: string,
): Promise<{ actionId: string; summary: string }> {
  const row = await latestCaptureColumns(page, branchId)
  if (row === null) throw new Error(`no capture on ${branchId}`)
  return { actionId: row.actionId, summary: row.summary }
}

// latestCapture reads newest-first, so waiting for target_entry_id to move off the previous
// turn's is what waits for THIS turn's capture instead of re-reading the last one — and a wrong
// capture then fails on its own assertion, not on a poll timeout. `undefined` waits for the first.
export async function captureForTurn(
  page: Page,
  branchId: string,
  previousTargetEntryId: string | undefined,
): Promise<ProbeCapturePayload> {
  await expect
    .poll(async () => (await latestCapture(page, branchId))?.target_entry_id, { timeout: 30_000 })
    .not.toBe(previousTargetEntryId)
  return (await latestCapture(page, branchId))!
}

// Read-only assertion handle over the fixture DB file. E2E drives the app
// through the UI and asserts the outcome here — the DB is the source of truth
// for "did the write actually land" (docs/testing.md → Selector strategy,
// Tier 1). Opening the file directly keeps assertions independent of the
// renderer; the renderer→IPC→main bridge is exercised by the app under test.
export class FixtureDb {
  private readonly db: DatabaseSync

  constructor(dbPath: string) {
    this.db = new DatabaseSync(dbPath, { readOnly: true })
  }

  count(table: string): number {
    return (this.db.prepare(`SELECT count(*) AS n FROM "${table}"`).get() as { n: number }).n
  }

  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T[] {
    return this.db.prepare(sql).all(...(params as never[])) as T[]
  }

  get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T | undefined {
    return this.db.prepare(sql).get(...(params as never[])) as T | undefined
  }

  close(): void {
    this.db.close()
  }
}

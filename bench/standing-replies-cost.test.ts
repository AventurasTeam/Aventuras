import type { DatabaseSync, SQLInputValue, StatementSync } from 'node:sqlite'

import { describe, it } from 'vitest'

import { branches, stories, type Delta, type StoryEntry } from '@/lib/db'
import { plannedQueries } from '@/lib/db/__tests__/query-plans'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { cloneBranch } from '@/lib/db/__tests__/two-branch'
import { readTurnBoundaries } from '@/lib/history'
import { CAPTURE_CAP } from '@/lib/probe'

import { median, seededRandom } from './fixture'

// Cost harness, asserts nothing. Run `pnpm bench:standing` when readTurnBoundaries or an index on
// `deltas` moves. Whether a capture's reply stands takes one call for each branch of its story, so
// the branches' sum is what counts. Times drizzle on desktop main's node:sqlite without the IPC
// hop. No ANALYZE: the app never runs it.

const MAIN = 'br_main'
const FORKS = ['br_fork_1', 'br_fork_2', 'br_fork_3', 'br_fork_4', 'br_fork_5'] as const
// Another story's branch: a read that scans past its own story shows it here.
const OTHER = 'br_other'

const LOG_ROWS = 10_000
// Two entries a turn after the opening: 601 a branch.
const TURNS = 300
const FORK_AT = 240

const BASE_MS = 1_767_225_600_000
const PROSE =
  'The rain kept on through the night, and the lamps along the quay burned low. '.repeat(4)
const WORLD_UNDO = JSON.stringify({ body: PROSE })
// Where a turn's other deltas land, and over how many rows of each table.
const WORLD = [
  ['entities', 300],
  ['happening_awareness', 3_000],
  ['happenings', 1_500],
  ['lore', 200],
] as const

type Row = Readonly<Record<string, SQLInputValue>>
type InsertRow = (table: string, row: Row) => void

// One statement per table, off its first row: a table's rows all carry the same keys in one order.
function rowInserter(sqlite: DatabaseSync): InsertRow {
  const statements = new Map<string, StatementSync>()
  return (table, row) => {
    let statement = statements.get(table)
    if (statement === undefined) {
      const columns = Object.keys(row)
      const marks = columns.map(() => '?').join(', ')
      statement = sqlite.prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${marks})`)
      statements.set(table, statement)
    }
    statement.run(...Object.values(row))
  }
}

type Log = {
  branchId: string
  /** Leads the ids this branch writes itself, so a fork's never repeat main's. */
  prefix: string
  position: number
  turn: number
}

const startLog = (branchId: string, prefix: string): Log => ({
  branchId,
  prefix,
  position: 0,
  turn: 0,
})

/** A turn's ids: its action and its reply are created under one action id, as a run writes them. */
const turnIds = (prefix: string, turn: number) => ({
  askId: `${prefix}_ask_${turn}`,
  replyId: `${prefix}_reply_${turn}`,
  actionId: `${prefix}_act_${turn}`,
})

const entryRow = (
  branchId: string,
  id: string,
  position: number,
  kind: StoryEntry['kind'],
): Row => ({ id, branch_id: branchId, position, kind, content: PROSE, created_at: BASE_MS })

/** Turns from where `log` stands to `until`, LOG_ROWS deltas spread evenly over TURNS of them. */
function writeTurns(insert: InsertRow, log: Log, until: number, rand: () => number): void {
  const pick = (below: number): number => Math.floor(rand() * below)
  while (log.turn < until) {
    log.turn += 1
    const { askId, replyId, actionId } = turnIds(log.prefix, log.turn)
    insert('story_entries', entryRow(log.branchId, askId, log.turn * 2, 'user_action'))
    insert('story_entries', entryRow(log.branchId, replyId, log.turn * 2 + 1, 'ai_reply'))
    const write = (table: string, id: string, op: Delta['op'], undo: string | null): void => {
      log.position += 1
      insert('deltas', {
        id: `${log.prefix}_delta_${log.position}`,
        branch_id: log.branchId,
        entry_id: replyId,
        action_id: actionId,
        log_position: log.position,
        source: 'ai_classifier',
        target_table: table,
        target_id: id,
        op,
        undo_payload: undo,
        encoding_version: 1,
        created_at: BASE_MS + log.position,
      })
    }
    write('story_entries', askId, 'create', null)
    write('story_entries', replyId, 'create', null)
    // A close's stamp: a later delta on the reply, which the join has to pass over.
    write('story_entries', replyId, 'update', JSON.stringify({ chapterId: null }))
    const share = Math.round((log.turn * LOG_ROWS) / TURNS)
    while (log.position < share) {
      const [table, count] = WORLD[pick(WORLD.length)]
      write(table, `${table}_${pick(count)}`, 'update', WORLD_UNDO)
    }
  }
}

/** The story at its cap, spread over its branches, each capture on a reply of its own branch. */
function writeCaptures(insert: InsertRow, logs: readonly Log[]): void {
  for (let i = 0; i < CAPTURE_CAP; i += 1) {
    const { branchId, prefix } = logs[i % logs.length]
    const { askId, actionId } = turnIds(prefix, TURNS - Math.floor(i / logs.length))
    insert('probe_captures', {
      id: `pc_${i}`,
      branch_id: branchId,
      target_entry_id: askId,
      action_id: actionId,
      captured_at: BASE_MS + i,
      capture_mode: 'light',
      summary: '{}',
    })
  }
}

async function build() {
  const { db, sqlite } = await createTestDb()
  for (const [storyId, branchId] of [
    ['s1', MAIN],
    ['s2', OTHER],
  ]) {
    await db.insert(stories).values({ id: storyId, title: storyId, createdAt: 1, updatedAt: 1 })
    await db.insert(branches).values({ id: branchId, storyId, name: branchId, createdAt: 1 })
  }
  const insert = rowInserter(sqlite)
  const rand = seededRandom(11)
  const main = startLog(MAIN, 'm')
  const other = startLog(OTHER, 'o')

  sqlite.exec('BEGIN')
  // Story creation writes the opening and logs no delta for it.
  for (const { branchId } of [main, other])
    insert('story_entries', entryRow(branchId, 'opening', 1, 'opening'))
  writeTurns(insert, main, FORK_AT, rand)
  sqlite.exec('COMMIT')

  const forks = FORKS.map((branchId, i): Log => {
    cloneBranch(sqlite, MAIN, branchId)
    return { ...main, branchId, prefix: `f${i + 1}` }
  })
  const logs = [main, ...forks]

  sqlite.exec('BEGIN')
  for (const log of [...logs, other]) writeTurns(insert, log, TURNS, rand)
  // After the copies: cloneBranch copies captures too, which a real fork doesn't.
  writeCaptures(insert, logs)
  sqlite.exec('COMMIT')
  return { db, sqlite, logs }
}

type Timing = { median: number; p90: number }

async function time(run: () => Promise<unknown>, runs = 30): Promise<Timing> {
  for (let i = 0; i < 3; i += 1) await run()
  const samples: number[] = []
  for (let i = 0; i < runs; i += 1) {
    const start = performance.now()
    await run()
    samples.push(performance.now() - start)
  }
  samples.sort((a, b) => a - b)
  return { median: median(samples), p90: samples[Math.floor(runs * 0.9)] }
}

const shown = (timing: Timing): string =>
  `median ${timing.median.toFixed(2)} ms, p90 ${timing.p90.toFixed(2)} ms`

describe('standing replies cost', () => {
  it("prints the turn boundaries' read for each branch of a story at the cap", async () => {
    const { db, sqlite, logs } = await build()
    const lines: string[] = []
    const medians: number[] = []
    const standing = new Set<string>()

    for (const { branchId, position } of logs) {
      const rows = await readTurnBoundaries(db, branchId)
      for (const { kind, createActionId } of rows)
        if (kind === 'ai_reply' && createActionId !== null) standing.add(createActionId)
      const timing = await time(() => readTurnBoundaries(db, branchId))
      medians.push(timing.median)
      lines.push(`${branchId} (${rows.length} entries, ${position} deltas): ${shown(timing)}`)
      const planned = await plannedQueries(sqlite, (on) => readTurnBoundaries(on, branchId))
      for (const { plan } of planned) lines.push(...plan.map((step) => `    ${step}`))
    }

    const together = await time(() =>
      Promise.all(logs.map(({ branchId }) => readTurnBoundaries(db, branchId))),
    )
    const sum = medians.reduce((total, ms) => total + ms, 0)
    const captured = sqlite.prepare('SELECT action_id FROM probe_captures').all() as {
      action_id: string
    }[]
    const stand = captured.filter(({ action_id }) => standing.has(action_id)).length
    lines.push(
      '',
      `sum of the ${logs.length} medians: ${sum.toFixed(2)} ms`,
      `all ${logs.length} together: ${shown(together)}`,
      `captures whose reply stands: ${stand} of ${captured.length}`,
    )
    process.stdout.write(`\n${lines.join('\n')}\n\n`)
  }, 300_000)
})

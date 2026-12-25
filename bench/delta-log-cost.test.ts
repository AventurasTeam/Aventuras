import type { DatabaseSync, SQLInputValue, StatementSync } from 'node:sqlite'

import { describe, it } from 'vitest'

import { branches, stories, type DbCtx, type Delta } from '@/lib/db'
import { plannedQueries } from '@/lib/db/__tests__/query-plans'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { cloneBranch } from '@/lib/db/__tests__/two-branch'
import {
  countDeltaLog,
  countDeltaLogThrough,
  cursorOf,
  DELTA_LOG_PAGE_SIZE,
  loadDeltaLogPage,
  loadDeltaNameMap,
  matchDeltaLogText,
  readDeltaRow,
  readTurnDeltas,
  type DeltaLogCursor,
  type DeltaLogFilters,
  type DeltaLogScope,
  type DeltaLogTextMatch,
} from '@/lib/history'

import { median, seededRandom } from './fixture'

// Cost harness, not a test — it asserts nothing. Run with `pnpm bench:delta-log` when a change moves
// a read of the Diagnostics Hub's Delta log (lib/history/delta-log-query.ts, delta-target-rows.ts).
// Times drizzle on the node:sqlite connection the desktop main process runs, without the renderer's
// IPC hop, and prints each query's plan. The app never runs ANALYZE, so neither does this.

type Db = DbCtx['db']

const MAIN = 'br_main'
const FORK = 'br_fork'
// Another story's branch: a read that scans past its own story shows it here.
const OTHER = 'br_other'

const LOG_ROWS = 10_000
const FORK_AT = 6_000
const FORK_OWN = 1_000
const TURNS_PER_CHAPTER = 60
const DEPTH = 9_000
// How far down its close's action an arrival's focus row sits.
const FOCUS_DEPTH = 250

const BASE_MS = 1_767_225_600_000
const HOUR_MS = 3_600_000
// Forty deltas an hour: fewer than a page, so `Last 1h` reads on past its last match.
const TICK_MS = 90_000

const CHARACTERS = 300
const HAPPENINGS = 1_500
const AWARENESS = 3_000
const LORE = 200
const RELATIONSHIPS = 150
const TRANSLATIONS = 100

// In thirty lore titles a branch, and in no table word or field label. A character's name would
// match through every link row that shows it too.
const TERM = 'lantern'
const TERM_TARGETS = 30
const PROSE =
  'The rain kept on through the night, and the lamps along the quay burned low. '.repeat(4)

const STAMPS = { created_at: BASE_MS, updated_at: BASE_MS }

type Row = Readonly<Record<string, SQLInputValue>> & { readonly id: string }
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

const pad = (n: number) => String(n).padStart(4, '0')
const characterId = (n: number) => `char_${pad(n)}`
const happeningId = (n: number) => `hap_${pad(n)}`
const awarenessId = (n: number) => `haw_${pad(n)}`
const loreId = (n: number) => `lore_${pad(n)}`
const relationshipId = (n: number) => `rel_${pad(n)}`

const turnAction = (prefix: string, turn: number) => `${prefix}_turn_${turn}`
const editAction = (prefix: string, turn: number) => `${prefix}_edit_${turn}`
const closeAction = (prefix: string, chapter: number) => `${prefix}_close_${chapter}`

const happeningRow = (branchId: string, id: string) => ({
  id,
  branch_id: branchId,
  title: `Happening ${id}`,
  description: PROSE,
  ...STAMPS,
})

const awarenessRow = (branchId: string, id: string, character: string, happening: string) => ({
  id,
  branch_id: branchId,
  character_id: character,
  happening_id: happening,
  retrieval_count: 0,
})

const loreRow = (branchId: string, id: string, title: string) => ({
  id,
  branch_id: branchId,
  title,
  body: PROSE,
  injection_mode: 'auto',
  ...STAMPS,
})

function seedCast(insert: InsertRow, branchId: string): void {
  for (let i = 0; i < CHARACTERS; i += 1)
    insert('entities', {
      id: characterId(i),
      branch_id: branchId,
      kind: 'character',
      name: `Person ${i}`,
      description: PROSE,
      status: 'active',
      injection_mode: 'auto',
      ...STAMPS,
    })
  for (let i = 0; i < HAPPENINGS; i += 1)
    insert('happenings', happeningRow(branchId, happeningId(i)))
  // The offset per lap keeps a character and a happening from meeting twice (haw_natural_uniq).
  for (let i = 0; i < AWARENESS; i += 1) {
    const character = characterId((i + Math.floor(i / HAPPENINGS)) % CHARACTERS)
    insert(
      'happening_awareness',
      awarenessRow(branchId, awarenessId(i), character, happeningId(i % HAPPENINGS)),
    )
  }
  for (let i = 0; i < LORE; i += 1) {
    const title = i < TERM_TARGETS ? `The lantern oath ${i}` : `Lore ${i}`
    insert('lore', loreRow(branchId, loreId(i), title))
  }
  for (let i = 0; i < RELATIONSHIPS; i += 1)
    insert('character_relationships', {
      id: relationshipId(i),
      branch_id: branchId,
      a_id: characterId(i),
      b_id: characterId(i + RELATIONSHIPS),
      kind: 'ally',
      ...STAMPS,
    })
  for (let i = 0; i < TRANSLATIONS; i += 1)
    insert('translations', {
      id: `tr_${pad(i)}`,
      branch_id: branchId,
      target_kind: 'entity',
      target_id: characterId(i),
      field: 'name',
      language: 'es',
      ...STAMPS,
    })
}

type Log = {
  branchId: string
  /** Leads the ids this branch writes itself, so a fork's never repeat main's. */
  prefix: string
  position: number
  turn: number
  clock: number
  /** Entries since the last close. */
  open: string[]
}

const startLog = (branchId: string, prefix: string): Log => ({
  branchId,
  prefix,
  position: 0,
  turn: 0,
  clock: BASE_MS,
  open: [],
})

type LoggedWrite = {
  entryId: string | null
  actionId: string
  source: Delta['source']
  table: string
  id: string
  op: Delta['op']
  payload?: Record<string, unknown>
}

type Writer = {
  log: Log
  insert: InsertRow
  write: (write: LoggedWrite) => void
  pick: (below: number) => number
}

function writeTurn({ log, insert, write, pick }: Writer): void {
  log.turn += 1
  const entryId = `${log.prefix}_entry_${log.turn}`
  const run = { entryId, actionId: turnAction(log.prefix, log.turn) }
  insert('story_entries', {
    id: entryId,
    branch_id: log.branchId,
    position: log.turn,
    kind: 'ai_reply',
    content: PROSE,
    created_at: log.clock,
  })
  log.open.push(entryId)
  write({ ...run, source: 'ai_classifier', table: 'story_entries', id: entryId, op: 'create' })
  write({
    ...run,
    source: 'piggyback_tagged_block',
    table: 'entities',
    id: characterId(pick(CHARACTERS)),
    op: 'update',
    payload: { state: { current_location_id: null, traits: ['wary', 'loyal'] } },
  })
  // A retrieval bump, which the hub lists and World doesn't.
  write({
    ...run,
    source: 'ai_classifier',
    table: 'happening_awareness',
    id: awarenessId(pick(AWARENESS)),
    op: 'update',
    payload: { retrievalCount: pick(9) },
  })
  if (log.turn % 5 === 0)
    write({
      entryId: null,
      actionId: editAction(log.prefix, log.turn),
      source: 'user_edit',
      table: 'lore',
      id: loreId(pick(LORE)),
      op: 'update',
      payload: { body: PROSE },
    })
}

function deletedEntity(branchId: string, id: string, pick: Writer['pick']) {
  const held = { branchId, createdAt: BASE_MS, updatedAt: BASE_MS }
  return {
    ...held,
    id,
    kind: 'character',
    name: `Gone ${id}`,
    description: PROSE,
    status: 'active',
    injectionMode: 'auto',
    state: { visual: { hair: 'dark' }, traits: ['wary'], drives: ['home'] },
    relationships: [0, 1].map((k) => ({
      ...held,
      id: `${id}_rel${k}`,
      aId: characterId(pick(CHARACTERS)),
      bId: id,
      kind: 'ally',
      inverseKind: null,
    })),
    involvements: [0, 1].map((k) => ({
      id: `${id}_hinv${k}`,
      branchId,
      entityId: id,
      happeningId: happeningId(pick(HAPPENINGS)),
      role: 'witness',
    })),
    awareness: [0, 1, 2].map((k) => ({
      id: `${id}_haw${k}`,
      branchId,
      characterId: id,
      happeningId: happeningId(pick(HAPPENINGS)),
      retrievalCount: 0,
    })),
    translations: [
      {
        ...held,
        id: `${id}_tr`,
        targetKind: 'entity',
        targetId: id,
        field: 'name',
        language: 'es',
      },
    ],
  }
}

/** 300 deltas: 1 chapter, 60 stamps, 60 + 60 + 90 + 10 creates, 8 + 2 deletes, 9 updates. */
function writeClose({ log, insert, write, pick }: Writer): void {
  const { branchId } = log
  const chapter = log.turn / TURNS_PER_CHAPTER
  const ids = `${log.prefix}_c${chapter}`
  const stamped = log.open
  const run = {
    entryId: stamped[stamped.length - 1],
    actionId: closeAction(log.prefix, chapter),
    source: 'chapter_close',
  } as const
  const create = (table: string, row: Row) => {
    insert(table, row)
    write({ ...run, table, id: row.id, op: 'create' })
  }

  create('chapters', {
    id: `${ids}_chapter`,
    branch_id: branchId,
    sequence_number: chapter,
    title: `The siege, part ${chapter}`,
    summary: PROSE,
    theme: 'loss',
    start_entry_id: stamped[0],
    end_entry_id: run.entryId,
    token_count: 24_000,
    closed_at: log.clock,
    ...STAMPS,
  })
  for (const id of stamped)
    write({ ...run, table: 'story_entries', id, op: 'update', payload: { chapterId: null } })
  log.open = []

  const events = Array.from({ length: 60 }, (_, i) => `${ids}_hap${i}`)
  for (const id of events) create('happenings', happeningRow(branchId, id))
  for (const [i, happening] of events.entries())
    create('happening_involvements', {
      id: `${ids}_hinv${i}`,
      branch_id: branchId,
      happening_id: happening,
      entity_id: characterId(i),
    })
  for (let i = 0; i < 90; i += 1)
    create(
      'happening_awareness',
      awarenessRow(branchId, `${ids}_haw${i}`, characterId(i), events[i % events.length]),
    )
  for (let i = 0; i < 10; i += 1)
    create('lore', loreRow(branchId, `${ids}_lore${i}`, `Lore of part ${chapter}, ${i}`))

  for (let i = 0; i < 8; i += 1) {
    const id = `${ids}_lost${i}`
    write({
      ...run,
      table: 'lore',
      id,
      op: 'delete',
      payload: { id, branchId, title: `Lost ${id}`, body: PROSE, injectionMode: 'auto' },
    })
  }
  for (let i = 0; i < 2; i += 1) {
    const id = `${ids}_gone${i}`
    const payload = deletedEntity(branchId, id, pick)
    write({ ...run, table: 'entities', id, op: 'delete', payload })
  }
  for (let i = 0; i < 9; i += 1)
    write({
      ...run,
      table: 'character_relationships',
      id: relationshipId(pick(RELATIONSHIPS)),
      op: 'update',
      payload: { kind: 'rival' },
    })
}

/** Turns and closes from where `log` stands until it holds `until` deltas. */
function continueLog(insert: InsertRow, log: Log, until: number, rand: () => number): void {
  const writer: Writer = {
    log,
    insert,
    pick: (below) => Math.floor(rand() * below),
    write: ({ entryId, actionId, source, table, id, op, payload }) => {
      if (log.position >= until) return
      log.position += 1
      log.clock += TICK_MS
      insert('deltas', {
        id: `${log.prefix}_delta_${log.position}`,
        branch_id: log.branchId,
        entry_id: entryId,
        action_id: actionId,
        log_position: log.position,
        source,
        target_table: table,
        target_id: id,
        op,
        undo_payload: payload === undefined ? null : JSON.stringify(payload),
        encoding_version: 1,
        created_at: log.clock,
      })
    },
  }
  while (log.position < until) {
    writeTurn(writer)
    if (log.turn % TURNS_PER_CHAPTER === 0) writeClose(writer)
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
  sqlite.exec('BEGIN')
  seedCast(insert, MAIN)
  continueLog(insert, main, FORK_AT, rand)
  sqlite.exec('COMMIT')

  cloneBranch(sqlite, MAIN, FORK)
  const forked = { ...main, open: [...main.open] }

  sqlite.exec('BEGIN')
  continueLog(insert, main, LOG_ROWS, rand)
  // The fork's own rows are the story's newest.
  const fork: Log = { ...forked, branchId: FORK, prefix: 'f', clock: main.clock }
  continueLog(insert, fork, FORK_AT + FORK_OWN, rand)
  seedCast(insert, OTHER)
  continueLog(insert, startLog(OTHER, 'o'), LOG_ROWS, rand)
  sqlite.exec('COMMIT')

  return { db, sqlite, mainHeadMs: main.clock, forkHeadMs: fork.clock }
}

/** One priced read; `run` gives how many rows, or what count, it returned. */
type Read = { label: string; run: (db: Db) => Promise<number> }

async function time(run: () => Promise<unknown>, runs = 30): Promise<string> {
  for (let i = 0; i < 3; i += 1) await run()
  const samples: number[] = []
  for (let i = 0; i < runs; i += 1) {
    const start = performance.now()
    await run()
    samples.push(performance.now() - start)
  }
  samples.sort((a, b) => a - b)
  const p90 = samples[Math.floor(runs * 0.9)]
  return `median ${median(samples).toFixed(2)} ms, p90 ${p90.toFixed(2)} ms`
}

const NO_FILTERS: DeltaLogFilters = {
  sources: null,
  tables: null,
  since: null,
  actionId: null,
  text: null,
}

const CLOSE = closeAction('m', 10)

type ScopeArgs = { since: number; text: DeltaLogTextMatch; deep: DeltaLogCursor; focus: Delta }

function scopeReads(scope: DeltaLogScope, { since, text, deep, focus }: ScopeArgs): Read[] {
  const page = (
    label: string,
    filters: Partial<DeltaLogFilters>,
    cursor: DeltaLogCursor | null = null,
  ): Read => ({
    label,
    run: async (db) =>
      (await loadDeltaLogPage(db, { scope, filters: { ...NO_FILTERS, ...filters }, cursor })).rows
        .length,
  })
  return [
    page('first page', {}),
    page('a page 9,000 rows down', {}, deep),
    page('source user_edit', { sources: ['user_edit'] }),
    page('table lore', { tables: ['lore'] }),
    page('Last 1h', { since }),
    page("a close's action", { actionId: CLOSE }),
    page(`free text "${TERM}", ${text.targets.length} targets`, { text }),
    { label: 'count', run: (db) => countDeltaLog(db, scope) },
    {
      label: `arrival at a row ${FOCUS_DEPTH} deep in a close, counted then read once`,
      run: async (db) => {
        const filters = { ...NO_FILTERS, actionId: CLOSE }
        const through = cursorOf(focus)
        const above = await countDeltaLogThrough(db, { scope, filters, through })
        const limit = above + DELTA_LOG_PAGE_SIZE
        return (await loadDeltaLogPage(db, { scope, filters, cursor: null, limit })).rows.length
      },
    },
  ]
}

function rowReads(focus: Delta, text: DeltaLogTextMatch): Read[] {
  const nameMap = async (db: Db, branchId: string) => (await loadDeltaNameMap(db, branchId)).length
  return [
    { label: 'name map, one branch', run: (db) => nameMap(db, MAIN) },
    {
      label: 'name map, both branches',
      run: async (db) => {
        const [main, fork] = await Promise.all([nameMap(db, MAIN), nameMap(db, FORK)])
        return main + fork
      },
    },
    {
      label: 'focus row',
      run: async (db) => ((await readDeltaRow(db, MAIN, focus.id)) === null ? 0 : 1),
    },
    {
      label: 'focus row, tested against a free text that hides it',
      run: async (db) => ((await readDeltaRow(db, MAIN, focus.id, text)) === null ? 0 : 1),
    },
    {
      label: "inspector, a turn's three actions",
      run: async (db) => {
        const actionIds = [turnAction('m', 600), turnAction('m', 599), editAction('m', 600)]
        return (await readTurnDeltas(db, { branchId: MAIN, actionIds, userEdits: null })).length
      },
    },
    {
      label: "inspector, a close's action and a span of user edits",
      run: async (db) => {
        const userEdits = { from: focus.logPosition - 2_000, to: focus.logPosition }
        return (await readTurnDeltas(db, { branchId: MAIN, actionIds: [CLOSE], userEdits })).length
      },
    },
  ]
}

async function cursorAt(db: Db, scope: DeltaLogScope, depth: number): Promise<DeltaLogCursor> {
  const { next } = await loadDeltaLogPage(db, {
    scope,
    filters: NO_FILTERS,
    cursor: null,
    limit: depth,
  })
  if (next === null) throw new Error(`the log ends before row ${depth}`)
  return next
}

async function textMatch(db: Db, branchIds: readonly string[]): Promise<DeltaLogTextMatch> {
  const maps = new Map(
    await Promise.all(branchIds.map(async (id) => [id, await loadDeltaNameMap(db, id)] as const)),
  )
  const match = matchDeltaLogText(TERM, maps)
  if (match === null) throw new Error(`"${TERM}" read as a blank text`)
  return match
}

describe('delta log cost', () => {
  it('prints each read of the hub', async () => {
    const { db, sqlite, mainHeadMs, forkHeadMs } = await build()
    const thisBranch: DeltaLogScope = { kind: 'branch', branchId: MAIN }
    const allBranches: DeltaLogScope = { kind: 'story', branchIds: [MAIN, FORK] }

    const close = await loadDeltaLogPage(db, {
      scope: thisBranch,
      filters: { ...NO_FILTERS, actionId: CLOSE },
      cursor: null,
      limit: 300,
    })
    const focus = close.rows[FOCUS_DEPTH - 1]
    const text = await textMatch(db, [MAIN])

    const sections: [string, Read[]][] = [
      [
        'This branch (10,000 rows)',
        scopeReads(thisBranch, {
          since: mainHeadMs - HOUR_MS,
          text,
          deep: await cursorAt(db, thisBranch, DEPTH),
          focus,
        }),
      ],
      [
        'All branches (17,000 rows)',
        scopeReads(allBranches, {
          since: forkHeadMs - HOUR_MS,
          text: await textMatch(db, [MAIN, FORK]),
          deep: await cursorAt(db, allBranches, DEPTH),
          focus,
        }),
      ],
      ['Names, one row, the inspector', rowReads(focus, text)],
    ]

    const lines: string[] = []
    for (const [heading, reads] of sections) {
      lines.push('', heading)
      for (const { label, run } of reads) {
        lines.push(`  ${label}: ${await time(() => run(db))} (${await run(db)})`)
        for (const { plan } of await plannedQueries(sqlite, run))
          lines.push(...plan.map((line) => `      ${line}`))
      }
    }
    process.stdout.write(`${lines.join('\n')}\n\n`)
  }, 300_000)
})

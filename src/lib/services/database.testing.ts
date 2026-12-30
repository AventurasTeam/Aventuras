import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import type {
  Branch,
  Chapter,
  CheckpointRecord,
  Entry,
  StoryEntry,
  WorldStateRecord,
} from '#lib/types/index.ts'
import type { CreateStoryInput, TableName } from './database.ts'
import type { DbStatement } from './dbStatement.ts'

/**
 * Real SQLite for tests of what a query does, standing in for both Tauri modules `database.ts`
 * uses. Every open is a new, migrated, in-memory database, so `database.close()` between tests
 * empties it.
 *
 *   vi.mock('@tauri-apps/plugin-sql', () => import('./database.testing.ts'))
 *   vi.mock('@tauri-apps/api/core', () => import('./database.testing.ts'))
 */

const migrationsDir = new URL('../../../src-tauri/migrations/', import.meta.url)
const migrations = readdirSync(migrationsDir)
  .filter((file) => file.endsWith('.sql'))
  .toSorted()
  .map((file) => readFileSync(new URL(file, migrationsDir), 'utf-8'))

let db: DatabaseSync | null = null

function openDb(): DatabaseSync {
  if (!db) throw new Error('The test database is not open')
  return db
}

/** Tauri sends arguments as JSON, which turns `undefined` into `null`. */
const overIpc = <T>(value: T): T => JSON.parse(JSON.stringify(value))

/** Binds as the SQL plugin does, which stores a boolean or an object as its JSON text. */
function pluginValue(value: unknown): SQLInputValue {
  if (value === null || typeof value === 'number' || typeof value === 'string') return value
  return JSON.stringify(value)
}

/** Binds as `db_tx.rs` does, which refuses an array or an object. */
function transactionValue(value: unknown): SQLInputValue {
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'number') return Number.isInteger(value) ? BigInt(value) : value
  if (value === null || typeof value === 'string') return value
  throw new Error(`unsupported parameter type in transaction: ${JSON.stringify(value)}`)
}

const connection = {
  async execute(sql: string, values: unknown[] = []) {
    const { changes, lastInsertRowid } = openDb()
      .prepare(sql)
      .run(...overIpc(values).map(pluginValue))
    return { rowsAffected: Number(changes), lastInsertId: Number(lastInsertRowid) }
  },
  async select(sql: string, values: unknown[] = []) {
    return overIpc(
      openDb()
        .prepare(sql)
        .all(...overIpc(values).map(pluginValue)),
    )
  },
  async close() {
    db?.close()
    db = null
  },
}

export default {
  async load() {
    db = new DatabaseSync(':memory:')
    for (const migration of migrations) db.exec(migration)
    return connection
  },
}

export async function invoke(command: string, args: { statements: DbStatement[] }) {
  if (command !== 'db_transaction') throw new Error(`Not available in tests: ${command}`)
  const transaction = openDb()
  transaction.exec('BEGIN')
  try {
    const affected = overIpc(args.statements).map(({ sql, params }) =>
      Number(transaction.prepare(sql).run(...params.map(transactionValue)).changes),
    )
    transaction.exec('COMMIT')
    return affected
  } catch (error) {
    transaction.exec('ROLLBACK')
    throw error
  }
}

/** The ids of every row in a table, sorted. */
export function idsIn(table: TableName): string[] {
  const rows = openDb().prepare(`SELECT id FROM ${table} ORDER BY id`).all()
  return rows.map((row) => String(row.id))
}

export const testStory = (id = 's1'): CreateStoryInput => ({
  id,
  title: 'Story',
  description: null,
  genre: null,
  templateId: null,
  mode: 'adventure',
  settings: null,
  memoryConfig: null,
  retryState: null,
  timeTracker: null,
  currentBranchId: null,
  currentBgImage: null,
})

type Row<T> = Partial<T> & { id: string }

export const testStoryEntry = (entry: Row<StoryEntry>): StoryEntry => ({
  storyId: 's1',
  type: 'narration',
  content: '',
  parentId: null,
  position: 0,
  createdAt: 1,
  metadata: null,
  branchId: null,
  ...entry,
})

export const testBranch = (branch: Row<Branch> & { forkEntryId: string }): Branch => ({
  storyId: 's1',
  name: branch.id,
  parentBranchId: null,
  checkpointId: null,
  createdAt: 1,
  ...branch,
})

export const testChapter = (
  chapter: Row<Chapter> & { startEntryId: string; endEntryId: string },
): Chapter => ({
  storyId: 's1',
  number: 1,
  title: null,
  entryCount: 1,
  summary: '',
  startTime: null,
  endTime: null,
  keywords: [],
  characters: [],
  locations: [],
  plotThreads: [],
  emotionalTone: null,
  branchId: null,
  createdAt: 1,
  ...chapter,
})

export const testCheckpoint = (
  checkpoint: Row<CheckpointRecord> & { lastEntryId: string },
): CheckpointRecord => ({
  storyId: 's1',
  name: checkpoint.id,
  lastEntryPreview: null,
  entryCount: 1,
  entriesSnapshot: [],
  charactersSnapshot: [],
  locationsSnapshot: [],
  itemsSnapshot: [],
  storyBeatsSnapshot: [],
  chaptersSnapshot: [],
  timeTrackerSnapshot: null,
  createdAt: 1,
  ...checkpoint,
})

export const testLorebookEntry = (entry: Row<Entry>): Entry => ({
  storyId: 's1',
  name: entry.id,
  type: 'concept',
  description: '',
  hiddenInfo: null,
  aliases: [],
  state: { type: 'concept' } as Entry['state'],
  adventureState: null,
  creativeState: null,
  injection: { mode: 'keyword', keywords: [], priority: 0 },
  createdBy: 'user',
  createdAt: 1,
  updatedAt: 1,
  loreManagementBlacklisted: false,
  branchId: null,
  ...entry,
})

/** A change to some character, recorded on an entry. */
export const testChange = (change: {
  id: string
  entryId: string
  branchId?: string | null
}): WorldStateRecord => ({
  storyId: 's1',
  branchId: null,
  seq: 0,
  createdAt: 1,
  kind: 'change',
  origin: 'manual',
  entityType: 'character',
  entityId: 'c1',
  op: 'delete',
  before: null,
  after: null,
  ...change,
})

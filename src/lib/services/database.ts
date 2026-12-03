import Database from '@tauri-apps/plugin-sql'
import { invoke } from '@tauri-apps/api/core'
import {
  RECORD_COLUMNS,
  markRecord,
  markToRow,
  recordToRow,
  rowToMark,
  rowToRecord,
} from './stateTracking'
import type {
  Story,
  StoryEntry,
  Character,
  Location,
  Item,
  StoryBeat,
  Chapter,
  Checkpoint,
  CheckpointRecord,
  Branch,
  Entry,
  EntryType,
  EntryPreview,
  PersistentRetryState,
  StyleReview,
  TimeTracker,
  TimeAnchor,
  EmbeddedImage,
  EmbeddedImageMeta,
  EmbeddedImageStatus,
  VaultCharacter,
  VaultLorebook,
  VaultLorebookEntry,
  VaultScenario,
  VaultTag,
  VaultType,
  VaultConversation,
  VisualDescriptors,
  WorldStateSnapshot,
  WorldStateMark,
  WorldStateRecord,
} from '#lib/types/index.ts'
import type {
  PresetPack,
  PackTemplate,
  CustomVariable,
  RuntimeVariable,
  RuntimeVariableType,
  RuntimeEntityType,
  EnumOption,
} from '#lib/services/packs/types.ts'
import { hashContent, packTemplateHashes } from '#lib/services/packs/hash.ts'
import { timeAnchorUpsert } from '#lib/services/storyTime/index.ts'
import {
  packReplacementStatements,
  shippedTemplateStatements,
} from '#lib/services/packs/replace-statements.ts'
import type { PackExport } from '#lib/services/packs/validation.ts'
import type { SyncEntityType, SyncPeer, SyncSection, SyncVector } from '#lib/types/sync.ts'
import { readStorySettings } from '#lib/utils/storySettings.ts'
import { toStyleReview, validPhrases } from '#lib/services/ai/sdk/schemas/index.ts'
import { uniqueTerms } from '#lib/utils/text.ts'
import { stringToDescriptors } from '#lib/utils/visualDescriptors.ts'
import {
  uniqueInjectionTerms,
  withUniqueEntryTerms,
  withUniqueVaultEntryTerms,
} from '#lib/utils/lorebookTerms.ts'

/**
 * A runtime variable's slot in an entity's metadata JSON.
 *
 * The key is quoted rather than spliced bare: SQLite reads an unquoted path segment up to
 * the next `.` or `[`, so an id carrying either would address a different slot and the
 * UPDATE would match nothing — silently, since a path that finds no key is not an error.
 *
 * A quote or a backslash inside the segment has no escape at all in SQLite's path grammar,
 * so ids carrying one are refused here. Every id is a `crypto.randomUUID()`, which cannot
 * contain either; the check is what keeps that true if the ids ever change shape.
 */
function runtimeVarPath(defId: string, field?: string): string {
  if (/["\\]/.test(defId)) {
    throw new Error(`runtime variable id cannot be addressed in a JSON path: ${defId}`)
  }
  const key = `$."runtimeVars"."${defId}"`
  return field ? `${key}."${field}"` : key
}

/** Entity tables that can carry runtime-variable values in their metadata JSON. */
const RUNTIME_VAR_ENTITY_TABLES = ['characters', 'locations', 'items', 'story_beats'] as const

/** Must match the partial index in migration 047, or SQLite scans the table instead. */
const IN_PROGRESS_IMAGES = "status IN ('pending', 'generating')"

/** SET clause for an unfinished row, with one `?` for the reason: a row still holding pixels reverts to `complete`. */
const SETTLE_UNFINISHED_IMAGE = `status = CASE WHEN image_data <> '' THEN 'complete' ELSE 'failed' END,
   error_message = CASE WHEN image_data <> '' THEN NULL ELSE ? END`

export interface DbStatement {
  sql: string
  params: unknown[]
}

function statement(sql: string, params: unknown[]): DbStatement {
  return { sql, params }
}

/** `branch_id` matching one of `branchIds`, `null` being the main branch; null for none. */
function branchClause(branchIds: (string | null)[]): { sql: string; params: string[] } | null {
  const named = branchIds.filter((id): id is string => id !== null)
  const clauses = [
    ...(branchIds.includes(null) ? ['branch_id IS NULL'] : []),
    ...(named.length > 0 ? [`branch_id IN (${named.map(() => '?').join(', ')})`] : []),
  ]
  return clauses.length > 0 ? { sql: `(${clauses.join(' OR ')})`, params: named } : null
}

/** Statements over `ids` in chunks that stay under SQLite's bound-parameter limit. */
function chunkedStatements(
  ids: string[],
  build: (slice: string[], placeholders: string) => DbStatement[],
): DbStatement[] {
  const CHUNK = 500
  const statements: DbStatement[] = []
  for (let i = 0; i < ids.length; i += CHUNK) {
    const slice = ids.slice(i, i + CHUNK)
    statements.push(...build(slice, slice.map(() => '?').join(',')))
  }
  return statements
}

/** `DELETE ... IN (...)`, chunked. */
function deleteInStatements(table: string, column: string, ids: string[]): DbStatement[] {
  return chunkedStatements(ids, (slice, list) => [
    statement(`DELETE FROM ${table} WHERE ${column} IN (${list})`, slice),
  ])
}

/**
 * What `createStory` accepts: a `Story` minus its timestamps, plus the two pack columns.
 *
 * `packId` and `customVariableValues` are not on `Story` — they are read through
 * `getStoryPackId` / `getStoryCustomVariables` rather than off the loaded row — so they ride
 * here as optional extras instead.
 */
export type CreateStoryInput = Omit<Story, 'createdAt' | 'updatedAt'> & {
  packId?: string | null
  customVariableValues?: Record<string, string> | null
}

/**
 * Migrate visual descriptors from old string array format to new structured object format.
 * Handles both old format (string[]) and new format (VisualDescriptors object).
 */
function migrateVisualDescriptors(data: unknown): VisualDescriptors {
  // Already new format (object with known keys)
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const obj = data as Record<string, unknown>
    // Check if it has any of our expected keys
    if (
      'face' in obj ||
      'hair' in obj ||
      'eyes' in obj ||
      'build' in obj ||
      'clothing' in obj ||
      'accessories' in obj ||
      'distinguishing' in obj
    ) {
      return data as VisualDescriptors
    }
  }

  // Old format: string array like ["Face: pale skin", "Hair: long brown"]
  if (Array.isArray(data)) {
    const result: VisualDescriptors = {}
    const categoryMap: Record<string, keyof VisualDescriptors> = {
      face: 'face',
      skin: 'face',
      hair: 'hair',
      eyes: 'eyes',
      eye: 'eyes',
      build: 'build',
      height: 'build',
      body: 'build',
      physique: 'build',
      clothing: 'clothing',
      clothes: 'clothing',
      outfit: 'clothing',
      attire: 'clothing',
      accessories: 'accessories',
      accessory: 'accessories',
      distinguishing: 'distinguishing',
      scar: 'distinguishing',
      scars: 'distinguishing',
      marks: 'distinguishing',
      mark: 'distinguishing',
      tattoo: 'distinguishing',
    }

    for (const desc of data) {
      if (typeof desc !== 'string') continue

      // Try to match "Category: value" pattern
      const match = desc.match(/^([A-Za-z\s]+):\s*(.+)$/)
      if (match) {
        const [, category, value] = match
        const key = categoryMap[category.toLowerCase().trim()] || 'distinguishing'
        // Append to existing value if key already exists
        if (result[key]) {
          result[key] = `${result[key]}, ${value.trim()}`
        } else {
          result[key] = value.trim()
        }
      }
    }

    return result
  }

  // Empty or unknown format
  return {}
}

interface StyleReviewRow {
  id: string
  story_id: string
  entry_id: string
  phrases: string | null
  overall_assessment: string
  reviewed_entry_count: number
  failure: string | null
  created_at: number
}

/** A row whose phrases cannot be read is treated as a failed review, not as an error. */
function rowToStyleReview(row: StyleReviewRow): StyleReview {
  const fields = {
    id: row.id,
    storyId: row.story_id,
    entryId: row.entry_id,
    overallAssessment: row.overall_assessment,
    reviewedEntryCount: row.reviewed_entry_count,
    createdAt: row.created_at,
  }
  return toStyleReview(fields, row.phrases === null ? null : readPhrases(row.phrases), row.failure)
}

function readPhrases(json: string) {
  try {
    return validPhrases(JSON.parse(json))
  } catch {
    return null
  }
}

function parseInjection(raw: string | null): Entry['injection'] {
  const stored = raw ? JSON.parse(raw) : null
  return uniqueInjectionTerms(
    stored && typeof stored === 'object' ? stored : { mode: 'keyword', keywords: [], priority: 0 },
  )
}

function parseVaultEntries(raw: string | null): VaultLorebookEntry[] {
  const stored: unknown = raw ? JSON.parse(raw) : []
  if (!Array.isArray(stored)) return []
  return stored.filter((e) => e && typeof e === 'object').map(withUniqueVaultEntryTerms)
}

export interface SyncRecord {
  syncId: string
  vector: SyncVector
  lastSynced: Record<string, number>
}

interface SyncRecordRow {
  local_id: string
  sync_id: string
  device_id: string | null
  counter: number | null
  last_synced_at: number | null
}

interface SqlBatchStatement {
  sql: string
  params?: unknown[]
}

export interface SyncListingRow {
  localId: string
  name: string
  author: string | null
  updatedAt: number
}

const SYNC_LISTINGS: Record<
  SyncSection,
  { table: string; name: string; author: string; where?: string }
> = {
  stories: { table: 'stories', name: 'title', author: 'NULL' },
  characters: { table: 'character_vault', name: 'name', author: 'NULL' },
  lorebooks: { table: 'lorebook_vault', name: 'name', author: 'NULL' },
  scenarios: { table: 'scenario_vault', name: 'name', author: 'NULL' },
  packs: { table: 'preset_packs', name: 'name', author: 'author', where: 'is_default = 0' },
}

function packContentStatements(
  packId: string,
  packData: PackExport,
  hashes: Map<string, string>,
): SqlBatchStatement[] {
  return packReplacementStatements({
    packId,
    packData,
    hashes,
    ids: {
      templates: packData.templates.map(() => crypto.randomUUID()),
      variables: packData.variables.map(() => crypto.randomUUID()),
    },
    now: Date.now(),
  })
}

function mapSyncRecords(rows: SyncRecordRow[]): Map<string, SyncRecord> {
  const records = new Map<string, SyncRecord>()
  for (const row of rows) {
    const record = records.get(row.local_id) ?? { syncId: row.sync_id, vector: {}, lastSynced: {} }
    records.set(row.local_id, record)
    if (row.device_id === null) continue
    record.vector[row.device_id] = row.counter ?? 0
    if (row.last_synced_at !== null) record.lastSynced[row.device_id] = row.last_synced_at
  }
  return records
}

// SPIKE(search-index) check 2/3: every plugin-pool connection has vec0 and foreign keys on.
// Temp tables are per connection, so distinct tags count the connections the burst reached.
async function spikeProbe(db: Database): Promise<string[]> {
  const lines: string[] = []
  const settle = async <T>(n: number, f: () => Promise<T>) =>
    Promise.allSettled(Array.from({ length: n }, f))
  const tag = await settle(60, () =>
    db.execute('CREATE TEMP TABLE IF NOT EXISTS spike_conn AS SELECT hex(randomblob(4)) AS id'),
  )
  lines.push(`tag: ${tag.filter((r) => r.status === 'rejected').length} rejected of 60`)
  const res = await settle(120, () =>
    db.select<{ id: string | null; v: string; fk: number }[]>(
      `SELECT (SELECT id FROM spike_conn) AS id, vec_version() AS v,
              (SELECT foreign_keys FROM pragma_foreign_keys) AS fk`,
    ),
  )
  const bare = await settle(120, () =>
    db.select<{ v: string; fk: number }[]>(
      'SELECT vec_version() AS v, (SELECT foreign_keys FROM pragma_foreign_keys) AS fk',
    ),
  )
  const bareOk = bare.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
  lines.push(
    `bare: ${bareOk.length}/120 ok, vec ${[...new Set(bareOk.map((r) => r.v))].join(',')}, fk ${[...new Set(bareOk.map((r) => r.fk))].join(',')}`,
  )
  const ok = res.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
  const errors = res.flatMap((r) => (r.status === 'rejected' ? [String(r.reason)] : []))
  lines.push(`select: ${ok.length} ok, ${errors.length} failed ${[...new Set(errors)].join(' | ')}`)
  lines.push(`connections seen: ${new Set(ok.map((r) => r.id)).size}`)
  lines.push(`vec_version: ${[...new Set(ok.map((r) => r.v))].join(',')}`)
  lines.push(`foreign_keys: ${[...new Set(ok.map((r) => r.fk))].join(',')}`)
  return lines
}

class DatabaseService {
  private db: Database | null = null
  /** Pending open promise — prevents concurrent callers from opening the DB twice. */
  private dbPromise: Promise<Database> | null = null

  async init(): Promise<void> {
    if (this.db) return
    if (!this.dbPromise) {
      this.dbPromise = Database.load('sqlite:aventura.db')
        .then(async (db) => {
          // Enable foreign key enforcement (SQLite disables by default).
          // Must run exactly once per connection; placing it here (instead of
          // after the await below) avoids concurrent callers re-issuing it.
          await db.execute('PRAGMA foreign_keys = ON')
          // ADR(automatic-writes-dont-count): the app's setup held this for the migrations that
          // load just ran; it must be gone before any write that is the user's.
          await db.execute("DELETE FROM sync_suspend WHERE reason = 'migration'")
          this.db = db
          return db
        })
        .catch((err) => {
          this.dbPromise = null
          throw err
        })
    }
    await this.dbPromise
  }

  /**
   * Close the database connection. After calling this, the next
   * getDb() / init() call will re-open the connection.
   */
  async close(): Promise<void> {
    if (this.db) {
      await this.db.close()
      this.db = null
      this.dbPromise = null
    }
  }

  private async getDb(): Promise<Database> {
    if (!this.db) {
      await this.init()
    }
    return this.db!
  }

  async spikeProbe(): Promise<string[]> {
    return spikeProbe(await this.getDb())
  }

  async runStatement(stmt: DbStatement | null): Promise<void> {
    if (!stmt) return
    const db = await this.getDb()
    await db.execute(stmt.sql, stmt.params)
  }

  /**
   * Run statements atomically, on one connection, through the Rust side.
   *
   * Returns the rows affected by each, in order. The whole batch rolls back on the first
   * error, and the rejection carries the failing statement's message.
   */
  async transaction(statements: { sql: string; params?: unknown[] }[]): Promise<number[]> {
    if (statements.length === 0) return []
    // The command opens the file itself with `create_if_missing(false)`, so the plugin has
    // to have been through load and migrations first.
    await this.getDb()
    return invoke<number[]>('db_transaction', {
      statements: statements.map(({ sql, params }) => ({
        sql,
        // `undefined` and `NaN` both serialize to JSON null on the way over, where the
        // command can no longer tell them from a deliberate NULL and writes one. Caught
        // here, while the caller's mistake is still visible as one.
        params: (params ?? []).map((param) => {
          if (param === undefined || (typeof param === 'number' && Number.isNaN(param))) {
            throw new Error(`transaction parameter is ${String(param)}: ${sql}`)
          }
          return param
        }),
      })),
    })
  }

  /**
   * Runs `statements` as one transaction that sync does not count as an edit, and returns the rows
   * each of them affected. For a write the app makes on its own and every device would make alike;
   * a user's edit must not come through here.
   *
   * ADR(automatic-writes-dont-count): the row is held in the same transaction, so a failure or a
   * crash cannot leave counting off.
   */
  async withoutSyncCounting(reason: string, statements: DbStatement[]): Promise<number[]> {
    if (statements.length === 0) return []
    const counts = await this.transaction([
      statement('INSERT INTO sync_suspend (reason) VALUES (?)', [reason]),
      ...statements,
      statement('DELETE FROM sync_suspend WHERE reason = ?', [reason]),
    ])
    return counts.slice(1, -1)
  }

  /**
   * Execute a raw SQL query for debugging purposes.
   * SELECT queries return rows; other queries return affected row count.
   */
  async rawQuery(
    sql: string,
  ): Promise<{ columns: string[]; rows: Record<string, unknown>[]; rowsAffected?: number }> {
    const db = await this.getDb()
    const trimmed = sql.trim().toUpperCase()
    if (
      trimmed.startsWith('SELECT') ||
      trimmed.startsWith('PRAGMA') ||
      trimmed.startsWith('EXPLAIN')
    ) {
      const rows = await db.select<Record<string, unknown>[]>(sql)
      const columns = rows.length > 0 ? Object.keys(rows[0]) : []
      return { columns, rows }
    } else {
      const result = await db.execute(sql)
      return {
        columns: ['rowsAffected'],
        rows: [{ rowsAffected: result.rowsAffected }],
        rowsAffected: result.rowsAffected,
      }
    }
  }

  // Settings operations
  async getSetting(key: string): Promise<string | null> {
    const db = await this.getDb()
    const result = await db.select<{ value: string }[]>(
      'SELECT value FROM settings WHERE key = ?',
      [key],
    )
    return result.length > 0 ? result[0].value : null
  }

  async setSetting(key: string, value: string): Promise<void> {
    const db = await this.getDb()
    await db.execute('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, value])
  }

  /** Writes every setting or, on an error, none. */
  async setSettings(entries: [key: string, value: string][]): Promise<void> {
    await this.transaction(
      entries.map(([key, value]) => ({
        sql: 'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
        params: [key, value],
      })),
    )
  }

  /** Every setting whose key starts with `prefix`, keyed by the rest of the key. */
  async getSettingsWithPrefix(prefix: string): Promise<Map<string, string>> {
    const db = await this.getDb()
    // `substr` rather than LIKE, whose `_` and `%` a prefix may contain.
    const rows = await db.select<{ key: string; value: string }[]>(
      'SELECT key, value FROM settings WHERE substr(key, 1, ?) = ?',
      [prefix.length, prefix],
    )
    return new Map(rows.map((row) => [row.key.slice(prefix.length), row.value]))
  }

  async deleteSetting(key: string): Promise<void> {
    const db = await this.getDb()
    await db.execute('DELETE FROM settings WHERE key = ?', [key])
  }

  // Model health cache operations
  async getModelHealthForKey(
    providerId: string,
    baseUrl: string,
  ): Promise<
    Array<{
      model_id: string
      status: string
      http_code: number | null
      latency_ms: number | null
      quota_percent: number | null
      checked_at: number
    }>
  > {
    const db = await this.getDb()
    return db.select(
      `SELECT model_id, status, http_code, latency_ms, quota_percent, checked_at
       FROM model_health_cache WHERE provider_id = ? AND base_url = ?`,
      [providerId, baseUrl],
    )
  }

  async upsertModelHealthBatch(
    rows: Array<{
      providerId: string
      modelId: string
      baseUrl: string
      status: string
      httpCode: number | null
      latencyMs: number | null
      quotaPercent: number | null
      checkedAt: number
    }>,
  ): Promise<void> {
    if (rows.length === 0) return
    const db = await this.getDb()
    // Chunked to stay below SQLite's SQLITE_LIMIT_VARIABLE_NUMBER.
    // Modern SQLite supports 32766; 1000 rows × 8 params = 8000 — well within limits.
    const BATCH_SIZE = 1000

    for (let i = 0; i < rows.length; i += BATCH_SIZE) {
      const chunk = rows.slice(i, i + BATCH_SIZE)
      const placeholders = chunk.map(() => '(?, ?, ?, ?, ?, ?, ?, ?)').join(',')
      const values: unknown[] = []

      for (const r of chunk) {
        values.push(
          r.providerId,
          r.modelId,
          r.baseUrl,
          r.status,
          r.httpCode,
          r.latencyMs,
          r.quotaPercent,
          r.checkedAt,
        )
      }

      await db.execute(
        `INSERT INTO model_health_cache
          (provider_id, model_id, base_url, status, http_code, latency_ms, quota_percent, checked_at)
         VALUES ${placeholders}
         ON CONFLICT(provider_id, model_id, base_url)
         DO UPDATE SET
           status        = excluded.status,
           http_code     = excluded.http_code,
           latency_ms    = excluded.latency_ms,
           quota_percent = excluded.quota_percent,
           checked_at    = excluded.checked_at`,
        values,
      )
    }
  }

  async deleteModelHealthForKey(providerId: string, baseUrl: string): Promise<void> {
    const db = await this.getDb()
    await db.execute('DELETE FROM model_health_cache WHERE provider_id = ? AND base_url = ?', [
      providerId,
      baseUrl,
    ])
  }

  async getAllSettings(): Promise<Record<string, string>> {
    const db = await this.getDb()
    const results = await db.select<{ key: string; value: string }[]>(
      'SELECT key, value FROM settings',
    )
    const settings: Record<string, string> = {}
    for (const row of results) {
      settings[row.key] = row.value
    }
    return settings
  }

  async vacuumInto(destPath: string): Promise<void> {
    const db = await this.getDb()
    // VACUUM INTO doesn't support parameterized queries in most SQLite wrappers.
    // Escape single quotes in the path to prevent SQL issues.
    const escapedPath = destPath.replace(/'/g, "''")
    await db.execute(`VACUUM INTO '${escapedPath}'`)
  }

  // Story operations
  async getAllStories(): Promise<Story[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>('SELECT * FROM stories ORDER BY updated_at DESC')
    return results.map(this.mapStory)
  }

  /** Number of stories, without loading any row data (cheap COUNT query). */
  async countStories(): Promise<number> {
    const db = await this.getDb()
    const results = await db.select<{ n: number }[]>('SELECT COUNT(*) as n FROM stories')
    return results[0]?.n ?? 0
  }

  async getStory(id: string): Promise<Story | null> {
    const db = await this.getDb()
    const results = await db.select<any[]>('SELECT * FROM stories WHERE id = ?', [id])
    return results.length > 0 ? this.mapStory(results[0]) : null
  }

  /**
   * A new story row, plus the two pack columns that are not part of `Story`.
   *
   * Both are optional. The setup wizard leaves them out and writes them a moment later through
   * `setStoryPack` / `setStoryCustomVariables`, which is unaffected by this; import supplies them
   * up front so the story never exists bound to a pack its author did not choose.
   */
  async createStory(story: CreateStoryInput): Promise<Story> {
    const db = await this.getDb()
    const now = Date.now()
    await db.execute(
      `INSERT INTO stories (
        id,
        title,
        description,
        genre,
        template_id,
        mode,
        created_at,
        updated_at,
        settings,
        memory_config,
        retry_state,
        time_tracker,
        pack_id,
        custom_variable_values
      )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        story.id,
        story.title,
        story.description,
        story.genre,
        story.templateId,
        story.mode || 'adventure',
        now,
        now,
        story.settings ? JSON.stringify(story.settings) : null,
        story.memoryConfig ? JSON.stringify(story.memoryConfig) : null,
        story.retryState ? JSON.stringify(story.retryState) : null,
        story.timeTracker ? JSON.stringify(story.timeTracker) : null,
        story.packId ?? null,
        story.customVariableValues ? JSON.stringify(story.customVariableValues) : null,
      ],
    )
    return { ...story, createdAt: now, updatedAt: now }
  }

  async updateStory(id: string, updates: Partial<Story>): Promise<void> {
    const db = await this.getDb()
    const now = Date.now()
    const setClauses: string[] = ['updated_at = ?']
    const values: any[] = [now]

    if (updates.title !== undefined) {
      setClauses.push('title = ?')
      values.push(updates.title)
    }
    if (updates.description !== undefined) {
      setClauses.push('description = ?')
      values.push(updates.description)
    }
    if (updates.genre !== undefined) {
      setClauses.push('genre = ?')
      values.push(updates.genre)
    }
    if (updates.mode !== undefined) {
      setClauses.push('mode = ?')
      values.push(updates.mode)
    }
    if (updates.settings !== undefined) {
      setClauses.push('settings = ?')
      values.push(JSON.stringify(updates.settings))
    }
    if (updates.memoryConfig !== undefined) {
      setClauses.push('memory_config = ?')
      values.push(updates.memoryConfig ? JSON.stringify(updates.memoryConfig) : null)
    }
    if (updates.retryState !== undefined) {
      setClauses.push('retry_state = ?')
      values.push(updates.retryState ? JSON.stringify(updates.retryState) : null)
    }
    if (updates.timeTracker !== undefined) {
      setClauses.push('time_tracker = ?')
      values.push(updates.timeTracker ? JSON.stringify(updates.timeTracker) : null)
    }
    if (updates.currentBgImage !== undefined) {
      setClauses.push('current_background_image = ?')
      values.push(updates.currentBgImage)
    }

    values.push(id)
    await db.execute(`UPDATE stories SET ${setClauses.join(', ')} WHERE id = ?`, values)
  }

  /**
   * Save retry state for a story.
   */
  async saveRetryState(storyId: string, retryState: PersistentRetryState): Promise<void> {
    const db = await this.getDb()
    console.log('[Database] Saving retry state', {
      storyId,
      hasCharacterSnapshots: !!retryState.characterSnapshots,
      characterSnapshotsCount: retryState.characterSnapshots?.length ?? 0,
      characterSnapshots: retryState.characterSnapshots?.map((s) => ({
        id: s.id,
        visualDescriptors: s.visualDescriptors,
        traits: s.traits,
      })),
    })
    await db.execute('UPDATE stories SET retry_state = ? WHERE id = ?', [
      JSON.stringify(retryState),
      storyId,
    ])
  }

  /**
   * Clear retry state for a story.
   */
  async clearRetryState(storyId: string): Promise<void> {
    const db = await this.getDb()
    await db.execute('UPDATE stories SET retry_state = NULL WHERE id = ?', [storyId])
  }

  /**
   * Save time tracker for a story.
   */
  saveTimeTrackerStatement(storyId: string, timeTracker: TimeTracker): DbStatement {
    return statement('UPDATE stories SET time_tracker = ? WHERE id = ?', [
      JSON.stringify(timeTracker),
      storyId,
    ])
  }

  async saveTimeTracker(storyId: string, timeTracker: TimeTracker): Promise<void> {
    await this.runStatement(this.saveTimeTrackerStatement(storyId, timeTracker))
  }

  /**
   * Clear time tracker for a story.
   */
  clearTimeTrackerStatement(storyId: string): DbStatement {
    return statement('UPDATE stories SET time_tracker = NULL WHERE id = ?', [storyId])
  }

  async clearTimeTracker(storyId: string): Promise<void> {
    await this.runStatement(this.clearTimeTrackerStatement(storyId))
  }

  async deleteStory(id: string): Promise<void> {
    const db = await this.getDb()
    await db.execute('DELETE FROM stories WHERE id = ?', [id])
  }

  // Story entries operations
  async getStoryEntries(
    storyId: string,
    options?: { limit?: number; offset?: number },
  ): Promise<StoryEntry[]> {
    const db = await this.getDb()
    let query = 'SELECT * FROM story_entries WHERE story_id = ? ORDER BY position ASC'
    const params: any[] = [storyId]

    if (options?.limit !== undefined) {
      query += ' LIMIT ?'
      params.push(options.limit)
      if (options?.offset !== undefined) {
        query += ' OFFSET ?'
        params.push(options.offset)
      }
    }

    const results = await db.select<any[]>(query, params)
    return results.map(this.mapStoryEntry)
  }

  /**
   * Get story entries filtered by branch.
   * @param storyId - The story ID
   * @param branchId - The branch ID (null for main branch entries)
   * @param maxPosition - Optional max position (inclusive) for inherited entries
   */
  async getStoryEntriesForBranch(
    storyId: string,
    branchId: string | null,
    maxPosition?: number,
  ): Promise<StoryEntry[]> {
    const db = await this.getDb()

    let query: string
    let params: any[]

    if (branchId === null) {
      // Main branch: entries with null branch_id
      if (maxPosition !== undefined) {
        // Limit to entries up to a certain position (for inherited entries)
        query =
          'SELECT * FROM story_entries WHERE story_id = ? AND branch_id IS NULL AND position <= ? ORDER BY position ASC'
        params = [storyId, maxPosition]
      } else {
        query =
          'SELECT * FROM story_entries WHERE story_id = ? AND branch_id IS NULL ORDER BY position ASC'
        params = [storyId]
      }
    } else {
      // Specific branch
      if (maxPosition !== undefined) {
        query =
          'SELECT * FROM story_entries WHERE story_id = ? AND branch_id = ? AND position <= ? ORDER BY position ASC'
        params = [storyId, branchId, maxPosition]
      } else {
        query =
          'SELECT * FROM story_entries WHERE story_id = ? AND branch_id = ? ORDER BY position ASC'
        params = [storyId, branchId]
      }
    }

    const results = await db.select<any[]>(query, params)
    return results.map(this.mapStoryEntry)
  }

  async getStoryEntry(id: string): Promise<StoryEntry | null> {
    const db = await this.getDb()
    const results = await db.select<any[]>('SELECT * FROM story_entries WHERE id = ?', [id])
    return results.length > 0 ? this.mapStoryEntry(results[0]) : null
  }

  /**
   * Get the count of story entries without loading them all.
   * Useful for UI display and pagination calculations.
   */
  async getStoryEntryCount(storyId: string): Promise<number> {
    const db = await this.getDb()
    const result = await db.select<{ count: number }[]>(
      'SELECT COUNT(*) as count FROM story_entries WHERE story_id = ?',
      [storyId],
    )
    return result[0]?.count ?? 0
  }

  /**
   * Get the most recent story entries (for UI rendering).
   * More efficient than loading all entries for large stories.
   */
  async getRecentStoryEntries(storyId: string, count: number): Promise<StoryEntry[]> {
    const db = await this.getDb()
    // Get the last N entries by position
    const results = await db.select<any[]>(
      `SELECT * FROM story_entries WHERE story_id = ?
       ORDER BY position DESC LIMIT ?`,
      [storyId, count],
    )
    // Reverse to get correct chronological order
    return results.map(this.mapStoryEntry).reverse()
  }

  async addStoryEntry(entry: Omit<StoryEntry, 'createdAt'>): Promise<StoryEntry> {
    const db = await this.getDb()
    const now = Date.now()
    await db.execute(
      `INSERT INTO story_entries (id, story_id, type, content, parent_id, position, created_at, metadata, branch_id, reasoning, translated_content, translation_language, original_input, suggested_actions)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entry.id,
        entry.storyId,
        entry.type,
        entry.content,
        entry.parentId,
        entry.position,
        now,
        entry.metadata ? JSON.stringify(entry.metadata) : null,
        entry.branchId || null,
        entry.reasoning || null,
        entry.translatedContent || null,
        entry.translationLanguage || null,
        entry.originalInput || null,
        entry.suggestedActions || null,
      ],
    )
    return { ...entry, createdAt: now }
  }

  async getNextEntryPosition(storyId: string, branchId?: string | null): Promise<number> {
    const db = await this.getDb()

    if (branchId === undefined || branchId === null) {
      // Main branch: max position of null branch_id entries
      const result = await db.select<{ maxPos: number | null }[]>(
        'SELECT MAX(position) as maxPos FROM story_entries WHERE story_id = ? AND branch_id IS NULL',
        [storyId],
      )
      return (result[0]?.maxPos ?? -1) + 1
    } else {
      // Non-main branch: max position of branch-specific entries
      const result = await db.select<{ maxPos: number | null }[]>(
        'SELECT MAX(position) as maxPos FROM story_entries WHERE story_id = ? AND branch_id = ?',
        [storyId, branchId],
      )

      if (result[0]?.maxPos !== null) {
        return result[0].maxPos + 1
      }

      // No branch-specific entries yet - get the fork position from branch record
      const branchResult = await db.select<{ fork_entry_id: string }[]>(
        'SELECT fork_entry_id FROM branches WHERE id = ?',
        [branchId],
      )

      if (branchResult.length > 0) {
        const forkEntryResult = await db.select<{ position: number }[]>(
          'SELECT position FROM story_entries WHERE id = ?',
          [branchResult[0].fork_entry_id],
        )
        if (forkEntryResult.length > 0) {
          // Start branch entries right after the fork point
          return forkEntryResult[0].position + 1
        }
        // Fork entry was deleted - this indicates database corruption
        console.error(
          `[DatabaseService] Branch ${branchId} references missing fork entry: ${branchResult[0].fork_entry_id}`,
        )
        throw new Error(`Branch fork entry not found. The branch may be corrupted.`)
      }

      // Branch record not found
      console.error(`[DatabaseService] Branch not found: ${branchId}`)
      throw new Error(`Branch not found: ${branchId}`)
    }
  }

  async updateStoryEntry(id: string, updates: Partial<StoryEntry>): Promise<void> {
    const db = await this.getDb()
    const setClauses: string[] = []
    const values: any[] = []

    if (updates.content !== undefined) {
      setClauses.push('content = ?')
      values.push(updates.content)
    }
    if (updates.type !== undefined) {
      setClauses.push('type = ?')
      values.push(updates.type)
    }
    if (updates.metadata !== undefined) {
      setClauses.push('metadata = ?')
      values.push(updates.metadata ? JSON.stringify(updates.metadata) : null)
    }
    if (updates.reasoning !== undefined) {
      setClauses.push('reasoning = ?')
      values.push(updates.reasoning || null)
    }
    // Translation fields
    if (updates.translatedContent !== undefined) {
      setClauses.push('translated_content = ?')
      values.push(updates.translatedContent || null)
    }
    if (updates.translationLanguage !== undefined) {
      setClauses.push('translation_language = ?')
      values.push(updates.translationLanguage || null)
    }
    if (updates.originalInput !== undefined) {
      setClauses.push('original_input = ?')
      values.push(updates.originalInput || null)
    }
    if (updates.suggestedActions !== undefined) {
      setClauses.push('suggested_actions = ?')
      values.push(updates.suggestedActions || null)
    }

    if (setClauses.length === 0) return
    values.push(id)
    await db.execute(`UPDATE story_entries SET ${setClauses.join(', ')} WHERE id = ?`, values)
  }

  /**
   * Delete all main-branch entries for a story (branch_id IS NULL).
   * Also clears related world_state_snapshots and world_state_changes, which describe a story
   * that no longer exists, and clears
   * main-branch chapters so none are left pointing at deleted entries
   * (chapters have no ON DELETE behavior tying them to story_entries).
   * Used by the SillyTavern chat import to overwrite story content.
   */
  async clearStoryEntries(storyId: string, checkpointIds: string[] = []): Promise<void> {
    await this.transaction([
      {
        sql: 'DELETE FROM chapters WHERE story_id = ? AND branch_id IS NULL',
        params: [storyId],
      },
      ...deleteInStatements('checkpoints', 'id', checkpointIds),
      {
        sql: 'DELETE FROM world_state_snapshots WHERE story_id = ? AND branch_id IS NULL',
        params: [storyId],
      },
      {
        sql: 'DELETE FROM world_state_changes WHERE story_id = ? AND branch_id IS NULL',
        params: [storyId],
      },
      {
        sql: 'DELETE FROM story_entries WHERE story_id = ? AND branch_id IS NULL',
        params: [storyId],
      },
    ])
  }

  /**
   * Reset mutable world state for a story after a SillyTavern chat import.
   * Bulk-deletes main-branch locations, items, and story beats, then
   * clears the time tracker on the story row.
   * Characters and lorebook entries are intentionally NOT touched.
   */
  async resetWorldStateForImport(storyId: string): Promise<void> {
    const db = await this.getDb()
    await Promise.all([
      db.execute('DELETE FROM locations WHERE story_id = ? AND branch_id IS NULL', [storyId]),
      db.execute('DELETE FROM items WHERE story_id = ? AND branch_id IS NULL', [storyId]),
      db.execute('DELETE FROM story_beats WHERE story_id = ? AND branch_id IS NULL', [storyId]),
      db.execute('UPDATE stories SET time_tracker = NULL WHERE id = ?', [storyId]),
    ])
  }

  /**
   * Bulk-insert story entries in batched multi-row INSERTs.
   * Reduces IPC round-trips from O(n) to O(n/BATCH_SIZE).
   * 15 parameters per row × BATCH_SIZE 50 = 750 params/batch,
   * safely under SQLite's 999-variable limit.
   * All entries share a single createdAt timestamp.
   */
  async bulkInsertStoryEntries(entries: Omit<StoryEntry, 'createdAt'>[]): Promise<void> {
    if (entries.length === 0) return
    const db = await this.getDb()
    const now = Date.now()
    const BATCH_SIZE = 50

    for (let batchStart = 0; batchStart < entries.length; batchStart += BATCH_SIZE) {
      const batch = entries.slice(batchStart, batchStart + BATCH_SIZE)
      const valuePlaceholders = batch.map(() => '(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').join(',')
      const values: unknown[] = []

      for (const entry of batch) {
        values.push(
          entry.id,
          entry.storyId,
          entry.type,
          entry.content,
          entry.parentId,
          entry.position,
          now,
          entry.metadata ? JSON.stringify(entry.metadata) : null,
          entry.branchId || null,
          entry.reasoning || null,
          entry.translatedContent || null,
          entry.translationLanguage || null,
          entry.originalInput || null,
          entry.suggestedActions || null,
        )
      }

      await db.execute(
        `INSERT INTO story_entries (id, story_id, type, content, parent_id, position, created_at, metadata, branch_id, reasoning, translated_content, translation_language, original_input, suggested_actions)
         VALUES ${valuePlaceholders}`,
        values,
      )
    }
  }

  // Character operations
  async getCharacters(storyId: string): Promise<Character[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>('SELECT * FROM characters WHERE story_id = ?', [storyId])
    return results.map(this.mapCharacter)
  }

  /**
   * Get characters filtered by branch.
   * Each branch has its own complete copy of world state, so we only return exact matches.
   */
  async getCharactersForBranch(storyId: string, branchId: string | null): Promise<Character[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      branchId === null
        ? 'SELECT * FROM characters WHERE story_id = ? AND branch_id IS NULL'
        : 'SELECT * FROM characters WHERE story_id = ? AND branch_id = ?',
      branchId === null ? [storyId] : [storyId, branchId],
    )
    return results.map(this.mapCharacter)
  }

  addCharacterStatement(character: Character, replace = false): DbStatement {
    return statement(
      `INSERT ${replace ? 'OR REPLACE ' : ''}INTO characters (id, story_id, name, description, relationship, traits, visual_descriptors, portrait, status, metadata, branch_id, overrides_id, deleted, translated_name, translated_description, translated_relationship, translated_traits, translated_visual_descriptors, translation_language)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        character.id,
        character.storyId,
        character.name,
        character.description,
        character.relationship,
        JSON.stringify(uniqueTerms(character.traits)),
        JSON.stringify(character.visualDescriptors || {}),
        character.portrait || null,
        character.status,
        character.metadata ? JSON.stringify(character.metadata) : null,
        character.branchId || null,
        character.overridesId || null,
        character.deleted ? 1 : 0,
        character.translatedName || null,
        character.translatedDescription || null,
        character.translatedRelationship || null,
        Array.isArray(character.translatedTraits)
          ? JSON.stringify(uniqueTerms(character.translatedTraits))
          : null,
        character.translatedVisualDescriptors
          ? JSON.stringify(character.translatedVisualDescriptors)
          : null,
        character.translationLanguage || null,
      ],
    )
  }

  async addCharacter(character: Character): Promise<void> {
    await this.runStatement(this.addCharacterStatement(character))
  }

  updateCharacterStatement(id: string, updates: Partial<Character>): DbStatement | null {
    const setClauses: string[] = []
    const values: any[] = []

    if (updates.name !== undefined) {
      setClauses.push('name = ?')
      values.push(updates.name)
    }
    if (updates.description !== undefined) {
      setClauses.push('description = ?')
      values.push(updates.description)
    }
    if (updates.relationship !== undefined) {
      setClauses.push('relationship = ?')
      values.push(updates.relationship)
    }
    if (updates.traits !== undefined) {
      setClauses.push('traits = ?')
      values.push(JSON.stringify(uniqueTerms(updates.traits)))
    }
    if (updates.visualDescriptors !== undefined) {
      setClauses.push('visual_descriptors = ?')
      values.push(JSON.stringify(updates.visualDescriptors))
    }
    if (updates.portrait !== undefined) {
      setClauses.push('portrait = ?')
      values.push(updates.portrait)
    }
    if (updates.status !== undefined) {
      setClauses.push('status = ?')
      values.push(updates.status)
    }
    if (updates.metadata !== undefined) {
      setClauses.push('metadata = ?')
      values.push(JSON.stringify(updates.metadata))
    }
    // Translation fields
    if (updates.translatedName !== undefined) {
      setClauses.push('translated_name = ?')
      values.push(updates.translatedName || null)
    }
    if (updates.translatedDescription !== undefined) {
      setClauses.push('translated_description = ?')
      values.push(updates.translatedDescription || null)
    }
    if (updates.translatedRelationship !== undefined) {
      setClauses.push('translated_relationship = ?')
      values.push(updates.translatedRelationship || null)
    }
    if (updates.translatedTraits !== undefined) {
      setClauses.push('translated_traits = ?')
      values.push(
        Array.isArray(updates.translatedTraits)
          ? JSON.stringify(uniqueTerms(updates.translatedTraits))
          : null,
      )
    }
    if (updates.translatedVisualDescriptors !== undefined) {
      setClauses.push('translated_visual_descriptors = ?')
      values.push(
        updates.translatedVisualDescriptors
          ? JSON.stringify(updates.translatedVisualDescriptors)
          : null,
      )
    }
    if (updates.translationLanguage !== undefined) {
      setClauses.push('translation_language = ?')
      values.push(updates.translationLanguage || null)
    }

    if (setClauses.length === 0) return null
    values.push(id)
    return statement(`UPDATE characters SET ${setClauses.join(', ')} WHERE id = ?`, values)
  }

  async updateCharacter(id: string, updates: Partial<Character>): Promise<void> {
    await this.runStatement(this.updateCharacterStatement(id, updates))
  }

  deleteCharacterStatement(id: string): DbStatement {
    return statement('DELETE FROM characters WHERE id = ?', [id])
  }

  async deleteCharacter(id: string): Promise<void> {
    await this.runStatement(this.deleteCharacterStatement(id))
  }

  // Location operations
  async getLocations(storyId: string): Promise<Location[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>('SELECT * FROM locations WHERE story_id = ?', [storyId])
    return results.map(this.mapLocation)
  }

  /**
   * Get locations filtered by branch.
   * Each branch has its own complete copy of world state, so we only return exact matches.
   */
  async getLocationsForBranch(storyId: string, branchId: string | null): Promise<Location[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      branchId === null
        ? 'SELECT * FROM locations WHERE story_id = ? AND branch_id IS NULL'
        : 'SELECT * FROM locations WHERE story_id = ? AND branch_id = ?',
      branchId === null ? [storyId] : [storyId, branchId],
    )
    return results.map(this.mapLocation)
  }

  addLocationStatement(location: Location, replace = false): DbStatement {
    return statement(
      `INSERT ${replace ? 'OR REPLACE ' : ''}INTO locations (id, story_id, name, description, visited, current, connections, metadata, branch_id, overrides_id, deleted, translated_name, translated_description, translation_language)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        location.id,
        location.storyId,
        location.name,
        location.description,
        location.visited ? 1 : 0,
        location.current ? 1 : 0,
        JSON.stringify(location.connections),
        location.metadata ? JSON.stringify(location.metadata) : null,
        location.branchId || null,
        location.overridesId || null,
        location.deleted ? 1 : 0,
        location.translatedName || null,
        location.translatedDescription || null,
        location.translationLanguage || null,
      ],
    )
  }

  async addLocation(location: Location): Promise<void> {
    await this.runStatement(this.addLocationStatement(location))
  }

  setCurrentLocationStatements(storyId: string, locationId: string): DbStatement[] {
    return [
      statement('UPDATE locations SET current = 0 WHERE story_id = ?', [storyId]),
      statement('UPDATE locations SET current = 1, visited = 1 WHERE id = ?', [locationId]),
    ]
  }

  async setCurrentLocation(storyId: string, locationId: string): Promise<void> {
    for (const write of this.setCurrentLocationStatements(storyId, locationId)) {
      await this.runStatement(write)
    }
  }

  updateLocationStatement(id: string, updates: Partial<Location>): DbStatement | null {
    const setClauses: string[] = []
    const values: any[] = []

    if (updates.name !== undefined) {
      setClauses.push('name = ?')
      values.push(updates.name)
    }
    if (updates.description !== undefined) {
      setClauses.push('description = ?')
      values.push(updates.description)
    }
    if (updates.visited !== undefined) {
      setClauses.push('visited = ?')
      values.push(updates.visited ? 1 : 0)
    }
    if (updates.current !== undefined) {
      setClauses.push('current = ?')
      values.push(updates.current ? 1 : 0)
    }
    if (updates.connections !== undefined) {
      setClauses.push('connections = ?')
      values.push(JSON.stringify(updates.connections))
    }
    if (updates.metadata !== undefined) {
      setClauses.push('metadata = ?')
      values.push(JSON.stringify(updates.metadata))
    }
    // Translation fields
    if (updates.translatedName !== undefined) {
      setClauses.push('translated_name = ?')
      values.push(updates.translatedName || null)
    }
    if (updates.translatedDescription !== undefined) {
      setClauses.push('translated_description = ?')
      values.push(updates.translatedDescription || null)
    }
    if (updates.translationLanguage !== undefined) {
      setClauses.push('translation_language = ?')
      values.push(updates.translationLanguage || null)
    }

    if (setClauses.length === 0) return null
    values.push(id)
    return statement(`UPDATE locations SET ${setClauses.join(', ')} WHERE id = ?`, values)
  }

  async updateLocation(id: string, updates: Partial<Location>): Promise<void> {
    await this.runStatement(this.updateLocationStatement(id, updates))
  }

  deleteLocationStatement(id: string): DbStatement {
    return statement('DELETE FROM locations WHERE id = ?', [id])
  }

  async deleteLocation(id: string): Promise<void> {
    await this.runStatement(this.deleteLocationStatement(id))
  }

  // Item operations
  async getItems(storyId: string): Promise<Item[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>('SELECT * FROM items WHERE story_id = ?', [storyId])
    return results.map(this.mapItem)
  }

  /**
   * Get items filtered by branch.
   * Each branch has its own complete copy of world state, so we only return exact matches.
   */
  async getItemsForBranch(storyId: string, branchId: string | null): Promise<Item[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      branchId === null
        ? 'SELECT * FROM items WHERE story_id = ? AND branch_id IS NULL'
        : 'SELECT * FROM items WHERE story_id = ? AND branch_id = ?',
      branchId === null ? [storyId] : [storyId, branchId],
    )
    return results.map(this.mapItem)
  }

  addItemStatement(item: Item, replace = false): DbStatement {
    return statement(
      `INSERT ${replace ? 'OR REPLACE ' : ''}INTO items (id, story_id, name, description, quantity, equipped, location, metadata, branch_id, overrides_id, deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        item.id,
        item.storyId,
        item.name,
        item.description,
        item.quantity,
        item.equipped ? 1 : 0,
        item.location,
        item.metadata ? JSON.stringify(item.metadata) : null,
        item.branchId || null,
        item.overridesId || null,
        item.deleted ? 1 : 0,
      ],
    )
  }

  async addItem(item: Item): Promise<void> {
    await this.runStatement(this.addItemStatement(item))
  }

  updateItemStatement(id: string, updates: Partial<Item>): DbStatement | null {
    const setClauses: string[] = []
    const values: any[] = []

    if (updates.name !== undefined) {
      setClauses.push('name = ?')
      values.push(updates.name)
    }
    if (updates.description !== undefined) {
      setClauses.push('description = ?')
      values.push(updates.description)
    }
    if (updates.quantity !== undefined) {
      setClauses.push('quantity = ?')
      values.push(updates.quantity)
    }
    if (updates.equipped !== undefined) {
      setClauses.push('equipped = ?')
      values.push(updates.equipped ? 1 : 0)
    }
    if (updates.location !== undefined) {
      setClauses.push('location = ?')
      values.push(updates.location)
    }
    if (updates.metadata !== undefined) {
      setClauses.push('metadata = ?')
      values.push(JSON.stringify(updates.metadata))
    }
    // Translation fields
    if (updates.translatedName !== undefined) {
      setClauses.push('translated_name = ?')
      values.push(updates.translatedName || null)
    }
    if (updates.translatedDescription !== undefined) {
      setClauses.push('translated_description = ?')
      values.push(updates.translatedDescription || null)
    }
    if (updates.translationLanguage !== undefined) {
      setClauses.push('translation_language = ?')
      values.push(updates.translationLanguage || null)
    }

    if (setClauses.length === 0) return null
    values.push(id)
    return statement(`UPDATE items SET ${setClauses.join(', ')} WHERE id = ?`, values)
  }

  async updateItem(id: string, updates: Partial<Item>): Promise<void> {
    await this.runStatement(this.updateItemStatement(id, updates))
  }

  deleteItemStatement(id: string): DbStatement {
    return statement('DELETE FROM items WHERE id = ?', [id])
  }

  async deleteItem(id: string): Promise<void> {
    await this.runStatement(this.deleteItemStatement(id))
  }

  updateStoryBeatStatement(id: string, updates: Partial<StoryBeat>): DbStatement | null {
    const setClauses: string[] = []
    const values: any[] = []

    if (updates.title !== undefined) {
      setClauses.push('title = ?')
      values.push(updates.title)
    }
    if (updates.description !== undefined) {
      setClauses.push('description = ?')
      values.push(updates.description)
    }
    if (updates.type !== undefined) {
      setClauses.push('type = ?')
      values.push(updates.type)
    }
    if (updates.status !== undefined) {
      setClauses.push('status = ?')
      values.push(updates.status)
    }
    if (updates.triggeredAt !== undefined) {
      setClauses.push('triggered_at = ?')
      values.push(updates.triggeredAt)
    }
    if (updates.resolvedAt !== undefined) {
      setClauses.push('resolved_at = ?')
      values.push(updates.resolvedAt)
    }
    if (updates.metadata !== undefined) {
      setClauses.push('metadata = ?')
      values.push(JSON.stringify(updates.metadata))
    }
    // Translation fields
    if (updates.translatedTitle !== undefined) {
      setClauses.push('translated_title = ?')
      values.push(updates.translatedTitle || null)
    }
    if (updates.translatedDescription !== undefined) {
      setClauses.push('translated_description = ?')
      values.push(updates.translatedDescription || null)
    }
    if (updates.translationLanguage !== undefined) {
      setClauses.push('translation_language = ?')
      values.push(updates.translationLanguage || null)
    }

    if (setClauses.length === 0) return null
    values.push(id)
    return statement(`UPDATE story_beats SET ${setClauses.join(', ')} WHERE id = ?`, values)
  }

  async updateStoryBeat(id: string, updates: Partial<StoryBeat>): Promise<void> {
    await this.runStatement(this.updateStoryBeatStatement(id, updates))
  }

  // Story beats operations
  async getStoryBeats(storyId: string): Promise<StoryBeat[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>('SELECT * FROM story_beats WHERE story_id = ?', [
      storyId,
    ])
    return results.map(this.mapStoryBeat)
  }

  /**
   * Get story beats filtered by branch.
   * Each branch has its own complete copy of world state, so we only return exact matches.
   */
  async getStoryBeatsForBranch(storyId: string, branchId: string | null): Promise<StoryBeat[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      branchId === null
        ? 'SELECT * FROM story_beats WHERE story_id = ? AND branch_id IS NULL'
        : 'SELECT * FROM story_beats WHERE story_id = ? AND branch_id = ?',
      branchId === null ? [storyId] : [storyId, branchId],
    )
    return results.map(this.mapStoryBeat)
  }

  addStoryBeatStatement(beat: StoryBeat, replace = false): DbStatement {
    return statement(
      `INSERT ${replace ? 'OR REPLACE ' : ''}INTO story_beats (id, story_id, title, description, type, status, triggered_at, resolved_at, metadata, branch_id, overrides_id, deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        beat.id,
        beat.storyId,
        beat.title,
        beat.description,
        beat.type,
        beat.status,
        beat.triggeredAt,
        beat.resolvedAt ?? null,
        beat.metadata ? JSON.stringify(beat.metadata) : null,
        beat.branchId || null,
        beat.overridesId || null,
        beat.deleted ? 1 : 0,
      ],
    )
  }

  async addStoryBeat(beat: StoryBeat): Promise<void> {
    await this.runStatement(this.addStoryBeatStatement(beat))
  }

  deleteStoryBeatStatement(id: string): DbStatement {
    return statement('DELETE FROM story_beats WHERE id = ?', [id])
  }

  async deleteStoryBeat(id: string): Promise<void> {
    await this.runStatement(this.deleteStoryBeatStatement(id))
  }

  // Chapter operations
  async getChapters(storyId: string): Promise<Chapter[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      'SELECT * FROM chapters WHERE story_id = ? ORDER BY number ASC',
      [storyId],
    )
    return results.map(this.mapChapter)
  }

  /**
   * Get chapters filtered by branch.
   * @param storyId - The story ID
   * @param branchId - The branch ID (null for main branch chapters)
   */
  async getChaptersForBranch(storyId: string, branchId: string | null): Promise<Chapter[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      branchId === null
        ? 'SELECT * FROM chapters WHERE story_id = ? AND branch_id IS NULL ORDER BY number ASC'
        : 'SELECT * FROM chapters WHERE story_id = ? AND branch_id = ? ORDER BY number ASC',
      branchId === null ? [storyId] : [storyId, branchId],
    )
    return results.map(this.mapChapter)
  }

  async getChapter(id: string): Promise<Chapter | null> {
    const db = await this.getDb()
    const results = await db.select<any[]>('SELECT * FROM chapters WHERE id = ?', [id])
    return results.length > 0 ? this.mapChapter(results[0]) : null
  }

  async getNextChapterNumber(storyId: string): Promise<number> {
    const db = await this.getDb()
    const result = await db.select<{ maxNum: number | null }[]>(
      'SELECT MAX(number) as maxNum FROM chapters WHERE story_id = ?',
      [storyId],
    )
    return (result[0]?.maxNum ?? 0) + 1
  }

  /** `mark: false` leaves its mark to the caller, as an import placing the file's does. */
  async addChapter(chapter: Chapter, opts: { mark?: boolean } = {}): Promise<void> {
    const insert = statement(
      `INSERT INTO chapters (
        id, story_id, number, title, start_entry_id, end_entry_id, entry_count,
        summary, start_time, end_time, keywords, characters, locations, plot_threads, emotional_tone,
        branch_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        chapter.id,
        chapter.storyId,
        chapter.number,
        chapter.title,
        chapter.startEntryId,
        chapter.endEntryId,
        chapter.entryCount,
        chapter.summary,
        chapter.startTime ? JSON.stringify(chapter.startTime) : null,
        chapter.endTime ? JSON.stringify(chapter.endTime) : null,
        JSON.stringify(chapter.keywords),
        JSON.stringify(chapter.characters),
        JSON.stringify(chapter.locations),
        JSON.stringify(chapter.plotThreads),
        chapter.emotionalTone,
        chapter.branchId || null,
        chapter.createdAt,
      ],
    )
    const scope = { storyId: chapter.storyId, branchId: chapter.branchId || null }
    await this.insertMarked(
      insert,
      opts.mark === false
        ? null
        : markRecord({ ...scope, entryId: chapter.endEntryId }, 'chapter', chapter.id),
    )
  }

  /** An insert and, unless `mark` is null, the mark placing it in the write order, together. */
  private async insertMarked(insert: DbStatement, mark: WorldStateMark | null): Promise<void> {
    if (!mark) return this.runStatement(insert)
    await this.transaction([insert, this.worldStateMarkStatement(mark)])
  }

  async updateChapter(id: string, updates: Partial<Chapter>): Promise<void> {
    const db = await this.getDb()
    const setClauses: string[] = []
    const values: any[] = []

    if (updates.title !== undefined) {
      setClauses.push('title = ?')
      values.push(updates.title)
    }
    if (updates.summary !== undefined) {
      setClauses.push('summary = ?')
      values.push(updates.summary)
    }
    if (updates.startTime !== undefined) {
      setClauses.push('start_time = ?')
      values.push(updates.startTime ? JSON.stringify(updates.startTime) : null)
    }
    if (updates.endTime !== undefined) {
      setClauses.push('end_time = ?')
      values.push(updates.endTime ? JSON.stringify(updates.endTime) : null)
    }
    if (updates.keywords !== undefined) {
      setClauses.push('keywords = ?')
      values.push(JSON.stringify(updates.keywords))
    }
    if (updates.characters !== undefined) {
      setClauses.push('characters = ?')
      values.push(JSON.stringify(updates.characters))
    }
    if (updates.locations !== undefined) {
      setClauses.push('locations = ?')
      values.push(JSON.stringify(updates.locations))
    }
    if (updates.plotThreads !== undefined) {
      setClauses.push('plot_threads = ?')
      values.push(JSON.stringify(updates.plotThreads))
    }
    if (updates.emotionalTone !== undefined) {
      setClauses.push('emotional_tone = ?')
      values.push(updates.emotionalTone)
    }

    if (setClauses.length === 0) return
    values.push(id)
    await db.execute(`UPDATE chapters SET ${setClauses.join(', ')} WHERE id = ?`, values)
  }

  deleteChapterStatement(id: string): DbStatement {
    return statement('DELETE FROM chapters WHERE id = ?', [id])
  }

  async deleteChapter(id: string): Promise<void> {
    await this.runStatement(this.deleteChapterStatement(id))
  }

  // Checkpoint operations

  /**
   * A checkpoint is owned by the branch of the entry it is anchored to, which lives in
   * `story_entries`, not on the checkpoint row. The join must be a LEFT one: an inner join
   * silently drops a checkpoint whose entry is gone, and those are exactly the orphans the
   * landmark list has to surface.
   */
  private static readonly CHECKPOINT_SELECT = `
    SELECT c.id, c.story_id, c.name, c.last_entry_id, c.last_entry_preview, c.entry_count,
           c.characters_snapshot, c.locations_snapshot, c.items_snapshot, c.story_beats_snapshot,
           c.chapters_snapshot, c.time_tracker_snapshot, c.lorebook_entries_snapshot,
           c.created_at, e.branch_id AS anchor_branch_id, e.id IS NOT NULL AS anchored
    FROM checkpoints c
    LEFT JOIN story_entries e ON e.id = c.last_entry_id`

  async getCheckpoints(storyId: string): Promise<Checkpoint[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      `${DatabaseService.CHECKPOINT_SELECT} WHERE c.story_id = ? ORDER BY c.created_at DESC`,
      [storyId],
    )
    return results.map(this.mapCheckpoint)
  }

  async getCheckpoint(id: string): Promise<Checkpoint | null> {
    const db = await this.getDb()
    const results = await db.select<any[]>(`${DatabaseService.CHECKPOINT_SELECT} WHERE c.id = ?`, [
      id,
    ])
    return results.length > 0 ? this.mapCheckpoint(results[0]) : null
  }

  /** The whole row, snapshots included — for export, sync and backup, never for the store. */
  async getCheckpointRecords(storyId: string): Promise<CheckpointRecord[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      'SELECT * FROM checkpoints WHERE story_id = ? ORDER BY created_at DESC',
      [storyId],
    )
    return results.map(this.mapCheckpointRecord)
  }

  /**
   * `mark` places a checkpoint of the live state in the write order, on the branch whose state it
   * holds. One rebuilt from the records gets none: it holds no state the records lack.
   */
  async createCheckpoint(
    checkpoint: CheckpointRecord,
    mark?: { branchId: string | null },
  ): Promise<void> {
    const insert = statement(
      `INSERT INTO checkpoints (
        id, story_id, name, last_entry_id, last_entry_preview, entry_count,
        entries_snapshot, characters_snapshot, locations_snapshot,
        items_snapshot, story_beats_snapshot, chapters_snapshot, time_tracker_snapshot,
        lorebook_entries_snapshot, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        checkpoint.id,
        checkpoint.storyId,
        checkpoint.name,
        checkpoint.lastEntryId,
        checkpoint.lastEntryPreview,
        checkpoint.entryCount,
        JSON.stringify(checkpoint.entriesSnapshot),
        JSON.stringify(checkpoint.charactersSnapshot),
        JSON.stringify(checkpoint.locationsSnapshot),
        JSON.stringify(checkpoint.itemsSnapshot),
        JSON.stringify(checkpoint.storyBeatsSnapshot),
        JSON.stringify(checkpoint.chaptersSnapshot),
        checkpoint.timeTrackerSnapshot ? JSON.stringify(checkpoint.timeTrackerSnapshot) : null,
        checkpoint.lorebookEntriesSnapshot
          ? JSON.stringify(checkpoint.lorebookEntriesSnapshot)
          : null,
        checkpoint.createdAt,
      ],
    )
    const scope = { storyId: checkpoint.storyId, entryId: checkpoint.lastEntryId }
    await this.insertMarked(
      insert,
      mark ? markRecord({ ...scope, branchId: mark.branchId }, 'checkpoint', checkpoint.id) : null,
    )
  }

  async renameCheckpoint(id: string, name: string): Promise<void> {
    const db = await this.getDb()
    await db.execute('UPDATE checkpoints SET name = ? WHERE id = ?', [name, id])
  }

  async deleteCheckpoint(id: string): Promise<void> {
    const db = await this.getDb()
    const result = await db.execute(
      `DELETE FROM checkpoints
       WHERE id = ?
         AND NOT EXISTS (SELECT 1 FROM branches WHERE checkpoint_id = ?)`,
      [id, id],
    )
    if ((result.rowsAffected ?? 0) !== 1) {
      throw new Error(
        'Checkpoint could not be deleted because it does not exist or was used to create a branch',
      )
    }
  }

  // ===== World State Change Records =====

  /** Appends a row; `seq` continues the story's write order inside the same statement. */
  private worldStateRowStatement(storyId: string, row: unknown[]): DbStatement {
    return statement(
      `INSERT INTO world_state_changes (${RECORD_COLUMNS.join(', ')}, seq)
       VALUES (${RECORD_COLUMNS.map(() => '?').join(', ')},
         (SELECT COALESCE(MAX(seq), 0) + 1 FROM world_state_changes WHERE story_id = ?))`,
      [...row, storyId],
    )
  }

  worldStateRecordStatement(record: WorldStateRecord): DbStatement {
    return this.worldStateRowStatement(record.storyId, recordToRow(record))
  }

  worldStateMarkStatement(mark: WorldStateMark): DbStatement {
    return this.worldStateRowStatement(mark.storyId, markToRow(mark))
  }

  /** Removes rows from the history by id, as when a live revert invalidates them. */
  deleteWorldStateRecordsStatements(ids: string[]): DbStatement[] {
    return deleteInStatements('world_state_changes', 'id', ids)
  }

  deleteWorldStateSnapshotsStatements(ids: string[]): DbStatement[] {
    return deleteInStatements('world_state_snapshots', 'id', ids)
  }

  /** Records written on the given branches, in write order. */
  async getWorldStateRecords(
    storyId: string,
    branchIds: (string | null)[],
    kinds?: WorldStateRecord['kind'][],
    /** Only records on entries at or after this position, on any branch. */
    fromPosition?: number,
    /** Only records written after this one. */
    afterSeq?: number,
  ): Promise<WorldStateRecord[]> {
    const db = await this.getDb()
    const branches = branchClause(branchIds)
    if (!branches) return []
    const kindClause = kinds ? ` AND kind IN (${kinds.map(() => '?').join(', ')})` : ''
    const positionClause =
      fromPosition === undefined
        ? ''
        : ' AND entry_id IN (SELECT id FROM story_entries WHERE story_id = ? AND position >= ?)'
    const seqClause = afterSeq === undefined ? '' : ' AND seq > ?'
    const rows = await db.select<Record<string, unknown>[]>(
      `SELECT * FROM world_state_changes WHERE story_id = ? AND kind <> 'mark'
       AND ${branches.sql}${kindClause}${positionClause}${seqClause}
       ORDER BY seq ASC`,
      [
        storyId,
        ...branches.params,
        ...(kinds ?? []),
        ...(fromPosition === undefined ? [] : [storyId, fromPosition]),
        ...(afterSeq === undefined ? [] : [afterSeq]),
      ],
    )
    return rows.map(rowToRecord)
  }

  async getWorldStateRecordsForStory(storyId: string): Promise<WorldStateRecord[]> {
    const db = await this.getDb()
    const rows = await db.select<Record<string, unknown>[]>(
      "SELECT * FROM world_state_changes WHERE story_id = ? AND kind <> 'mark' ORDER BY seq ASC",
      [storyId],
    )
    return rows.map(rowToRecord)
  }

  /** The marks on the given branches, in write order. */
  async getWorldStateMarks(
    storyId: string,
    branchIds: (string | null)[],
  ): Promise<WorldStateMark[]> {
    const db = await this.getDb()
    const branches = branchClause(branchIds)
    if (!branches) return []
    const rows = await db.select<Record<string, unknown>[]>(
      `SELECT * FROM world_state_changes WHERE story_id = ? AND kind = 'mark'
       AND ${branches.sql} ORDER BY seq ASC`,
      [storyId, ...branches.params],
    )
    return rows.map(rowToMark)
  }

  async getWorldStateMarksForStory(storyId: string): Promise<WorldStateMark[]> {
    const db = await this.getDb()
    const rows = await db.select<Record<string, unknown>[]>(
      "SELECT * FROM world_state_changes WHERE story_id = ? AND kind = 'mark' ORDER BY seq ASC",
      [storyId],
    )
    return rows.map(rowToMark)
  }

  /** Branches of any story with a record written at or after `since`. */
  async getBranchesRecordedSince(
    since: number,
  ): Promise<{ storyId: string; branchId: string | null }[]> {
    const db = await this.getDb()
    const rows = await db.select<{ story_id: string; branch_id: string | null }[]>(
      "SELECT DISTINCT story_id, branch_id FROM world_state_changes WHERE created_at >= ? AND kind <> 'mark'",
      [since],
    )
    return rows.map((r) => ({ storyId: r.story_id, branchId: r.branch_id ?? null }))
  }

  /** When each snapshot of a branch was taken, without loading its contents. */
  async getWorldStateSnapshotTimes(
    storyId: string,
    branchId: string | null,
  ): Promise<
    { id: string; entryId: string; entryPosition: number; createdAt: number; complete: boolean }[]
  > {
    const db = await this.getDb()
    // `complete`: it holds the lorebook too, which a snapshot from the old build lacks.
    const columns =
      'id, entry_id, entry_position, created_at, (lorebook_entries_snapshot IS NOT NULL) AS complete'
    const rows = await db.select<
      {
        id: string
        entry_id: string
        entry_position: number
        created_at: number
        complete: number
      }[]
    >(
      branchId === null
        ? `SELECT ${columns} FROM world_state_snapshots WHERE story_id = ? AND branch_id IS NULL`
        : `SELECT ${columns} FROM world_state_snapshots WHERE story_id = ? AND branch_id = ?`,
      branchId === null ? [storyId] : [storyId, branchId],
    )
    return rows.map((r) => ({
      id: r.id,
      entryId: r.entry_id,
      entryPosition: r.entry_position,
      createdAt: r.created_at,
      complete: Boolean(r.complete),
    }))
  }

  async getWorldStateSnapshot(id: string): Promise<WorldStateSnapshot | null> {
    const db = await this.getDb()
    const rows = await db.select<any[]>('SELECT * FROM world_state_snapshots WHERE id = ?', [id])
    return rows.length > 0 ? this.mapWorldStateSnapshot(rows[0]) : null
  }

  // ===== World State Snapshots (Phase 1) =====

  async createWorldStateSnapshot(snapshot: WorldStateSnapshot): Promise<void> {
    const insert = statement(
      `INSERT INTO world_state_snapshots (
        id, story_id, branch_id, entry_id, entry_position,
        characters_snapshot, locations_snapshot, items_snapshot,
        story_beats_snapshot, lorebook_entries_snapshot, time_tracker_snapshot,
        created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        snapshot.id,
        snapshot.storyId,
        snapshot.branchId ?? null,
        snapshot.entryId,
        snapshot.entryPosition,
        JSON.stringify(snapshot.charactersSnapshot),
        JSON.stringify(snapshot.locationsSnapshot),
        JSON.stringify(snapshot.itemsSnapshot),
        JSON.stringify(snapshot.storyBeatsSnapshot),
        snapshot.lorebookEntriesSnapshot ? JSON.stringify(snapshot.lorebookEntriesSnapshot) : null,
        snapshot.timeTrackerSnapshot ? JSON.stringify(snapshot.timeTrackerSnapshot) : null,
        snapshot.createdAt,
      ],
    )
    const scope = {
      storyId: snapshot.storyId,
      branchId: snapshot.branchId ?? null,
      entryId: snapshot.entryId,
    }
    await this.insertMarked(insert, markRecord(scope, 'snapshot', snapshot.id))
  }

  async getWorldStateSnapshots(
    storyId: string,
    branchId: string | null,
  ): Promise<WorldStateSnapshot[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      branchId === null
        ? 'SELECT * FROM world_state_snapshots WHERE story_id = ? AND branch_id IS NULL ORDER BY entry_position ASC'
        : 'SELECT * FROM world_state_snapshots WHERE story_id = ? AND branch_id = ? ORDER BY entry_position ASC',
      branchId === null ? [storyId] : [storyId, branchId],
    )
    return results.map(this.mapWorldStateSnapshot)
  }

  async getLatestSnapshotBefore(
    storyId: string,
    branchId: string | null,
    position: number,
  ): Promise<WorldStateSnapshot | null> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      branchId === null
        ? 'SELECT * FROM world_state_snapshots WHERE story_id = ? AND branch_id IS NULL AND entry_position <= ? ORDER BY entry_position DESC LIMIT 1'
        : 'SELECT * FROM world_state_snapshots WHERE story_id = ? AND branch_id = ? AND entry_position <= ? ORDER BY entry_position DESC LIMIT 1',
      branchId === null ? [storyId, position] : [storyId, branchId, position],
    )
    return results.length > 0 ? this.mapWorldStateSnapshot(results[0]) : null
  }

  async deleteWorldStateSnapshotsAfter(
    storyId: string,
    branchId: string | null,
    position: number,
  ): Promise<void> {
    const db = await this.getDb()
    await db.execute(
      'DELETE FROM world_state_snapshots WHERE story_id = ? AND branch_id IS ? AND entry_position > ?',
      [storyId, branchId, position],
    )
  }

  async deleteWorldStateSnapshotsForBranch(branchId: string): Promise<void> {
    const db = await this.getDb()
    await db.execute('DELETE FROM world_state_snapshots WHERE branch_id = ?', [branchId])
  }

  async deleteWorldStateSnapshotsForStory(storyId: string): Promise<void> {
    const db = await this.getDb()
    await db.execute('DELETE FROM world_state_snapshots WHERE story_id = ?', [storyId])
  }

  /**
   * Restore story state from a retry backup.
   * Does NOT touch chapters or lorebook entries (those are more permanent).
   */
  async restoreRetryBackup(
    storyId: string,
    branchId: string | null,
    characters: Character[],
    locations: Location[],
    items: Item[],
    storyBeats: StoryBeat[],
  ): Promise<void> {
    const db = await this.getDb()

    // The entries are already gone; chapters and lorebook entries are left as they are.
    // Branch-aware delete: only remove world state for the current branch
    const branchFilter = branchId === null ? 'AND branch_id IS NULL' : 'AND branch_id = ?'
    const branchParams = branchId === null ? [storyId] : [storyId, branchId]
    await db.execute(`DELETE FROM characters WHERE story_id = ? ${branchFilter}`, branchParams)
    await db.execute(`DELETE FROM locations WHERE story_id = ? ${branchFilter}`, branchParams)
    await db.execute(`DELETE FROM items WHERE story_id = ? ${branchFilter}`, branchParams)
    await db.execute(`DELETE FROM story_beats WHERE story_id = ? ${branchFilter}`, branchParams)

    // The insert covers exactly what the delete covered — see the retry-backup bullet under
    // Data Model in docs/architecture/overview.md for what a wider one destroys.
    const ownedByBranch = <T extends { branchId: string | null }>(rows: T[]): T[] =>
      rows.filter((row) => (row.branchId ?? null) === branchId)

    // Restore characters
    for (const character of ownedByBranch(characters)) {
      await this.addCharacter(character)
    }

    // Restore locations
    for (const location of ownedByBranch(locations)) {
      await this.addLocation(location)
    }

    // Restore items
    for (const item of ownedByBranch(items)) {
      await this.addItem(item)
    }

    // Restore story beats
    for (const beat of ownedByBranch(storyBeats)) {
      await this.addStoryBeat(beat)
    }

    // Embedded images are intentionally not restored here: they are cascade-deleted with
    // their story_entries and re-created by generation, so there is nothing to re-insert.
  }

  // ===== Branch Operations (for story branching/alternate timelines) =====

  async getBranches(storyId: string): Promise<Branch[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      'SELECT * FROM branches WHERE story_id = ? ORDER BY created_at ASC',
      [storyId],
    )
    return results.map(this.mapBranch)
  }

  async getBranch(id: string): Promise<Branch | null> {
    const db = await this.getDb()
    const results = await db.select<any[]>('SELECT * FROM branches WHERE id = ?', [id])
    return results.length > 0 ? this.mapBranch(results[0]) : null
  }

  async addBranch(branch: Branch): Promise<void> {
    const db = await this.getDb()
    await db.execute(
      `INSERT INTO branches (id, story_id, name, parent_branch_id, fork_entry_id, checkpoint_id, created_at, snapshot_complete)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        branch.id,
        branch.storyId,
        branch.name,
        branch.parentBranchId ?? null,
        branch.forkEntryId,
        branch.checkpointId ?? null,
        branch.createdAt,
        branch.snapshotComplete ? 1 : 0,
      ],
    )
  }

  async updateBranch(
    id: string,
    updates: Partial<Pick<Branch, 'name' | 'checkpointId'>>,
  ): Promise<void> {
    const db = await this.getDb()
    const setClauses: string[] = []
    const values: any[] = []

    if (updates.name !== undefined) {
      setClauses.push('name = ?')
      values.push(updates.name)
    }
    if (updates.checkpointId !== undefined) {
      setClauses.push('checkpoint_id = ?')
      values.push(updates.checkpointId ?? null)
    }

    if (setClauses.length === 0) return
    values.push(id)
    await db.execute(`UPDATE branches SET ${setClauses.join(', ')} WHERE id = ?`, values)
  }

  /** Delete a branch, its checkpoints, and all branch-owned data atomically. */
  async deleteBranch(id: string): Promise<void> {
    await this.transaction([
      // The branch owns a checkpoint when it owns the entry that checkpoint is anchored to, so
      // this has to read the entries it goes on to delete, and has to run before that delete.
      {
        sql: `DELETE FROM checkpoints WHERE id IN (
                SELECT c.id FROM checkpoints c
                JOIN story_entries e ON e.id = c.last_entry_id
                WHERE e.branch_id = ?)`,
        params: [id],
      },
      // Chapters reference story entries, so remove them before their branch's entries.
      { sql: 'DELETE FROM chapters WHERE branch_id = ?', params: [id] },
      // A record can sit on an inherited entry, which the entry cascade does not reach.
      { sql: 'DELETE FROM world_state_changes WHERE branch_id = ?', params: [id] },
      { sql: 'DELETE FROM story_entries WHERE branch_id = ?', params: [id] },
      { sql: 'DELETE FROM characters WHERE branch_id = ?', params: [id] },
      { sql: 'DELETE FROM locations WHERE branch_id = ?', params: [id] },
      { sql: 'DELETE FROM items WHERE branch_id = ?', params: [id] },
      { sql: 'DELETE FROM story_beats WHERE branch_id = ?', params: [id] },
      { sql: 'DELETE FROM entries WHERE branch_id = ?', params: [id] },
      { sql: 'DELETE FROM branches WHERE id = ?', params: [id] },
    ])
  }

  async setStoryCurrentBranch(storyId: string, branchId: string | null): Promise<void> {
    const db = await this.getDb()
    await db.execute('UPDATE stories SET current_branch_id = ? WHERE id = ?', [branchId, storyId])
  }

  private mapBranch(row: any): Branch {
    return {
      id: row.id,
      storyId: row.story_id,
      name: row.name,
      parentBranchId: row.parent_branch_id || null,
      forkEntryId: row.fork_entry_id,
      checkpointId: row.checkpoint_id || null,
      createdAt: row.created_at,
      snapshotComplete: row.snapshot_complete === 1,
    }
  }

  async setBranchSnapshotComplete(branchId: string): Promise<void> {
    const db = await this.getDb()
    await db.execute('UPDATE branches SET snapshot_complete = 1 WHERE id = ?', [branchId])
  }

  // ===== Entry/Lorebook Operations (per design doc section 3.2) =====

  async getEntries(storyId: string): Promise<Entry[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      'SELECT * FROM entries WHERE story_id = ? ORDER BY created_at ASC',
      [storyId],
    )
    return results.map(this.mapEntry)
  }

  /**
   * Get lorebook entries filtered by branch.
   * Each branch has its own complete copy of world state, so we only return exact matches.
   */
  async getEntriesForBranch(storyId: string, branchId: string | null): Promise<Entry[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      branchId === null
        ? 'SELECT * FROM entries WHERE story_id = ? AND branch_id IS NULL ORDER BY created_at ASC'
        : 'SELECT * FROM entries WHERE story_id = ? AND branch_id = ? ORDER BY created_at ASC',
      branchId === null ? [storyId] : [storyId, branchId],
    )
    return results.map(this.mapEntry)
  }

  // ===== COW Branch Resolution Methods =====

  /**
   * Resolve characters for a COW branch using lineage.
   * Walks main entities → each ancestor branch → current branch,
   * merging by canonical ID (overridesId ?? id). Later entries override earlier.
   */
  async getCharactersResolved(
    storyId: string,
    branchLineage: { id: string }[],
  ): Promise<Character[]> {
    const resolved = new Map<string, Character>()
    const currentBranchId = branchLineage[branchLineage.length - 1]?.id

    // Load main entities — strip deleted flag so children always inherit them
    const mainEntities = await this.getCharactersForBranch(storyId, null)
    for (const entity of mainEntities) {
      const mapped = entity.deleted ? { ...entity, deleted: false } : entity
      resolved.set(entity.overridesId ?? entity.id, mapped)
    }

    // Overlay each branch in lineage order (root → current)
    for (const branch of branchLineage) {
      const branchEntities = await this.getCharactersForBranch(storyId, branch.id)
      for (const entity of branchEntities) {
        const canonicalId = entity.overridesId ?? entity.id
        if (entity.deleted) {
          if (branch.id === currentBranchId) {
            // Tombstone on current branch: remove from resolved view
            resolved.delete(canonicalId)
          } else {
            // Ancestor tombstone: preserve entity for further inheritance
            resolved.set(canonicalId, { ...entity, deleted: false })
          }
        } else {
          resolved.set(canonicalId, entity)
        }
      }
    }

    return Array.from(resolved.values())
  }

  /**
   * Resolve locations for a COW branch using lineage.
   */
  async getLocationsResolved(
    storyId: string,
    branchLineage: { id: string }[],
  ): Promise<Location[]> {
    const resolved = new Map<string, Location>()
    const currentBranchId = branchLineage[branchLineage.length - 1]?.id

    const mainEntities = await this.getLocationsForBranch(storyId, null)
    for (const entity of mainEntities) {
      const mapped = entity.deleted ? { ...entity, deleted: false } : entity
      resolved.set(entity.overridesId ?? entity.id, mapped)
    }

    for (const branch of branchLineage) {
      const branchEntities = await this.getLocationsForBranch(storyId, branch.id)
      for (const entity of branchEntities) {
        const canonicalId = entity.overridesId ?? entity.id
        if (entity.deleted) {
          if (branch.id === currentBranchId) {
            resolved.delete(canonicalId)
          } else {
            resolved.set(canonicalId, { ...entity, deleted: false })
          }
        } else {
          resolved.set(canonicalId, entity)
        }
      }
    }

    return Array.from(resolved.values())
  }

  /**
   * Resolve items for a COW branch using lineage.
   */
  async getItemsResolved(storyId: string, branchLineage: { id: string }[]): Promise<Item[]> {
    const resolved = new Map<string, Item>()
    const currentBranchId = branchLineage[branchLineage.length - 1]?.id

    const mainEntities = await this.getItemsForBranch(storyId, null)
    for (const entity of mainEntities) {
      const mapped = entity.deleted ? { ...entity, deleted: false } : entity
      resolved.set(entity.overridesId ?? entity.id, mapped)
    }

    for (const branch of branchLineage) {
      const branchEntities = await this.getItemsForBranch(storyId, branch.id)
      for (const entity of branchEntities) {
        const canonicalId = entity.overridesId ?? entity.id
        if (entity.deleted) {
          if (branch.id === currentBranchId) {
            resolved.delete(canonicalId)
          } else {
            resolved.set(canonicalId, { ...entity, deleted: false })
          }
        } else {
          resolved.set(canonicalId, entity)
        }
      }
    }

    return Array.from(resolved.values())
  }

  /**
   * Resolve story beats for a COW branch using lineage.
   */
  async getStoryBeatsResolved(
    storyId: string,
    branchLineage: { id: string }[],
  ): Promise<StoryBeat[]> {
    const resolved = new Map<string, StoryBeat>()
    const currentBranchId = branchLineage[branchLineage.length - 1]?.id

    const mainEntities = await this.getStoryBeatsForBranch(storyId, null)
    for (const entity of mainEntities) {
      const mapped = entity.deleted ? { ...entity, deleted: false } : entity
      resolved.set(entity.overridesId ?? entity.id, mapped)
    }

    for (const branch of branchLineage) {
      const branchEntities = await this.getStoryBeatsForBranch(storyId, branch.id)
      for (const entity of branchEntities) {
        const canonicalId = entity.overridesId ?? entity.id
        if (entity.deleted) {
          if (branch.id === currentBranchId) {
            resolved.delete(canonicalId)
          } else {
            resolved.set(canonicalId, { ...entity, deleted: false })
          }
        } else {
          resolved.set(canonicalId, entity)
        }
      }
    }

    return Array.from(resolved.values())
  }

  /**
   * Resolve lorebook entries for a COW branch using lineage.
   */
  async getLorebookEntriesResolved(
    storyId: string,
    branchLineage: { id: string }[],
  ): Promise<Entry[]> {
    const resolved = new Map<string, Entry>()
    const currentBranchId = branchLineage[branchLineage.length - 1]?.id

    const mainEntities = await this.getEntriesForBranch(storyId, null)
    for (const entity of mainEntities) {
      const mapped = entity.deleted ? { ...entity, deleted: false } : entity
      resolved.set(entity.overridesId ?? entity.id, mapped)
    }

    for (const branch of branchLineage) {
      const branchEntities = await this.getEntriesForBranch(storyId, branch.id)
      for (const entity of branchEntities) {
        const canonicalId = entity.overridesId ?? entity.id
        if (entity.deleted) {
          if (branch.id === currentBranchId) {
            resolved.delete(canonicalId)
          } else {
            resolved.set(canonicalId, { ...entity, deleted: false })
          }
        } else {
          resolved.set(canonicalId, entity)
        }
      }
    }

    return Array.from(resolved.values())
  }

  // ===== Copy-on-Delete (COD) Tombstone Methods =====

  /**
   * Mark an entity as deleted (tombstone) on a COW branch.
   * The entity must already be owned by the branch (via cowEnsure*).
   */
  markCharacterDeletedStatement(id: string): DbStatement {
    return statement('UPDATE characters SET deleted = 1 WHERE id = ?', [id])
  }

  async markCharacterDeleted(id: string): Promise<void> {
    await this.runStatement(this.markCharacterDeletedStatement(id))
  }

  markLocationDeletedStatement(id: string): DbStatement {
    return statement('UPDATE locations SET deleted = 1 WHERE id = ?', [id])
  }

  async markLocationDeleted(id: string): Promise<void> {
    await this.runStatement(this.markLocationDeletedStatement(id))
  }

  markItemDeletedStatement(id: string): DbStatement {
    return statement('UPDATE items SET deleted = 1 WHERE id = ?', [id])
  }

  async markItemDeleted(id: string): Promise<void> {
    await this.runStatement(this.markItemDeletedStatement(id))
  }

  markStoryBeatDeletedStatement(id: string): DbStatement {
    return statement('UPDATE story_beats SET deleted = 1 WHERE id = ?', [id])
  }

  async markStoryBeatDeleted(id: string): Promise<void> {
    await this.runStatement(this.markStoryBeatDeletedStatement(id))
  }

  markEntryDeletedStatement(id: string): DbStatement {
    return statement('UPDATE entries SET deleted = 1 WHERE id = ?', [id])
  }

  /** Clears a tombstone and nothing else, so columns no record holds survive a revert. */
  clearTombstoneStatement(
    table: 'characters' | 'locations' | 'items' | 'story_beats' | 'entries',
    id: string,
  ): DbStatement {
    return statement(`UPDATE ${table} SET deleted = 0 WHERE id = ?`, [id])
  }

  async markEntryDeleted(id: string): Promise<void> {
    await this.runStatement(this.markEntryDeletedStatement(id))
  }

  /**
   * Remove no-op COW overrides — override rows whose data columns
   * are identical to the original they point to. Called after rollback
   * to clean up redundant rows.
   */
  async cleanupNoopOverrides(storyId: string, branchId: string | null): Promise<number> {
    const db = await this.getDb()
    let totalDeleted = 0

    // Characters: compare all data columns
    const charResult = await db.execute(
      `DELETE FROM characters WHERE id IN (
        SELECT o.id FROM characters o
        JOIN characters orig ON o.overrides_id = orig.id
        WHERE o.story_id = ? AND o.branch_id ${branchId === null ? 'IS NULL' : '= ?'}
          AND o.overrides_id IS NOT NULL
          AND o.deleted = 0
          AND IFNULL(o.name,'') = IFNULL(orig.name,'')
          AND IFNULL(o.description,'') = IFNULL(orig.description,'')
          AND IFNULL(o.relationship,'') = IFNULL(orig.relationship,'')
          AND IFNULL(o.traits,'') = IFNULL(orig.traits,'')
          AND IFNULL(o.status,'') = IFNULL(orig.status,'')
          AND IFNULL(o.metadata,'') = IFNULL(orig.metadata,'')
          AND IFNULL(o.visual_descriptors,'') = IFNULL(orig.visual_descriptors,'')
          AND IFNULL(o.portrait,'') = IFNULL(orig.portrait,'')
      )`,
      branchId === null ? [storyId] : [storyId, branchId],
    )
    totalDeleted += charResult.rowsAffected

    // Locations: compare all data columns
    const locResult = await db.execute(
      `DELETE FROM locations WHERE id IN (
        SELECT o.id FROM locations o
        JOIN locations orig ON o.overrides_id = orig.id
        WHERE o.story_id = ? AND o.branch_id ${branchId === null ? 'IS NULL' : '= ?'}
          AND o.overrides_id IS NOT NULL
          AND o.deleted = 0
          AND IFNULL(o.name,'') = IFNULL(orig.name,'')
          AND IFNULL(o.description,'') = IFNULL(orig.description,'')
          AND o.visited = orig.visited
          AND o.current = orig.current
          AND IFNULL(o.connections,'') = IFNULL(orig.connections,'')
          AND IFNULL(o.metadata,'') = IFNULL(orig.metadata,'')
      )`,
      branchId === null ? [storyId] : [storyId, branchId],
    )
    totalDeleted += locResult.rowsAffected

    // Items: compare all data columns
    const itemResult = await db.execute(
      `DELETE FROM items WHERE id IN (
        SELECT o.id FROM items o
        JOIN items orig ON o.overrides_id = orig.id
        WHERE o.story_id = ? AND o.branch_id ${branchId === null ? 'IS NULL' : '= ?'}
          AND o.overrides_id IS NOT NULL
          AND o.deleted = 0
          AND IFNULL(o.name,'') = IFNULL(orig.name,'')
          AND IFNULL(o.description,'') = IFNULL(orig.description,'')
          AND o.quantity = orig.quantity
          AND o.equipped = orig.equipped
          AND IFNULL(o.location,'') = IFNULL(orig.location,'')
          AND IFNULL(o.metadata,'') = IFNULL(orig.metadata,'')
      )`,
      branchId === null ? [storyId] : [storyId, branchId],
    )
    totalDeleted += itemResult.rowsAffected

    // Story Beats: compare all data columns
    const beatResult = await db.execute(
      `DELETE FROM story_beats WHERE id IN (
        SELECT o.id FROM story_beats o
        JOIN story_beats orig ON o.overrides_id = orig.id
        WHERE o.story_id = ? AND o.branch_id ${branchId === null ? 'IS NULL' : '= ?'}
          AND o.overrides_id IS NOT NULL
          AND o.deleted = 0
          AND IFNULL(o.title,'') = IFNULL(orig.title,'')
          AND IFNULL(o.description,'') = IFNULL(orig.description,'')
          AND IFNULL(o.type,'') = IFNULL(orig.type,'')
          AND IFNULL(o.status,'') = IFNULL(orig.status,'')
          AND IFNULL(o.triggered_at,0) = IFNULL(orig.triggered_at,0)
          AND IFNULL(o.resolved_at,0) = IFNULL(orig.resolved_at,0)
          AND IFNULL(o.metadata,'') = IFNULL(orig.metadata,'')
      )`,
      branchId === null ? [storyId] : [storyId, branchId],
    )
    totalDeleted += beatResult.rowsAffected

    if (totalDeleted > 0) {
      console.log(
        `[DatabaseService] Cleaned up ${totalDeleted} no-op COW override(s) for story ${storyId}`,
      )
    }

    return totalDeleted
  }

  async getEntriesByType(storyId: string, type: EntryType): Promise<Entry[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      'SELECT * FROM entries WHERE story_id = ? AND type = ? ORDER BY created_at ASC',
      [storyId, type],
    )
    return results.map(this.mapEntry)
  }

  async getEntryPreviews(storyId: string): Promise<EntryPreview[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      'SELECT id, name, type, description, aliases FROM entries WHERE story_id = ? ORDER BY name ASC',
      [storyId],
    )
    return results.map((row) => ({
      id: row.id,
      name: row.name,
      type: row.type,
      description: row.description || '',
      aliases: row.aliases ? uniqueTerms(JSON.parse(row.aliases)) : [],
    }))
  }

  async getEntry(id: string): Promise<Entry | null> {
    const db = await this.getDb()
    const results = await db.select<any[]>('SELECT * FROM entries WHERE id = ?', [id])
    return results.length > 0 ? this.mapEntry(results[0]) : null
  }

  async bulkInsertEntries(entries: Entry[]): Promise<void> {
    if (entries.length === 0) return
    const db = await this.getDb()

    // Single INSERT statement = single atomic SQLite operation.
    // tauri-plugin-sql v2 exposes no JS transaction API and uses a sqlx connection
    // pool, so BEGIN/COMMIT across separate execute() calls is unsafe (different
    // pool connections). A single multi-row INSERT is atomically guaranteed by
    // SQLite itself. Modern SQLite (3.32+, bundled with sqlx) supports up to
    // 32,766 bind variables — at 18 params/row that's ~1,820 entries, well beyond
    // any realistic lorebook size.
    const columns = [
      'id',
      'story_id',
      'name',
      'type',
      'description',
      'hidden_info',
      'aliases',
      'state',
      'adventure_state',
      'creative_state',
      'injection',
      'created_by',
      'created_at',
      'updated_at',
      'lore_management_blacklisted',
      'branch_id',
      'overrides_id',
      'deleted',
    ]
    const rowPlaceholder = `(${columns.map(() => '?').join(',')})`
    const valuePlaceholders = entries.map(() => rowPlaceholder).join(',')
    const values: unknown[] = []

    for (const entry of entries) {
      const { aliases, injection } = withUniqueEntryTerms(entry)
      values.push(
        entry.id,
        entry.storyId,
        entry.name,
        entry.type,
        entry.description,
        entry.hiddenInfo,
        JSON.stringify(aliases),
        JSON.stringify(entry.state),
        entry.adventureState ? JSON.stringify(entry.adventureState) : null,
        entry.creativeState ? JSON.stringify(entry.creativeState) : null,
        JSON.stringify(injection),
        entry.createdBy,
        entry.createdAt,
        entry.updatedAt,
        entry.loreManagementBlacklisted ? 1 : 0,
        entry.branchId || null,
        entry.overridesId || null,
        entry.deleted ? 1 : 0,
      )
    }

    await db.execute(
      `INSERT INTO entries (${columns.join(', ')}) VALUES ${valuePlaceholders}`,
      values,
    )
  }

  addEntryStatement(entry: Entry, replace = false): DbStatement {
    const { aliases, injection } = withUniqueEntryTerms(entry)
    return statement(
      `INSERT ${replace ? 'OR REPLACE ' : ''}INTO entries (
        id, story_id, name, type, description, hidden_info, aliases,
        state, adventure_state, creative_state, injection, created_by,
        created_at, updated_at, lore_management_blacklisted, branch_id, overrides_id, deleted
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entry.id,
        entry.storyId,
        entry.name,
        entry.type,
        entry.description,
        entry.hiddenInfo,
        JSON.stringify(aliases),
        JSON.stringify(entry.state),
        entry.adventureState ? JSON.stringify(entry.adventureState) : null,
        entry.creativeState ? JSON.stringify(entry.creativeState) : null,
        JSON.stringify(injection),
        entry.createdBy,
        entry.createdAt,
        entry.updatedAt,
        entry.loreManagementBlacklisted ? 1 : 0,
        entry.branchId || null,
        entry.overridesId || null,
        entry.deleted ? 1 : 0,
      ],
    )
  }

  async addEntry(entry: Entry): Promise<void> {
    await this.runStatement(this.addEntryStatement(entry))
  }

  updateEntryStatement(id: string, updates: Partial<Entry>): DbStatement {
    const { aliases, injection } = withUniqueEntryTerms(updates)
    const setClauses: string[] = ['updated_at = ?']
    const values: any[] = [Date.now()]

    if (updates.name !== undefined) {
      setClauses.push('name = ?')
      values.push(updates.name)
    }
    if (updates.type !== undefined) {
      setClauses.push('type = ?')
      values.push(updates.type)
    }
    if (updates.description !== undefined) {
      setClauses.push('description = ?')
      values.push(updates.description)
    }
    if (updates.hiddenInfo !== undefined) {
      setClauses.push('hidden_info = ?')
      values.push(updates.hiddenInfo)
    }
    if (aliases !== undefined) {
      setClauses.push('aliases = ?')
      values.push(JSON.stringify(aliases))
    }
    if (updates.state !== undefined) {
      setClauses.push('state = ?')
      values.push(JSON.stringify(updates.state))
    }
    if (updates.adventureState !== undefined) {
      setClauses.push('adventure_state = ?')
      values.push(updates.adventureState ? JSON.stringify(updates.adventureState) : null)
    }
    if (updates.creativeState !== undefined) {
      setClauses.push('creative_state = ?')
      values.push(updates.creativeState ? JSON.stringify(updates.creativeState) : null)
    }
    if (injection !== undefined) {
      setClauses.push('injection = ?')
      values.push(JSON.stringify(injection))
    }
    if (updates.loreManagementBlacklisted !== undefined) {
      setClauses.push('lore_management_blacklisted = ?')
      values.push(updates.loreManagementBlacklisted ? 1 : 0)
    }

    values.push(id)
    return statement(`UPDATE entries SET ${setClauses.join(', ')} WHERE id = ?`, values)
  }

  async updateEntry(id: string, updates: Partial<Entry>): Promise<void> {
    await this.runStatement(this.updateEntryStatement(id, updates))
  }

  deleteEntryStatement(id: string): DbStatement {
    return statement('DELETE FROM entries WHERE id = ?', [id])
  }

  async deleteEntry(id: string): Promise<void> {
    await this.runStatement(this.deleteEntryStatement(id))
  }

  async mergeEntries(entryIds: string[], mergedEntry: Entry): Promise<void> {
    // Delete old entries
    for (const id of entryIds) {
      await this.deleteEntry(id)
    }

    // Add merged entry
    await this.addEntry(mergedEntry)
  }

  async searchEntries(storyId: string, query: string): Promise<Entry[]> {
    const db = await this.getDb()
    const searchPattern = `%${query}%`
    const results = await db.select<any[]>(
      `SELECT * FROM entries WHERE story_id = ? AND (
        name LIKE ? OR description LIKE ? OR aliases LIKE ?
      ) ORDER BY name ASC`,
      [storyId, searchPattern, searchPattern, searchPattern],
    )
    return results.map(this.mapEntry)
  }

  // ===== Embedded Image Operations =====

  async getEmbeddedImagesForEntry(entryId: string): Promise<EmbeddedImage[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      'SELECT * FROM embedded_images WHERE entry_id = ? ORDER BY created_at ASC',
      [entryId],
    )
    return results.map((row) => this.mapEmbeddedImage(row))
  }

  async getEmbeddedImagesForStory(storyId: string): Promise<EmbeddedImage[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      'SELECT * FROM embedded_images WHERE story_id = ? ORDER BY created_at ASC',
      [storyId],
    )
    return results.map((row) => this.mapEmbeddedImage(row))
  }

  /** Just the ids of a story's embedded images (no row data) — for retry bookkeeping. */
  async getEmbeddedImageIdsForStory(storyId: string): Promise<string[]> {
    const db = await this.getDb()
    const results = await db.select<{ id: string }[]>(
      'SELECT id FROM embedded_images WHERE story_id = ?',
      [storyId],
    )
    return results.map((r) => r.id)
  }

  /**
   * The `<pic>` tags of an entry that already have a record, and nothing else.
   *
   * The question is only "which of these tags is already covered", so it does not go
   * through `getEmbeddedImagesForEntry`: that reads `*`, and the base64 of every image in
   * the entry is what `getEmbeddedImageMetaForStory` below exists to keep off the bridge.
   */
  async getEmbeddedImageSourceTextsForEntry(entryId: string): Promise<string[]> {
    const db = await this.getDb()
    const results = await db.select<{ source_text: string | null }[]>(
      'SELECT source_text FROM embedded_images WHERE entry_id = ?',
      [entryId],
    )
    return results.map((r) => r.source_text ?? '').filter(Boolean)
  }

  /**
   * Like getEmbeddedImagesForStory but WITHOUT the base64 `image_data` column.
   *
   * Used on hot paths (message send, retry backup) that only need metadata. Avoids
   * pushing the base64 of every story image through the Tauri SQL/IPC bridge in a
   * single buffer, which caused Android OOM crashes. Read the pixels per-id with
   * getEmbeddedImage() only when actually needed.
   */
  async getEmbeddedImageMetaForStory(storyId: string): Promise<EmbeddedImageMeta[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      `SELECT id, story_id, entry_id, source_text, prompt, style_id, model,
              width, height, status, error_message, created_at
       FROM embedded_images WHERE story_id = ? ORDER BY created_at ASC`,
      [storyId],
    )
    return results.map((row) => this.mapEmbeddedImageMeta(row))
  }

  async createEmbeddedImage(image: Omit<EmbeddedImage, 'createdAt'>): Promise<EmbeddedImage> {
    const db = await this.getDb()
    const now = Date.now()
    await db.execute(
      `INSERT INTO embedded_images (
        id, story_id, entry_id, source_text, prompt, style_id, model,
        image_data, width, height, status, error_message, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        image.id,
        image.storyId,
        image.entryId,
        image.sourceText,
        image.prompt,
        image.styleId,
        image.model,
        image.imageData,
        image.width ?? null,
        image.height ?? null,
        image.status,
        image.errorMessage ?? null,
        now,
      ],
    )
    return { ...image, createdAt: now }
  }

  async getEmbeddedImage(id: string): Promise<EmbeddedImage | null> {
    const db = await this.getDb()
    const result = await db.select<any[]>('SELECT * FROM embedded_images WHERE id = ?', [id])
    return result.length > 0 ? this.mapEmbeddedImage(result[0]) : null
  }

  async updateEmbeddedImage(id: string, updates: Partial<EmbeddedImage>): Promise<void> {
    const db = await this.getDb()
    const setClauses: string[] = []
    const values: any[] = []

    if (updates.imageData !== undefined) {
      setClauses.push('image_data = ?')
      values.push(updates.imageData)
    }
    if (updates.width !== undefined) {
      setClauses.push('width = ?')
      values.push(updates.width)
    }
    if (updates.height !== undefined) {
      setClauses.push('height = ?')
      values.push(updates.height)
    }
    if (updates.status !== undefined) {
      setClauses.push('status = ?')
      values.push(updates.status)
    }
    if (updates.errorMessage !== undefined) {
      setClauses.push('error_message = ?')
      values.push(updates.errorMessage)
    }
    if (updates.prompt !== undefined) {
      setClauses.push('prompt = ?')
      values.push(updates.prompt)
    }
    if (updates.model !== undefined) {
      setClauses.push('model = ?')
      values.push(updates.model)
    }
    if (updates.styleId !== undefined) {
      setClauses.push('style_id = ?')
      values.push(updates.styleId)
    }
    if (updates.sourceText !== undefined) {
      setClauses.push('source_text = ?')
      values.push(updates.sourceText)
    }

    if (setClauses.length === 0) return
    values.push(id)
    await db.execute(`UPDATE embedded_images SET ${setClauses.join(', ')} WHERE id = ?`, values)
  }

  /** Marks a row that has not finished as failed. False when it had already finished. */
  async cancelEmbeddedImage(id: string): Promise<boolean> {
    const db = await this.getDb()
    const result = await db.execute(
      `UPDATE embedded_images SET ${SETTLE_UNFINISHED_IMAGE}
       WHERE id = ? AND ${IN_PROGRESS_IMAGES}`,
      ['Cancelled', id],
    )
    return (result.rowsAffected ?? 0) > 0
  }

  /** Settles a row whose generation failed. A row holding pixels keeps them and reads `complete`. */
  async failEmbeddedImage(id: string, errorMessage: string): Promise<void> {
    const db = await this.getDb()
    await db.execute(`UPDATE embedded_images SET ${SETTLE_UNFINISHED_IMAGE} WHERE id = ?`, [
      errorMessage,
      id,
    ])
  }

  /** Settles every row a closed app left unfinished. Run once per launch, before any generation. */
  async failInterruptedEmbeddedImages(): Promise<number> {
    const db = await this.getDb()
    const pending = await db.select<unknown[]>(
      `SELECT 1 FROM embedded_images WHERE ${IN_PROGRESS_IMAGES} LIMIT 1`,
    )
    if (pending.length === 0) return 0
    // A story can be sent while an image is unfinished, so every device may settle the same row.
    const [settled] = await this.withoutSyncCounting('interrupted images', [
      statement(
        `UPDATE embedded_images SET ${SETTLE_UNFINISHED_IMAGE}
         WHERE ${IN_PROGRESS_IMAGES}`,
        ['Interrupted'],
      ),
    ])
    return settled
  }

  async deleteEmbeddedImage(id: string): Promise<void> {
    const db = await this.getDb()
    await db.execute('DELETE FROM embedded_images WHERE id = ?', [id])
  }

  async deleteEmbeddedImagesForEntry(entryId: string): Promise<void> {
    const db = await this.getDb()
    await db.execute('DELETE FROM embedded_images WHERE entry_id = ?', [entryId])
  }

  /**
   * Delete rows by id in a single query (chunked to stay under SQLite's variable limit),
   * instead of one round-trip per id. `column`/`table` are internal literals, never user input.
   */
  /**
   * Remove entries together with the rows that point at them, atomically. Half of this applied
   * leaves a chapter or a checkpoint referencing an entry that is gone - the first makes the
   * next delete fail on the foreign key, the second yields a branch with a dangling fork point.
   */
  async deleteEntriesWithDependents({
    entryIds,
    chapterIds = [],
    checkpointIds = [],
    recordsTo,
  }: {
    entryIds: string[]
    chapterIds?: string[]
    checkpointIds?: string[]
    /**
     * The entry the deleted entries' changes and breaks move to, their effects staying live, with
     * a header that marks a gap or a converted one: it is the only record of the gap, or of the
     * changes being the classifier's alone. Other headers go with their entry. Without it, every
     * record goes.
     */
    recordsTo?: string
  }): Promise<void> {
    const moves = recordsTo
      ? chunkedStatements(entryIds, (slice, list) => [
          statement(
            `UPDATE world_state_changes SET entry_id = ?
             WHERE (kind IN ('change', 'break') OR (kind = 'header' AND continuous = 0))
               AND entry_id IN (${list})`,
            [recordsTo, ...slice],
          ),
        ])
      : []
    await this.transaction([
      ...moves,
      // Chapters first: `start_entry_id` and `end_entry_id` are foreign keys to story_entries.
      ...deleteInStatements('chapters', 'id', chapterIds),
      ...deleteInStatements('checkpoints', 'id', checkpointIds),
      ...deleteInStatements('embedded_images', 'entry_id', entryIds),
      ...deleteInStatements('story_entries', 'id', entryIds),
    ])
  }

  private async deleteByIds(table: string, ids: string[], column = 'id'): Promise<void> {
    if (ids.length === 0) return
    const db = await this.getDb()
    const CHUNK = 500 // well under SQLite's 999 bound-parameter limit
    for (let i = 0; i < ids.length; i += CHUNK) {
      const slice = ids.slice(i, i + CHUNK)
      const placeholders = slice.map(() => '?').join(',')
      await db.execute(`DELETE FROM ${table} WHERE ${column} IN (${placeholders})`, slice)
    }
  }

  async deleteCharacters(ids: string[]): Promise<void> {
    await this.deleteByIds('characters', ids)
  }

  async deleteLocations(ids: string[]): Promise<void> {
    await this.deleteByIds('locations', ids)
  }

  async deleteItems(ids: string[]): Promise<void> {
    await this.deleteByIds('items', ids)
  }

  async deleteStoryBeats(ids: string[]): Promise<void> {
    await this.deleteByIds('story_beats', ids)
  }

  async deleteEmbeddedImages(ids: string[]): Promise<void> {
    await this.deleteByIds('embedded_images', ids)
  }

  async deleteChapters(ids: string[]): Promise<void> {
    await this.deleteByIds('chapters', ids)
  }

  /** Removes chapters whose entries are gone, which every device holding the story finds alike. */
  async deleteBrokenChapters(ids: string[]): Promise<void> {
    await this.withoutSyncCounting('chapter repair', deleteInStatements('chapters', 'id', ids))
  }

  async deleteCheckpoints(ids: string[]): Promise<void> {
    await this.deleteByIds('checkpoints', ids)
  }

  /**
   * Get the background image for a specific branch.
   */
  async getBackgroundForBranch(storyId: string, branchId: string | null): Promise<string | null> {
    const db = await this.getDb()
    const results = await db.select<{ image_data: string }[]>(
      'SELECT image_data FROM background_images WHERE story_id = ? AND branch_id IS ? AND checkpoint_id IS NULL ORDER BY created_at DESC LIMIT 1',
      [storyId, branchId],
    )
    return results.length > 0 ? results[0].image_data : null
  }

  /**
   * Get the background image for a specific checkpoint.
   */
  async getBackgroundForCheckpoint(storyId: string, checkpointId: string): Promise<string | null> {
    const db = await this.getDb()
    const results = await db.select<{ image_data: string }[]>(
      'SELECT image_data FROM background_images WHERE story_id = ? AND checkpoint_id = ? LIMIT 1',
      [storyId, checkpointId],
    )
    return results.length > 0 ? results[0].image_data : null
  }

  /**
   * Save a background image for a story/branch/checkpoint.
   */
  async saveBackground(
    storyId: string,
    branchId: string | null,
    checkpointId: string | null,
    imageData: string | null,
  ): Promise<void> {
    const db = await this.getDb()

    if (!imageData) {
      // If clearing, delete entries for this specific context
      if (checkpointId) {
        await db.execute('DELETE FROM background_images WHERE story_id = ? AND checkpoint_id = ?', [
          storyId,
          checkpointId,
        ])
      } else {
        await db.execute(
          'DELETE FROM background_images WHERE story_id = ? AND branch_id IS ? AND checkpoint_id IS NULL',
          [storyId, branchId],
        )
      }
      return
    }

    // Insert or update
    const id = crypto.randomUUID()
    const now = Date.now()

    if (checkpointId) {
      // Checkpoints always get a new entry or replace existing for that checkpoint
      await db.execute(
        'INSERT OR REPLACE INTO background_images (id, story_id, branch_id, checkpoint_id, image_data, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        [id, storyId, branchId, checkpointId, imageData, now],
      )
    } else {
      // For branches (including main), we update the single "current" record for that branch
      const existing = await this.getBackgroundForBranch(storyId, branchId)
      if (existing) {
        await db.execute(
          'UPDATE background_images SET image_data = ?, created_at = ? WHERE story_id = ? AND branch_id IS ? AND checkpoint_id IS NULL',
          [imageData, now, storyId, branchId],
        )
      } else {
        await db.execute(
          'INSERT INTO background_images (id, story_id, branch_id, checkpoint_id, image_data, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          [id, storyId, branchId, null, imageData, now],
        )
      }
    }
  }

  /**
   * Clean up orphaned embedded_images that reference non-existent story_entries.
   * This can happen if data was created before foreign key constraints were enforced.
   * Returns the number of orphaned records deleted.
   */
  async cleanupOrphanedEmbeddedImages(): Promise<number> {
    const db = await this.getDb()
    // Foreign keys leave nothing to find, and this runs on every story open, so look first.
    const orphans = await db.select<unknown[]>(
      `SELECT 1 FROM embedded_images
       WHERE entry_id NOT IN (SELECT id FROM story_entries) LIMIT 1`,
    )
    if (orphans.length === 0) return 0
    const [deleted] = await this.withoutSyncCounting('orphaned images', [
      statement(
        `DELETE FROM embedded_images
         WHERE entry_id NOT IN (SELECT id FROM story_entries)`,
        [],
      ),
    ])
    if (deleted > 0) {
      console.log(`[Database] Cleaned up ${deleted} orphaned embedded_images`)
    }
    return deleted
  }

  private mapEmbeddedImageMeta(row: any): EmbeddedImageMeta {
    const sourceText = row.source_text
    // Detect inline images by checking if sourceText is a <pic> tag
    const isInline = sourceText && sourceText.trim().startsWith('<pic ')

    return {
      id: row.id,
      storyId: row.story_id,
      entryId: row.entry_id,
      sourceText: sourceText,
      prompt: row.prompt,
      styleId: row.style_id,
      model: row.model,
      width: row.width ?? undefined,
      height: row.height ?? undefined,
      status: row.status as EmbeddedImageStatus,
      errorMessage: row.error_message ?? undefined,
      generationMode: isInline ? 'inline' : 'analyzed',
      createdAt: row.created_at,
    }
  }

  private mapEmbeddedImage(row: any): EmbeddedImage {
    return {
      ...this.mapEmbeddedImageMeta(row),
      imageData: row.image_data,
    }
  }

  // Mapping functions
  private mapStory(row: any): Story {
    const retryState = row.retry_state ? JSON.parse(row.retry_state) : null
    if (retryState) {
      console.log('[Database] Loading story with retry state', {
        storyId: row.id,
        hasCharacterSnapshots: !!retryState.characterSnapshots,
        characterSnapshotsCount: retryState.characterSnapshots?.length ?? 0,
        characterSnapshots: retryState.characterSnapshots?.map((s: any) => ({
          id: s.id,
          visualDescriptors: s.visualDescriptors,
          traits: s.traits,
        })),
      })
    }
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      genre: row.genre,
      templateId: row.template_id,
      mode: row.mode || 'adventure',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      settings: row.settings ? readStorySettings(JSON.parse(row.settings)) : null,
      memoryConfig: row.memory_config ? JSON.parse(row.memory_config) : null,
      retryState,
      timeTracker: row.time_tracker ? JSON.parse(row.time_tracker) : null,
      currentBranchId: row.current_branch_id || null,
      currentBgImage: null, // Loaded separately now
    }
  }

  private mapStoryEntry(row: any): StoryEntry {
    return {
      id: row.id,
      storyId: row.story_id,
      type: row.type,
      content: row.content,
      parentId: row.parent_id,
      position: row.position,
      createdAt: row.created_at,
      metadata: row.metadata ? JSON.parse(row.metadata) : null,
      branchId: row.branch_id || null,
      reasoning: row.reasoning || undefined,
      // Translation fields
      translatedContent: row.translated_content || null,
      translationLanguage: row.translation_language || null,
      originalInput: row.original_input || null,
      // Persisted action suggestions for time-travel
      suggestedActions: row.suggested_actions || null,
    }
  }

  private mapCharacter(row: any): Character {
    const rawDescriptors = row.visual_descriptors ? JSON.parse(row.visual_descriptors) : null
    const rawTranslatedDescriptors = row.translated_visual_descriptors
      ? JSON.parse(row.translated_visual_descriptors)
      : null
    // A translation stored as one "Face: …, Hair: …" string is read back by category.
    const translatedDescriptors =
      typeof rawTranslatedDescriptors === 'string'
        ? stringToDescriptors(rawTranslatedDescriptors)
        : rawTranslatedDescriptors
          ? migrateVisualDescriptors(rawTranslatedDescriptors)
          : {}
    const rawTranslatedTraits = row.translated_traits ? JSON.parse(row.translated_traits) : null

    return {
      id: row.id,
      storyId: row.story_id,
      name: row.name,
      description: row.description,
      relationship: row.relationship,
      traits: row.traits ? uniqueTerms(JSON.parse(row.traits)) : [],
      visualDescriptors: migrateVisualDescriptors(rawDescriptors),
      portrait: row.portrait || null,
      status: row.status,
      metadata: row.metadata ? JSON.parse(row.metadata) : null,
      branchId: row.branch_id || null,
      overridesId: row.overrides_id || null,
      deleted: row.deleted === 1,
      // Translation fields
      translatedName: row.translated_name || null,
      translatedDescription: row.translated_description || null,
      translatedRelationship: row.translated_relationship || null,
      translatedTraits: Array.isArray(rawTranslatedTraits)
        ? uniqueTerms(rawTranslatedTraits)
        : null,
      translatedVisualDescriptors:
        Object.keys(translatedDescriptors).length > 0 ? translatedDescriptors : null,
      translationLanguage: row.translation_language || null,
    }
  }

  private mapLocation(row: any): Location {
    return {
      id: row.id,
      storyId: row.story_id,
      name: row.name,
      description: row.description,
      visited: row.visited === 1,
      current: row.current === 1,
      connections: row.connections ? JSON.parse(row.connections) : [],
      metadata: row.metadata ? JSON.parse(row.metadata) : null,
      branchId: row.branch_id || null,
      overridesId: row.overrides_id || null,
      deleted: row.deleted === 1,
      // Translation fields
      translatedName: row.translated_name || null,
      translatedDescription: row.translated_description || null,
      translationLanguage: row.translation_language || null,
    }
  }

  private mapItem(row: any): Item {
    return {
      id: row.id,
      storyId: row.story_id,
      name: row.name,
      description: row.description,
      quantity: row.quantity,
      equipped: row.equipped === 1,
      location: row.location,
      metadata: row.metadata ? JSON.parse(row.metadata) : null,
      branchId: row.branch_id || null,
      overridesId: row.overrides_id || null,
      deleted: row.deleted === 1,
      // Translation fields
      translatedName: row.translated_name || null,
      translatedDescription: row.translated_description || null,
      translationLanguage: row.translation_language || null,
    }
  }

  private mapStoryBeat(row: any): StoryBeat {
    return {
      id: row.id,
      storyId: row.story_id,
      title: row.title,
      description: row.description,
      type: row.type,
      status: row.status,
      triggeredAt: row.triggered_at,
      resolvedAt: row.resolved_at ?? null,
      metadata: row.metadata ? JSON.parse(row.metadata) : null,
      branchId: row.branch_id || null,
      overridesId: row.overrides_id || null,
      deleted: row.deleted === 1,
      // Translation fields
      translatedTitle: row.translated_title || null,
      translatedDescription: row.translated_description || null,
      translationLanguage: row.translation_language || null,
    }
  }

  private mapChapter(row: any): Chapter {
    return {
      id: row.id,
      storyId: row.story_id,
      number: row.number,
      title: row.title,
      startEntryId: row.start_entry_id,
      endEntryId: row.end_entry_id,
      entryCount: row.entry_count,
      summary: row.summary,
      startTime: row.start_time ? JSON.parse(row.start_time) : null,
      endTime: row.end_time ? JSON.parse(row.end_time) : null,
      keywords: row.keywords ? JSON.parse(row.keywords) : [],
      characters: row.characters ? JSON.parse(row.characters) : [],
      locations: row.locations ? JSON.parse(row.locations) : [],
      plotThreads: row.plot_threads ? JSON.parse(row.plot_threads) : [],
      emotionalTone: row.emotional_tone,
      branchId: row.branch_id || null,
      createdAt: row.created_at,
    }
  }

  private mapCheckpoint(row: any): Checkpoint {
    return {
      ...DatabaseService.mapCheckpointBase(row),
      branchId: row.anchor_branch_id ?? null,
      anchored: Boolean(row.anchored),
    }
  }

  private mapCheckpointRecord(row: any): CheckpointRecord {
    return {
      ...DatabaseService.mapCheckpointBase(row),
      entriesSnapshot: row.entries_snapshot ? JSON.parse(row.entries_snapshot) : [],
    }
  }

  private static mapCheckpointBase(row: any) {
    return {
      id: row.id,
      storyId: row.story_id,
      name: row.name,
      lastEntryId: row.last_entry_id,
      lastEntryPreview: row.last_entry_preview,
      entryCount: row.entry_count,
      charactersSnapshot: row.characters_snapshot ? JSON.parse(row.characters_snapshot) : [],
      locationsSnapshot: row.locations_snapshot ? JSON.parse(row.locations_snapshot) : [],
      itemsSnapshot: row.items_snapshot ? JSON.parse(row.items_snapshot) : [],
      storyBeatsSnapshot: row.story_beats_snapshot ? JSON.parse(row.story_beats_snapshot) : [],
      chaptersSnapshot: row.chapters_snapshot ? JSON.parse(row.chapters_snapshot) : [],
      // Use null when missing - old checkpoints without time tracking should reset time to null on restore
      timeTrackerSnapshot: row.time_tracker_snapshot ? JSON.parse(row.time_tracker_snapshot) : null,
      // undefined if column doesn't exist (old checkpoints) - preserve current lorebook on restore
      lorebookEntriesSnapshot: row.lorebook_entries_snapshot
        ? JSON.parse(row.lorebook_entries_snapshot)
        : undefined,
      createdAt: row.created_at,
    }
  }

  private mapWorldStateSnapshot(row: any): WorldStateSnapshot {
    return {
      id: row.id,
      storyId: row.story_id,
      branchId: row.branch_id || null,
      entryId: row.entry_id,
      entryPosition: row.entry_position,
      charactersSnapshot: row.characters_snapshot ? JSON.parse(row.characters_snapshot) : [],
      locationsSnapshot: row.locations_snapshot ? JSON.parse(row.locations_snapshot) : [],
      itemsSnapshot: row.items_snapshot ? JSON.parse(row.items_snapshot) : [],
      storyBeatsSnapshot: row.story_beats_snapshot ? JSON.parse(row.story_beats_snapshot) : [],
      lorebookEntriesSnapshot: row.lorebook_entries_snapshot
        ? JSON.parse(row.lorebook_entries_snapshot)
        : undefined,
      timeTrackerSnapshot: row.time_tracker_snapshot ? JSON.parse(row.time_tracker_snapshot) : null,
      createdAt: row.created_at,
    }
  }

  private mapEntry(row: any): Entry {
    return {
      id: row.id,
      storyId: row.story_id,
      name: row.name,
      type: row.type,
      description: row.description || '',
      hiddenInfo: row.hidden_info,
      aliases: row.aliases ? uniqueTerms(JSON.parse(row.aliases)) : [],
      state: row.state ? JSON.parse(row.state) : { type: row.type },
      adventureState: row.adventure_state ? JSON.parse(row.adventure_state) : null,
      creativeState: row.creative_state ? JSON.parse(row.creative_state) : null,
      injection: parseInjection(row.injection),
      createdBy: row.created_by || 'user',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      loreManagementBlacklisted: row.lore_management_blacklisted === 1,
      branchId: row.branch_id || null,
      overridesId: row.overrides_id || null,
      deleted: row.deleted === 1,
    }
  }

  // ===== Character Vault Operations =====

  async getVaultCharacters(): Promise<VaultCharacter[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      'SELECT * FROM character_vault ORDER BY favorite DESC, updated_at DESC',
    )
    return results.map(this.mapVaultCharacter)
  }

  async getVaultCharacter(id: string): Promise<VaultCharacter | null> {
    const db = await this.getDb()
    const results = await db.select<any[]>('SELECT * FROM character_vault WHERE id = ?', [id])
    return results.length > 0 ? this.mapVaultCharacter(results[0]) : null
  }

  async addVaultCharacter(character: VaultCharacter): Promise<void> {
    const db = await this.getDb()
    await db.execute(
      `INSERT INTO character_vault (
        id, name, description,
        traits, visual_descriptors, portrait,
        tags, favorite, source, original_story_id, metadata,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        character.id,
        character.name,
        character.description,
        JSON.stringify(uniqueTerms(character.traits)),
        JSON.stringify(character.visualDescriptors),
        character.portrait,
        JSON.stringify(character.tags),
        character.favorite ? 1 : 0,
        character.source,
        character.originalStoryId,
        character.metadata ? JSON.stringify(character.metadata) : null,
        character.createdAt,
        character.updatedAt,
      ],
    )
  }

  async updateVaultCharacter(id: string, updates: Partial<VaultCharacter>): Promise<void> {
    const db = await this.getDb()
    const setClauses: string[] = ['updated_at = ?']
    const values: any[] = [Date.now()]

    if (updates.name !== undefined) {
      setClauses.push('name = ?')
      values.push(updates.name)
    }
    if (updates.description !== undefined) {
      setClauses.push('description = ?')
      values.push(updates.description)
    }
    if (updates.traits !== undefined) {
      setClauses.push('traits = ?')
      values.push(JSON.stringify(uniqueTerms(updates.traits)))
    }
    if (updates.visualDescriptors !== undefined) {
      setClauses.push('visual_descriptors = ?')
      values.push(JSON.stringify(updates.visualDescriptors))
    }
    if (updates.portrait !== undefined) {
      setClauses.push('portrait = ?')
      values.push(updates.portrait)
    }
    if (updates.tags !== undefined) {
      setClauses.push('tags = ?')
      values.push(JSON.stringify(updates.tags))
    }
    if (updates.favorite !== undefined) {
      setClauses.push('favorite = ?')
      values.push(updates.favorite ? 1 : 0)
    }
    if (updates.metadata !== undefined) {
      setClauses.push('metadata = ?')
      values.push(updates.metadata ? JSON.stringify(updates.metadata) : null)
    }

    values.push(id)
    await db.execute(`UPDATE character_vault SET ${setClauses.join(', ')} WHERE id = ?`, values)
  }

  async deleteVaultCharacter(id: string): Promise<void> {
    const db = await this.getDb()
    await db.execute('DELETE FROM character_vault WHERE id = ?', [id])
  }

  async searchVaultCharacters(query: string): Promise<VaultCharacter[]> {
    const db = await this.getDb()
    const searchPattern = `%${query}%`
    const results = await db.select<any[]>(
      `SELECT * FROM character_vault WHERE 
        name LIKE ? OR description LIKE ? OR tags LIKE ?
      ORDER BY favorite DESC, updated_at DESC`,
      [searchPattern, searchPattern, searchPattern],
    )
    return results.map(this.mapVaultCharacter)
  }

  private mapVaultCharacter(row: any): VaultCharacter {
    const rawDescriptors = row.visual_descriptors ? JSON.parse(row.visual_descriptors) : null

    return {
      id: row.id,
      name: row.name,
      description: row.description,
      traits: row.traits ? uniqueTerms(JSON.parse(row.traits)) : [],
      visualDescriptors: migrateVisualDescriptors(rawDescriptors),
      portrait: row.portrait,
      tags: row.tags ? JSON.parse(row.tags) : [],
      favorite: row.favorite === 1,
      source: row.source || 'manual',
      originalStoryId: row.original_story_id,
      metadata: row.metadata ? JSON.parse(row.metadata) : null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  // ===== Lorebook Vault Operations =====

  async getVaultLorebooks(): Promise<VaultLorebook[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      'SELECT * FROM lorebook_vault ORDER BY favorite DESC, updated_at DESC',
    )
    return results.map(this.mapVaultLorebook)
  }

  async getVaultLorebook(id: string): Promise<VaultLorebook | null> {
    const db = await this.getDb()
    const results = await db.select<any[]>('SELECT * FROM lorebook_vault WHERE id = ?', [id])
    return results.length > 0 ? this.mapVaultLorebook(results[0]) : null
  }

  async addVaultLorebook(lorebook: VaultLorebook): Promise<void> {
    const db = await this.getDb()
    await db.execute(
      `INSERT INTO lorebook_vault (
        id, name, description, entries,
        tags, favorite, source, original_filename, original_story_id,
        metadata, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        lorebook.id,
        lorebook.name,
        lorebook.description,
        JSON.stringify(lorebook.entries.map(withUniqueVaultEntryTerms)),
        JSON.stringify(lorebook.tags),
        lorebook.favorite ? 1 : 0,
        lorebook.source,
        lorebook.originalFilename,
        lorebook.originalStoryId,
        lorebook.metadata ? JSON.stringify(lorebook.metadata) : null,
        lorebook.createdAt,
        lorebook.updatedAt,
      ],
    )
  }

  async updateVaultLorebook(id: string, updates: Partial<VaultLorebook>): Promise<void> {
    const db = await this.getDb()
    const setClauses: string[] = ['updated_at = ?']
    const values: any[] = [Date.now()]

    if (updates.name !== undefined) {
      setClauses.push('name = ?')
      values.push(updates.name)
    }
    if (updates.description !== undefined) {
      setClauses.push('description = ?')
      values.push(updates.description)
    }
    if (updates.entries !== undefined) {
      setClauses.push('entries = ?')
      values.push(JSON.stringify(updates.entries.map(withUniqueVaultEntryTerms)))
    }
    if (updates.tags !== undefined) {
      setClauses.push('tags = ?')
      values.push(JSON.stringify(updates.tags))
    }
    if (updates.favorite !== undefined) {
      setClauses.push('favorite = ?')
      values.push(updates.favorite ? 1 : 0)
    }
    if (updates.metadata !== undefined) {
      setClauses.push('metadata = ?')
      values.push(updates.metadata ? JSON.stringify(updates.metadata) : null)
    }

    values.push(id)
    await db.execute(`UPDATE lorebook_vault SET ${setClauses.join(', ')} WHERE id = ?`, values)
  }

  async deleteVaultLorebook(id: string): Promise<void> {
    const db = await this.getDb()
    await db.execute('DELETE FROM lorebook_vault WHERE id = ?', [id])
  }

  async searchVaultLorebooks(query: string): Promise<VaultLorebook[]> {
    const db = await this.getDb()
    const searchPattern = `%${query}%`
    const results = await db.select<any[]>(
      `SELECT * FROM lorebook_vault WHERE 
        name LIKE ? OR description LIKE ? OR tags LIKE ?
      ORDER BY favorite DESC, updated_at DESC`,
      [searchPattern, searchPattern, searchPattern],
    )
    return results.map(this.mapVaultLorebook)
  }

  private mapVaultLorebook(row: any): VaultLorebook {
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      entries: parseVaultEntries(row.entries),
      tags: row.tags ? JSON.parse(row.tags) : [],
      favorite: row.favorite === 1,
      source: row.source || 'import',
      originalFilename: row.original_filename,
      originalStoryId: row.original_story_id,
      metadata: row.metadata ? JSON.parse(row.metadata) : null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  // ===== Scenario Vault Operations =====

  async getVaultScenarios(): Promise<VaultScenario[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      'SELECT * FROM scenario_vault ORDER BY favorite DESC, updated_at DESC',
    )
    return results.map(this.mapVaultScenario)
  }

  async getVaultScenario(id: string): Promise<VaultScenario | null> {
    const db = await this.getDb()
    const results = await db.select<any[]>('SELECT * FROM scenario_vault WHERE id = ?', [id])
    return results.length > 0 ? this.mapVaultScenario(results[0]) : null
  }

  async addVaultScenario(scenario: VaultScenario): Promise<void> {
    const db = await this.getDb()
    await db.execute(
      `INSERT INTO scenario_vault (
        id, name, description, setting_seed, npcs, primary_character_name,
        first_message, alternate_greetings, starting_time, tags, favorite, source,
        original_filename, metadata, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        scenario.id,
        scenario.name,
        scenario.description,
        scenario.settingSeed,
        JSON.stringify(scenario.npcs),
        scenario.primaryCharacterName,
        scenario.firstMessage,
        JSON.stringify(scenario.alternateGreetings),
        scenario.startingTime ? JSON.stringify(scenario.startingTime) : null,
        JSON.stringify(scenario.tags),
        scenario.favorite ? 1 : 0,
        scenario.source,
        scenario.originalFilename,
        scenario.metadata ? JSON.stringify(scenario.metadata) : null,
        scenario.createdAt,
        scenario.updatedAt,
      ],
    )
  }

  async updateVaultScenario(id: string, updates: Partial<VaultScenario>): Promise<void> {
    const db = await this.getDb()
    const setClauses: string[] = ['updated_at = ?']
    const values: any[] = [Date.now()]

    if (updates.name !== undefined) {
      setClauses.push('name = ?')
      values.push(updates.name)
    }
    if (updates.description !== undefined) {
      setClauses.push('description = ?')
      values.push(updates.description)
    }
    if (updates.settingSeed !== undefined) {
      setClauses.push('setting_seed = ?')
      values.push(updates.settingSeed)
    }
    if (updates.npcs !== undefined) {
      setClauses.push('npcs = ?')
      values.push(JSON.stringify(updates.npcs))
    }
    if (updates.primaryCharacterName !== undefined) {
      setClauses.push('primary_character_name = ?')
      values.push(updates.primaryCharacterName)
    }
    if (updates.firstMessage !== undefined) {
      setClauses.push('first_message = ?')
      values.push(updates.firstMessage)
    }
    if (updates.alternateGreetings !== undefined) {
      setClauses.push('alternate_greetings = ?')
      values.push(JSON.stringify(updates.alternateGreetings))
    }
    if (updates.startingTime !== undefined) {
      setClauses.push('starting_time = ?')
      values.push(updates.startingTime ? JSON.stringify(updates.startingTime) : null)
    }
    if (updates.tags !== undefined) {
      setClauses.push('tags = ?')
      values.push(JSON.stringify(updates.tags))
    }
    if (updates.favorite !== undefined) {
      setClauses.push('favorite = ?')
      values.push(updates.favorite ? 1 : 0)
    }
    if (updates.metadata !== undefined) {
      setClauses.push('metadata = ?')
      values.push(updates.metadata ? JSON.stringify(updates.metadata) : null)
    }

    values.push(id)
    await db.execute(`UPDATE scenario_vault SET ${setClauses.join(', ')} WHERE id = ?`, values)
  }

  async deleteVaultScenario(id: string): Promise<void> {
    const db = await this.getDb()
    await db.execute('DELETE FROM scenario_vault WHERE id = ?', [id])
  }

  async searchVaultScenarios(query: string): Promise<VaultScenario[]> {
    const db = await this.getDb()
    const searchPattern = `%${query}%`
    const results = await db.select<any[]>(
      `SELECT * FROM scenario_vault WHERE 
        name LIKE ? OR description LIKE ? OR tags LIKE ? OR setting_seed LIKE ?
      ORDER BY favorite DESC, updated_at DESC`,
      [searchPattern, searchPattern, searchPattern, searchPattern],
    )
    return results.map(this.mapVaultScenario)
  }

  // ===== Vault Tag Operations =====

  async getVaultTags(type?: VaultType): Promise<VaultTag[]> {
    const db = await this.getDb()
    const query = type
      ? 'SELECT * FROM vault_tags WHERE type = ? ORDER BY name ASC'
      : 'SELECT * FROM vault_tags ORDER BY type ASC, name ASC'
    const params = type ? [type] : []

    const results = await db.select<any[]>(query, params)
    return results.map(this.mapVaultTag)
  }

  async addVaultTag(tag: VaultTag): Promise<void> {
    const db = await this.getDb()
    await db.execute(
      'INSERT INTO vault_tags (id, name, type, color, created_at) VALUES (?, ?, ?, ?, ?)',
      [tag.id, tag.name, tag.type, tag.color, tag.createdAt],
    )
  }

  async updateVaultTag(id: string, updates: Partial<VaultTag>): Promise<void> {
    const db = await this.getDb()
    const setClauses: string[] = []
    const values: any[] = []

    // Get current tag first if we're updating the name
    let oldName: string | null = null
    let type: VaultType | null = null

    if (updates.name !== undefined) {
      const currentTag = await this.getDb().then((d) =>
        d.select<any[]>('SELECT name, type FROM vault_tags WHERE id = ?', [id]),
      )
      if (currentTag.length > 0) {
        oldName = currentTag[0].name
        type = currentTag[0].type as VaultType
      }
    }

    if (updates.name !== undefined) {
      setClauses.push('name = ?')
      values.push(updates.name)
    }
    if (updates.color !== undefined) {
      setClauses.push('color = ?')
      values.push(updates.color)
    }

    if (setClauses.length === 0) return

    values.push(id)
    await db.execute(`UPDATE vault_tags SET ${setClauses.join(', ')} WHERE id = ?`, values)

    // If name changed, we must update all vault items that use this tag
    // This is a heavy operation but safe because we use transactions implicitly or just sequence it
    if (oldName && updates.name && type && oldName !== updates.name) {
      await this.migrateTagInVaultItems(type, oldName, updates.name)
    }
  }

  async deleteVaultTag(id: string): Promise<void> {
    const db = await this.getDb()

    // Get the tag first to know its name and type
    const tagResult = await db.select<any[]>('SELECT name, type FROM vault_tags WHERE id = ?', [id])
    if (tagResult.length === 0) return

    const { name, type } = tagResult[0]

    // Delete definition
    await db.execute('DELETE FROM vault_tags WHERE id = ?', [id])

    // Remove from all vault items
    await this.removeTagFromVaultItems(type, name)
  }

  // Helper to rename a tag across all vault items
  private async migrateTagInVaultItems(
    type: VaultType,
    oldName: string,
    newName: string,
  ): Promise<void> {
    const db = await this.getDb()
    let table = ''

    if (type === 'character') table = 'character_vault'
    else if (type === 'lorebook') table = 'lorebook_vault'
    else if (type === 'scenario') table = 'scenario_vault'

    if (!table) return

    // We have to read all rows that might contain the tag, update JSON, and write back
    // A simple REPLACE string might be dangerous if tag name is a substring of another tag
    const rows = await db.select<{ id: string; tags: string }[]>(
      `SELECT id, tags FROM ${table} WHERE tags LIKE ?`,
      [`%${oldName}%`],
    )

    for (const row of rows) {
      try {
        const tags = JSON.parse(row.tags) as string[]
        const index = tags.indexOf(oldName)
        if (index !== -1) {
          tags[index] = newName
          await db.execute(`UPDATE ${table} SET tags = ? WHERE id = ?`, [
            JSON.stringify(tags),
            row.id,
          ])
        }
      } catch (e) {
        console.error(`[Database] Failed to migrate tag for ${table} row ${row.id}`, e)
      }
    }
  }

  // Helper to remove a tag from all vault items
  private async removeTagFromVaultItems(type: VaultType, tagName: string): Promise<void> {
    const db = await this.getDb()
    let table = ''

    if (type === 'character') table = 'character_vault'
    else if (type === 'lorebook') table = 'lorebook_vault'
    else if (type === 'scenario') table = 'scenario_vault'

    if (!table) return

    const rows = await db.select<{ id: string; tags: string }[]>(
      `SELECT id, tags FROM ${table} WHERE tags LIKE ?`,
      [`%${tagName}%`],
    )

    for (const row of rows) {
      try {
        let tags = JSON.parse(row.tags) as string[]
        if (tags.includes(tagName)) {
          tags = tags.filter((t) => t !== tagName)
          await db.execute(`UPDATE ${table} SET tags = ? WHERE id = ?`, [
            JSON.stringify(tags),
            row.id,
          ])
        }
      } catch (e) {
        console.error(`[Database] Failed to remove tag for ${table} row ${row.id}`, e)
      }
    }
  }

  // Migration: Populate vault_tags from existing vault data
  async ensureTagsMigrated(): Promise<void> {
    const db = await this.getDb()

    // Check if we have any tags
    const count = await db.select<{ c: number }[]>('SELECT COUNT(*) as c FROM vault_tags')
    // If we already have tags, we assume migration is done or in progress
    // But we might want to check for new tags that appeared from imports?
    // For now, let's just do it if empty to seed the system
    if (count[0].c > 0) return

    console.log('[Database] Migrating existing tags to vault_tags table...')

    const colors = [
      'red-500',
      'orange-500',
      'amber-500',
      'yellow-500',
      'lime-500',
      'green-500',
      'emerald-500',
      'teal-500',
      'cyan-500',
      'sky-500',
      'blue-500',
      'indigo-500',
      'violet-500',
      'purple-500',
      'fuchsia-500',
      'pink-500',
      'rose-500',
    ]

    const processTable = async (table: string, type: VaultType) => {
      const rows = await db.select<{ tags: string }[]>(`SELECT tags FROM ${table}`)
      const uniqueTags = new Set<string>()

      for (const row of rows) {
        try {
          const tags = JSON.parse(row.tags) as string[]
          tags.forEach((t) => uniqueTags.add(t.trim()))
        } catch {}
      }

      for (const tagName of uniqueTags) {
        if (!tagName) continue
        const color = colors[Math.floor(Math.random() * colors.length)]
        // Use crypto.randomUUID() if available, otherwise simple random
        const id = crypto.randomUUID()

        try {
          await db.execute(
            'INSERT INTO vault_tags (id, name, type, color, created_at) VALUES (?, ?, ?, ?, ?)',
            [id, tagName, type, color, Date.now()],
          )
        } catch {
          // Ignore unique constraint errors
          console.warn(`[Database] Skipped duplicate tag ${tagName} during migration`)
        }
      }
    }

    await processTable('character_vault', 'character')
    await processTable('lorebook_vault', 'lorebook')
    await processTable('scenario_vault', 'scenario')

    console.log('[Database] Tag migration complete')
  }

  // Vault assistant conversation operations

  async createVaultConversation(conversation: VaultConversation): Promise<void> {
    const db = await this.getDb()
    await db.execute(
      `INSERT INTO vault_assistant_conversations (id, title, created_at, updated_at, messages, chat_messages, pending_changes, entry_versions)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        conversation.id,
        conversation.title,
        conversation.createdAt,
        conversation.updatedAt,
        conversation.messages,
        conversation.chatMessages,
        conversation.pendingChanges,
        conversation.entryVersions ?? '[]',
      ],
    )
  }

  async listVaultConversations(): Promise<VaultConversation[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      'SELECT * FROM vault_assistant_conversations ORDER BY updated_at DESC',
    )
    return results.map(this.mapVaultConversation)
  }

  async loadVaultConversation(id: string): Promise<VaultConversation | null> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      'SELECT * FROM vault_assistant_conversations WHERE id = ?',
      [id],
    )
    return results.length > 0 ? this.mapVaultConversation(results[0]) : null
  }

  async saveVaultConversation(
    id: string,
    updates: {
      title?: string
      messages?: string
      chatMessages?: string
      pendingChanges?: string
      entryVersions?: string
    },
  ): Promise<void> {
    const db = await this.getDb()
    const setClauses: string[] = ['updated_at = ?']
    const values: unknown[] = [new Date().toISOString()]

    if (updates.title !== undefined) {
      setClauses.push('title = ?')
      values.push(updates.title)
    }
    if (updates.messages !== undefined) {
      setClauses.push('messages = ?')
      values.push(updates.messages)
    }
    if (updates.chatMessages !== undefined) {
      setClauses.push('chat_messages = ?')
      values.push(updates.chatMessages)
    }
    if (updates.pendingChanges !== undefined) {
      setClauses.push('pending_changes = ?')
      values.push(updates.pendingChanges)
    }
    if (updates.entryVersions !== undefined) {
      setClauses.push('entry_versions = ?')
      values.push(updates.entryVersions)
    }

    values.push(id)
    await db.execute(
      `UPDATE vault_assistant_conversations SET ${setClauses.join(', ')} WHERE id = ?`,
      values,
    )
  }

  async deleteVaultConversation(id: string): Promise<void> {
    const db = await this.getDb()
    await db.execute('DELETE FROM vault_assistant_conversations WHERE id = ?', [id])
  }

  private mapVaultConversation(row: any): VaultConversation {
    return {
      id: row.id,
      title: row.title,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      messages: row.messages,
      chatMessages: row.chat_messages ?? '[]',
      pendingChanges: row.pending_changes ?? '[]',
      entryVersions: row.entry_versions ?? undefined,
    }
  }

  // ===== Preset Pack Operations =====

  async getAllPacks(): Promise<PresetPack[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      'SELECT * FROM preset_packs ORDER BY is_default DESC, name ASC',
    )
    return results.map(this.mapPack)
  }

  async getPack(id: string): Promise<PresetPack | null> {
    const db = await this.getDb()
    const results = await db.select<any[]>('SELECT * FROM preset_packs WHERE id = ?', [id])
    return results.length > 0 ? this.mapPack(results[0]) : null
  }

  async getDefaultPack(): Promise<PresetPack | null> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      'SELECT * FROM preset_packs WHERE is_default = 1 LIMIT 1',
    )
    return results.length > 0 ? this.mapPack(results[0]) : null
  }

  async createPack(pack: Omit<PresetPack, 'createdAt' | 'updatedAt'>): Promise<PresetPack> {
    const db = await this.getDb()
    const now = Date.now()
    await db.execute(
      'INSERT INTO preset_packs (id, name, description, author, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [pack.id, pack.name, pack.description, pack.author, pack.isDefault ? 1 : 0, now, now],
    )
    return { ...pack, createdAt: now, updatedAt: now }
  }

  async updatePack(
    id: string,
    updates: { name?: string; description?: string | null; author?: string | null },
  ): Promise<void> {
    const db = await this.getDb()
    const now = Date.now()
    const setClauses: string[] = ['updated_at = ?']
    const values: any[] = [now]

    if (updates.name !== undefined) {
      setClauses.push('name = ?')
      values.push(updates.name)
    }
    if (updates.description !== undefined) {
      setClauses.push('description = ?')
      values.push(updates.description)
    }
    if (updates.author !== undefined) {
      setClauses.push('author = ?')
      values.push(updates.author)
    }

    values.push(id)
    await db.execute(`UPDATE preset_packs SET ${setClauses.join(', ')} WHERE id = ?`, values)
  }

  async deletePack(id: string): Promise<void> {
    const db = await this.getDb()
    await db.execute('DELETE FROM preset_packs WHERE id = ? AND is_default = 0', [id])
  }

  /**
   * Replace a pack's templates and variables with a file's, atomically.
   *
   * The pack row is updated rather than replaced, so stories keep their `pack_id` and the
   * runtime variable definitions their entities are keyed to stay where they are. The name
   * is the user's and is left alone; the file supplies description and author.
   *
   * Half of this landing is a pack that is part its old self and part the file's, which
   * every story bound to it would then narrate from.
   */
  async replacePackContents(
    packId: string,
    packData: PackExport,
    hashes: Map<string, string>,
  ): Promise<void> {
    await this.transaction(packContentStatements(packId, packData, hashes))
  }

  /**
   * Return a pack's templates to the text the app ships, atomically.
   *
   * A partially applied refresh would leave the user unable to tell which of their edits
   * survived, so the batch either lands or does not.
   */
  async refreshPackTemplatesToShipped(
    packId: string,
    rows: { templateId: string; content: string; contentHash: string }[],
  ): Promise<void> {
    if (rows.length === 0) return
    await this.transaction(shippedTemplateStatements({ packId, rows, now: Date.now() }))
  }

  async canDeletePack(packId: string): Promise<boolean> {
    const db = await this.getDb()
    // Cannot delete default pack
    const pack = await this.getPack(packId)
    if (!pack || pack.isDefault) return false
    // Cannot delete if stories reference it
    const results = await db.select<any[]>(
      'SELECT COUNT(*) as count FROM stories WHERE pack_id = ?',
      [packId],
    )
    return results[0].count === 0
  }

  /** A pack's contents and metadata as one batch of statements, keeping its id. */
  async packSyncStatements(packId: string, packData: PackExport): Promise<SqlBatchStatement[]> {
    return [
      ...packContentStatements(packId, packData, await packTemplateHashes(packData)),
      {
        sql: 'UPDATE preset_packs SET name = ?, description = ?, author = ? WHERE id = ?',
        params: [packData.name, packData.description ?? null, packData.author ?? null, packId],
      },
    ]
  }

  /** Names and times only: a section's rows can hold every portrait in the vault. */
  async getSyncListing(section: SyncSection, id?: string): Promise<SyncListingRow[]> {
    const db = await this.getDb()
    const { table, name, author, where } = SYNC_LISTINGS[section]
    const conditions = [...(where ? [where] : []), ...(id ? ['id = ?'] : [])]
    const rows = await db.select<
      { id: string; name: string; author: string | null; updated_at: number }[]
    >(
      `SELECT id, ${name} AS name, ${author} AS author, updated_at FROM ${table}
       ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}`,
      id ? [id] : [],
    )
    return rows.map((r) => ({
      localId: r.id,
      name: r.name,
      author: r.author,
      updatedAt: r.updated_at,
    }))
  }

  async getSyncSelf(): Promise<SyncPeer> {
    const db = await this.getDb()
    const rows = await db.select<{ device_id: string; name: string }[]>(
      'SELECT device_id, name FROM sync_device WHERE is_self = 1',
    )
    return { deviceId: rows[0].device_id, name: rows[0].name }
  }

  async setSyncDeviceName(name: string): Promise<void> {
    const db = await this.getDb()
    await db.execute('UPDATE sync_device SET name = ? WHERE is_self = 1', [name])
  }

  async getSyncRecords(entityType: SyncEntityType): Promise<Map<string, SyncRecord>> {
    const db = await this.getDb()
    const rows = await db.select<SyncRecordRow[]>(
      `SELECT i.local_id, i.sync_id, v.device_id, v.counter, v.last_synced_at
       FROM sync_identity i LEFT JOIN sync_vector v ON v.sync_id = i.sync_id
       WHERE i.entity_type = ?`,
      [entityType],
    )
    return mapSyncRecords(rows)
  }

  async getSyncRecord(entityType: SyncEntityType, localId: string): Promise<SyncRecord | null> {
    const db = await this.getDb()
    const rows = await db.select<SyncRecordRow[]>(
      `SELECT i.local_id, i.sync_id, v.device_id, v.counter, v.last_synced_at
       FROM sync_identity i LEFT JOIN sync_vector v ON v.sync_id = i.sync_id
       WHERE i.entity_type = ? AND i.local_id = ?`,
      [entityType, localId],
    )
    return mapSyncRecords(rows).get(localId) ?? null
  }

  async findSyncedLocalId(entityType: SyncEntityType, syncId: string): Promise<string | null> {
    const db = await this.getDb()
    const rows = await db.select<{ local_id: string }[]>(
      'SELECT local_id FROM sync_identity WHERE entity_type = ? AND sync_id = ?',
      [entityType, syncId],
    )
    return rows[0]?.local_id ?? null
  }

  async getSyncVector(syncId: string): Promise<SyncVector> {
    const db = await this.getDb()
    const rows = await db.select<{ device_id: string; counter: number }[]>(
      'SELECT device_id, counter FROM sync_vector WHERE sync_id = ?',
      [syncId],
    )
    return Object.fromEntries(rows.map((r) => [r.device_id, r.counter]))
  }

  /**
   * Favourite state stays out: it belongs to the device. `metadataPatch` is merged into the stored
   * metadata, so keys only this device holds stay, and a null removes a key.
   */
  vaultCharacterReplaceStatement(
    c: VaultCharacter,
    metadataPatch: Record<string, unknown>,
  ): SqlBatchStatement {
    return {
      sql: `UPDATE character_vault SET name = ?, description = ?, traits = ?,
              visual_descriptors = ?, portrait = ?, tags = ?,
              metadata = json_patch(COALESCE(metadata, '{}'), ?)
            WHERE id = ?`,
      params: [
        c.name,
        c.description,
        JSON.stringify(uniqueTerms(c.traits)),
        JSON.stringify(c.visualDescriptors),
        c.portrait,
        JSON.stringify(c.tags),
        JSON.stringify(metadataPatch),
        c.id,
      ],
    }
  }

  vaultLorebookReplaceStatement(
    l: VaultLorebook,
    metadataPatch: Record<string, unknown>,
  ): SqlBatchStatement {
    return {
      sql: `UPDATE lorebook_vault SET name = ?, description = ?, entries = ?, tags = ?,
              metadata = json_patch(COALESCE(metadata, '{}'), ?)
            WHERE id = ?`,
      params: [
        l.name,
        l.description,
        JSON.stringify(l.entries.map(withUniqueVaultEntryTerms)),
        JSON.stringify(l.tags),
        JSON.stringify(metadataPatch),
        l.id,
      ],
    }
  }

  vaultScenarioReplaceStatement(
    s: VaultScenario,
    metadataPatch: Record<string, unknown>,
  ): SqlBatchStatement {
    return {
      sql: `UPDATE scenario_vault SET name = ?, description = ?, setting_seed = ?, npcs = ?,
              primary_character_name = ?, first_message = ?, alternate_greetings = ?,
              starting_time = ?, tags = ?, metadata = json_patch(COALESCE(metadata, '{}'), ?)
            WHERE id = ?`,
      params: [
        s.name,
        s.description,
        s.settingSeed,
        JSON.stringify(s.npcs),
        s.primaryCharacterName,
        s.firstMessage,
        JSON.stringify(s.alternateGreetings),
        s.startingTime ? JSON.stringify(s.startingTime) : null,
        JSON.stringify(s.tags),
        JSON.stringify(metadataPatch),
        s.id,
      ],
    }
  }

  /** The time an item changed on the device it came from. */
  syncedTimeStatement(section: SyncSection, id: string, updatedAt: number): SqlBatchStatement {
    return {
      sql: `UPDATE ${SYNC_LISTINGS[section].table} SET updated_at = ? WHERE id = ?`,
      params: [updatedAt, id],
    }
  }

  async getPackUsageCount(packId: string): Promise<number> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      'SELECT COUNT(*) as count FROM stories WHERE pack_id = ?',
      [packId],
    )
    return results[0].count
  }

  async getPackStoryTitles(packId: string): Promise<string[]> {
    const db = await this.getDb()
    const rows = await db.select<{ title: string }[]>(
      'SELECT title FROM stories WHERE pack_id = ? ORDER BY title COLLATE NOCASE',
      [packId],
    )
    return rows.map((row) => row.title)
  }

  // ===== Pack Template Operations =====

  async getPackTemplates(packId: string): Promise<PackTemplate[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      'SELECT * FROM pack_templates WHERE pack_id = ? ORDER BY template_id',
      [packId],
    )
    return results.map(this.mapPackTemplate)
  }

  async getPackTemplate(packId: string, templateId: string): Promise<PackTemplate | null> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      'SELECT * FROM pack_templates WHERE pack_id = ? AND template_id = ?',
      [packId, templateId],
    )
    return results.length > 0 ? this.mapPackTemplate(results[0]) : null
  }

  /**
   * Write a pack template.
   *
   * `isBaseline` marks a write that comes from the code baseline -- seeding a pack,
   * backfilling a newly added template, refreshing the default pack, or resetting one to
   * default -- as opposed to a user's edit in the template editor.
   *
   * The distinction is what stops the refresh on startup from reverting the user's work:
   * `baseline_hash` moves only on a baseline write, so a row whose content no longer hashes
   * to it has been edited by hand and must be left alone. Passing this wrongly is a silent
   * data-loss bug in one direction and a permanently stale template in the other, which is
   * why it is required rather than defaulted.
   */
  async setPackTemplateContent(
    packId: string,
    templateId: string,
    content: string,
    isBaseline: boolean,
  ): Promise<void> {
    const db = await this.getDb()
    const now = Date.now()
    const contentHash = await hashContent(content)
    // Use INSERT OR REPLACE to handle both create and update
    // Need to preserve original created_at if exists
    const existing = await this.getPackTemplate(packId, templateId)
    const createdAt = existing ? existing.createdAt : now

    // A user edit keeps the baseline it was edited *from*, so the two hashes diverge and
    // the startup refresh leaves the row alone.
    //
    // When there is no such row -- the editor saving a template the pack never had -- there
    // is no baseline to keep, and recording the edit's own hash as one would mark it
    // untouched and hand it straight back to the refresh to overwrite. The empty string is
    // a hash nothing produces, so the row reads as edited, which is exactly what it is.
    const baselineHash = isBaseline ? contentHash : (existing?.baselineHash ?? '')
    await db.execute(
      `INSERT OR REPLACE INTO pack_templates (id, pack_id, template_id, content, content_hash, baseline_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        existing?.id ?? crypto.randomUUID(),
        packId,
        templateId,
        content,
        contentHash,
        baselineHash,
        createdAt,
        now,
      ],
    )
  }

  async deletePackTemplate(packId: string, templateId: string): Promise<void> {
    const db = await this.getDb()
    await db.execute('DELETE FROM pack_templates WHERE pack_id = ? AND template_id = ?', [
      packId,
      templateId,
    ])
  }

  // ===== Kept-Separate Operations =====

  /**
   * The main branch as `kept_separate` stores it.
   *
   * `branch_id` is part of the primary key and SQLite does not enforce a key over NULL, so
   * a nullable column made `INSERT OR IGNORE` append a row per repeated dismissal.
   */
  private keptSeparateBranch(branchId: string | null): string {
    return branchId ?? ''
  }

  /**
   * Pairs the user has declared to be different subjects, as `pool:pair_key` strings.
   *
   * See `services/duplicates` for the key's shape and why it is a name pair rather than
   * a pair of ids.
   */
  async getKeptSeparate(storyId: string, branchId: string | null): Promise<Set<string>> {
    const db = await this.getDb()
    const rows = await db.select<{ pool: string; pair_key: string }[]>(
      `SELECT pool, pair_key FROM kept_separate WHERE story_id = ? AND branch_id = ?`,
      [storyId, this.keptSeparateBranch(branchId)],
    )
    return new Set(rows.map((r) => `${r.pool}:${r.pair_key}`))
  }

  async addKeptSeparate(
    storyId: string,
    branchId: string | null,
    pool: string,
    pairKeys: string[],
  ): Promise<void> {
    if (pairKeys.length === 0) return
    const now = Date.now()
    const branch = this.keptSeparateBranch(branchId)
    // Chunked to keep each statement under SQLite's bound-parameter ceiling, then run as one
    // transaction: a dismissal set that lands by halves leaves the rest back on the worklist.
    const chunkSize = 100
    const statements = []
    for (let start = 0; start < pairKeys.length; start += chunkSize) {
      const chunk = pairKeys.slice(start, start + chunkSize)
      statements.push({
        sql: `INSERT OR IGNORE INTO kept_separate (story_id, branch_id, pool, pair_key, created_at)
         VALUES ${chunk.map(() => '(?, ?, ?, ?, ?)').join(', ')}`,
        params: chunk.flatMap((pairKey) => [storyId, branch, pool, pairKey, now]),
      })
    }
    await this.transaction(statements)
  }

  /** Forget every dismissal for a story branch, so the full worklist comes back. */
  async clearKeptSeparate(storyId: string, branchId: string | null): Promise<void> {
    const db = await this.getDb()
    await db.execute(`DELETE FROM kept_separate WHERE story_id = ? AND branch_id = ?`, [
      storyId,
      this.keptSeparateBranch(branchId),
    ])
  }

  // ===== Style Review Operations =====

  async getStyleReviews(storyId: string): Promise<StyleReview[]> {
    const db = await this.getDb()
    const rows = await db.select<StyleReviewRow[]>(
      'SELECT * FROM style_reviews WHERE story_id = ?',
      [storyId],
    )
    return rows.map(rowToStyleReview)
  }

  /** False when the review could not be stored, e.g. its entry was deleted while it ran. */
  async insertStyleReview(review: StyleReview): Promise<boolean> {
    try {
      const db = await this.getDb()
      await db.execute(
        `INSERT INTO style_reviews
           (id, story_id, entry_id, phrases, overall_assessment, reviewed_entry_count, failure,
            created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          review.id,
          review.storyId,
          review.entryId,
          review.phrases ? JSON.stringify(review.phrases) : null,
          review.overallAssessment,
          review.reviewedEntryCount,
          review.failure,
          review.createdAt,
        ],
      )
      return true
    } catch (error) {
      console.warn('[Database] Style review not stored', { entryId: review.entryId, error })
      return false
    }
  }

  // ===== Time Anchor Operations =====

  async getTimeAnchors(storyId: string): Promise<TimeAnchor[]> {
    const db = await this.getDb()
    const rows = await db.select<
      {
        id: string
        story_id: string
        entry_id: string
        asserted_time: string
        note: string | null
        created_at: number
      }[]
    >(`SELECT * FROM time_anchors WHERE story_id = ?`, [storyId])
    return rows.map((row) => ({
      id: row.id,
      storyId: row.story_id,
      entryId: row.entry_id,
      assertedTime: JSON.parse(row.asserted_time) as TimeTracker,
      note: row.note,
      createdAt: row.created_at,
    }))
  }

  /**
   * Write an anchor, replacing any the entry already carries.
   *
   * Upsert rather than delete-then-insert: the unique constraint is on `entry_id`, and a
   * second anchor on one entry would be a second assertion about the same fact.
   */
  async setTimeAnchor(anchor: TimeAnchor): Promise<void> {
    const db = await this.getDb()
    const { sql, params } = timeAnchorUpsert(anchor)
    await db.execute(sql, params)
  }

  async deleteTimeAnchor(entryId: string): Promise<void> {
    const db = await this.getDb()
    await db.execute(`DELETE FROM time_anchors WHERE entry_id = ?`, [entryId])
  }

  // ===== Pack Variable Operations =====

  async getPackVariables(packId: string): Promise<CustomVariable[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      'SELECT * FROM pack_variables WHERE pack_id = ? ORDER BY sort_order ASC, variable_name ASC',
      [packId],
    )
    return results.map(this.mapPackVariable)
  }

  async getPackVariable(packId: string, variableName: string): Promise<CustomVariable | null> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      'SELECT * FROM pack_variables WHERE pack_id = ? AND variable_name = ?',
      [packId, variableName],
    )
    return results.length > 0 ? this.mapPackVariable(results[0]) : null
  }

  async createPackVariable(
    packId: string,
    variable: Omit<CustomVariable, 'id' | 'packId' | 'createdAt'>,
  ): Promise<CustomVariable> {
    const db = await this.getDb()
    const id = crypto.randomUUID()
    const now = Date.now()
    await db.execute(
      `INSERT INTO pack_variables (id, pack_id, variable_name, display_name, description, variable_type, is_required, sort_order, default_value, enum_options, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        packId,
        variable.variableName,
        variable.displayName,
        variable.description ?? null,
        variable.variableType,
        variable.isRequired ? 1 : 0,
        variable.sortOrder ?? 0,
        variable.defaultValue ?? null,
        variable.enumOptions ? JSON.stringify(variable.enumOptions) : null,
        now,
      ],
    )
    return { id, packId, ...variable, createdAt: now }
  }

  async updatePackVariable(
    id: string,
    updates: Partial<Omit<CustomVariable, 'id' | 'packId' | 'createdAt'>>,
  ): Promise<void> {
    const db = await this.getDb()
    const setClauses: string[] = []
    const values: any[] = []

    if (updates.variableName !== undefined) {
      setClauses.push('variable_name = ?')
      values.push(updates.variableName)
    }
    if (updates.displayName !== undefined) {
      setClauses.push('display_name = ?')
      values.push(updates.displayName)
    }
    if (updates.description !== undefined) {
      setClauses.push('description = ?')
      values.push(updates.description || null)
    }
    if (updates.variableType !== undefined) {
      setClauses.push('variable_type = ?')
      values.push(updates.variableType)
    }
    if (updates.isRequired !== undefined) {
      setClauses.push('is_required = ?')
      values.push(updates.isRequired ? 1 : 0)
    }
    if (updates.sortOrder !== undefined) {
      setClauses.push('sort_order = ?')
      values.push(updates.sortOrder)
    }
    if (updates.defaultValue !== undefined) {
      setClauses.push('default_value = ?')
      values.push(updates.defaultValue)
    }
    if (updates.enumOptions !== undefined) {
      setClauses.push('enum_options = ?')
      values.push(updates.enumOptions ? JSON.stringify(updates.enumOptions) : null)
    }

    if (setClauses.length === 0) return

    values.push(id)
    await db.execute(`UPDATE pack_variables SET ${setClauses.join(', ')} WHERE id = ?`, values)
  }

  async deletePackVariable(id: string): Promise<void> {
    const db = await this.getDb()
    await db.execute('DELETE FROM pack_variables WHERE id = ?', [id])
  }

  // ===== Runtime Variable Definition Operations =====

  async getRuntimeVariables(packId: string): Promise<RuntimeVariable[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      'SELECT * FROM pack_runtime_variables WHERE pack_id = ? ORDER BY entity_type ASC, sort_order ASC, variable_name ASC',
      [packId],
    )
    return results.map(this.mapRuntimeVariable)
  }

  async getRuntimeVariablesByEntityType(
    packId: string,
    entityType: RuntimeEntityType,
  ): Promise<RuntimeVariable[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      'SELECT * FROM pack_runtime_variables WHERE pack_id = ? AND entity_type = ? ORDER BY sort_order ASC, variable_name ASC',
      [packId, entityType],
    )
    return results.map(this.mapRuntimeVariable)
  }

  async createRuntimeVariable(
    packId: string,
    variable: Omit<RuntimeVariable, 'id' | 'packId' | 'createdAt'>,
  ): Promise<RuntimeVariable> {
    const db = await this.getDb()
    const id = crypto.randomUUID()
    const now = Date.now()
    await db.execute(
      `INSERT INTO pack_runtime_variables (id, pack_id, entity_type, variable_name, display_name, description, variable_type, default_value, min_value, max_value, enum_options, color, icon, pinned, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        packId,
        variable.entityType,
        variable.variableName,
        variable.displayName,
        variable.description ?? null,
        variable.variableType,
        variable.defaultValue ?? null,
        variable.minValue ?? null,
        variable.maxValue ?? null,
        variable.enumOptions ? JSON.stringify(variable.enumOptions) : null,
        variable.color,
        variable.icon ?? null,
        variable.pinned ? 1 : 0,
        variable.sortOrder ?? 0,
        now,
      ],
    )
    return { id, packId, ...variable, createdAt: now }
  }

  async updateRuntimeVariable(
    id: string,
    updates: {
      entityType?: RuntimeEntityType
      variableName?: string
      displayName?: string
      description?: string | null
      variableType?: RuntimeVariableType
      defaultValue?: string | null
      minValue?: number | null
      maxValue?: number | null
      enumOptions?: EnumOption[] | null
      color?: string
      icon?: string | null
      pinned?: boolean
      sortOrder?: number
    },
  ): Promise<void> {
    const db = await this.getDb()
    const setClauses: string[] = []
    const values: any[] = []

    if (updates.entityType !== undefined) {
      setClauses.push('entity_type = ?')
      values.push(updates.entityType)
    }
    if (updates.variableName !== undefined) {
      setClauses.push('variable_name = ?')
      values.push(updates.variableName)
    }
    if (updates.displayName !== undefined) {
      setClauses.push('display_name = ?')
      values.push(updates.displayName)
    }
    if (updates.description !== undefined) {
      setClauses.push('description = ?')
      values.push(updates.description || null)
    }
    if (updates.variableType !== undefined) {
      setClauses.push('variable_type = ?')
      values.push(updates.variableType)
    }
    if (updates.defaultValue !== undefined) {
      setClauses.push('default_value = ?')
      values.push(updates.defaultValue || null)
    }
    if (updates.minValue !== undefined) {
      setClauses.push('min_value = ?')
      values.push(updates.minValue)
    }
    if (updates.maxValue !== undefined) {
      setClauses.push('max_value = ?')
      values.push(updates.maxValue)
    }
    if (updates.enumOptions !== undefined) {
      setClauses.push('enum_options = ?')
      values.push(updates.enumOptions ? JSON.stringify(updates.enumOptions) : null)
    }
    if (updates.color !== undefined) {
      setClauses.push('color = ?')
      values.push(updates.color)
    }
    if (updates.icon !== undefined) {
      setClauses.push('icon = ?')
      values.push(updates.icon || null)
    }
    if (updates.pinned !== undefined) {
      setClauses.push('pinned = ?')
      values.push(updates.pinned ? 1 : 0)
    }
    if (updates.sortOrder !== undefined) {
      setClauses.push('sort_order = ?')
      values.push(updates.sortOrder)
    }

    if (setClauses.length === 0) return

    values.push(id)
    await db.execute(
      `UPDATE pack_runtime_variables SET ${setClauses.join(', ')} WHERE id = ?`,
      values,
    )
  }

  /**
   * The stories on a pack, as a subquery rather than a list of ids.
   *
   * Reading them first and then writing is a round trip the transaction cannot cover: a
   * story assigned to the pack in between keeps a variable the pack no longer has.
   */
  private static readonly STORIES_ON_PACK = 'SELECT id FROM stories WHERE pack_id = ?'

  /**
   * The statements that take a runtime variable's values out of every entity that carries
   * them, across the stories on this pack.
   */
  private clearRuntimeVarStatements(
    packId: string,
    defId: string,
  ): { sql: string; params: unknown[] }[] {
    const jsonPath = runtimeVarPath(defId)

    return RUNTIME_VAR_ENTITY_TABLES.map((table) => ({
      sql: `UPDATE ${table} SET metadata = json_remove(metadata, ?) WHERE story_id IN (${DatabaseService.STORIES_ON_PACK}) AND json_extract(metadata, ?) IS NOT NULL`,
      params: [jsonPath, packId, jsonPath],
    }))
  }

  /** The same, for a rename. */
  private renameRuntimeVarStatements(
    packId: string,
    defId: string,
    newVariableName: string,
  ): { sql: string; params: unknown[] }[] {
    const jsonPath = runtimeVarPath(defId)
    const varNamePath = runtimeVarPath(defId, 'variableName')

    return RUNTIME_VAR_ENTITY_TABLES.map((table) => ({
      sql: `UPDATE ${table} SET metadata = json_set(metadata, ?, ?) WHERE story_id IN (${DatabaseService.STORIES_ON_PACK}) AND json_extract(metadata, ?) IS NOT NULL`,
      params: [varNamePath, newVariableName, packId, jsonPath],
    }))
  }

  /**
   * Delete a runtime variable and the values entities hold for it, atomically.
   *
   * Half of this landing is a definition without its values or values without their
   * definition, which the editor cannot show and the user cannot clean up.
   */
  async deleteRuntimeVariableEverywhere(packId: string, id: string): Promise<void> {
    await this.transaction([
      { sql: 'DELETE FROM pack_runtime_variables WHERE id = ?', params: [id] },
      ...this.clearRuntimeVarStatements(packId, id),
    ])
  }

  /** Rename a runtime variable and every stored copy of its name, atomically. */
  async renameRuntimeVariableEverywhere(
    packId: string,
    id: string,
    newVariableName: string,
  ): Promise<void> {
    await this.transaction([
      {
        sql: 'UPDATE pack_runtime_variables SET variable_name = ? WHERE id = ?',
        params: [newVariableName, id],
      },
      ...this.renameRuntimeVarStatements(packId, id, newVariableName),
    ])
  }

  /**
   * Change a runtime variable's type, dropping the values typed under the old one.
   *
   * The constraints go with the type, so they are cleared in the same statement rather
   * than left describing a range the new type has no use for.
   */
  async changeRuntimeVariableTypeEverywhere(
    packId: string,
    id: string,
    variableType: RuntimeVariableType,
  ): Promise<void> {
    await this.transaction([
      {
        sql: 'UPDATE pack_runtime_variables SET variable_type = ?, default_value = NULL, min_value = NULL, max_value = NULL, enum_options = NULL WHERE id = ?',
        params: [variableType, id],
      },
      ...this.clearRuntimeVarStatements(packId, id),
    ])
  }

  /** Write two sort orders as one, so a reorder cannot leave both rows on the same slot. */
  async swapRuntimeVariableOrder(
    first: { id: string; sortOrder: number },
    second: { id: string; sortOrder: number },
  ): Promise<void> {
    await this.transaction([
      {
        sql: 'UPDATE pack_runtime_variables SET sort_order = ? WHERE id = ?',
        params: [first.sortOrder, first.id],
      },
      {
        sql: 'UPDATE pack_runtime_variables SET sort_order = ? WHERE id = ?',
        params: [second.sortOrder, second.id],
      },
    ])
  }

  // ===== Runtime Variable Entity Value Operations =====

  async getStoriesUsingPack(packId: string): Promise<string[]> {
    const db = await this.getDb()
    const results = await db.select<any[]>('SELECT id FROM stories WHERE pack_id = ?', [packId])
    return results.map((r) => r.id)
  }

  async countEntitiesWithRuntimeVar(packId: string, defId: string): Promise<number> {
    const storyIds = await this.getStoriesUsingPack(packId)
    if (storyIds.length === 0) return 0

    const db = await this.getDb()
    const placeholders = storyIds.map(() => '?').join(', ')
    const jsonPath = runtimeVarPath(defId)

    let total = 0

    for (const table of RUNTIME_VAR_ENTITY_TABLES) {
      const results = await db.select<any[]>(
        `SELECT COUNT(*) as cnt FROM ${table} WHERE story_id IN (${placeholders}) AND json_extract(metadata, ?) IS NOT NULL`,
        [...storyIds, jsonPath],
      )
      total += results[0]?.cnt ?? 0
    }

    return total
  }

  // ===== Story-Pack Assignment =====

  async getStoryPackId(storyId: string): Promise<string | null> {
    const db = await this.getDb()
    const results = await db.select<any[]>('SELECT pack_id FROM stories WHERE id = ?', [storyId])
    return results.length > 0 ? results[0].pack_id : null
  }

  async setStoryPack(storyId: string, packId: string): Promise<void> {
    const db = await this.getDb()
    await db.execute('UPDATE stories SET pack_id = ? WHERE id = ?', [packId, storyId])
  }

  /**
   * Get per-story custom variable value overrides.
   * Returns null if no overrides have been set.
   */
  async getStoryCustomVariables(storyId: string): Promise<Record<string, string> | null> {
    const db = await this.getDb()
    const results = await db.select<any[]>(
      'SELECT custom_variable_values FROM stories WHERE id = ?',
      [storyId],
    )
    if (results.length === 0 || !results[0].custom_variable_values) return null
    try {
      return JSON.parse(results[0].custom_variable_values)
    } catch {
      console.error('[Database] Malformed custom_variable_values JSON for story:', storyId)
      return null
    }
  }

  /**
   * Set per-story custom variable value overrides.
   * Pass an object mapping variable names to their story-specific values.
   */
  async setStoryCustomVariables(storyId: string, values: Record<string, string>): Promise<void> {
    const db = await this.getDb()
    await db.execute('UPDATE stories SET custom_variable_values = ? WHERE id = ?', [
      JSON.stringify(values),
      storyId,
    ])
  }

  private mapVaultTag(row: any): VaultTag {
    return {
      id: row.id,
      name: row.name,
      type: row.type as VaultType,
      color: row.color,
      createdAt: row.created_at,
    }
  }

  private mapVaultScenario(row: any): VaultScenario {
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      settingSeed: row.setting_seed,
      npcs: row.npcs ? JSON.parse(row.npcs) : [],
      primaryCharacterName: row.primary_character_name || '',
      firstMessage: row.first_message,
      alternateGreetings: row.alternate_greetings ? JSON.parse(row.alternate_greetings) : [],
      startingTime: row.starting_time ? JSON.parse(row.starting_time) : null,
      tags: row.tags ? JSON.parse(row.tags) : [],
      favorite: row.favorite === 1,
      source: row.source || 'import',
      originalFilename: row.original_filename,
      metadata: row.metadata ? JSON.parse(row.metadata) : null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  private mapPack(row: any): PresetPack {
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      author: row.author,
      isDefault: row.is_default === 1,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  private mapPackTemplate(row: any): PackTemplate {
    return {
      id: row.id,
      packId: row.pack_id,
      templateId: row.template_id,
      content: row.content,
      contentHash: row.content_hash,
      // Rows written before migration 036 have no baseline; treating their current content
      // as the baseline is the reading that keeps whatever the user has.
      baselineHash: row.baseline_hash ?? row.content_hash,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  private mapRuntimeVariable(row: any): RuntimeVariable {
    return {
      id: row.id,
      packId: row.pack_id,
      entityType: row.entity_type,
      variableName: row.variable_name,
      displayName: row.display_name,
      description: row.description ?? undefined,
      variableType: row.variable_type,
      defaultValue: row.default_value ?? undefined,
      minValue: row.min_value != null ? Number(row.min_value) : undefined,
      maxValue: row.max_value != null ? Number(row.max_value) : undefined,
      enumOptions: row.enum_options
        ? (() => {
            try {
              return JSON.parse(row.enum_options)
            } catch {
              return undefined
            }
          })()
        : undefined,
      color: row.color,
      icon: row.icon ?? undefined,
      pinned: !!row.pinned,
      sortOrder: row.sort_order ?? 0,
      createdAt: row.created_at,
    }
  }

  private mapPackVariable(row: any): CustomVariable {
    return {
      id: row.id,
      packId: row.pack_id,
      variableName: row.variable_name,
      displayName: row.display_name,
      description: row.description ?? undefined,
      variableType: row.variable_type,
      isRequired: row.is_required === 1,
      sortOrder: row.sort_order ?? 0,
      defaultValue: row.default_value ?? undefined,
      enumOptions: row.enum_options
        ? (() => {
            try {
              return JSON.parse(row.enum_options)
            } catch {
              return undefined
            }
          })()
        : undefined,
      createdAt: row.created_at,
    }
  }
}

export const database = new DatabaseService()

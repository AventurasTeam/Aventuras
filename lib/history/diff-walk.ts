import { and, eq, gt, inArray, sql } from 'drizzle-orm'

import { isPayloadMetaKey, undoneColumnOf } from '@/lib/actions'
import {
  branchEraFlips,
  chapters,
  characterRelationships,
  COLLISION_COLUMNS,
  deltas,
  entities,
  entryAssets,
  happeningAwareness,
  happeningInvolvements,
  happenings,
  isRetrievalBump,
  lore,
  readChainSnapshot,
  storyEntries,
  threads,
  translations,
  type ChainSnapshot,
  type ChainSnapshotArgs,
  type DbCtx,
  type Delta,
} from '@/lib/db'
import { isJsonObject } from '@/lib/json-object'

import { HELD_KEY, HOLDING_TABLES, namesOf } from './link-ends'
import type { HistoryLinkTable } from './link-rows'
import { DIFF_TABLES, refIdsOf, type DiffTable, type DiffValues } from './prose-fields'

export type DiffCacheEntry = DiffValues & {
  /** Ref names at walk time (stored row, else latest delete payload); one map all entries share. */
  readonly names: Readonly<Record<string, string>>
}

export type WalkResult = {
  /**
   * Every update in the chain from the oldest requested on, by id; a retrieval bump only when
   * requested.
   */
  readonly entries: ReadonlyMap<string, DiffCacheEntry>
  /** Requested ids absent from their chain: pruned after their row loaded. */
  readonly gone: ReadonlySet<string>
}

/** The walk can't give entries: mixed or unknown input, or a target with nothing to seed from. */
export class DiffWalkError extends Error {
  constructor(reason: string) {
    super(reason)
    this.name = 'DiffWalkError'
  }
}

/** The only op the walk and the cache take: a create or a delete has no diff. */
export type UpdateDelta = Delta & { op: 'update' }

/** Walks one target; every requested delta is on the same branch, table and target. */
export type DiffWalk = (requested: readonly UpdateDelta[]) => Promise<WalkResult>

/** Each of the twelve tables' row and key columns, as the snapshot reads the target row. */
export const DIFF_TABLE_ROWS: Readonly<Record<DiffTable, ChainSnapshotArgs['row']>> = {
  entities: { table: entities, idCol: entities.id, branchCol: entities.branchId },
  lore: { table: lore, idCol: lore.id, branchCol: lore.branchId },
  threads: { table: threads, idCol: threads.id, branchCol: threads.branchId },
  happenings: { table: happenings, idCol: happenings.id, branchCol: happenings.branchId },
  character_relationships: {
    table: characterRelationships,
    idCol: characterRelationships.id,
    branchCol: characterRelationships.branchId,
  },
  happening_involvements: {
    table: happeningInvolvements,
    idCol: happeningInvolvements.id,
    branchCol: happeningInvolvements.branchId,
  },
  happening_awareness: {
    table: happeningAwareness,
    idCol: happeningAwareness.id,
    branchCol: happeningAwareness.branchId,
  },
  story_entries: { table: storyEntries, idCol: storyEntries.id, branchCol: storyEntries.branchId },
  chapters: { table: chapters, idCol: chapters.id, branchCol: chapters.branchId },
  translations: { table: translations, idCol: translations.id, branchCol: translations.branchId },
  branch_era_flips: {
    table: branchEraFlips,
    idCol: branchEraFlips.id,
    branchCol: branchEraFlips.branchId,
  },
  entry_assets: { table: entryAssets, idCol: entryAssets.id, branchCol: entryAssets.branchId },
}

const isDiffTable = (table: string): table is DiffTable =>
  (DIFF_TABLES as readonly string[]).includes(table)

type HeldTable = HistoryLinkTable | 'translations'

// The key a parent's delete payload holds its cascaded rows under (delete-cascade.ts →
// PAYLOAD_KEY), and the tables whose deletes cascade them (entity-cascade.ts, rowCascade).
const HELD_BY: Readonly<
  Record<HeldTable, { readonly key: string; readonly holders: readonly DiffTable[] }>
> = {
  character_relationships: { key: HELD_KEY.character_relationships, holders: ['entities'] },
  happening_involvements: { key: HELD_KEY.happening_involvements, holders: HOLDING_TABLES },
  happening_awareness: { key: HELD_KEY.happening_awareness, holders: HOLDING_TABLES },
  translations: { key: 'translations', holders: ['entities', 'lore', 'threads', 'happenings'] },
}

const isHeldTable = (table: DiffTable): table is HeldTable => Object.hasOwn(HELD_BY, table)

// The collision group is worded as one field, so a write to any of it shows all three after it.
function pickedKeys(table: DiffTable, keys: readonly string[]): readonly string[] {
  const collision: readonly string[] = COLLISION_COLUMNS
  if (table !== 'entities' || !keys.some((key) => collision.includes(key))) return keys
  return [...new Set([...keys, ...collision])]
}

const sameTarget = (delta: Delta, first: Delta): boolean =>
  delta.op === 'update' &&
  delta.branchId === first.branchId &&
  delta.targetTable === first.targetTable &&
  delta.targetId === first.targetId

// A row a parent's delete cascaded away logs no delete of its own: it lives on in that delete's
// payload under its cascade key (generation-pipeline.md → Reverse-replay), after its last delta.
async function heldCopy(
  db: DbCtx['db'],
  branchId: string,
  table: HeldTable,
  targetId: string,
  headPosition: number,
): Promise<Record<string, unknown> | null> {
  const { key, holders } = HELD_BY[table]
  const found = await db
    .select({ logPosition: deltas.logPosition, undoPayload: deltas.undoPayload })
    .from(deltas)
    .where(
      and(
        eq(deltas.branchId, branchId),
        gt(deltas.logPosition, headPosition),
        eq(deltas.op, 'delete'),
        inArray(deltas.targetTable, holders),
        sql`EXISTS (SELECT 1 FROM json_each(${deltas.undoPayload}, ${`$.${key}`}) AS held
          WHERE json_extract(held.value, '$.id') = ${targetId})`,
      ),
    )
  found.sort((x, y) => y.logPosition - x.logPosition)
  for (const holder of found) {
    const rows = holder.undoPayload?.[key]
    const copy = Array.isArray(rows)
      ? rows.find((row) => isJsonObject(row) && row.id === targetId)
      : undefined
    if (isJsonObject(copy)) return copy
  }
  return null
}

async function seedOf(
  db: DbCtx['db'],
  snapshot: ChainSnapshot,
  table: DiffTable,
  branchId: string,
  targetId: string,
): Promise<Record<string, unknown>> {
  if (snapshot.row != null) return snapshot.row
  const head = snapshot.chain.at(-1)
  if (head?.op === 'delete' && head.undoPayload != null) return head.undoPayload
  const held =
    head !== undefined && isHeldTable(table)
      ? await heldCopy(db, branchId, table, targetId, head.logPosition)
      : null
  if (held != null) return held
  throw new DiffWalkError(`no row, head delete or held copy for ${table} ${targetId}`)
}

// The seed row's two ends, so a sideless label can name each viewer.
function pairOf(
  table: DiffTable,
  seed: Readonly<Record<string, unknown>>,
): readonly [string, string] | undefined {
  if (table !== 'character_relationships') return undefined
  const { aId, bId } = seed
  return typeof aId === 'string' && aId !== '' && typeof bId === 'string' && bId !== ''
    ? [aId, bId]
    : undefined
}

/** Walks one target's chain newest to oldest, giving each listed update its old and new values. */
export async function walkTarget(
  db: DbCtx['db'],
  requested: readonly UpdateDelta[],
): Promise<WalkResult> {
  const first = requested[0]
  if (first === undefined || !requested.every((delta) => sameTarget(delta, first)))
    throw new DiffWalkError('mixed targets')
  const { branchId, targetTable, targetId } = first
  if (!isDiffTable(targetTable)) throw new DiffWalkError(`no diff for table ${targetTable}`)

  const snapshot = await readChainSnapshot(db, {
    branchId,
    targetId,
    fromLogPosition: requested.reduce(
      (oldest, delta) => Math.min(oldest, delta.logPosition),
      Infinity,
    ),
    row: DIFF_TABLE_ROWS[targetTable],
  })
  const chained = new Set(snapshot.chain.map((delta) => delta.id))
  const gone = new Set(requested.filter((delta) => !chained.has(delta.id)).map((delta) => delta.id))
  if (requested.every((delta) => gone.has(delta.id))) return { entries: new Map(), gone }

  const seed = await seedOf(db, snapshot, targetTable, branchId, targetId)
  const pair = pairOf(targetTable, seed)
  const state: Record<string, unknown> = { ...seed }
  const asked = new Set(requested.map((delta) => delta.id))
  const stepped = new Map<string, DiffValues>()
  for (let i = snapshot.chain.length - 1; i >= 0; i--) {
    const delta = snapshot.chain[i]
    if (delta.op !== 'update') continue
    const payload = delta.undoPayload ?? {}
    const keys = Object.keys(payload).filter((key) => !isPayloadMetaKey(key))
    // A bump is the ranker's bookkeeping: listed only when asked for, so a long awareness chain
    // can't fill the cache.
    if (!isRetrievalBump(delta) || asked.has(delta.id))
      stepped.set(delta.id, {
        old: Object.fromEntries(keys.map((key) => [key, payload[key]])),
        new: Object.fromEntries(pickedKeys(targetTable, keys).map((key) => [key, state[key]])),
        ...(pair === undefined ? {} : { pairIds: pair }),
      })
    for (const key of keys) state[key] = undoneColumnOf(targetTable, key, payload[key], state[key])
  }

  const ids = [...new Set([...stepped.values()].flatMap((values) => refIdsOf(targetTable, values)))]
  const names = ids.length === 0 ? {} : await namesOf(db, branchId, ids)
  const entries = new Map<string, DiffCacheEntry>()
  for (const [id, values] of stepped) entries.set(id, { ...values, names })
  return { entries, gone }
}

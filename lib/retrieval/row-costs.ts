import { SOURCE_TABLES, type StoryDefinition } from '@/lib/db'
import { countTokens } from '@/lib/tokens'
import { resolveLead } from '@/lib/world'

import { awarenessScope, loadAwarenessForScene, type AwarenessRow } from './awareness'
import { RANKER_DEFAULTS } from './constants'
import { readStructuralFloor, type FloorReadInput } from './floor-read'
import { filterEntityPool, filterLorePool, filterThreadPool } from './pools'
import { tokenCost } from './ranker'
import {
  chapterRenderedText,
  entityRenderedText,
  happeningKnowersLine,
  happeningRenderedText,
  loreRenderedText,
  measuredEntity,
  threadRenderedText,
} from './rendered-text'
import type { QueryAll, RetrievalType } from './types'

/** One row a type's ranker could seat, priced on demand. */
export type RowCost = {
  readonly id: string
  readonly name: string
  /** The most the row can cost, known without encoding it. */
  readonly ceiling: number
  /** What the ranker would charge for it; encoded on the first call and kept. */
  readonly tokens: () => number
}

export type RowCosts = Readonly<Record<RetrievalType, readonly RowCost[]>>

export type RowCostsInput = FloorReadInput & {
  definition: Pick<StoryDefinition, 'mode' | 'narration'>
}

function rowCost(type: RetrievalType, id: string, name: string, text: string): RowCost {
  let kept: number | null = null
  return {
    id,
    name,
    // An o200k token spans at least one byte.
    ceiling: new TextEncoder().encode(text).length + RANKER_DEFAULTS.typeOverhead[type],
    tokens: () => (kept ??= tokenCost(text, type, { params: RANKER_DEFAULTS, countTokens })),
  }
}

/**
 * Every row a type's ranker could be asked to seat, counting rows the current scene seats: they
 * are back in the pool once the scene moves. A place disabled around that scene stays out.
 */
export async function readRowCosts(queryAll: QueryAll, input: RowCostsInput): Promise<RowCosts> {
  const { branchId, storeEntities, sceneEntityIds, definition } = input
  const byId = new Map(storeEntities.map((e) => [e.id, e]))
  const scope = awarenessScope(
    sceneEntityIds.filter((id) => byId.get(id)?.kind === 'character'),
    resolveLead(byId, branchId)?.id ?? null,
    definition,
  )
  const [{ floor, sourceRows, disabledPlaceIds }, awareness, happeningRows] = await Promise.all([
    readStructuralFloor(queryAll, input),
    loadAwarenessForScene(queryAll, branchId, scope),
    queryAll(
      `SELECT id, title, description, common_knowledge FROM ${SOURCE_TABLES.happening} WHERE branch_id = ?`,
      [branchId],
    ),
  ])

  // Off the source rows: the floor's own `always` lists leave out a row the scene already seats.
  const alwaysIds = new Set(
    [...sourceRows.entities, ...sourceRows.lore, ...sourceRows.threads]
      .filter((r) => r.injectionMode === 'always')
      .map((r) => r.id),
  )
  const nameOf = new Map(sourceRows.entities.map((e) => [e.id, e.name]))
  const knowersOf = new Map<string, AwarenessRow[]>()
  for (const a of awareness) {
    const knowers = knowersOf.get(a.happeningId)
    if (knowers) knowers.push(a)
    else knowersOf.set(a.happeningId, [a])
  }

  return {
    entities: filterEntityPool(sourceRows.entities, {
      floorIds: alwaysIds,
      // Same-name suppression lasts only as long as the prose naming the row.
      recentProse: '',
      disabledPlaceIds,
    }).map((r) =>
      rowCost('entities', r.id, r.name, entityRenderedText(measuredEntity(r, floor.views))),
    ),
    lore: filterLorePool(sourceRows.lore, alwaysIds).map((r) =>
      rowCost('lore', r.id, r.title, loreRenderedText(r)),
    ),
    happenings: (happeningRows as [string, string, string | null, unknown][]).map(
      ([id, title, description, common]) =>
        rowCost(
          'happenings',
          id,
          title,
          happeningRenderedText(
            { title, description },
            happeningKnowersLine(Number(common) === 1, knowersOf.get(id) ?? [], nameOf),
          ),
        ),
    ),
    threads: filterThreadPool(sourceRows.threads, alwaysIds).map((r) =>
      rowCost('threads', r.id, r.title, threadRenderedText(r)),
    ),
    chapters: sourceRows.chapters.map((r) =>
      rowCost('chapters', r.id, r.title, chapterRenderedText(r)),
    ),
  }
}

export type RowsOverBudget = {
  /** Rows costing more than the whole budget, which budget fill never seats. */
  over: number
  rows: number
  largest: { name: string; tokens: number }
}

/** Null when no row is over; a budget of 0 turns the type off, so none is. */
export function rowsOverBudget(rows: readonly RowCost[], budget: number): RowsOverBudget | null {
  let over = 0
  let largest: RowsOverBudget['largest'] | null = null
  if (budget > 0) {
    for (const row of rows) {
      if (row.ceiling <= budget) continue
      const tokens = row.tokens()
      if (tokens <= budget) continue
      over += 1
      if (largest === null || tokens > largest.tokens) largest = { name: row.name, tokens }
    }
  }
  return largest === null ? null : { over, rows: rows.length, largest }
}

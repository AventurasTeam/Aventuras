import { and, eq } from 'drizzle-orm'

import {
  FormatMiss,
  formatWorldTime,
  resolveCalendar,
  type CalendarFrame,
  type EraFlip,
} from '@/lib/calendar'
import {
  branchEraFlips,
  branches,
  chapters,
  entities,
  happenings,
  lore,
  readableJson,
  stories,
  storyDefinitionSchema,
  storyEntries,
  threads,
  type DbCtx,
} from '@/lib/db'
import { formatEntryRef } from '@/lib/entry-refs'

import {
  chapterLabelOf,
  targetKey,
  targetNamer,
  textOf,
  type NamingRows,
  type TargetKey,
} from './delta-target-names'
import { readNamingRows, type DeltaTargetRef } from './delta-target-rows'
import type { RelationshipViewers } from './field-labels'
import { inJsonList } from './link-ends'
import { tellViewersApart } from './tell-apart'

/** The ids some rows of one branch refer to. */
export type DeltaRefIds = {
  readonly targets: readonly DeltaTargetRef[]
  /** Entity, lore, thread and happening ids the prose names. */
  readonly rows: readonly string[]
  /** The rows' anchors and the entries the prose names. */
  readonly entries: readonly string[]
  readonly chapters: readonly string[]
}

export type WorldClock = CalendarFrame & { flips: EraFlip[] }

/** An absent key wasn't asked for; a null value was, and the branch lacks it. */
export type DeltaLookups = {
  /** By `targetKey`: the whole display name, the fallback included. */
  readonly targetNames: ReadonlyMap<TargetKey, string>
  /** By relationship id. */
  readonly viewers: ReadonlyMap<string, RelationshipViewers | null>
  readonly rowNames: ReadonlyMap<string, string | null>
  readonly entryLabels: ReadonlyMap<string, string | null>
  readonly chapterLabels: ReadonlyMap<string, string | null>
  readonly clock: WorldClock | null
}

type Db = DbCtx['db']
type Answers = ReadonlyMap<string, string | null>

const answersFor = (ids: readonly string[], found: Answers): Answers =>
  new Map(ids.map((id) => [id, found.get(id) ?? null]))

function entityName(rows: NamingRows, id: unknown): string | null {
  return typeof id === 'string' ? textOf(rows.get(targetKey('entities', id))?.row.name) : null
}

function viewersOf(rows: NamingRows, relationshipId: string): RelationshipViewers | null {
  const found = rows.get(targetKey('character_relationships', relationshipId))
  if (found === undefined) return null
  const { aId, bId } = found.row
  // An end without an id has no name either, so its id goes unread.
  return tellViewersApart([String(aId), String(bId)], {
    a: entityName(rows, aId),
    b: entityName(rows, bId),
  })
}

async function targetAnswers(
  db: Db,
  branchId: string,
  targets: readonly DeltaTargetRef[],
): Promise<Pick<DeltaLookups, 'targetNames' | 'viewers'>> {
  const targetNames = new Map<TargetKey, string>()
  const viewers = new Map<string, RelationshipViewers | null>()
  if (targets.length === 0) return { targetNames, viewers }
  const rows = await readNamingRows(db, branchId, targets)
  const nameOf = targetNamer(rows)
  for (const { table, id } of targets) {
    targetNames.set(targetKey(table, id), nameOf(table, id))
    if (table === 'character_relationships') viewers.set(id, viewersOf(rows, id))
  }
  return { targetNames, viewers }
}

async function liveNames(db: Db, branchId: string, ids: readonly string[]): Promise<Answers> {
  if (ids.length === 0) return new Map()
  const found = await Promise.all([
    db
      .select({ id: entities.id, name: entities.name })
      .from(entities)
      .where(and(eq(entities.branchId, branchId), inJsonList(entities.id, ids))),
    db
      .select({ id: lore.id, name: lore.title })
      .from(lore)
      .where(and(eq(lore.branchId, branchId), inJsonList(lore.id, ids))),
    db
      .select({ id: threads.id, name: threads.title })
      .from(threads)
      .where(and(eq(threads.branchId, branchId), inJsonList(threads.id, ids))),
    db
      .select({ id: happenings.id, name: happenings.title })
      .from(happenings)
      .where(and(eq(happenings.branchId, branchId), inJsonList(happenings.id, ids))),
  ])
  return answersFor(ids, new Map(found.flat().map((row) => [row.id, row.name])))
}

// By id rather than through readEntryIndex, which reads every entry of the branch with its excerpt.
async function entryAnswers(db: Db, branchId: string, ids: readonly string[]): Promise<Answers> {
  if (ids.length === 0) return new Map()
  const found = await db
    .select({ id: storyEntries.id, position: storyEntries.position })
    .from(storyEntries)
    .where(and(eq(storyEntries.branchId, branchId), inJsonList(storyEntries.id, ids)))
  return answersFor(ids, new Map(found.map((row) => [row.id, formatEntryRef(row.position)])))
}

async function chapterAnswers(db: Db, branchId: string, ids: readonly string[]): Promise<Answers> {
  if (ids.length === 0) return new Map()
  const found = await db
    .select({
      id: chapters.id,
      sequenceNumber: chapters.sequenceNumber,
      title: chapters.title,
    })
    .from(chapters)
    .where(and(eq(chapters.branchId, branchId), inJsonList(chapters.id, ids)))
  return answersFor(ids, new Map(found.map((row) => [row.id, chapterLabelOf(row)])))
}

// The hub can select a story that won't open, so its definition may be malformed.
async function readClock(db: Db, branchId: string): Promise<WorldClock | null> {
  const [[story], flips] = await Promise.all([
    db
      .select({ definition: readableJson(stories.definition) })
      .from(branches)
      .innerJoin(stories, eq(stories.id, branches.storyId))
      .where(eq(branches.id, branchId)),
    db
      .select({ at_worldtime: branchEraFlips.atWorldtime, era_name: branchEraFlips.eraName })
      .from(branchEraFlips)
      .where(eq(branchEraFlips.branchId, branchId)),
  ])
  const definition = storyDefinitionSchema.safeParse(story?.definition)
  if (!definition.success) return null
  const { calendarSystemId, worldTimeOrigin } = definition.data
  return { calendar: resolveCalendar(calendarSystemId), origin: worldTimeOrigin, flips }
}

/** What `refs` name on one branch, read from the database: no store is consulted. */
export async function loadDeltaLookups(
  db: DbCtx['db'],
  branchId: string,
  refs: DeltaRefIds,
): Promise<DeltaLookups> {
  const [targets, rowNames, entryLabels, chapterLabels, clock] = await Promise.all([
    targetAnswers(db, branchId, refs.targets),
    liveNames(db, branchId, refs.rows),
    entryAnswers(db, branchId, refs.entries),
    chapterAnswers(db, branchId, refs.chapters),
    readClock(db, branchId),
  ])
  return { ...targets, rowNames, entryLabels, chapterLabels, clock }
}

/** Null with no clock, on a format miss or for an empty label. */
export function worldTimeLabel(clock: WorldClock | null, seconds: number): string | null {
  if (clock === null) return null
  const label = formatWorldTime(seconds, clock.calendar, clock.origin, clock.flips)
  return label instanceof FormatMiss || label === '' ? null : label
}

/** The part of `refs` that `held` hasn't answered; null when it has answered all of it. */
export function missingRefs(refs: DeltaRefIds, held: DeltaLookups | undefined): DeltaRefIds | null {
  const missing: DeltaRefIds = {
    targets: refs.targets.filter(
      ({ table, id }) => held?.targetNames.has(targetKey(table, id)) !== true,
    ),
    rows: refs.rows.filter((id) => held?.rowNames.has(id) !== true),
    entries: refs.entries.filter((id) => held?.entryLabels.has(id) !== true),
    chapters: refs.chapters.filter((id) => held?.chapterLabels.has(id) !== true),
  }
  return Object.values(missing).every((ids) => ids.length === 0) ? null : missing
}

function union<K extends string, V>(
  held: ReadonlyMap<K, V>,
  loaded: ReadonlyMap<K, V>,
): ReadonlyMap<K, V> {
  return new Map([...held, ...loaded])
}

/** Both answers in one, `loaded` winning where they overlap. */
export function mergeLookups(held: DeltaLookups | undefined, loaded: DeltaLookups): DeltaLookups {
  if (held === undefined) return loaded
  return {
    targetNames: union(held.targetNames, loaded.targetNames),
    viewers: union(held.viewers, loaded.viewers),
    rowNames: union(held.rowNames, loaded.rowNames),
    entryLabels: union(held.entryLabels, loaded.entryLabels),
    chapterLabels: union(held.chapterLabels, loaded.chapterLabels),
    clock: loaded.clock,
  }
}

import { isJsonObject } from '@/lib/json-object'

import {
  DIAGNOSTICS_TABLES,
  HISTORY_TABLES,
  type DiagnosticsTable,
  type HistoryTable,
} from './field-labels'
import { changedPaths } from './humanize'
import { HISTORY_LINK_TABLES, type HistoryLinkTable } from './link-rows'

export type DiffTable = HistoryTable | HistoryLinkTable | DiagnosticsTable

/**
 * The twelve delta-logged tables: the four row tables World and Plot History list, their three
 * link tables, then the five only the Diagnostics Hub lists.
 */
export const DIFF_TABLES: readonly DiffTable[] = [
  ...HISTORY_TABLES,
  ...HISTORY_LINK_TABLES,
  ...DIAGNOSTICS_TABLES,
]

/** A field's wording in world.md → Change prose. */
export type ProseFieldKind =
  | 'text'
  | 'enum'
  | 'number'
  | 'flag'
  | 'rowRef'
  | 'entryRef'
  | 'termList'
  | 'refList'
  | 'record'
  | 'lastSeen'
  | 'placement'
  | 'collision'
  | 'chapterRef'
  | 'worldTime'
  | 'structured'

/** A diff entry's two sides, as the cache stores them. */
export type DiffValues = {
  readonly old: Readonly<Record<string, unknown>>
  readonly new: Readonly<Record<string, unknown>>
  /** `character_relationships` only: the seed row's [aId, bId], canonical order. */
  readonly pairIds?: readonly [string, string]
}

type Kinds = Readonly<Record<string, ProseFieldKind>>

// world.md → Change prose, by payload path. A path missing here has no wording, so its row keeps
// the field-name summary.
const ENTITY: Kinds = {
  name: 'text',
  description: 'text',
  retiredReason: 'text',
  'state.voice': 'text',
  'state.condition': 'text',
  'state.standing': 'text',
  'state.visual.physique': 'text',
  'state.visual.face': 'text',
  'state.visual.hair': 'text',
  'state.visual.eyes': 'text',
  'state.visual.attire': 'text',
  'state.visual.distinguishing': 'text',
  status: 'enum',
  injectionMode: 'enum',
  priority: 'number',
  isLead: 'flag',
  tags: 'termList',
  keywords: 'termList',
  'state.traits': 'termList',
  'state.drives': 'termList',
  'state.agenda': 'termList',
  'state.current_location_id': 'rowRef',
  'state.faction_id': 'rowRef',
  'state.at_location_id': 'rowRef',
  'state.inventory': 'refList',
  'state.equipped_items': 'refList',
  'state.stackables': 'record',
  'state.lastSeenAt': 'lastSeen',
  'state.parent_location_id': 'placement',
  'state.unplaced': 'placement',
  nameCollisionFlag: 'collision',
  nameCollisionPartnerId: 'collision',
  nameCollisionReason: 'collision',
}

const LORE: Kinds = {
  title: 'text',
  body: 'text',
  category: 'text',
  tags: 'termList',
  keywords: 'termList',
  injectionMode: 'enum',
  priority: 'number',
}

const THREAD: Kinds = {
  title: 'text',
  description: 'text',
  category: 'text',
  icon: 'text',
  status: 'enum',
  injectionMode: 'enum',
  triggeredAtEntryId: 'entryRef',
  resolvedAtEntryId: 'entryRef',
}

const HAPPENING: Kinds = {
  title: 'text',
  description: 'text',
  category: 'text',
  icon: 'text',
  temporal: 'text',
  occurredAtEntryId: 'entryRef',
  commonKnowledge: 'flag',
}

const STORY_ENTRY: Kinds = {
  content: 'text',
  contentTokens: 'number',
  chapterId: 'chapterRef',
  'metadata.worldTime': 'worldTime',
  'metadata.summary': 'text',
  'metadata.model': 'text',
  'metadata.reasoning': 'text',
  'metadata.generationTimingMs': 'number',
  'metadata.reasoningEstimate': 'number',
  'metadata.currentLocationId': 'rowRef',
  'metadata.leadId': 'rowRef',
  'metadata.sceneEntities': 'refList',
  'metadata.injectedHappenings': 'refList',
  'metadata.retrievalQueries': 'termList',
  metadata: 'structured',
  'metadata.stateReport': 'structured',
  'metadata.nextTurnSuggestions': 'structured',
  'metadata.classifierCall': 'structured',
  'metadata.tokens': 'structured',
  'metadata.promptSections': 'structured',
  'metadata.cutOff': 'structured',
  'metadata.systemFailure': 'structured',
}

const CHAPTER: Kinds = {
  title: 'text',
  summary: 'text',
  theme: 'text',
  keywords: 'termList',
  closeReport: 'structured',
}

const KINDS: Readonly<Record<DiffTable, Kinds>> = {
  entities: ENTITY,
  lore: LORE,
  threads: THREAD,
  happenings: HAPPENING,
  character_relationships: { kind: 'text', inverseKind: 'text' },
  happening_involvements: { role: 'text' },
  happening_awareness: {
    source: 'text',
    decayResistance: 'number',
    retrievalCount: 'number',
    learnedAtEntryId: 'entryRef',
  },
  story_entries: STORY_ENTRY,
  chapters: CHAPTER,
  translations: { translatedText: 'text' },
  branch_era_flips: { atWorldtime: 'worldTime', eraName: 'text' },
  entry_assets: { role: 'text', position: 'number' },
}

const PLACE_PARENT = 'state.parent_location_id'
const COLLISION_PARTNER = 'nameCollisionPartnerId'

/** A payload path's kind per world.md → Change prose; undefined when it has no wording. */
export function proseFieldOf(table: DiffTable, path: string): ProseFieldKind | undefined {
  const kinds = KINDS[table]
  return Object.hasOwn(kinds, path) ? kinds[path] : undefined
}

const METADATA = 'metadata'
const METADATA_PREFIX = `${METADATA}.`

/** A story entry's metadata absent before and an object with keys after: its paths are the new keys. */
export function expandsMetadata(table: DiffTable, entry: DiffValues): boolean {
  const after = entry.new[METADATA]
  return (
    table === 'story_entries' &&
    entry.old[METADATA] === null &&
    isJsonObject(after) &&
    Object.keys(after).length > 0
  )
}

/**
 * The entry's paths in payload order, read off `old` as `changedPaths` reads a payload. A story
 * entry's metadata absent before reads as its new value's keys, and one gone after as `metadata`.
 */
export function diffPaths(table: DiffTable, entry: DiffValues): string[] {
  const paths = changedPaths({ op: 'update', undoPayload: entry.old })
  if (table !== 'story_entries') return paths
  const before = entry.old[METADATA]
  const after = entry.new[METADATA]
  if (expandsMetadata(table, entry) && isJsonObject(after)) {
    const expanded = Object.keys(after).map((key) => `${METADATA_PREFIX}${key}`)
    return paths.flatMap((path) => (path === METADATA ? expanded : [path]))
  }
  if (after === null && isJsonObject(before)) return collapsedMetadata(paths)
  return paths
}

// Against a column gone after, the old partial's keys name nothing: they read as one field.
function collapsedMetadata(paths: readonly string[]): string[] {
  const first = paths.findIndex((path) => path.startsWith(METADATA_PREFIX))
  return paths.flatMap((path, at) => {
    if (!path.startsWith(METADATA_PREFIX)) return [path]
    return at === first ? [METADATA] : []
  })
}

// undefined where the path is absent: a stored JSON value is never undefined.
export function valueAt(side: Readonly<Record<string, unknown>>, path: string): unknown {
  let value: unknown = side
  for (const key of path.split('.')) {
    if (!isJsonObject(value) || !Object.hasOwn(value, key)) return undefined
    value = value[key]
  }
  return value
}

// A null side names no place.
function lastSeenPlace(side: unknown): unknown {
  return isJsonObject(side) ? side.locationId : undefined
}

/**
 * Every row id the entry's ref paths hold on either side, then a relationship's two ends;
 * deduplicated, first seen first.
 */
export function refIdsOf(table: DiffTable, entry: DiffValues): string[] {
  const ids = new Set<string>()
  const add = (value: unknown) => {
    if (typeof value === 'string') ids.add(value)
  }
  for (const path of diffPaths(table, entry)) {
    switch (proseFieldOf(table, path)) {
      case 'rowRef':
        add(valueAt(entry.old, path))
        add(valueAt(entry.new, path))
        break
      case 'refList':
        for (const side of [entry.old, entry.new]) {
          const list = valueAt(side, path)
          if (Array.isArray(list)) list.forEach(add)
        }
        break
      case 'placement':
        add(valueAt(entry.old, PLACE_PARENT))
        add(valueAt(entry.new, PLACE_PARENT))
        break
      case 'collision':
        add(valueAt(entry.old, COLLISION_PARTNER))
        add(valueAt(entry.new, COLLISION_PARTNER))
        break
      case 'lastSeen':
        add(lastSeenPlace(valueAt(entry.old, path)))
        add(lastSeenPlace(valueAt(entry.new, path)))
        break
    }
  }
  for (const id of entry.pairIds ?? []) add(id)
  return [...ids]
}

/** Every entry id the entry's prose names, either side: its entry refs and lastSeenAt's entry. */
export function entryIdsOf(table: DiffTable, entry: DiffValues): string[] {
  const ids = new Set<string>()
  const add = (value: unknown) => {
    if (typeof value === 'string' && value !== '') ids.add(value)
  }
  for (const path of diffPaths(table, entry)) {
    const kind = proseFieldOf(table, path)
    for (const side of [entry.old, entry.new]) {
      const value = valueAt(side, path)
      if (kind === 'entryRef') add(value)
      else if (kind === 'lastSeen' && isJsonObject(value)) add(value.entryId)
    }
  }
  return [...ids]
}

/** Every chapter id the entry's prose names, either side: its chapter refs, each once. */
export function chapterIdsOf(table: DiffTable, entry: DiffValues): string[] {
  const ids = new Set<string>()
  for (const path of diffPaths(table, entry)) {
    if (proseFieldOf(table, path) !== 'chapterRef') continue
    for (const side of [entry.old, entry.new]) {
      const value = valueAt(side, path)
      if (typeof value === 'string' && value !== '') ids.add(value)
    }
  }
  return [...ids]
}

import {
  describeCalendarVocabulary,
  FormatMiss,
  formatWorldTime,
  resolveCalendar,
  type CalendarSystem,
  type TierTuple,
} from '@/lib/calendar'
import {
  inheritedEntryMetadata,
  type Entity,
  type StoryDefinition,
  type StoryEntry,
  type StorySettings,
} from '@/lib/db'
import { IdBiMap, substituteIds } from '@/lib/ids'
import { buildSuggestionSlots, NARRATIVE_KINDS, promptProse } from '@/lib/piggyback'
import { templateReads, type TemplateId } from '@/lib/prompts'
import {
  matchTerms,
  normalizeTerm,
  readPromptBuffer,
  type EntityRow,
  type LoreRow,
  type MeasuredEntity,
  type RankedType,
  type RetrievalSuccess,
  type RetrievalType,
  type SeatedRow,
  type ThreadRow,
} from '@/lib/retrieval'
import { currentStoryStore, entitiesStore } from '@/lib/stores'
import { oneLine } from '@/lib/text'
import {
  buildEntityViews,
  byName,
  leadMarks,
  leadStampOf,
  listedAncestorNames,
  locationMapView,
  resolveLeadLogged,
  type EntityViews,
  type KindedView,
  type LeadMark,
} from '@/lib/world'

import { readLastTurns, readSceneSource, storedProseTokens } from './entry-reads'
import { RETRIEVAL_INTERMEDIATE_KEY } from './intermediates'
import type { GenerationPhaseName, PhaseContext, PhaseFailure } from '../types'

type BuildFlags = {
  /** Names the calling phase in a guard failure's detail. */
  phaseName: GenerationPhaseName
  /**
   * The template this context will render. The group's variable set does not
   * change with it — every story template may read all of it — but a read
   * behind a variable this template never mentions is work with no reader, so
   * the query behind it is skipped and the variable comes back empty.
   */
  templateId: TemplateId
  // Whether THIS turn's tagged block is consumed; the narrative phase reads it off piggybackMode,
  // so it is caller-supplied. Defaults false: other consumers emit no state-emission instructions.
  piggybackFires?: boolean
  // Whether THIS call should emit the <suggestions> fragment — only the calling
  // fold knows this (suggestionsEnabled + enabled categories + no suggestions
  // already in hand), so it is caller-supplied like piggybackFires.
  suggestionsFire?: boolean
  // Composer text at the moment the reader hit ⟳ on the chip strip
  // (reader-composer.md → Next-turn suggestions). Only the suggestion-refresh
  // phase has it; blank everywhere else.
  refreshGuidance?: string
  /** Sum the history's prose and stored counts, which price Story so far (the narrative only). */
  priceHistory?: boolean
}

/** The prompt buffer's prose, summed: what a priced history must hold once and whole. */
export type HistoryProse = { chars: number; tokens: number }

function historyProseOf(buffer: readonly StoryEntry[]): HistoryProse {
  return {
    chars: buffer.reduce((sum, entry) => sum + promptProse(entry).length, 0),
    tokens: buffer.reduce((sum, entry) => sum + storedProseTokens(entry), 0),
  }
}

type GuardFailure = { ok: false; result: PhaseFailure }

/** A ranked bundle row as a template sees it. */
export type RetrievedRow = { id: string; displayName: string; renderedText: string }

/** A ranked entity row: the data the ranker measured, so a template renders it, not the string. */
export type RetrievedEntityRow = RetrievedRow & MeasuredEntity

/** A structural-floor row as a template sees it, per source type. */
export type FloorEntity = Pick<EntityRow, 'id' | 'status' | 'name' | 'description'> & KindedView
export type FloorLore = Pick<LoreRow, 'id' | 'title' | 'body'>
export type FloorThread = Pick<ThreadRow, 'id' | 'status' | 'title' | 'description'>

// Trimmed, so prose the user starts with a newline doesn't open a blank line under its heading,
// and whitespace-only prose is '' for a custom pack guarding with `!= ""` rather than `!= blank`.
function trimProse(value: string): string {
  return value.trim()
}

/**
 * The exact fields templateContextMap documents for `generationContext.entities`.
 * Projected rather than passed whole: packs are user-authored, so an un-projected
 * drizzle row silently makes every future column (`tags`, `embeddingStale`,
 * timestamps) part of the template surface — reachable by a custom template and
 * impossible to drop later without breaking it. `state` is the per-kind view, never
 * the column (architecture.md → Entity state on the template surface).
 */
export const PROMPT_ENTITY_FIELDS = [
  'id',
  'kind',
  'name',
  'description',
  'status',
  'injectionMode',
  'state',
] as const

type PromptEntity = Pick<Entity, 'id' | 'name' | 'description' | 'status' | 'injectionMode'> &
  KindedView

function promptEntity(entity: Entity, views: EntityViews): PromptEntity {
  return {
    id: entity.id,
    ...views.kinded(entity.id, entity.kind),
    name: entity.name,
    description: entity.description,
    status: entity.status,
    injectionMode: entity.injectionMode,
  } satisfies Record<(typeof PROMPT_ENTITY_FIELDS)[number], unknown>
}

// Only the fields a prompt renders: the Float32Array vector beside them would be
// walked into a numeric-keyed object by substituteIds.
function promptRows(selected: readonly SeatedRow[] | undefined): RetrievedRow[] {
  return (selected ?? []).map((c) => ({
    id: c.id,
    displayName: c.displayName,
    renderedText: c.renderedText,
  }))
}

// The pair alone, so a measured entity is projected rather than spread.
function kindedOf(entity: MeasuredEntity): KindedView {
  switch (entity.kind) {
    case 'character':
      return { kind: entity.kind, state: entity.state }
    case 'location':
      return { kind: entity.kind, state: entity.state }
    case 'item':
      return { kind: entity.kind, state: entity.state }
    case 'faction':
      return { kind: entity.kind, state: entity.state }
  }
}

// The view the ranker measured the row with, never one rebuilt here: a fallback recovering a
// failed fold renders after that fold's writes, and the budget was spent on the measured row.
function promptEntityRows(selected: readonly SeatedRow[] | undefined): RetrievedEntityRow[] {
  return (selected ?? []).flatMap((c): RetrievedEntityRow[] =>
    c.kind === 'entity'
      ? [
          {
            id: c.id,
            displayName: c.displayName,
            renderedText: c.renderedText,
            ...kindedOf(c.entity),
            name: c.entity.name,
            description: c.entity.description,
            status: c.entity.status,
          },
        ]
      : [],
  )
}

// Projected to exactly the fields a template renders — the floor's own rows are
// already narrowed, but a prompt surface is a user-authored contract and pins
// its own field set.
const floorEntity = (e: EntityRow, views: EntityViews): FloorEntity => ({
  id: e.id,
  ...views.kinded(e.id, e.kind),
  status: e.status,
  name: e.name,
  description: e.description,
})

const floorEntities = (rows: readonly EntityRow[] | undefined, views: EntityViews): FloorEntity[] =>
  (rows ?? []).map((e) => floorEntity(e, views))

const floorLore = (rows: readonly LoreRow[] | undefined): FloorLore[] =>
  (rows ?? []).map((l) => ({ id: l.id, title: l.title, body: l.body }))

const floorThreads = (rows: readonly ThreadRow[] | undefined): FloorThread[] =>
  (rows ?? []).map((t) => ({
    id: t.id,
    status: t.status,
    title: t.title,
    description: t.description,
  }))

// One read serves every variable built from the scene, so any of them keeps it — each state-view
// carrier built here too, as views depend on the scene (in-scene location, the invariant's seat).
const SCENE_VARIABLES = [
  'sceneMetadata',
  'sceneEntities',
  'currentLocationId',
  'locationMap',
  'locationMapUnplaced',
  'placesListed',
  'heldItems',
  'entities',
  'structuralLocation',
  'structuralPinnedEntities',
  'structuralSceneFactions',
  'looseItems',
  'namedCharacters',
]

/** One of a holder's items in `heldItems`, from the holder's state view. */
type HeldItemLine = { id: string; name: string; equipped: boolean }

// An item on a shown character's Holds line (macro_entity_state) is shown with its state too.
function shownWithState(rows: readonly ({ id: string } & KindedView)[]): ReadonlySet<string> {
  const ids = new Set<string>()
  for (const row of rows) {
    ids.add(row.id)
    if (row.kind === 'character') for (const item of row.state.holdings) ids.add(item.id)
  }
  return ids
}

/** One entry per active in-scene character that holds anything, in scene order. */
function heldItemsInScene(
  sceneEntities: readonly string[],
  entities: readonly Entity[],
  views: EntityViews,
): { holderId: string; items: HeldItemLine[] }[] {
  const byId = new Map(entities.map((e) => [e.id, e]))
  return [...new Set(sceneEntities)].flatMap((id) => {
    const holder = byId.get(id)
    if (holder?.kind !== 'character' || holder.status !== 'active') return []
    const items = views
      .of(holder.id, 'character')
      .holdings.map((h) => ({ id: h.id, name: h.name, equipped: h.equipped }))
    return items.length > 0 ? [{ holderId: holder.id, items }] : []
  })
}

/** readLastTurns' minimum, the action-plus-reply pair a per-turn write extracts from. */
const NAMED_THIS_TURN = 2

/**
 * piggyback.md → Fallback classifier context: a character this turn names but no other section
 * shows with state would be a bare id. Disabled ones stay out (data-model.md → Injection modes).
 */
function charactersNamed(
  turns: readonly StoryEntry[],
  entities: readonly Entity[],
  shownIds: ReadonlySet<string>,
): Entity[] {
  const text = turns
    .slice(-NAMED_THIS_TURN)
    .map((t) => promptProse(t))
    .join('\n')
  return entities
    .filter(
      (e) =>
        e.kind === 'character' &&
        (e.status === 'active' || e.status === 'staged') &&
        e.injectionMode !== 'disabled' &&
        !shownIds.has(e.id) &&
        matchTerms(text, [e.name, ...e.keywords].map(normalizeTerm)).length > 0,
    )
    .sort(byName)
}

/**
 * Which end the model should measure `<world_time_delta>` from. Resolved here rather
 * than worded statically in the macro: "seconds elapsed since the previous entry" is
 * ambiguous about time the user's own action consumed.
 *
 * A `user_action` inherits the preceding AI entry's `worldTime`, so equal values mean
 * the action carries no time of its own and the delta must include it. Unequal means
 * the user advanced time on the action itself (the world-time footer is editable
 * there), and the delta measures from its end.
 */
export type WorldTimeDeltaBasis = 'sinceUserAction' | 'sinceLastAiReply'

function resolveWorldTimeDeltaBasis(rows: readonly StoryEntry[]): WorldTimeDeltaBasis {
  const tail = rows.at(-1)
  const previous = rows.at(-2)
  if (tail?.kind !== 'user_action' || previous == null || !NARRATIVE_KINDS.has(previous.kind))
    return 'sinceLastAiReply'
  const action = tail.metadata?.worldTime
  const reply = previous.metadata?.worldTime
  // Only a forward advance is evidence the user moved time on the action itself. A
  // missing value (the column is nullable) or a backward one is a broken premise, not
  // the other basis, and the inclusive reading is the safe default either way.
  if (typeof action !== 'number' || typeof reply !== 'number') return 'sinceLastAiReply'
  return action > reply ? 'sinceUserAction' : 'sinceLastAiReply'
}

/**
 * The latest entry's world time as the reader's footer shows it (data-model.md → In-world time
 * tracking). Null when it won't render: a raw number of seconds would read as a time.
 */
function currentTimeOf(
  latest: StoryEntry | undefined,
  calendar: CalendarSystem,
  origin: TierTuple,
): string | null {
  const worldTime = latest?.metadata?.worldTime
  if (typeof worldTime !== 'number') return null
  const rendered = formatWorldTime(worldTime, calendar, origin)
  return rendered instanceof FormatMiss || rendered.trim() === '' ? null : rendered
}

/**
 * Prose, position, kind and lead mark only: substituting `metadata`'s old scene rosters or the raw
 * stamp would give long-deleted entities placeholders, which resolveRef reads as shown to the
 * model. No `id`: `entry_` doesn't substitute, so it would leak raw.
 */
function promptEntry(
  entry: StoryEntry,
  leadMark?: LeadMark,
): { position: number; kind: StoryEntry['kind']; content: string; leadMark?: LeadMark } {
  const projected = { position: entry.position, kind: entry.kind, content: promptProse(entry) }
  return leadMark === undefined ? projected : { ...projected, leadMark }
}

function readRetrievalOutcome(
  intermediates: Record<string, unknown>,
): RetrievalSuccess | undefined {
  const stashed = intermediates[RETRIEVAL_INTERMEDIATE_KEY]
  if (typeof stashed !== 'object' || stashed === null || !('ok' in stashed)) return undefined
  return stashed.ok === true ? (stashed as RetrievalSuccess) : undefined
}

// The identity is the whole point of a desync guard: which branch went out of
// step is what the reader's system entry has to be able to say.
function guardFailure(
  phaseName: GenerationPhaseName,
  reason: string,
  ids: Pick<PhaseContext, 'storyId' | 'branchId'>,
): GuardFailure {
  return {
    ok: false,
    result: {
      status: 'failed',
      error: {
        kind: 'orchestrator',
        detail: `${phaseName}: ${reason} (story ${ids.storyId}, branch ${ids.branchId})`,
      },
    },
  }
}

/**
 * The one context builder for the `generationContext` group: every story agent's
 * phase calls this and its template picks from the same variable set (pinned in
 * templateContextMap; parity-tested here).
 *
 * Takes run identity and run-scoped flags only. No caller hands it domain data,
 * so no phase can quietly narrow the group's context to a slice of its own —
 * entries come from SQLite (never `entriesStore`, whose reader window caps them),
 * definition and settings from the open story, and entities from
 * `entitiesStore` — a separate store, hence the separate guard.
 */
export async function buildGenerationContext(
  ctx: Pick<PhaseContext, 'db' | 'storyId' | 'branchId' | 'intermediates'>,
  flags: BuildFlags,
) {
  const { branchId, storyId } = ctx
  const { phaseName, templateId, ...assemblyFlags } = flags

  // Defense-in-depth against store desync: a wrong-branch build would describe another story
  // and read no entities rather than fail.
  const open = currentStoryStore.getCurrentStory()
  if (!open || open.branchId !== branchId || open.storyId !== storyId)
    return guardFailure(phaseName, 'no open story for branch', ctx)
  if (entitiesStore.getLoadedBranch() !== branchId)
    return guardFailure(phaseName, 'entities store loaded for another branch', ctx)

  const { definition, settings } = open

  // Run-scoped, so it rides intermediates: the placeholders a later phase
  // resolves must be the ones the prompt was built with.
  const idMap = (ctx.intermediates.idMap as IdBiMap | undefined) ?? new IdBiMap()
  ctx.intermediates.idMap = idMap

  const sources = await readGenerationSources(ctx.db, {
    branchId,
    settings,
    templateId,
  })
  const entities = entitiesStore.getEntities(branchId)
  return {
    ok: true as const,
    ...assembleGenerationContext(
      {
        ...sources,
        definition,
        entities: [...entities.values()],
        lead: resolveLeadLogged(entities, branchId, 'generation-context'),
        idMap,
        retrieval: readRetrievalOutcome(ctx.intermediates),
      },
      assemblyFlags,
    ),
  }
}

/** What a context reads from the entries, with the template and settings that chose the reads. */
export type GenerationSources = {
  templateId: TemplateId
  settings: StorySettings
  buffer: readonly StoryEntry[]
  lastTurns: readonly StoryEntry[]
  /** The latest AI entry, whose metadata is the scene. */
  sceneSource: StoryEntry | undefined
}

/** The entry reads `templateId` needs; a read behind a variable it never mentions is skipped. */
export async function readGenerationSources(
  db: PhaseContext['db'],
  input: { branchId: string; settings: StorySettings; templateId: TemplateId },
): Promise<GenerationSources> {
  const { branchId, settings, templateId } = input
  const reads = templateReads(templateId)
  const readsScene = SCENE_VARIABLES.some((name) => reads.has(name))
  const [buffer, lastTurns, sceneSource] = await Promise.all([
    reads.has('entries') ? readPromptBuffer(db, branchId, settings) : [],
    reads.has('lastTurns') ||
    reads.has('worldTimeDeltaBasis') ||
    reads.has('namedCharacters') ||
    reads.has('currentTime')
      ? readLastTurns(
          db,
          branchId,
          reads.has('lastTurns') ? settings.classifierContextEntries : undefined,
        )
      : [],
    readsScene ? readSceneSource(db, branchId) : undefined,
  ])
  return { templateId, settings, buffer, lastTurns, sceneSource }
}

/** The floor and ranked rows a context renders: a retrieval pass's outcome, or a floor alone. */
export type GenerationRetrieval = Pick<RetrievalSuccess, 'floor' | 'selectedLocationIds'> & {
  bundles: Readonly<Record<RetrievalType, Pick<RankedType, 'selected'>>>
}

export type GenerationContextInput = GenerationSources & {
  definition: StoryDefinition
  /** Every row of the branch, in roster order: placeholders number by it. */
  entities: readonly Entity[]
  lead: Entity | null
  /** Filled as the context's ids are substituted. */
  idMap: IdBiMap
  /** Absent, the floor and every ranked list render empty. */
  retrieval: GenerationRetrieval | undefined
}

/**
 * buildGenerationContext's transform, over rows its caller read: no store and no database. For the
 * headroom estimate, which is no phase; a phase calls the builder.
 */
export function assembleGenerationContext(
  input: GenerationContextInput,
  flags: Omit<BuildFlags, 'phaseName' | 'templateId'>,
) {
  const {
    templateId,
    definition,
    settings,
    buffer,
    lastTurns,
    sceneSource,
    entities: branchEntities,
    lead,
    idMap,
    retrieval,
  } = input
  const {
    piggybackFires = false,
    suggestionsFire = false,
    refreshGuidance = '',
    priceHistory = false,
  } = flags
  const reads = templateReads(templateId)

  const normalizedDefinition = {
    ...definition,
    setting: trimProse(definition.setting),
    genre: { ...definition.genre, promptBody: trimProse(definition.genre.promptBody) },
    tone: { ...definition.tone, promptBody: trimProse(definition.tone.promptBody) },
  }

  // Prompt and reader footer must describe the same calendar; both fall back to
  // earth-gregorian until vault calendars land (M8.3).
  const calendar = resolveCalendar(definition.calendarSystemId)

  // Built unconditionally: the slots are the story's palette, not an
  // instruction to emit. suggestionsFire answers the separate question of
  // whether a surface should ASK for chips, and suggestion-refresh leaves it
  // false — asking is that call's whole premise, not a per-run condition.
  const suggestionSlots = buildSuggestionSlots(settings.suggestionCategories).slots

  const floor = retrieval?.floor

  // The one entry's worth of scene state a template may read, so no historical
  // roster reaches the prompt or the id map.
  const scene = {
    ...inheritedEntryMetadata(sceneSource?.metadata),
    summary: sceneSource?.metadata?.summary ?? '',
  }

  // The places retrieval puts in the prompt, in render order.
  const locationIds = [
    ...(floor?.sceneEntities ?? []).filter((e) => e.kind === 'location').map((e) => e.id),
    ...(floor?.currentLocation?.kind === 'location' ? [floor.currentLocation.id] : []),
    ...(floor?.alwaysEntities ?? []).filter((e) => e.kind === 'location').map((e) => e.id),
    ...(retrieval?.selectedLocationIds ?? []),
  ]
  const structuralLocationId = floor?.currentLocation?.id ?? null
  const mapCurrentLocationId = structuralLocationId ?? scene.currentLocationId
  // Built here for every row but the ranked ones, which carry the view they were measured with.
  const views = buildEntityViews(branchEntities, {
    sceneEntities: scene.sceneEntities,
    currentLocationId: mapCurrentLocationId,
  })
  const branchById = new Map(branchEntities.map((e) => [e.id, e]))
  const placesMap = locationMapView(branchEntities, mapCurrentLocationId)
  const retrievedEntities = promptEntityRows(retrieval?.bundles.entities.selected)
  const inSceneIds = new Set(scene.sceneEntities)
  const inScene = branchEntities.filter((e) => e.status === 'active' && inSceneIds.has(e.id))
  const heldItems = heldItemsInScene(scene.sceneEntities, branchEntities, views)
  const looseRows =
    structuralLocationId === null
      ? []
      : views.looseAt(structuralLocationId).flatMap((id) => {
          const row = branchById.get(id)
          return row === undefined ? [] : [row]
        })
  const named = reads.has('namedCharacters')
    ? charactersNamed(
        lastTurns,
        branchEntities,
        new Set([
          ...inScene.map((e) => e.id),
          ...(floor?.alwaysEntities ?? []).map((e) => e.id),
          ...retrievedEntities.map((e) => e.id),
        ]),
      )
    : []
  const structuralLocation = floor?.currentLocation
    ? floorEntity(floor.currentLocation, views)
    : null
  const pinnedEntities = floorEntities(floor?.alwaysEntities, views)
  const sceneFactions = floorEntities(floor?.sceneFactions, views)
  const looseItems = looseRows.map((row) => promptEntity(row, views))
  const namedCharacters = named.map((e) => promptEntity(e, views))
  // piggyback.md → Trailing block format: rows shown with their state, read off what the template
  // renders. Real ids, so outside `context`, which substituteIds rewrites.
  const stateShownIds = shownWithState([
    ...inScene.map((e) => promptEntity(e, views)),
    ...(structuralLocation === null ? [] : [structuralLocation]),
    ...looseItems,
    ...pinnedEntities,
    ...sceneFactions,
    ...retrievedEntities,
    ...namedCharacters,
  ])

  const retrievedHappenings = promptRows(retrieval?.bundles.happenings.selected)
  const nameOf = (id: string): string | undefined => {
    const row = branchById.get(id)
    return row?.kind === 'character' ? row.name : undefined
  }
  // Each list walks on its own from the named lead (architecture.md → System and user halves).
  // `{ gone }` / `{ none }` marks carry no id, so they allocate no placeholder.
  const withLeadMarks = (turns: readonly StoryEntry[]) => {
    const marks = leadMarks(turns.map(leadStampOf), lead?.id ?? null, nameOf)
    return turns.map((entry, i) => promptEntry(entry, marks[i]))
  }
  const context = {
    entities: branchEntities.map((e) => promptEntity(e, views)),
    sceneEntities: scene.sceneEntities,
    currentLocationId: scene.currentLocationId,
    sceneMetadata: scene,
    worldTimeDeltaBasis: resolveWorldTimeDeltaBasis(lastTurns),
    definition: normalizedDefinition,
    // architecture.md → System and user halves: a system half names the lead and never brackets
    // its id, which is allocated per call. After `entities`, so the id numbers as it does there.
    lead: lead == null ? null : { id: lead.id, name: oneLine(lead.name) },
    // After `entities` too, so a mark's id numbers as the roster does.
    // cadence.md → Composition rule: the two-mode window plus its
    // protectedBuffer spillover is not expressible as a template `| recent: N`.
    entries: withLeadMarks(buffer),
    // Read whenever `worldTimeDeltaBasis` is asked for, but exposed only when the
    // template names it: the read is a means to the basis, not an entitlement to
    // the rows.
    lastTurns: reads.has('lastTurns') ? withLeadMarks(lastTurns) : [],
    calendarVocabulary: describeCalendarVocabulary(calendar),
    currentTime: currentTimeOf(lastTurns.at(-1), calendar, definition.worldTimeOrigin),
    userSettings: {
      fullChapterInBuffer: settings.fullChapterInBuffer,
      partialChapterBuffer: settings.partialChapterBuffer,
      protectedBuffer: settings.protectedBuffer,
    },
    retrievedEntities,
    retrievedLore: promptRows(retrieval?.bundles.lore.selected),
    retrievedHappenings,
    retrievedThreads: promptRows(retrieval?.bundles.threads.selected),
    retrievedChapters: promptRows(retrieval?.bundles.chapters.selected),
    structuralLocation,
    structuralActiveThreads: floorThreads(floor?.activeThreads),
    // Kept per type rather than concatenated: no field tags a row with its own
    // type, and an entity's `name` against lore's and threads' `title` leaves
    // one loop nothing uniform to render.
    structuralPinnedEntities: pinnedEntities,
    // memory/retrieval.md → Structural floor: rendered with the pinned rows.
    structuralSceneFactions: sceneFactions,
    structuralPinnedLore: floorLore(floor?.alwaysLore),
    structuralPinnedThreads: floorThreads(floor?.alwaysThreads),
    locationIds: [...new Set(locationIds)],
    // piggyback.md → What the writer sees: the whole branch, never filtered through retrieval or
    // Layer A, so a move can name any known place, an unplaced one included.
    locationMap: placesMap.rows,
    locationMapUnplaced: placesMap.unplacedRows,
    placesListed: [...placesMap.rows, ...placesMap.unplacedRows].some((row) => row.id !== null),
    currentLocationChain:
      structuralLocationId === null
        ? []
        : listedAncestorNames(structuralLocationId, branchEntities),
    heldItems,
    looseItems,
    namedCharacters,
    intermediates: {},
    piggybackFires,
    // Re-gated on the derived slots, not just the caller's flag: a caller
    // passing suggestionsFire=true against an all-disabled palette must still
    // omit the fragment rather than render it with an empty pick list.
    suggestionsFire: suggestionsFire && suggestionSlots.length > 0,
    suggestionSlots,
    suggestionCount: settings.suggestionCount,
    composerWrapPov: settings.composerWrapPov,
    refreshGuidance: trimProse(refreshGuidance),
  }

  // Data-side, pre-render substitution: entity `id` (char_/loc_/... UUIDs) becomes
  // a placeholder; prose (entry.content, definition prose) has no IDs and passes through.
  // The real id, not its placeholder: the per-turn planner rebuilds this map's left-out places.
  return {
    context: substituteIds(context, idMap),
    idMap,
    mapCurrentLocationId,
    stateShownIds,
    // Real ids: the reply records them (data-model.md → Entry metadata shape).
    injectedHappenings: retrievedHappenings.map((row) => row.id),
    // Real id: `context.lead.id` is a per-call placeholder after substituteIds.
    leadId: lead?.id ?? null,
    // Beside the context, not in it: the context is the template's variable set.
    ...(priceHistory ? { historyProse: historyProseOf(buffer) } : {}),
  }
}

export type GenerationContextLoad = Awaited<ReturnType<typeof buildGenerationContext>>
/** The variable set every `generationContext` template renders, as the builder emits it. */
export type GenerationContext = Extract<GenerationContextLoad, { ok: true }>['context']

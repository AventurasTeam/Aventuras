import type {
  Character,
  Checkpoint,
  Entry,
  Location,
  Story,
  StoryEntry,
  StorySettings,
  TimeTracker,
  WorldStateChangeRecord,
  WorldStateMark,
  WorldStateRecord,
} from '#lib/types/index.ts'
import type { LorebookImportExport } from '#lib/services/lorebookImportExport/index.ts'
import { KEEP_NONE, markId, planReversal } from '#lib/services/stateTracking/index.ts'
import { isStoryStartEntry, OPENING_SOURCE } from '#lib/utils/storyEntries.ts'

export type TemplateCharacter = Pick<
  Character,
  'name' | 'traits' | 'visualDescriptors' | 'portrait'
> & {
  description: string
  relationship: string
}

/** What an existing story hands the setup wizard to start a new one from. */
export interface StoryTemplate {
  sourceTitle: string
  /** Suggested for the new story. */
  title: string
  mode: Story['mode']
  genre: string
  setting: string
  settings: StorySettings
  protagonist: TemplateCharacter | null
  characters: TemplateCharacter[]
  lorebookEntries: LorebookImportExport.ImportedEntry[]
  startingLocation: { name: string; description: string } | null
  opening: { text: string; start: TimeTracker | null } | null
  packId: string
  variables: Record<string, string>
}

/** The main branch of a story, as stored. */
export interface StoryTemplateSource {
  story: Story
  entries: StoryEntry[]
  checkpoints: Checkpoint[]
  characters: Character[]
  locations: Location[]
  lorebookEntries: Entry[]
  /** The changes and headers State Tracking recorded, in write order. */
  records: WorldStateRecord[]
  marks: WorldStateMark[]
  packId: string
  variables: Record<string, string> | null
}

interface WorldAtStart {
  characters: Character[]
  locations: Location[]
  lorebookEntries: Entry[]
}

/** Whether creation or a chat import wrote the entry, rather than a turn. */
function wroteStart(entry: StoryEntry): boolean {
  // Older versions marked the opening of a story made from a built-in template this way.
  return entry.metadata?.source === 'template' || isStoryStartEntry(entry)
}

/** Where the story stood when creation, or a chat import, was done with it. */
interface Beginning {
  /** The last entry written before any turn. */
  anchor: StoryEntry | undefined
  played: boolean
  /** The earliest checkpoint on the anchor. */
  checkpoint: Checkpoint | undefined
}

function findBeginning({ entries, checkpoints }: StoryTemplateSource): Beginning {
  const firstTurn = entries.findIndex((entry) => !wroteStart(entry))
  const played = firstTurn !== -1
  const anchor = (played ? entries.slice(0, firstTurn) : entries).at(-1)
  const checkpoint = checkpoints
    .filter((c) => c.lastEntryId === anchor?.id)
    .toSorted((a, b) => a.createdAt - b.createdAt)
    .at(0)
  return { anchor, played, checkpoint }
}

/**
 * Whether a record was written after the beginning. An opening deleted on its own leaves its records
 * on the entry that is then first: there, the reader's changes before any narration was classified
 * are the beginning's.
 */
function writtenInPlay(
  { entries, records }: StoryTemplateSource,
  { anchor }: Beginning,
): (record: WorldStateRecord) => boolean {
  const positions = new Map(entries.map((e) => [e.id, e.position]))
  if (anchor) return (r) => (positions.get(r.entryId) ?? -Infinity) > anchor.position

  // A classification writes its header first, even when it changes nothing.
  const firstClassified =
    records.find((r) => r.kind === 'header' || (r.kind === 'change' && r.origin === 'classifier'))
      ?.seq ?? Infinity
  const beginning = new Set(
    records
      .filter(
        (r) =>
          r.kind === 'change' &&
          r.entryId === entries.at(0)?.id &&
          (r.origin === 'manual' || r.origin === 'tidy') &&
          r.seq < firstClassified,
      )
      .map((r) => r.id),
  )
  return (r) => positions.has(r.entryId) && !beginning.has(r.id)
}

/**
 * The beginning, from a `world` holding every record before `beforeSeq`: those on later entries are
 * undone, and the beginning's own changes written since are applied.
 */
function undoPlay(
  world: WorldAtStart,
  source: StoryTemplateSource,
  beginning: Beginning,
  beforeSeq = Infinity,
): WorldAtStart {
  const { entries, records } = source
  const entryPositions = new Map(entries.map((e) => [e.id, e.position]))
  const played = writtenInPlay(source, beginning)
  const { state } = planReversal({
    state: { ...world, items: [], storyBeats: [], timeTracker: null },
    records: records.filter((r) => r.seq < beforeSeq && played(r)),
    late: records.filter(
      (r): r is WorldStateChangeRecord =>
        r.kind === 'change' && r.seq > beforeSeq && entryPositions.has(r.entryId) && !played(r),
    ),
    entryPositions,
    keep: KEEP_NONE,
  })
  return state
}

/**
 * `characters` with exactly one protagonist. An unrecorded swap leaves none or two once the recorded
 * changes are undone; the current protagonist then stands, and any other takes its current
 * relationship.
 */
function withOneProtagonist(characters: Character[], current: Character[]): Character[] {
  if (characters.filter((c) => c.relationship === 'self' && !c.deleted).length === 1) {
    return characters
  }
  const protagonist = current.find((c) => c.relationship === 'self')
  if (!protagonist) return characters
  const relationships = new Map(current.map((c) => [c.id, c.relationship]))
  const cast = characters.map((c) =>
    c.id === protagonist.id || c.relationship === 'self'
      ? { ...c, relationship: relationships.get(c.id) ?? null }
      : c,
  )
  return cast.some((c) => c.id === protagonist.id) ? cast : [protagonist, ...cast]
}

/** The earliest checkpoint of the main branch's own state, with its place in the write order. */
function earliestCheckpoint({ entries, checkpoints, marks }: StoryTemplateSource) {
  const positions = new Map(entries.map((e) => [e.id, e.position]))
  const seqs = new Map(marks.map((m) => [m.id, m.seq]))
  return checkpoints
    .flatMap((checkpoint) => {
      const position = positions.get(checkpoint.lastEntryId)
      const seq = seqs.get(markId('checkpoint', checkpoint.id))
      return position === undefined || seq === undefined ? [] : [{ checkpoint, position, seq }]
    })
    .toSorted((a, b) => a.position - b.position || a.seq - b.seq)
    .at(0)
}

/**
 * The world as the story began. Without a start checkpoint, a played story's is worked back to
 * from its earliest checkpoint, or its current rows: recorded changes are undone and what play
 * added is left out. Unrecorded changes to the remaining rows cannot be told apart.
 */
function worldAtStart(source: StoryTemplateSource, beginning: Beginning): WorldAtStart {
  const { played, checkpoint } = beginning
  const { characters, locations, lorebookEntries } = source
  const current: WorldAtStart = { characters, locations, lorebookEntries }
  if (!played && !checkpoint) return current

  const withoutAdded = (world: WorldAtStart): WorldAtStart => {
    const fromStart = (row: Character | Location) => row.metadata?.source !== 'classifier'
    return {
      characters: withOneProtagonist(world.characters.filter(fromStart), characters),
      locations: world.locations.filter(fromStart),
      lorebookEntries: world.lorebookEntries.filter((e) => e.createdBy !== 'ai'),
    }
  }
  const fromLive = () => withoutAdded(undoPlay(current, source, beginning))
  // A checkpoint from before lorebooks were captured has none to give.
  if (checkpoint) {
    return {
      characters: checkpoint.charactersSnapshot,
      locations: checkpoint.locationsSnapshot,
      lorebookEntries:
        checkpoint.lorebookEntriesSnapshot ??
        (played ? fromLive().lorebookEntries : lorebookEntries),
    }
  }

  const earliest = earliestCheckpoint(source)
  if (!earliest) return fromLive()
  const { charactersSnapshot, locationsSnapshot, lorebookEntriesSnapshot } = earliest.checkpoint
  // Portraits are not recorded, so one given after the checkpoint is only on the current row.
  const portraits = new Map(characters.map((c) => [c.id, c.portrait]))
  const saved = undoPlay(
    {
      characters: charactersSnapshot.map((c) => ({
        ...c,
        portrait: c.portrait ?? portraits.get(c.id) ?? null,
      })),
      locations: locationsSnapshot,
      lorebookEntries: lorebookEntriesSnapshot ?? [],
    },
    source,
    beginning,
    earliest.seq,
  )
  const start = withoutAdded(saved)
  return lorebookEntriesSnapshot ? start : { ...start, lorebookEntries: fromLive().lorebookEntries }
}

function startingLocation(
  locations: Location[],
  { played, checkpoint }: Beginning,
): StoryTemplate['startingLocation'] {
  // Without a start checkpoint, `current` can be wherever play has moved the scene.
  const created =
    played && !checkpoint ? locations.find((l) => l.metadata?.source === OPENING_SOURCE) : undefined
  const location = created ?? locations.find((l) => l.current) ?? locations.at(0)
  return location ? { name: location.name, description: location.description ?? '' } : null
}

function openingStart(
  story: Story,
  opening: StoryEntry,
  { anchor, played, checkpoint }: Beginning,
): TimeTracker | null {
  const written = opening.metadata?.timeStart ?? null
  if (anchor?.id !== opening.id) return written
  // A clock edit made before the first turn is not on the entry: its checkpoint holds it, or,
  // with none yet, the story does.
  if (checkpoint) return checkpoint.timeTrackerSnapshot ?? written
  return played ? written : (story.timeTracker ?? written)
}

function toTemplateCharacter(character: Character): TemplateCharacter {
  return {
    name: character.name,
    description: character.description ?? '',
    relationship: character.relationship ?? '',
    traits: [...character.traits],
    visualDescriptors: { ...character.visualDescriptors },
    // A row restored from a record has none.
    portrait: character.portrait ?? null,
  }
}

function toImportedEntry(entry: Entry): LorebookImportExport.ImportedEntry {
  return {
    name: entry.name,
    type: entry.type,
    description: entry.description,
    keywords: [...entry.injection.keywords],
    aliases: [...entry.aliases],
    aliasesStated: true,
    injectionMode: entry.injection.mode,
    priority: entry.injection.priority,
    hiddenInfo: entry.hiddenInfo,
    loreManagementBlacklisted: entry.loreManagementBlacklisted,
  }
}

export function buildStoryTemplate(source: StoryTemplateSource): StoryTemplate {
  const { story, entries } = source
  const beginning = findBeginning(source)
  const world = worldAtStart(source, beginning)
  const characters = world.characters.filter((c) => !c.deleted && c.name)
  const protagonist = characters.find((c) => c.relationship === 'self')
  const opening = entries.find((entry) => entry.type === 'narration' && wroteStart(entry))

  return {
    sourceTitle: story.title,
    title: `${story.title} (Copy)`,
    mode: story.mode,
    genre: story.genre ?? '',
    setting: story.description ?? '',
    settings: { ...story.settings },
    protagonist: protagonist ? toTemplateCharacter(protagonist) : null,
    characters: characters.filter((c) => c !== protagonist).map(toTemplateCharacter),
    lorebookEntries: world.lorebookEntries.filter((e) => !e.deleted).map(toImportedEntry),
    startingLocation: startingLocation(
      world.locations.filter((l) => !l.deleted),
      beginning,
    ),
    opening: opening
      ? { text: opening.content, start: openingStart(story, opening, beginning) }
      : null,
    packId: source.packId,
    variables: { ...source.variables },
  }
}

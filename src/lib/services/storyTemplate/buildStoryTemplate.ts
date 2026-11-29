import type {
  Character,
  Checkpoint,
  Entry,
  Location,
  Story,
  StoryEntry,
  StorySettings,
  TimeTracker,
} from '#lib/types/index.ts'
import type { LorebookImportExport } from '#lib/services/lorebookImportExport/index.ts'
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
  packId: string
  variables: Record<string, string> | null
}

interface WorldAtStart {
  characters: Character[]
  locations: Location[]
  lorebookEntries: Entry[]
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
  const firstTurn = entries.findIndex((entry) => !isStoryStartEntry(entry))
  const played = firstTurn !== -1
  const anchor = (played ? entries.slice(0, firstTurn) : entries).at(-1)
  const checkpoint = checkpoints
    .filter((c) => c.lastEntryId === anchor?.id)
    .toSorted((a, b) => a.createdAt - b.createdAt)
    .at(0)
  return { anchor, played, checkpoint }
}

/**
 * The world as the story began. Without a start checkpoint, a played story's current rows stand in,
 * less what play added; changes play made to the remaining rows cannot be told apart.
 */
function worldAtStart(
  source: StoryTemplateSource,
  { played, checkpoint }: Beginning,
): WorldAtStart {
  const fromStart = (row: Character | Location) => !played || row.metadata?.source !== 'classifier'
  const current: WorldAtStart = {
    characters: source.characters.filter(fromStart),
    locations: source.locations.filter(fromStart),
    lorebookEntries: source.lorebookEntries.filter((e) => !played || e.createdBy !== 'ai'),
  }
  if (!checkpoint) return current
  return {
    characters: checkpoint.charactersSnapshot,
    locations: checkpoint.locationsSnapshot,
    // A checkpoint from before lorebooks were captured has none to give.
    lorebookEntries: checkpoint.lorebookEntriesSnapshot ?? current.lorebookEntries,
  }
}

function startingLocation(
  locations: Location[],
  { played, checkpoint }: Beginning,
): StoryTemplate['startingLocation'] {
  // In a played story's current rows, `current` is wherever play has moved the scene.
  const created =
    played && !checkpoint ? locations.find((l) => l.metadata?.source === OPENING_SOURCE) : undefined
  const location = created ?? locations.find((l) => l.current) ?? locations.at(0)
  return location ? { name: location.name, description: location.description ?? '' } : null
}

/** A narration creation or a chat import wrote; a turn's is not an opening. */
function isOpening(entry: StoryEntry): boolean {
  // Older versions marked the opening of a story made from a built-in template this way.
  const legacy = entry.metadata?.source === 'template'
  return entry.type === 'narration' && (legacy || isStoryStartEntry(entry))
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
    portrait: character.portrait,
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
  const opening = entries.find(isOpening)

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

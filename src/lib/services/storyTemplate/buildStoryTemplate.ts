import type {
  Character,
  Checkpoint,
  Entry,
  Location,
  Story,
  StoryEntry,
  StorySettings,
  TimeTracker,
  VisualDescriptors,
} from '#lib/types/index.ts'
import type { LorebookImportExport } from '#lib/services/lorebookImportExport/index.ts'
import { isStoryStartEntry } from '#lib/utils/storyEntries.ts'

export interface TemplateCharacter {
  name: string
  description: string
  relationship: string
  traits: string[]
  visualDescriptors: VisualDescriptors
  portrait: string | null
}

/** What an existing story hands the setup wizard to start a new one from. */
export interface StoryTemplate {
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
  packId: string | null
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
  packId: string | null
  variables: Record<string, string> | null
}

interface WorldAtStart {
  characters: Character[]
  locations: Location[]
  lorebookEntries: Entry[]
}

/** The earliest checkpoint on the last entry that creation or a chat import wrote. */
function startCheckpoint(entries: StoryEntry[], checkpoints: Checkpoint[]): Checkpoint | undefined {
  const firstTurn = entries.findIndex((entry) => !isStoryStartEntry(entry))
  const startEntries = firstTurn === -1 ? entries : entries.slice(0, firstTurn)
  const anchor = startEntries.at(-1)
  if (!anchor) return undefined
  return checkpoints
    .filter((checkpoint) => checkpoint.lastEntryId === anchor.id)
    .toSorted((a, b) => a.createdAt - b.createdAt)
    .at(0)
}

/**
 * The world as the story began. Without a start checkpoint, a played story's current rows stand in,
 * less what play added; changes play made to the remaining rows cannot be told apart.
 */
function worldAtStart(
  source: StoryTemplateSource,
  checkpoint: Checkpoint | undefined,
): WorldAtStart {
  const played = source.entries.some((entry) => !isStoryStartEntry(entry))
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
  const checkpoint = startCheckpoint(entries, source.checkpoints)
  const world = worldAtStart(source, checkpoint)
  const characters = world.characters.filter((c) => !c.deleted && c.name)
  const protagonist = characters.find((c) => c.relationship === 'self')
  const locations = world.locations.filter((l) => !l.deleted)
  const location = locations.find((l) => l.current) ?? locations.at(0)
  const opening = entries.find((entry) => entry.type === 'narration')

  // A checkpoint on the opening holds any clock edit made before the first turn.
  const editedStart =
    checkpoint && checkpoint.lastEntryId === opening?.id ? checkpoint.timeTrackerSnapshot : null

  return {
    title: `${story.title} (Copy)`,
    mode: story.mode,
    genre: story.genre ?? '',
    setting: story.description ?? '',
    settings: { ...story.settings },
    protagonist: protagonist ? toTemplateCharacter(protagonist) : null,
    characters: characters.filter((c) => c !== protagonist).map(toTemplateCharacter),
    lorebookEntries: world.lorebookEntries.filter((e) => !e.deleted).map(toImportedEntry),
    startingLocation: location
      ? { name: location.name, description: location.description ?? '' }
      : null,
    opening: opening
      ? { text: opening.content, start: editedStart ?? opening.metadata?.timeStart ?? null }
      : null,
    packId: source.packId,
    variables: { ...source.variables },
  }
}

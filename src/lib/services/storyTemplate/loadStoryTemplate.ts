import { database } from '#lib/services/database.ts'
import { DEFAULT_PACK_ID } from '#lib/services/packs/index.ts'
import { buildStoryTemplate, type StoryTemplate } from './buildStoryTemplate'

export async function loadStoryTemplate(storyId: string): Promise<StoryTemplate> {
  const story = await database.getStory(storyId)
  if (!story) throw new Error('Story not found')
  const [
    entries,
    checkpoints,
    characters,
    locations,
    lorebookEntries,
    records,
    marks,
    packId,
    variables,
  ] = await Promise.all([
    database.getStoryEntriesForBranch(storyId, null),
    database.getCheckpoints(storyId),
    database.getCharactersForBranch(storyId, null),
    database.getLocationsForBranch(storyId, null),
    database.getEntriesForBranch(storyId, null),
    database.getWorldStateRecords(storyId, [null], ['change', 'header']),
    database.getWorldStateMarks(storyId, [null]),
    database.getStoryPackId(storyId),
    database.getStoryCustomVariables(storyId),
  ])
  return buildStoryTemplate({
    story,
    entries,
    checkpoints,
    characters,
    locations,
    lorebookEntries,
    records,
    marks,
    packId: packId ?? DEFAULT_PACK_ID,
    variables,
  })
}

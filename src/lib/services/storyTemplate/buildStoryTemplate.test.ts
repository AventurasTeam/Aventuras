import { describe, expect, it } from 'vitest'
import type { Character, Checkpoint, Entry, Location, Story, StoryEntry } from '#lib/types/index.ts'
import { buildStoryTemplate, type StoryTemplateSource } from './buildStoryTemplate'

const time = (hours: number) => ({ years: 0, days: 0, hours, minutes: 0 })

const opening = {
  id: 'opening',
  type: 'narration',
  content: 'The gate stands open.',
  metadata: { source: 'wizard', timeStart: time(8) },
} as StoryEntry

const action = { id: 'action', type: 'user_action', content: 'Enter', metadata: null } as StoryEntry

function character(name: string, extra: Partial<Character> = {}): Character {
  return {
    name,
    description: null,
    relationship: null,
    traits: [],
    visualDescriptors: {},
    portrait: null,
    metadata: { source: 'wizard' },
    ...extra,
  } as Character
}

function lore(name: string, extra: Partial<Entry> = {}): Entry {
  return {
    name,
    type: 'concept',
    description: '',
    hiddenInfo: null,
    aliases: [],
    injection: { mode: 'keyword', keywords: ['word'], priority: 0 },
    createdBy: 'import',
    loreManagementBlacklisted: false,
    ...extra,
  } as Entry
}

function checkpoint(extra: Partial<Checkpoint> = {}): Checkpoint {
  return {
    lastEntryId: 'opening',
    createdAt: 1,
    charactersSnapshot: [character('Ada', { relationship: 'self' })],
    locationsSnapshot: [],
    lorebookEntriesSnapshot: [lore('Old Law')],
    timeTrackerSnapshot: null,
    ...extra,
  } as Checkpoint
}

function source(extra: Partial<StoryTemplateSource> = {}): StoryTemplateSource {
  return {
    story: { title: 'Gate', mode: 'adventure', genre: null, settings: null } as Story,
    entries: [opening, action],
    checkpoints: [],
    characters: [
      character('Ada', { relationship: 'self' }),
      character('Bram'),
      character('Stranger', { metadata: { source: 'classifier' } }),
    ],
    locations: [],
    lorebookEntries: [lore('Old Law'), lore('New Rumour', { createdBy: 'ai' })],
    packId: 'default-pack',
    variables: null,
    ...extra,
  }
}

describe('buildStoryTemplate', () => {
  it('takes the world from the start checkpoint', () => {
    const template = buildStoryTemplate(source({ checkpoints: [checkpoint()] }))

    expect(template.protagonist?.name).toBe('Ada')
    expect(template.characters).toEqual([])
    expect(template.lorebookEntries.map((e) => e.name)).toEqual(['Old Law'])
  })

  it('ignores a checkpoint taken during play', () => {
    const later = checkpoint({ lastEntryId: 'action', charactersSnapshot: [] })
    const template = buildStoryTemplate(source({ checkpoints: [later] }))

    expect(template.protagonist?.name).toBe('Ada')
  })

  it('leaves out what play added when there is no start checkpoint', () => {
    const template = buildStoryTemplate(source())

    expect(template.characters.map((c) => c.name)).toEqual(['Bram'])
    expect(template.lorebookEntries.map((e) => e.name)).toEqual(['Old Law'])
  })

  it('keeps every row of a story that was never played', () => {
    const template = buildStoryTemplate(source({ entries: [opening] }))

    expect(template.characters.map((c) => c.name)).toEqual(['Bram', 'Stranger'])
    expect(template.lorebookEntries).toHaveLength(2)
  })

  it('starts at the clock the opening checkpoint saved', () => {
    const edited = checkpoint({ timeTrackerSnapshot: time(21) })

    expect(buildStoryTemplate(source()).opening?.start).toEqual(time(8))
    expect(buildStoryTemplate(source({ checkpoints: [edited] })).opening?.start).toEqual(time(21))
  })

  it('reads a clock edit off an unplayed story without a checkpoint', () => {
    const story = { title: 'Gate', mode: 'adventure', timeTracker: time(21) } as Story

    expect(buildStoryTemplate(source({ story, entries: [opening] })).opening?.start).toEqual(
      time(21),
    )
    expect(buildStoryTemplate(source({ story })).opening?.start).toEqual(time(8))
  })

  it('starts where creation put the scene, not where play moved it', () => {
    const locations = [
      { name: 'Harbour', current: false, metadata: { source: 'wizard' } },
      { name: 'Cellar', current: true, metadata: null },
    ] as unknown as Location[]

    expect(buildStoryTemplate(source({ locations })).startingLocation?.name).toBe('Harbour')
    expect(
      buildStoryTemplate(source({ locations, entries: [opening] })).startingLocation?.name,
    ).toBe('Cellar')
  })

  it('takes no opening from a turn when the opening was deleted', () => {
    const reply = { id: 'reply', type: 'narration', content: 'You enter.', metadata: null }
    const entries = [action, reply as StoryEntry]

    expect(buildStoryTemplate(source({ entries })).opening).toBeNull()
  })

  it('treats the opening an older built-in template wrote as the start', () => {
    const legacy = { ...opening, metadata: { source: 'template' } }
    const saved = checkpoint({
      charactersSnapshot: [character('Cato')],
      timeTrackerSnapshot: time(21),
    })
    const template = buildStoryTemplate(source({ entries: [legacy, action], checkpoints: [saved] }))

    expect(template.characters.map((c) => c.name)).toEqual(['Cato'])
    expect(template.opening).toEqual({ text: 'The gate stands open.', start: time(21) })
  })

  it('marks an entry without aliases as stating that', () => {
    expect(buildStoryTemplate(source()).lorebookEntries[0]).toMatchObject({
      aliases: [],
      aliasesStated: true,
    })
  })
})

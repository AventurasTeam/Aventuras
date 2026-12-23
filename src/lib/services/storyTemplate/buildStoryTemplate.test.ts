import { describe, expect, it } from 'vitest'
import type {
  Character,
  Checkpoint,
  Entry,
  Location,
  Story,
  StoryEntry,
  WorldStateChangeRecord,
  WorldStateHeaderRecord,
  WorldStateMark,
} from '#lib/types/index.ts'
import { markId } from '#lib/services/stateTracking/index.ts'
import { buildStoryTemplate, type StoryTemplateSource } from './buildStoryTemplate'

const time = (hours: number) => ({ years: 0, days: 0, hours, minutes: 0 })

const opening = {
  id: 'opening',
  position: 0,
  type: 'narration',
  content: 'The gate stands open.',
  metadata: { source: 'wizard', timeStart: time(8) },
} as StoryEntry

const action = {
  id: 'action',
  position: 1,
  type: 'user_action',
  content: 'Enter',
  metadata: null,
} as StoryEntry

const reply = {
  id: 'reply',
  position: 2,
  type: 'narration',
  content: 'You enter.',
  metadata: null,
} as StoryEntry

function character(name: string, extra: Partial<Character> = {}): Character {
  return {
    id: name,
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

function change(seq: number, extra: Partial<WorldStateChangeRecord>): WorldStateChangeRecord {
  return {
    id: `r${seq}`,
    kind: 'change',
    seq,
    entryId: 'reply',
    origin: 'classifier',
    entityType: 'character',
    entityId: 'Bram',
    op: 'update',
    before: null,
    after: null,
    ...extra,
  } as WorldStateChangeRecord
}

function lore(name: string, extra: Partial<Entry> = {}): Entry {
  return {
    id: name,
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
    records: [],
    marks: [],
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

  it('prefers the start checkpoint to one taken during play', () => {
    const later = checkpoint({ lastEntryId: 'action', charactersSnapshot: [] })
    const template = buildStoryTemplate(source({ checkpoints: [later, checkpoint()] }))

    expect(template.protagonist?.name).toBe('Ada')
  })

  describe('without a start checkpoint', () => {
    const entries = [opening, action, reply]
    const friend = [character('Bram', { relationship: 'friend' })]
    const later = checkpoint({
      id: 'later',
      lastEntryId: 'reply',
      charactersSnapshot: [
        character('Bram', { relationship: 'acquaintance' }),
        character('Stranger', { metadata: { source: 'classifier' } }),
      ],
    })
    const mark = { id: markId('checkpoint', 'later'), seq: 5 } as WorldStateMark
    const relationship = (template: ReturnType<typeof buildStoryTemplate>) =>
      template.characters.map((c) => [c.name, c.relationship]).toSorted()

    it('undoes the recorded changes, back to the first', () => {
      const records = [
        change(2, { before: { relationship: 'stranger' } }),
        change(3, { origin: 'manual', before: { relationship: 'ally' } }),
      ]
      const template = buildStoryTemplate(source({ entries, characters: friend, records }))

      expect(relationship(template)).toEqual([['Bram', 'stranger']])
    })

    it('keeps an edit made before the first turn', () => {
      const records = [
        change(1, { entryId: 'opening', origin: 'manual', before: { relationship: 'enemy' } }),
        change(2, { before: { relationship: 'stranger' } }),
      ]
      const template = buildStoryTemplate(source({ entries, characters: friend, records }))

      expect(relationship(template)).toEqual([['Bram', 'stranger']])
    })

    it('brings back a character play deleted', () => {
      const { portrait: _, ...before } = character('Bram', { relationship: 'stranger' })
      const records = [change(2, { op: 'delete', before })]
      const template = buildStoryTemplate(source({ entries, characters: [], records }))

      expect(template.characters).toMatchObject([{ name: 'Bram', portrait: null }])
    })

    it('starts from the earliest checkpoint rather than the current rows', () => {
      const template = buildStoryTemplate(
        source({ entries, characters: friend, checkpoints: [later], marks: [mark] }),
      )

      expect(relationship(template)).toEqual([['Bram', 'acquaintance']])
    })

    it('undoes only what a checkpoint already held', () => {
      const records = [
        change(4, { before: { relationship: 'stranger' } }),
        change(6, { before: { description: 'Only in the live rows' } }),
      ]
      const template = buildStoryTemplate(
        source({ entries, characters: friend, checkpoints: [later], marks: [mark], records }),
      )

      expect(template.characters).toMatchObject([
        { name: 'Bram', relationship: 'stranger', description: '' },
      ])
    })

    it("applies the beginning's own changes written after the checkpoint", () => {
      const records = [
        change(6, {
          entryId: 'opening',
          origin: 'tidy',
          entityType: 'lorebook_entry',
          entityId: 'Old Law',
          before: { description: '' },
          after: { description: 'Tidied' },
        }),
        change(7, { origin: 'manual', after: { relationship: 'friend' } }),
      ]
      const template = buildStoryTemplate(
        source({ entries, characters: friend, checkpoints: [later], marks: [mark], records }),
      )

      expect(template.lorebookEntries).toMatchObject([{ name: 'Old Law', description: 'Tidied' }])
      expect(relationship(template)).toEqual([['Bram', 'acquaintance']])
    })

    // The late change was written over what play had put there, so its text may carry play with it.
    it('drops a late change to a field play had already changed', () => {
      const records = [
        change(4, { before: { description: 'As written' }, after: null }),
        change(6, {
          entryId: 'opening',
          origin: 'manual',
          before: { description: 'Changed in play' },
          after: { description: 'Changed in play, then edited' },
        }),
      ]
      const characters = [character('Bram', { description: 'Changed in play, then edited' })]
      const fromRows = source({ entries, characters, records })
      const fromCheckpoint = { ...fromRows, checkpoints: [later], marks: [mark] }

      for (const from of [fromRows, fromCheckpoint]) {
        expect(buildStoryTemplate(from).characters).toMatchObject([{ description: 'As written' }])
      }
    })

    it("keeps the checkpoint's portrait, and takes the current one where it has none", () => {
      const names = ['Bram', 'Cato']
      const saved = checkpoint({
        id: 'later',
        lastEntryId: 'reply',
        charactersSnapshot: [character('Bram', { portrait: 'old' }), character('Cato')],
      })
      const template = buildStoryTemplate(
        source({
          entries,
          characters: names.map((name) => character(name, { portrait: 'new' })),
          checkpoints: [saved],
          marks: [mark],
        }),
      )

      expect(template.characters.map((c) => c.portrait)).toEqual(['old', 'new'])
    })

    it('keeps the current protagonist when an unrecorded swap leaves none', () => {
      const characters = [
        character('Ada', { relationship: 'friend' }),
        character('Bram', { relationship: 'self' }),
      ]
      const records = [change(2, { before: { relationship: 'stranger' } })]
      const template = buildStoryTemplate(source({ entries, characters, records }))

      expect(template.protagonist?.name).toBe('Bram')
      expect(relationship(template)).toEqual([['Ada', 'friend']])
    })

    it('keeps the current protagonist when an unrecorded swap leaves two', () => {
      const characters = [
        character('Ada', { relationship: 'rival' }),
        character('Bram', { relationship: 'ally' }),
        character('Cato', { relationship: 'self' }),
      ]
      const records = [
        change(2, { origin: 'manual', entityId: 'Ada', before: { relationship: 'self' } }),
        change(3, { origin: 'manual', before: { relationship: 'stranger' } }),
      ]
      const template = buildStoryTemplate(source({ entries, characters, records }))

      expect(template.protagonist?.name).toBe('Cato')
      expect(relationship(template)).toEqual([
        ['Ada', 'rival'],
        ['Bram', 'stranger'],
      ])
    })

    it('goes back to the first protagonist when every swap was recorded', () => {
      const characters = [
        character('Ada', { relationship: 'rival' }),
        character('Bram', { relationship: 'self' }),
      ]
      const records = [
        change(2, { origin: 'manual', before: { relationship: 'stranger' } }),
        change(3, { origin: 'manual', entityId: 'Ada', before: { relationship: 'self' } }),
      ]
      const template = buildStoryTemplate(source({ entries, characters, records }))

      expect(template.protagonist?.name).toBe('Ada')
      expect(relationship(template)).toEqual([['Bram', 'stranger']])
    })

    it('keeps edits made before the first turn when the opening was deleted', () => {
      const manual = { origin: 'manual', entryId: 'action' } as const
      const characters = [
        character('Bram', { relationship: 'friend' }),
        character('Cato', { description: 'Edited in play' }),
      ]
      const records = [
        change(1, { ...manual, before: { relationship: 'enemy' } }),
        change(2, { ...manual, entityId: 'Cato', op: 'create' }),
        change(3, { ...manual, entityId: 'Dov', op: 'delete', before: { ...character('Dov') } }),
        change(4, { before: { relationship: 'stranger' } }),
        change(5, { origin: 'manual', entityId: 'Cato', before: { description: 'Written' } }),
      ]
      const template = buildStoryTemplate(source({ entries: [action, reply], characters, records }))

      expect(relationship(template)).toEqual([
        ['Bram', 'stranger'],
        ['Cato', ''],
      ])
      expect(template.characters.find((c) => c.name === 'Cato')?.description).toBe('Written')
    })

    it('undoes an edit made in play on the narration left first', () => {
      const header = { id: 'h', kind: 'header', seq: 2, entryId: 'reply' } as WorldStateHeaderRecord
      const records = [
        change(1, { origin: 'manual', before: { description: 'Before the edit' } }),
        header,
        change(3, { origin: 'manual', before: { relationship: 'stranger' } }),
      ]
      const characters = [character('Bram', { relationship: 'friend', description: 'Edited' })]
      const template = buildStoryTemplate(source({ entries: [reply], characters, records }))

      expect(template.characters).toMatchObject([
        { relationship: 'stranger', description: 'Edited' },
      ])
    })

    it('does not use a checkpoint without a mark', () => {
      const template = buildStoryTemplate(
        source({ entries, characters: friend, checkpoints: [later] }),
      )

      expect(relationship(template)).toEqual([['Bram', 'friend']])
    })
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
    const entries = [action, reply]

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

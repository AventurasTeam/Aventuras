import { describe, expect, it } from 'vitest'

import type { BranchLeadRead } from '@/hooks/use-branch-lead'
import type { Entity } from '@/lib/db'
import { i18n } from '@/lib/i18n'
import type { WizardPreset } from '@/lib/wizard'

import {
  definitionDirtyFields,
  definitionDirtyKeys,
  definitionFlaggedChanges,
  definitionPatch,
  leadSaveRefusal,
  pickReplacesTyping,
  savesSameDefinition,
  toDefinitionDraft,
  type DefinitionDraft,
  type DefinitionEdits,
  type DefinitionKey,
} from './definition-draft'
import type { FlaggedChange } from './flagged-fields'

const STORED: DefinitionDraft = {
  mode: 'creative',
  narration: 'third',
  genre: { label: 'Noir', promptBody: 'Rain, debt, and bad options.' },
  tone: { label: 'Bleak', promptBody: 'Nobody gets a clean win.' },
  setting: 'A harbour city.\n\nIt never dried out.',
}

describe('toDefinitionDraft', () => {
  it('takes the five fields the tab edits and leaves the calendar', () => {
    expect(
      toDefinitionDraft({
        ...STORED,
        calendarSystemId: 'gregorian',
        worldTimeOrigin: { year: 1948 },
      }),
    ).toStrictEqual({
      mode: 'creative',
      narration: 'third',
      genre: { label: 'Noir', promptBody: 'Rain, debt, and bad options.' },
      tone: { label: 'Bleak', promptBody: 'Nobody gets a clean win.' },
      setting: 'A harbour city.\n\nIt never dried out.',
    })
  })
})

describe('definitionPatch', () => {
  it('carries the held keys alone', () => {
    expect(definitionPatch({ mode: 'adventure' })).toStrictEqual({ mode: 'adventure' })
    expect(definitionPatch({ narration: 'first', setting: 'A moon.' })).toStrictEqual({
      narration: 'first',
      setting: 'A moon.',
    })
    expect(definitionPatch({})).toStrictEqual({})
  })

  it('trims the text at its outer edges and keeps the paragraphs inside', () => {
    expect(
      definitionPatch({
        genre: { label: ' Heist ', promptBody: '\nA plan.\n\n  A crew.\n' },
        tone: { label: 'Wry\t', promptBody: '  Dry.' },
        setting: '  A moon.\n\nA dome.  ',
      }),
    ).toStrictEqual({
      genre: { label: 'Heist', promptBody: 'A plan.\n\n  A crew.' },
      tone: { label: 'Wry', promptBody: 'Dry.' },
      setting: 'A moon.\n\nA dome.',
    })
  })
})

describe('definitionDirtyKeys', () => {
  const SPACED: DefinitionEdits = {
    genre: { label: ' Noir ', promptBody: 'Rain, debt, and bad options.\n' },
    tone: { label: 'Bleak', promptBody: '\n Nobody gets a clean win.' },
    setting: 'A harbour city.\n\nIt never dried out.  ',
  }

  it('reads an edit that would save what is stored as clean', () => {
    expect(definitionDirtyKeys(SPACED, STORED)).toEqual([])
    expect(savesSameDefinition('genre', SPACED, STORED)).toBe(true)
    expect(savesSameDefinition('tone', SPACED, STORED)).toBe(true)
    expect(savesSameDefinition('setting', SPACED, STORED)).toBe(true)
    expect(definitionDirtyKeys({ mode: 'creative', narration: 'third' }, STORED)).toEqual([])
  })

  it('trims the stored side before it compares', () => {
    const PADDED: DefinitionDraft = {
      ...STORED,
      setting: '  A harbour city.\n\nIt never dried out.\n',
    }
    expect(
      savesSameDefinition('setting', { setting: 'A harbour city.\n\nIt never dried out.' }, PADDED),
    ).toBe(true)
  })

  it.each<[string, DefinitionEdits, string[]]>([
    ['a mode', { mode: 'adventure' }, ['mode']],
    ['a narration', { narration: 'second' }, ['narration']],
    [
      'a genre label alone',
      { genre: { label: 'noir', promptBody: 'Rain, debt, and bad options.' } },
      ['genre'],
    ],
    ['an emptied tone', { tone: { label: '', promptBody: '' } }, ['tone']],
    [
      'a paragraph break taken out',
      { setting: 'A harbour city. It never dried out.' },
      ['setting'],
    ],
  ])('reads %s as an edit', (_name, edits, keys) => {
    expect(definitionDirtyKeys(edits, STORED)).toEqual(keys)
  })
})

describe('definitionDirtyFields', () => {
  it("labels the dirty keys in the tab's order, whichever was edited first", () => {
    const edits: DefinitionEdits = {
      setting: 'A moon.',
      tone: { label: 'Wry', promptBody: 'Dry.' },
      genre: { label: 'Heist', promptBody: 'A plan.' },
      narration: 'first',
      mode: 'adventure',
    }

    expect(definitionDirtyFields(definitionDirtyKeys(edits, STORED))).toEqual([
      'mode',
      'narration',
      'genre',
      'tone',
      'setting',
    ])
  })

  it('reads each label from the copy, not from the key', () => {
    const original = String(i18n.getResource('en', 'storySettings', 'generation.field.genre'))
    i18n.addResource('en', 'storySettings', 'generation.field.genre', 'Genre of the story')
    try {
      expect(definitionDirtyFields(['genre', 'mode'])).toEqual(['Genre of the story', 'mode'])
    } finally {
      i18n.addResource('en', 'storySettings', 'generation.field.genre', original)
    }
  })
})

describe('definitionFlaggedChanges', () => {
  it.each<[string, DefinitionKey, FlaggedChange[]]>([
    ['narration', 'narration', [{ key: 'narration' }]],
    ['mode', 'mode', [{ key: 'mode', to: 'adventure' }]],
  ])('flags %s on its own', (_name, key, changes) => {
    expect(
      definitionFlaggedChanges([key], { ...STORED, mode: 'adventure', narration: 'first' }),
    ).toEqual(changes)
  })

  it('flags mode, by what the draft makes it, and narration', () => {
    expect(
      definitionFlaggedChanges(['mode', 'narration', 'genre'], {
        ...STORED,
        mode: 'adventure',
        narration: 'first',
      }),
    ).toEqual([{ key: 'mode', to: 'adventure' }, { key: 'narration' }])
  })

  it('leaves the story content out', () => {
    expect(definitionFlaggedChanges(['genre', 'tone', 'setting'], STORED)).toEqual([])
  })
})

describe('leadSaveRefusal', () => {
  type Read = Pick<BranchLeadRead, 'status' | 'lead'>
  const NO_LEAD: Read = { status: 'ready', lead: null }
  const WITH_LEAD: Read = { status: 'ready', lead: { id: 'char_mira' } as Entity }
  const ADVENTURE: DefinitionDraft = { ...STORED, mode: 'adventure' }

  it.each<[string, DefinitionDraft, DefinitionDraft, Read]>([
    ['a switch to adventure', STORED, ADVENTURE, NO_LEAD],
    ['a switch to first person', STORED, { ...STORED, narration: 'first' }, NO_LEAD],
  ])('refuses %s on a branch with no lead', (_name, stored, draft, read) => {
    expect(leadSaveRefusal(stored, draft, read)).toBe(true)
  })

  it.each<[string, DefinitionDraft, DefinitionDraft, Read]>([
    ['the branch has a lead', STORED, ADVENTURE, WITH_LEAD],
    ['the read is pending', STORED, ADVENTURE, { status: 'pending', lead: null }],
    ['the read failed', STORED, ADVENTURE, { status: 'failed', lead: null }],
    [
      'the story needed one already',
      { ...ADVENTURE, narration: 'first' },
      { ...ADVENTURE, narration: 'second' },
      NO_LEAD,
    ],
    ['the draft is back at the stored mode', STORED, { ...STORED }, NO_LEAD],
  ])('lets the save go when %s', (_name, stored, draft, read) => {
    expect(leadSaveRefusal(stored, draft, read)).toBe(false)
  })
})

describe('pickReplacesTyping', () => {
  const PRESETS: readonly WizardPreset[] = [
    { id: 'heist', displayName: 'Heist', tagline: 'One job.', promptBody: 'A plan, then a crew.' },
    { id: 'gothic', displayName: 'Gothic', tagline: 'Old houses.', promptBody: 'Damp and dread.' },
  ]
  type Labeled = DefinitionDraft['genre']

  it.each<[string, Labeled]>([
    ['the stored text', { label: 'Noir', promptBody: 'Rain, debt, and bad options.' }],
    [
      'the stored text with a space after it',
      { label: 'Noir ', promptBody: 'Rain, debt, and bad options.' },
    ],
    ['a blank field', { label: '', promptBody: '' }],
    ['a field of spaces', { label: '  ', promptBody: '\n' }],
    ["a preset's own text", { label: 'Gothic', promptBody: 'Damp and dread.' }],
  ])('is false over %s', (_name, current) => {
    expect(pickReplacesTyping(current, STORED.genre, PRESETS)).toBe(false)
  })

  it.each<[string, Labeled]>([
    ["a preset's text, edited", { label: 'Gothic', promptBody: 'Damp and dread, and bats.' }],
    [
      "a preset's prose under a label of one's own",
      { label: 'Mine', promptBody: 'Damp and dread.' },
    ],
    ['a label typed over blank prose', { label: 'Solarpunk', promptBody: '' }],
    ['the stored text with more typed', { label: 'Noir', promptBody: 'Rain, debt, and dogs.' }],
  ])('is true over %s', (_name, current) => {
    expect(pickReplacesTyping(current, STORED.genre, PRESETS)).toBe(true)
  })

  it('compares the stored text trimmed, as it compares the field', () => {
    const PADDED: Labeled = { label: ' Noir ', promptBody: '\nRain, debt, and bad options.\n' }
    expect(
      pickReplacesTyping(
        { label: 'Noir', promptBody: 'Rain, debt, and bad options.' },
        PADDED,
        PRESETS,
      ),
    ).toBe(false)
  })
})

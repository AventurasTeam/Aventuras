import { describe, expect, it } from 'vitest'

import type { Lore } from '@/lib/db'

import { WORLD_ISSUE } from './issues'
import {
  EMPTY_LORE_DRAFT,
  loreActions,
  loreDraftFrom,
  loreDraftSchema,
  type LoreDraft,
} from './lore-draft'

const ROW: Lore = {
  id: 'lore_1',
  branchId: 'b1',
  title: 'The Aetherium',
  body: 'A sea of light.',
  category: 'cosmology',
  tags: ['core'],
  keywords: ['Aetherium'],
  injectionMode: 'auto',
  priority: 10,
  embeddingStale: 0,
  createdAt: 1,
  updatedAt: 1,
}

describe('loreDraftSchema', () => {
  it('refuses a blank body and a blank title', () => {
    const result = loreDraftSchema.safeParse({ ...EMPTY_LORE_DRAFT, title: '  ', body: ' \n ' })
    expect(result.success).toBe(false)
    const messages = result.success ? [] : result.error.issues.map((issue) => issue.message)
    expect(messages).toEqual(
      expect.arrayContaining([WORLD_ISSUE.titleRequired, WORLD_ISSUE.bodyRequired]),
    )
  })
})

describe('loreDraftFrom', () => {
  it('hands each blank draft lists of its own', () => {
    loreDraftFrom(null).keywords.push('Vael')
    loreDraftFrom(null).tags.push('myth')
    expect(loreDraftFrom(null)).toMatchObject({ keywords: [], tags: [] })
  })

  it("freezes the constant's own lists, which every spread of it shares", () => {
    expect(Object.isFrozen(EMPTY_LORE_DRAFT.keywords)).toBe(true)
    expect(Object.isFrozen(EMPTY_LORE_DRAFT.tags)).toBe(true)
  })
})

const save = (row: Lore | null, draft: LoreDraft) =>
  loreActions({ branchId: 'b1', row, draft, id: row?.id ?? 'lore_2', now: 5 })

describe('loreActions', () => {
  it('creates with trimmed text, normalized keywords, cleaned tags and a blank category as null', () => {
    const [action] = loreActions({
      branchId: 'b1',
      row: null,
      draft: {
        ...EMPTY_LORE_DRAFT,
        title: ' Vael ',
        body: ' A city. ',
        category: ' ',
        keywords: ['Vael', 'vael ', ' '],
        tags: [' myth ', ''],
      },
      id: 'lore_2',
      now: 5,
    })
    expect(action).toEqual({
      kind: 'createLore',
      source: 'user_edit',
      payload: {
        entry: {
          id: 'lore_2',
          branchId: 'b1',
          title: 'Vael',
          body: 'A city.',
          category: null,
          injectionMode: 'auto',
          priority: 0,
          keywords: ['Vael'],
          tags: ['myth'],
          embeddingStale: 1,
          createdAt: 5,
          updatedAt: 5,
        },
      },
    })
  })

  it('emits nothing when the draft equals the row', () => {
    expect(
      loreActions({ branchId: 'b1', row: ROW, draft: loreDraftFrom(ROW), id: ROW.id, now: 5 }),
    ).toEqual([])
  })

  it('emits nothing when the committed title, body, category, tags and keywords carry whitespace or casing the draft normalizes away', () => {
    const untrimmedRow: Lore = {
      ...ROW,
      title: '  The Aetherium ',
      body: ' A sea of light.\n',
      category: ' cosmology ',
      tags: [' core '],
      keywords: ['Aetherium', 'aetherium '],
    }
    expect(
      loreActions({
        branchId: 'b1',
        row: untrimmedRow,
        draft: loreDraftFrom(untrimmedRow),
        id: untrimmedRow.id,
        now: 5,
      }),
    ).toEqual([])
  })

  it('writes a re-cased category as typed', () => {
    const draft = { ...loreDraftFrom(ROW), category: 'Cosmology' }
    const [update] = loreActions({ branchId: 'b1', row: ROW, draft, id: ROW.id, now: 5 })
    expect(update).toMatchObject({ payload: { patch: { category: 'Cosmology' } } })
  })

  it('writes a category typed with a split accent as the composed one', () => {
    const draft = { ...loreDraftFrom(ROW), category: ' Cafe\u0301  life ' }
    const [update] = loreActions({ branchId: 'b1', row: ROW, draft, id: ROW.id, now: 5 })
    expect(update).toMatchObject({ payload: { patch: { category: 'Caf\u00e9 life' } } })
    const [create] = loreActions({ branchId: 'b1', row: null, draft, id: 'lore_2', now: 5 })
    expect(create).toMatchObject({ payload: { entry: { category: 'Caf\u00e9 life' } } })
  })

  it('emits nothing for an untouched category stored with a split accent', () => {
    const row: Lore = { ...ROW, category: 'Cafe\u0301' }
    const draft = loreDraftFrom(row)
    expect(loreActions({ branchId: 'b1', row, draft, id: row.id, now: 5 })).toEqual([])
  })

  it('writes a category re-spaced over the stored text, and nothing while it is left alone', () => {
    const row: Lore = { ...ROW, category: ' old  lore ' }
    const loaded = loreDraftFrom(row)
    expect(save(row, loaded)).toEqual([])
    expect(save(row, { ...loaded, category: 'old lore' })).toMatchObject([
      { payload: { patch: { category: 'old lore' } } },
    ])
    expect(save(row, { ...loaded, category: ' old  lore ' })).toEqual([])
  })

  it('writes a split accent retyped as one letter', () => {
    const row: Lore = { ...ROW, category: 'Cafe\u0301' }
    const draft = { ...loreDraftFrom(row), category: 'Caf\u00e9' }
    expect(save(row, draft)).toMatchObject([{ payload: { patch: { category: 'Caf\u00e9' } } }])
  })

  it('writes nothing for an edit whose cleaned category is the stored one', () => {
    expect(save(ROW, { ...loreDraftFrom(ROW), category: 'cosmology ' })).toEqual([])
    for (const stored of [null, '', '  ']) {
      const row: Lore = { ...ROW, category: stored }
      for (const category of ['', ' ']) {
        expect(save(row, { ...loreDraftFrom(row), category })).toEqual([])
      }
    }
  })

  it('writes a re-cased keyword: its stored spelling changes though matching ignores case', () => {
    const draft = { ...loreDraftFrom(ROW), keywords: ['aetherium'] }
    const [update] = loreActions({ branchId: 'b1', row: ROW, draft, id: ROW.id, now: 5 })
    expect(update).toMatchObject({ payload: { patch: { keywords: ['aetherium'] } } })
  })

  it('writes only the columns the draft changed', () => {
    const draft = loreDraftFrom(ROW)
    const changed = {
      ...draft,
      title: '  The Aetherium, Reborn  ',
      body: ' A sea of dark. ',
      category: ' ', // blank clears to null
      keywords: ['Mana', 'mana ', 'Aetherium'], // internal duplicate + a real change
      tags: ['core', ' myth ', ''],
      injectionMode: 'always' as const,
      priority: 42,
    }
    const [update] = loreActions({ branchId: 'b1', row: ROW, draft: changed, id: ROW.id, now: 5 })
    expect(update).toEqual({
      kind: 'updateLore',
      source: 'user_edit',
      payload: {
        branchId: 'b1',
        id: 'lore_1',
        patch: {
          title: 'The Aetherium, Reborn',
          body: 'A sea of dark.',
          category: null,
          keywords: ['Mana', 'Aetherium'],
          tags: ['core', 'myth'],
          injectionMode: 'always',
          priority: 42,
        },
        proseEntryId: null,
      },
    })
  })
})

describe('loreActions — clean term lists', () => {
  const LEGACY: Lore = {
    ...ROW,
    tags: ['old  lore', 'Ame\u0301lie'],
    keywords: ['the  sea of\tlight', 'Aethe\u0301rium'],
  }
  const updateWith = (patch: Record<string, unknown>) => [
    {
      kind: 'updateLore',
      source: 'user_edit',
      payload: { branchId: 'b1', id: 'lore_1', patch, proseEntryId: null },
    },
  ]

  it('creates with tags and keywords single-spaced and composed, a spacing twin once', () => {
    const [action] = save(null, {
      ...loreDraftFrom(null),
      title: 'Vael',
      body: 'A city.',
      tags: ['old  lore', 'Ame\u0301lie', 'old lore'],
      keywords: ['the  sea of\tlight', 'Aethe\u0301rium'],
    })
    expect(action).toMatchObject({
      kind: 'createLore',
      payload: {
        entry: {
          tags: ['old lore', 'Am\u00e9lie'],
          keywords: ['the sea of light', 'Aeth\u00e9rium'],
        },
      },
    })
  })

  it('writes edited tags and keywords single-spaced and composed', () => {
    expect(
      save(ROW, {
        ...loreDraftFrom(ROW),
        tags: ['core', 'old  lore', 'Ame\u0301lie'],
        keywords: ['Aetherium', 'the  sea of\tlight', 'Zoe\u0308'],
      }),
    ).toEqual(
      updateWith({
        tags: ['core', 'old lore', 'Am\u00e9lie'],
        keywords: ['Aetherium', 'the sea of light', 'Zo\u00eb'],
      }),
    )
  })

  it('writes nothing for a legacy row whose lists are left alone', () => {
    expect(save(LEGACY, loreDraftFrom(LEGACY))).toEqual([])
  })

  it('writes a legacy term removed and added again in its clean spelling', () => {
    const loaded = loreDraftFrom(LEGACY)
    // The last chip, so the clean one lands where it stood and only its spelling differs.
    expect(save(LEGACY, { ...loaded, tags: ['old  lore', 'Am\u00e9lie'] })).toEqual(
      updateWith({ tags: ['old lore', 'Am\u00e9lie'] }),
    )
    expect(save(LEGACY, { ...loaded, keywords: ['the  sea of\tlight', 'Aeth\u00e9rium'] })).toEqual(
      updateWith({ keywords: ['the sea of light', 'Aeth\u00e9rium'] }),
    )
  })

  it("writes nothing for a twin chip beside its row's tag, and the tag once beside a new one", () => {
    const row: Lore = { ...ROW, tags: ['old lore'] }
    expect(save(row, { ...loreDraftFrom(row), tags: ['old lore', 'old  lore'] })).toEqual([])
    expect(save(row, { ...loreDraftFrom(row), tags: ['old lore', 'old  lore', 'myth'] })).toEqual(
      updateWith({ tags: ['old lore', 'myth'] }),
    )
  })

  it('holds one tag per term whatever its case: in a create, an edit, and where a stored twin goes', () => {
    const [create] = loreActions({
      branchId: 'b1',
      row: null,
      draft: { ...loreDraftFrom(ROW), tags: ['Myth', 'myth', 'core'] },
      id: 'lore_new',
      now: 5,
    })
    expect(create).toMatchObject({ payload: { entry: { tags: ['Myth', 'core'] } } })
    const row: Lore = { ...ROW, tags: ['Myth', 'myth'] }
    expect(save(row, loreDraftFrom(row))).toEqual([])
    expect(save(row, { ...loreDraftFrom(row), tags: ['myth'] })).toEqual(
      updateWith({ tags: ['myth'] }),
    )
  })

  it('writes nothing for a stored tag list holding one tag twice, and the tag once when one is added', () => {
    const row: Lore = { ...ROW, tags: ['myth', 'myth'] }
    expect(save(row, loreDraftFrom(row))).toEqual([])
    expect(save(row, { ...loreDraftFrom(row), tags: ['myth', 'myth', 'core'] })).toEqual(
      updateWith({ tags: ['myth', 'core'] }),
    )
  })
})

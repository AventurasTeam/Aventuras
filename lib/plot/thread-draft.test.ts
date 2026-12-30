import { describe, expect, it } from 'vitest'

import type { Thread } from '@/lib/db'

import { threadActions, threadDraftFrom, threadDraftSchema, type ThreadDraft } from './thread-draft'

const ROW: Thread = {
  id: 'thread_1',
  branchId: 'br_1',
  title: 'Amulet',
  description: 'It hums.',
  category: 'mystery',
  icon: 'sparkles',
  status: 'active',
  injectionMode: 'always',
  triggeredAtEntryId: 'e_5',
  resolvedAtEntryId: null,
  embeddingStale: 1,
  createdAt: 1,
  updatedAt: 1,
}

describe('threadDraftFrom', () => {
  it('hands each blank draft a draft of its own', () => {
    threadDraftFrom(null).title = 'Edited'
    expect(threadDraftFrom(null).title).toBe('')
  })
})

describe('threadDraftSchema', () => {
  it('requires a non-blank title', () => {
    const result = threadDraftSchema.safeParse({ ...threadDraftFrom(ROW), title: '   ' })
    expect(result.success).toBe(false)
    if (!result.success)
      expect(result.error.issues[0]).toMatchObject({ path: ['title'], message: 'titleRequired' })
  })
})

describe('threadActions', () => {
  it('emits one create in create mode with blanks as null', () => {
    const draft = { ...threadDraftFrom(null), title: ' New ', status: 'pending' as const }
    const actions = threadActions({ branchId: 'br_1', row: null, draft, id: 'thread_new', now: 42 })
    expect(actions).toHaveLength(1)
    expect(actions[0]).toMatchObject({
      kind: 'createThread',
      source: 'user_edit',
      payload: {
        entry: {
          id: 'thread_new',
          title: 'New',
          description: null,
          category: null,
          status: 'pending',
          createdAt: 42,
        },
      },
    })
  })

  it('emits one update carrying only the changed columns', () => {
    const draft = { ...threadDraftFrom(ROW), status: 'resolved' as const, description: '' }
    expect(threadActions({ branchId: 'br_1', row: ROW, draft, id: ROW.id, now: 1 })).toEqual([
      {
        kind: 'updateThread',
        source: 'user_edit',
        payload: {
          branchId: 'br_1',
          id: 'thread_1',
          patch: { status: 'resolved', description: null },
          proseEntryId: null,
        },
      },
    ])
  })

  it('writes a category typed with a split accent as the composed one', () => {
    const draft = { ...threadDraftFrom(ROW), category: ' Cafe\u0301  life ' }
    const [update] = threadActions({ branchId: 'br_1', row: ROW, draft, id: ROW.id, now: 1 })
    expect(update).toMatchObject({ payload: { patch: { category: 'Caf\u00e9 life' } } })
    const [create] = threadActions({ branchId: 'br_1', row: null, draft, id: 'thr_2', now: 1 })
    expect(create).toMatchObject({ payload: { entry: { category: 'Caf\u00e9 life' } } })
  })

  it('emits nothing for an untouched category stored with a split accent', () => {
    const row: Thread = { ...ROW, category: 'Cafe\u0301' }
    const draft = threadDraftFrom(row)
    expect(threadActions({ branchId: 'br_1', row, draft, id: row.id, now: 1 })).toEqual([])
  })

  const save = (row: Thread, draft: ThreadDraft) =>
    threadActions({ branchId: 'br_1', row, draft, id: row.id, now: 1 })

  it('writes a category re-spaced over the stored text, and nothing while it is left alone', () => {
    const row: Thread = { ...ROW, category: ' old  lore ' }
    const loaded = threadDraftFrom(row)
    expect(save(row, loaded)).toEqual([])
    expect(save(row, { ...loaded, category: 'old lore' })).toMatchObject([
      { payload: { patch: { category: 'old lore' } } },
    ])
    expect(save(row, { ...loaded, category: ' old  lore ' })).toEqual([])
  })

  it('writes a split accent retyped as one letter', () => {
    const row: Thread = { ...ROW, category: 'Cafe\u0301' }
    const draft = { ...threadDraftFrom(row), category: 'Caf\u00e9' }
    expect(save(row, draft)).toMatchObject([{ payload: { patch: { category: 'Caf\u00e9' } } }])
  })

  it('writes nothing for an edit whose cleaned category is the stored one', () => {
    expect(save(ROW, { ...threadDraftFrom(ROW), category: 'mystery ' })).toEqual([])
    for (const stored of [null, '', '  ']) {
      const row: Thread = { ...ROW, category: stored }
      for (const category of ['', ' ']) {
        expect(save(row, { ...threadDraftFrom(row), category })).toEqual([])
      }
    }
  })

  it('emits nothing when the draft equals the row', () => {
    expect(
      threadActions({
        branchId: 'br_1',
        row: ROW,
        draft: threadDraftFrom(ROW),
        id: ROW.id,
        now: 1,
      }),
    ).toEqual([])
  })

  it('emits nothing when the committed title, description and category carry whitespace the draft trims away', () => {
    const untrimmedRow: Thread = {
      ...ROW,
      title: '  Amulet  ',
      description: '  It hums.  \n',
      category: '  mystery  ',
    }
    expect(
      threadActions({
        branchId: 'br_1',
        row: untrimmedRow,
        draft: threadDraftFrom(untrimmedRow),
        id: untrimmedRow.id,
        now: 1,
      }),
    ).toEqual([])
  })
})

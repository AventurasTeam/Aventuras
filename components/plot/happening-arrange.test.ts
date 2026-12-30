import { describe, expect, it } from 'vitest'

import { happeningDraftFrom, type HappeningDraft } from '@/lib/plot'

import { arrangeHappeningDraft } from './happening-arrange'

const involvement = (entityId: string) => ({ id: entityId, entityId, role: '' })
const awareness = (characterId: string) => ({
  id: characterId,
  characterId,
  learnedAtEntryId: null,
  decayResistance: null,
  source: '',
})
const draft = (over: Partial<HappeningDraft>): HappeningDraft => ({
  ...happeningDraftFrom(null, { involvements: [], awareness: [] }),
  ...over,
})

describe('arrangeHappeningDraft', () => {
  it('keeps involvements and awareness in the places shown, matched by who they link', () => {
    const values = draft({
      involvements: [involvement('kael'), involvement('mira')],
      awareness: [awareness('kael'), awareness('mira')],
    })
    const shown = draft({
      involvements: [involvement('mira'), involvement('kael')],
      awareness: [awareness('mira'), awareness('kael')],
    })
    const arranged = arrangeHappeningDraft(values, shown)
    expect(arranged.involvements).toEqual([involvement('mira'), involvement('kael')])
    expect(arranged.awareness).toEqual([awareness('mira'), awareness('kael')])
  })

  it('keeps a stored card in its place while it names another entity', () => {
    const values = draft({
      involvements: [involvement('kael'), involvement('mira')],
      awareness: [awareness('kael'), awareness('mira')],
    })
    const shown = draft({
      involvements: [{ ...involvement('mira'), entityId: 'sage' }, involvement('kael')],
      awareness: [{ ...awareness('mira'), characterId: 'sage' }, awareness('kael')],
    })
    const arranged = arrangeHappeningDraft(values, shown)
    expect(arranged.involvements).toEqual([involvement('mira'), involvement('kael')])
    expect(arranged.awareness).toEqual([awareness('mira'), awareness('kael')])
  })
})

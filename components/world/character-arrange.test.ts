import { describe, expect, it } from 'vitest'

import { characterDraftFrom, type CharacterDraft } from '@/lib/world'

import { arrangeCharacterDraft } from './character-arrange'

const link = (otherId: string) => ({ cardKey: otherId, otherId, selfToOther: '', otherToSelf: '' })
const draft = (over: Partial<CharacterDraft>): CharacterDraft => ({
  ...characterDraftFrom(null, []),
  ...over,
})

describe('arrangeCharacterDraft', () => {
  it('keeps relationships in the places shown, matched by the other character', () => {
    const values = draft({ relationships: [link('bran'), link('mira')] })
    const shown = draft({ relationships: [link('mira'), link('bran')] })
    expect(arrangeCharacterDraft(values, shown).relationships).toEqual([link('mira'), link('bran')])
  })

  it('keeps a stored relationship in its place while its card names another character', () => {
    const values = draft({ relationships: [link('bran'), link('mira')] })
    const shown = draft({ relationships: [{ ...link('mira'), otherId: 'sage' }, link('bran')] })
    expect(arrangeCharacterDraft(values, shown).relationships).toEqual([link('mira'), link('bran')])
  })

  it('keeps quantities in the places shown, a key matched as it is stored', () => {
    // A stored record reads its integer-like keys first.
    const values = draft({
      stackables: [
        { key: '5', count: 1 },
        { key: 'gold', count: 2 },
      ],
    })
    const shown = draft({
      stackables: [
        { key: 'Gold', count: 2 },
        { key: '5', count: 1 },
      ],
    })
    expect(arrangeCharacterDraft(values, shown).stackables).toEqual([
      { key: 'gold', count: 2 },
      { key: '5', count: 1 },
    ])
  })
})

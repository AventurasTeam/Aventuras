import { describe, expect, it } from 'vitest'

import { flaggedFieldsFor } from './flagged-fields'

describe('flaggedFieldsFor', () => {
  it('gives each change its label and consequence, in the order given', () => {
    expect(flaggedFieldsFor([{ key: 'narration' }, { key: 'composerWrapPov' }])).toEqual([
      {
        key: 'narration',
        label: 'narration',
        consequence:
          "Changes the AI's prose voice from the next turn forward. Existing entries are unchanged.",
      },
      {
        key: 'composerWrapPov',
        label: 'wrap point of view',
        consequence:
          'Affects how new user input in Do / Say / Think modes is rendered, and the person suggestions are written in. Existing entries stay as-saved.',
      },
    ])
  })

  it('is empty for no changes', () => {
    expect(flaggedFieldsFor([])).toEqual([])
  })
})

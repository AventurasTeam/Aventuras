import { describe, expect, it } from 'vitest'

import { flaggedFieldsFor } from './flagged-fields'

describe('flaggedFieldsFor', () => {
  it('gives each change its label and consequence, in the order given', () => {
    expect(
      flaggedFieldsFor([
        { key: 'mode', to: 'adventure' },
        { key: 'narration' },
        { key: 'composerWrapPov' },
      ]),
    ).toEqual([
      {
        key: 'mode',
        label: 'mode',
        consequence:
          "Reframes the user's relationship to the story going forward. Existing entries stay; new generation will treat you as a character.",
      },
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

  it('names the role the new mode gives the user', () => {
    const [field] = flaggedFieldsFor([{ key: 'mode', to: 'creative' }])

    expect(field?.consequence).toBe(
      "Reframes the user's relationship to the story going forward. Existing entries stay; new generation will treat you as a director.",
    )
  })

  it('is empty for no changes', () => {
    expect(flaggedFieldsFor([])).toEqual([])
  })
})

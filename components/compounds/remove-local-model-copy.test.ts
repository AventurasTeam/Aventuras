import { describe, expect, it } from 'vitest'

import { formatRemoveRefusal, formatUsersList } from './remove-local-model-copy'

const MODEL = 'MiniLM-L6 (lightweight)'

describe('formatRemoveRefusal', () => {
  it('names one story and what it is running', () => {
    expect(
      formatRemoveRefusal(MODEL, {
        kind: 'stories',
        stories: [{ storyId: 's1', title: 'The Long Night', activity: 'generating' }],
      }),
    ).toBe(
      'MiniLM-L6 (lightweight) is in use: "The Long Night" is generating. Remove it when that finishes.',
    )
  })

  it('names up to three stories in the order given, each with its activity, then counts the rest', () => {
    expect(
      formatRemoveRefusal(MODEL, {
        kind: 'stories',
        stories: [
          { storyId: 's2', title: 'Ash and Ember', activity: 're-indexing' },
          { storyId: 's1', title: 'The Long Night', activity: 'generating' },
          { storyId: 's3', title: 'Quiet Harbour', activity: 'updating-memory' },
          { storyId: 's4', title: 'Far Shore', activity: 'generating' },
          { storyId: 's5', title: 'Salt Road', activity: 'generating' },
        ],
      }),
    ).toBe(
      'MiniLM-L6 (lightweight) is in use: "Ash and Ember" is re-indexing, "The Long Night" is generating, "Quiet Harbour" is updating memory, +2 more. Remove it when that finishes.',
    )
  })

  it('adds no count when exactly three stories run', () => {
    expect(
      formatRemoveRefusal(MODEL, {
        kind: 'stories',
        stories: [
          { storyId: 's2', title: 'Ash and Ember', activity: 're-indexing' },
          { storyId: 's1', title: 'The Long Night', activity: 'generating' },
          { storyId: 's3', title: 'Quiet Harbour', activity: 'updating-memory' },
        ],
      }),
    ).toBe(
      'MiniLM-L6 (lightweight) is in use: "Ash and Ember" is re-indexing, "The Long Night" is generating, "Quiet Harbour" is updating memory. Remove it when that finishes.',
    )
  })

  it('reads a blank title as Untitled story', () => {
    expect(
      formatRemoveRefusal(MODEL, {
        kind: 'stories',
        stories: [{ storyId: 's1', title: '  ', activity: 'updating-memory' }],
      }),
    ).toBe(
      'MiniLM-L6 (lightweight) is in use: "Untitled story" is updating memory. Remove it when that finishes.',
    )
  })

  it('names a test when only a hold refuses', () => {
    expect(formatRemoveRefusal(MODEL, { kind: 'held' })).toBe(
      'MiniLM-L6 (lightweight) is in use by a test. Try again in a moment.',
    )
  })
})

describe('formatUsersList', () => {
  it('quotes a lone title', () => {
    expect(formatUsersList([{ storyId: 's1', title: 'The Long Night' }])).toBe('"The Long Night"')
  })

  it('quotes up to three titles in the order given, then counts the rest', () => {
    expect(
      formatUsersList([
        { storyId: 's1', title: 'A' },
        { storyId: 's2', title: 'B' },
        { storyId: 's3', title: '' },
        { storyId: 's4', title: 'D' },
        { storyId: 's5', title: 'E' },
      ]),
    ).toBe('"A", "B", "Untitled story", +2 more')
  })
})

import { describe, expect, it } from 'vitest'

import { shownStoryTitle } from './story-title'

describe('shownStoryTitle', () => {
  it.each(['', '   '])('reads a blank title (%j) as Untitled story', (title) => {
    expect(shownStoryTitle(title)).toBe('Untitled story')
  })

  it('shows a title as it is stored', () => {
    expect(shownStoryTitle(' Ash and Ember')).toBe(' Ash and Ember')
  })
})

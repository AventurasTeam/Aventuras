import { describe, expect, it } from 'vitest'

import { curatedAccentSwatches } from './accent-swatches'

describe('curatedAccentSwatches', () => {
  it('names each curated swatch by its translated slot, in render order', () => {
    expect(curatedAccentSwatches()).toEqual([
      { color: '#dc2626', label: 'Red' },
      { color: '#e55300', label: 'Orange' },
      { color: '#169745', label: 'Green' },
      { color: '#0d9488', label: 'Teal' },
      { color: '#2563eb', label: 'Blue' },
      { color: '#5957ef', label: 'Indigo' },
      { color: '#db2777', label: 'Pink' },
    ])
  })
})

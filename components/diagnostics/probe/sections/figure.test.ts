import { describe, expect, it } from 'vitest'

import { figureLine, storedFigure } from './figure'

describe('storedFigure', () => {
  it.each<[string, number | null, number | null]>([
    ['a budget', 1500, 1500],
    ['nothing spent', 0, 0],
    ['a negative budget', -5, -5],
    ['the null a bad budget is stored as', null, null],
    ['the NaN it was written from', Number.NaN, null],
    ['an infinite budget', Number.POSITIVE_INFINITY, null],
  ])('reads %s', (_label, stored, figure) => {
    expect(storedFigure(stored)).toBe(figure)
  })
})

describe('figureLine', () => {
  const word = ({ used, budget }: Record<'used' | 'budget', string>) => `${used} of ${budget}`

  it('groups each figure, and names nothing where none is missing', () => {
    expect(figureLine({ used: -5, budget: 1500 }, word)).toEqual({ text: '-5 of 1,500' })
  })

  it('draws a missing figure as a dash and speaks it as not recorded', () => {
    expect(figureLine({ used: 1705, budget: null }, word)).toEqual({
      text: '1,705 of –',
      spoken: '1,705 of not recorded',
    })
    expect(figureLine({ used: null, budget: null }, word)).toEqual({
      text: '– of –',
      spoken: 'not recorded of not recorded',
    })
  })

  it('speaks a missing figure in the words it is handed', () => {
    expect(figureLine({ used: null, budget: null }, word, 'not simulated')).toEqual({
      text: '– of –',
      spoken: 'not simulated of not simulated',
    })
    expect(figureLine({ used: 5, budget: 10 }, word, 'not simulated')).toEqual({ text: '5 of 10' })
  })
})

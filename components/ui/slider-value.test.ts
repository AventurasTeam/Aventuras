import { describe, expect, it } from 'vitest'

import {
  commitSliderText,
  formatSliderValue,
  isPastRange,
  parseSliderText,
  sliderValueText,
  snapToStep,
  thumbValueOf,
} from './slider-value'

const TEMPERATURE = { min: 0, max: 2, allowPastRange: false }
const MAX_OUTPUT = { min: 256, max: 32768, allowPastRange: true }

describe('parseSliderText', () => {
  it.each([
    ['0,7', 0.7],
    ['1e3', 1000],
    ['  42 ', 42],
    ['-5', -5],
    ['.5', 0.5],
    ['1.', 1],
  ])('reads %s as %s', (text, expected) => {
    expect(parseSliderText(text)).toBe(expected)
  })

  it.each(['', '   '])('reads %j as unset', (text) => {
    expect(parseSliderText(text)).toBeUndefined()
  })

  it.each(['abc', '-', '.', '12a', '1.2.3', '1,2,3', '0x10', 'Infinity', '1e999'])(
    'refuses %s',
    (text) => {
      expect(parseSliderText(text)).toBe('invalid')
    },
  )

  describe('with thousands commas', () => {
    it.each([
      ['1,000', 1000],
      ['128,000', 128000],
      ['1,000,000', 1000000],
      ['-1,000', -1000],
      ['32768', 32768],
      [' 4096 ', 4096],
    ])('reads %s as %s', (text, expected) => {
      expect(parseSliderText(text, 'thousands')).toBe(expected)
    })

    it.each(['1,5', '12,34', '1,0000', '1,000.5', ',000', '1,,000', '1000,000'])(
      'refuses %s',
      (text) => {
        expect(parseSliderText(text, 'thousands')).toBe('invalid')
      },
    )
  })

  it('reads a comma as a decimal point unless thousands are asked for', () => {
    expect(parseSliderText('0,7', 'decimal')).toBe(0.7)
    expect(parseSliderText('1,000', 'decimal')).toBe(1)
  })
})

describe('commitSliderText', () => {
  it('clamps a value above the range into it', () => {
    expect(commitSliderText('3', 0.7, TEMPERATURE)).toBe(2)
  })

  it('clamps a value below the range into it', () => {
    expect(commitSliderText('-1', 0.7, TEMPERATURE)).toBe(0)
  })

  it('keeps a value above the range when past-range is allowed', () => {
    expect(commitSliderText('65536', 4096, MAX_OUTPUT)).toBe(65536)
  })

  it('keeps a value below the range when past-range is allowed', () => {
    expect(commitSliderText('100', 4096, MAX_OUTPUT)).toBe(100)
  })

  it('keeps the previous value for unparseable text', () => {
    expect(commitSliderText('abc', 0.7, TEMPERATURE)).toBe(0.7)
  })

  it('keeps an unset previous value for unparseable text', () => {
    expect(commitSliderText('abc', undefined, TEMPERATURE)).toBeUndefined()
  })

  it('commits emptied text as unset', () => {
    expect(commitSliderText('', 0.7, TEMPERATURE)).toBeUndefined()
  })

  it('commits a comma decimal as a dot', () => {
    expect(commitSliderText('0,5', 0.7, TEMPERATURE)).toBe(0.5)
  })

  it('commits grouped thousands as one number past the range', () => {
    expect(commitSliderText('128,000', 4096, MAX_OUTPUT, 'thousands')).toBe(128000)
  })

  it('keeps the previous value for a comma out of thousands grouping', () => {
    expect(commitSliderText('1,5', 4096, MAX_OUTPUT, 'thousands')).toBe(4096)
  })
})

describe('isPastRange', () => {
  it('reads unset as in range', () => {
    expect(isPastRange(undefined, TEMPERATURE)).toBe(false)
  })

  it('counts both ends as in range', () => {
    expect(isPastRange(0, TEMPERATURE)).toBe(false)
    expect(isPastRange(2, TEMPERATURE)).toBe(false)
  })

  it('flags a value past either end', () => {
    expect(isPastRange(-0.01, TEMPERATURE)).toBe(true)
    expect(isPastRange(2.05, TEMPERATURE)).toBe(true)
  })
})

describe('thumbValueOf', () => {
  it('rests at min when unset', () => {
    expect(thumbValueOf(undefined, MAX_OUTPUT)).toBe(256)
  })

  it('pins a value above the range to max', () => {
    expect(thumbValueOf(65536, MAX_OUTPUT)).toBe(32768)
  })

  it('pins a value below the range to min', () => {
    expect(thumbValueOf(100, MAX_OUTPUT)).toBe(256)
  })

  it('follows a value in range', () => {
    expect(thumbValueOf(4096, MAX_OUTPUT)).toBe(4096)
  })
})

describe('snapToStep', () => {
  it.each([
    [0.15000000000000002, 0, 0.05, 0.15],
    [0.7000000000000001, 0, 0.05, 0.7],
    [4100, 256, 256, 4096],
    [7, 5, 5, 5],
    [300, 5, 10, 305],
    [1.4, 0.5, 1, 1.5],
  ])('snaps %s on a grid from %s by %s to %s', (value, min, step, expected) => {
    expect(snapToStep(value, { min, step })).toBe(expected)
  })
})

describe('formatSliderValue', () => {
  it('shows unset as empty text', () => {
    expect(formatSliderValue(undefined)).toBe('')
  })

  it('shows zero as a number', () => {
    expect(formatSliderValue(0)).toBe('0')
  })

  it('shows a decimal as typed', () => {
    expect(formatSliderValue(0.75)).toBe('0.75')
  })
})

describe('sliderValueText', () => {
  it('reads unset as the placeholder', () => {
    expect(sliderValueText(undefined, 'Provider default')).toBe('Provider default')
  })

  it('reads unset with no placeholder as nothing', () => {
    expect(sliderValueText(undefined, undefined)).toBeUndefined()
  })

  it('reads a set value as its number, not the placeholder', () => {
    expect(sliderValueText(0.7, 'Provider default')).toBe('0.7')
  })

  it('reads zero as a number', () => {
    expect(sliderValueText(0, 'Provider default')).toBe('0')
  })

  it('reads a value past the range as itself, not the pinned thumb', () => {
    expect(sliderValueText(65536, 'Provider default')).toBe('65536')
  })
})

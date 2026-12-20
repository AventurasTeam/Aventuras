import { describe, expect, it } from 'vitest'

import { byteSizeLabel } from './byte-size'

describe('byteSizeLabel', () => {
  it('reads a small file in KB, never as 0.0 MB', () => {
    expect(byteSizeLabel(1_000)).toBe('1 KB')
    expect(byteSizeLabel(3_000)).toBe('3 KB')
    expect(byteSizeLabel(712_400)).toBe('712 KB')
  })

  it('reads a non-empty file under 1 KB as 1 KB and an empty one as 0 KB', () => {
    expect(byteSizeLabel(240)).toBe('1 KB')
    expect(byteSizeLabel(0)).toBe('0 KB')
  })

  it('shows one decimal below 10 MB and drops a trailing .0', () => {
    expect(byteSizeLabel(1_200_000)).toBe('1.2 MB')
    expect(byteSizeLabel(5_000_000)).toBe('5 MB')
    expect(byteSizeLabel(9_940_000)).toBe('9.9 MB')
  })

  it('rounds to whole MB from 10 MB', () => {
    expect(byteSizeLabel(42_000_000)).toBe('42 MB')
    expect(byteSizeLabel(90_400_000)).toBe('90 MB')
    expect(byteSizeLabel(9_960_000)).toBe('10 MB')
  })

  it('moves up a unit when rounding would reach 1000', () => {
    expect(byteSizeLabel(999_499)).toBe('999 KB')
    expect(byteSizeLabel(999_600)).toBe('1 MB')
    expect(byteSizeLabel(999_400_000)).toBe('999 MB')
    expect(byteSizeLabel(999_600_000)).toBe('1 GB')
  })

  it('reads GB with one decimal below 10', () => {
    expect(byteSizeLabel(1_340_000_000)).toBe('1.3 GB')
    expect(byteSizeLabel(12_400_000_000)).toBe('12 GB')
  })
})

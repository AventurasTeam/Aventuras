import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { i18n } from '@/lib/i18n'
import { statusBucket as storesStatusBucket } from '@/lib/stores'

import { formatClock, formatDuration, formatScore, shortActionId, statusBucket } from './format'

describe('formatDuration', () => {
  it.each([
    [90, '0.09s'],
    [1005, '1.01s'],
    [1840, '1.84s'],
    [8420, '8.42s'],
    [9994, '9.99s'],
    [9996, '10.0s'],
    [10_350, '10.4s'],
    [12_300, '12.3s'],
    [99_940, '99.9s'],
    [99_960, '100s'],
    [100_500, '101s'],
    [412_000, '412s'],
  ])('reads %i ms as %s, its step chosen on the rounded value', (ms, text) => {
    expect(formatDuration(ms)).toBe(text)
  })

  it('reads zero, an axis start, as 0.00s', () => {
    expect(formatDuration(0)).toBe('0.00s')
  })

  // A clamped bar's label is the source of truth: a 1 ms phase must not read as none.
  it.each([
    [1, '<0.01s'],
    [9, '<0.01s'],
    [10, '0.01s'],
  ])('reads %i ms as %s', (ms, text) => {
    expect(formatDuration(ms)).toBe(text)
  })

  it('reads a negative span, a wall-clock step, as zero', () => {
    expect(formatDuration(-250)).toBe('0.00s')
  })

  it('takes its unit from the locale', () => {
    i18n.addResource('en', 'diagnostics', 'format.seconds', '{{value}} sec')
    try {
      expect(formatDuration(1840)).toBe('1.84 sec')
    } finally {
      i18n.addResource('en', 'diagnostics', 'format.seconds', '{{value}}s')
    }
  })
})

describe('formatClock', () => {
  // A zone off UTC in both hours and minutes, so a UTC reading fails on any machine, CI included.
  beforeEach(() => {
    vi.stubEnv('TZ', 'Asia/Kathmandu')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('reads local wall-clock time as zero-padded 24-hour HH:MM:SS', () => {
    expect(formatClock(Date.UTC(2026, 11, 23, 3, 20, 7))).toBe('09:05:07')
    expect(formatClock(Date.UTC(2026, 11, 22, 18, 15, 0))).toBe('00:00:00')
    expect(formatClock(Date.UTC(2026, 11, 23, 18, 14, 59, 999))).toBe('23:59:59')
  })
})

describe('shortActionId', () => {
  it.each([
    ['act_3f9a2c71-5d1e-4b8a-9c0f-1a2b3c4d5e6f', '3f9a2c'],
    ['act_chapter_1', 'chapte'],
    ['act_ab', 'ab'],
    ['tr_a3kf91', 'tr_a3k'],
    ['tr_act_91', 'tr_act'],
    ['abc', 'abc'],
  ])('shortens %s to %s', (id, short) => {
    expect(shortActionId(id)).toBe(short)
  })
})

describe('statusBucket', () => {
  it("is the store's own helper, re-exported rather than copied", () => {
    expect(statusBucket).toBe(storesStatusBucket)
  })
})

describe('formatScore', () => {
  it.each([
    [0.934, '0.93'],
    [0.005, '0.01'],
    [-0.001, '0.00'],
    [-0, '0.00'],
    [-0.126, '-0.13'],
    [1, '1.00'],
    [0, '0.00'],
  ])('reads %s with two digits as %s', (value, text) => {
    expect(formatScore(value)).toBe(text)
  })

  it.each([
    [0.1496, '0.150'],
    [0.15, '0.150'],
    [0.1424, '0.142'],
    [-0.0004, '0.000'],
  ])('reads %s with three digits as %s', (value, text) => {
    expect(formatScore(value, 3)).toBe(text)
  })
})

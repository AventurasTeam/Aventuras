import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { i18n } from '@/lib/i18n'
import { statusBucket as storesStatusBucket } from '@/lib/stores'

import {
  formatCaptureDate,
  formatCaptureTime,
  formatClock,
  formatDuration,
  formatScore,
  formatSessionDate,
  shortActionId,
  statusBucket,
} from './format'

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

describe("a capture's time", () => {
  // Off UTC in both hours and minutes, as above.
  beforeEach(() => {
    vi.stubEnv('TZ', 'Asia/Kathmandu')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  type At = [year: number, month: number, day: number, hour: number, minute: number, second: number]
  const at = (...parts: At) => new Date(...parts).getTime()

  const DECEMBER = 11
  const NOW: At = [2026, DECEMBER, 22, 15, 0, 0]

  it.each<[string, At, string]>([
    ['earlier today', [2026, DECEMBER, 22, 14, 22, 7], '14:22:07'],
    ['a second after midnight', [2026, DECEMBER, 22, 0, 0, 1], '00:00:01'],
    ['a second before midnight', [2026, DECEMBER, 21, 23, 59, 59], '21 Dec 23:59:59'],
    ['this time yesterday', [2026, DECEMBER, 21, 15, 0, 0], '21 Dec 15:00:00'],
    ['another year', [2025, DECEMBER, 22, 14, 22, 7], '22 Dec 2025 14:22:07'],
    // A clock set back since the capture: never today's bare clock.
    ['a day ahead', [2026, DECEMBER, 23, 14, 22, 7], '23 Dec 14:22:07'],
    ['a year ahead', [2027, 0, 1, 0, 10, 0], '1 Jan 2027 00:10:00'],
  ])('reads on a card, for %s', (_, taken, text) => {
    expect(formatCaptureTime(at(...taken), at(...NOW))).toBe(text)
  })

  it('gains its date on a card once the day it was taken is over', () => {
    const taken = at(2026, DECEMBER, 22, 23, 59, 58)
    expect(formatCaptureTime(taken, at(2026, DECEMBER, 22, 23, 59, 59))).toBe('23:59:58')
    expect(formatCaptureTime(taken, at(2026, DECEMBER, 23, 0, 0, 0))).toBe('22 Dec 23:59:58')
  })

  it('always carries its date in the header, with the year when it is not this one', () => {
    const now = at(...NOW)
    expect(formatCaptureDate(at(2026, DECEMBER, 22, 14, 22, 7), now)).toBe('22 Dec 14:22:07')
    expect(formatCaptureDate(at(2025, DECEMBER, 22, 14, 22, 7), now)).toBe('22 Dec 2025 14:22:07')
  })

  it("carries its date and never its year for a row of the session's buffers", () => {
    expect(formatSessionDate(at(2026, DECEMBER, 22, 14, 22, 7))).toBe('22 Dec 14:22:07')
    expect(formatSessionDate(at(2025, DECEMBER, 31, 23, 59, 59))).toBe('31 Dec 23:59:59')
  })

  it.each([
    ['a card', formatCaptureTime],
    ['the header', formatCaptureDate],
  ])('reads a zero time as a date on %s', (_, format) => {
    expect(format(0, at(...NOW))).toMatch(/^1 Jan 1970 \d{2}:\d{2}:\d{2}$/)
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

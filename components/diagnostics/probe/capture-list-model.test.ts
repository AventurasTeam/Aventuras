import { describe, expect, it } from 'vitest'

import type { CaptureColumns } from '@/lib/probe'
import type { ProbeFilter, ProbeSort } from '@/lib/stores'

import { visibleCaptures } from './capture-list-model'
import { captureRow, readableSummary } from './fixtures/capture-rows'

const row = (id: string, capturedAt: number, over: Partial<CaptureColumns> = {}): CaptureColumns =>
  captureRow({
    id,
    capturedAt,
    captureMode: 'light',
    failureReason: null,
    storedSize: 1_000,
    summary: readableSummary({ tokens_used: 0, skipped_for_budget: 0 }),
    ...over,
  })

const shown = (rows: readonly CaptureColumns[], filter: ProbeFilter, sort: ProbeSort) =>
  visibleCaptures(rows, filter, sort).map(({ id }) => id)

describe('the filters', () => {
  const ROWS = [
    row('light', 60),
    row('failed', 50, { failureReason: 'unexpected' }),
    row('deep', 40, { captureMode: 'deep' }),
    row('older', 30, { summary: { state: 'older-version' } }),
    row('older_failed', 20, { summary: { state: 'older-version' }, failureReason: 'call' }),
    row('damaged_deep', 10, {
      summary: { state: 'damaged', reason: 'bad-json' },
      captureMode: 'deep',
    }),
  ]

  it('keeps every row under all, readable or not', () => {
    expect(shown(ROWS, 'all', 'newest')).toEqual([
      'light',
      'failed',
      'deep',
      'older',
      'older_failed',
      'damaged_deep',
    ])
  })

  // A row that can't be read is no failed retrieval: its columns alone say whether one failed.
  it('keeps the rows whose retrieval failed under failed, by the column', () => {
    expect(shown(ROWS, 'failed', 'newest')).toEqual(['failed', 'older_failed'])
  })

  it('keeps the deep rows under deep, by the column', () => {
    expect(shown(ROWS, 'deep', 'newest')).toEqual(['deep', 'damaged_deep'])
  })
})

describe('the sorts', () => {
  const counts = (tokens: number, skipped: number) =>
    readableSummary({ tokens_used: tokens, skipped_for_budget: skipped })

  const ROWS = [
    row('c', 20, { storedSize: 20, summary: counts(300, 5) }),
    row('older', 10, { storedSize: 50, summary: { state: 'older-version' } }),
    row('a', 40, { storedSize: 10, summary: counts(100, 5) }),
    row('damaged', 50, { storedSize: 30, summary: { state: 'damaged', reason: 'bad-json' } }),
    row('b', 30, { storedSize: 40, summary: counts(300, 0) }),
  ]

  it.each<[ProbeSort, string[]]>([
    ['newest', ['damaged', 'a', 'b', 'c', 'older']],
    ['size', ['older', 'b', 'damaged', 'c', 'a']],
    // `b` and `c` tie at 300 tokens, `a` and `c` at 5 skipped: the newer comes first.
    ['tokens', ['b', 'c', 'a', 'damaged', 'older']],
    ['skipped', ['a', 'c', 'b', 'damaged', 'older']],
  ])('orders by %s, a tie falling to the newest', (sort, ids) => {
    expect(shown(ROWS, 'all', sort)).toEqual(ids)
  })

  it.each<ProbeSort>(['newest', 'tokens', 'skipped', 'size'])(
    'falls to the id under %s when two rows share their millisecond, as the read does',
    (sort) => {
      const tied = [row('pc_a', 10), row('pc_c', 10), row('pc_b', 10)]
      expect(shown(tied, 'all', sort)).toEqual(['pc_c', 'pc_b', 'pc_a'])
    },
  )

  it('leaves the rows it was given alone', () => {
    const given = Object.freeze([...ROWS])
    expect(shown(given, 'all', 'size')).toEqual(['older', 'b', 'damaged', 'c', 'a'])
    expect(given.map(({ id }) => id)).toEqual(['c', 'older', 'a', 'damaged', 'b'])
  })
})

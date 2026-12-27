import { describe, expect, it, vi } from 'vitest'

import type { StoryCaptureTotals } from '@/lib/probe'

import { captureEmptyKind, showsFilterRow, type CaptureEmptyKind } from './capture-empty'

// Stubbed: the chrome ships JSX or Flow the unit bundler can't load, and only the rules are tested.
vi.mock('@/components/ui/text', () => ({ Text: () => null }))
vi.mock('@/lib/keyboard', () => ({ webEnterProps: () => undefined }))
vi.mock('../filter-empty-state', () => ({ FilterEmptyState: () => null }))

/** The story's captures, every one of them on `branchId`. */
const totals = (count: number, branchId = 'br_other'): StoryCaptureTotals => ({
  count,
  storedBytes: count * 97_000,
  byBranch: count === 0 ? new Map() : new Map([[branchId, { count, storedBytes: 97_000 }]]),
  oldest: null,
  newest: null,
})

describe('captureEmptyKind', () => {
  it.each<[string, Parameters<typeof captureEmptyKind>[0], CaptureEmptyKind | null]>([
    [
      'the story has none and its switch is on',
      { totals: totals(0), branchId: 'br_main', probe: 'on', branchRows: 0, shown: 0 },
      'none-probe-on',
    ],
    [
      'the story has none and its switch is off',
      { totals: totals(0), branchId: 'br_main', probe: 'off', branchRows: 0, shown: 0 },
      'none-probe-off',
    ],
    [
      'the branch has none, with the switch on',
      { totals: totals(3), branchId: 'br_main', probe: 'on', branchRows: 0, shown: 0 },
      'none-on-branch',
    ],
    [
      'the branch has none, with the switch off',
      { totals: totals(3), branchId: 'br_main', probe: 'off', branchRows: 0, shown: 0 },
      'none-on-branch',
    ],
    // The list has dropped the story's last capture, or not landed its first, and the totals count it.
    [
      'the totals count captures on this branch alone, with the switch on',
      { totals: totals(1, 'br_main'), branchId: 'br_main', probe: 'on', branchRows: 0, shown: 0 },
      'none-probe-on',
    ],
    [
      'the totals count captures on this branch alone, with the switch off',
      { totals: totals(1, 'br_main'), branchId: 'br_main', probe: 'off', branchRows: 0, shown: 0 },
      'none-probe-off',
    ],
    [
      'the filter hides every card',
      { totals: totals(3), branchId: 'br_main', probe: 'on', branchRows: 3, shown: 0 },
      'no-match',
    ],
    [
      'the filter hides every card and the totals never landed',
      { totals: null, branchId: 'br_main', probe: 'on', branchRows: 3, shown: 0 },
      'no-match',
    ],
    // The list can land a new capture before the totals count it.
    [
      'there are cards and the totals still say none',
      { totals: totals(0), branchId: 'br_main', probe: 'on', branchRows: 1, shown: 1 },
      null,
    ],
    [
      "the branch has none and the totals haven't landed",
      { totals: null, branchId: 'br_main', probe: 'on', branchRows: 0, shown: 0 },
      null,
    ],
  ])('when %s', (_case, input, kind) => {
    expect(captureEmptyKind(input)).toBe(kind)
  })
})

describe('showsFilterRow', () => {
  // On phone the row holds the branch picker, the way off an empty branch.
  it.each<[CaptureEmptyKind | null, boolean]>([
    ['none-probe-on', false],
    ['none-probe-off', false],
    ['none-on-branch', true],
    ['no-match', true],
    [null, true],
  ])('for %s is %s', (kind, shows) => {
    expect(showsFilterRow(kind)).toBe(shows)
  })
})

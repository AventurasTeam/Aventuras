import { describe, expect, it } from 'vitest'

import type { Delta } from '@/lib/db'
import { DIFF_TABLES } from '@/lib/history'
import { DELTA_LOG_SLOT_DEFAULTS, type DeltaLogFocus, type DeltaLogSlot } from '@/lib/stores'

import {
  DELTA_SOURCES,
  deltaLogEmptyState,
  focusInScope,
  scopeOptions,
  selectedValues,
  selectionOf,
  sourceOptions,
  tableOptions,
  timeOptions,
} from './delta-log-model'

const KAEL: Delta = {
  id: 'd_kael',
  branchId: 'br_main',
  entryId: null,
  actionId: 'act_a1b2c3d4',
  logPosition: 40,
  source: 'lore_agent',
  targetTable: 'entities',
  targetId: 'char_kael',
  op: 'create',
  undoPayload: null,
  encodingVersion: 1,
  createdAt: 1_000,
}
const SHOWN: DeltaLogFocus = { row: KAEL, hiddenBy: null }
const HIDDEN: DeltaLogFocus = { row: KAEL, hiddenBy: 'Aria' }

const slotOf = (over: Partial<DeltaLogSlot> = {}): DeltaLogSlot => ({
  ...DELTA_LOG_SLOT_DEFAULTS,
  ...over,
})

describe('the Source and Target selections', () => {
  it("lists the column's seven sources in schema order", () => {
    expect(DELTA_SOURCES).toEqual([
      'ai_classifier',
      'piggyback_tagged_block',
      'per_turn_classifier',
      'periodic_classifier',
      'user_edit',
      'lore_agent',
      'chapter_close',
    ])
  })

  it('stores every value as null, and reads null back as every value', () => {
    expect(selectionOf([...DELTA_SOURCES].reverse(), DELTA_SOURCES)).toBeNull()
    expect(selectedValues(null, DELTA_SOURCES)).toEqual(DELTA_SOURCES)
  })

  it('stores fewer in the full list’s order, none as an empty selection, and drops a stranger', () => {
    expect(selectionOf(['user_edit', 'ai_classifier', 'bogus'], DELTA_SOURCES)).toEqual([
      'ai_classifier',
      'user_edit',
    ])
    expect(selectionOf([], DELTA_SOURCES)).toEqual([])
    expect(selectedValues([], DELTA_SOURCES)).toEqual([])
    expect(selectedValues(['user_edit'], DELTA_SOURCES)).toEqual(['user_edit'])
  })
})

describe('focusInScope', () => {
  it("keeps a focus while the scope holds its row's branch", () => {
    expect(focusInScope(SHOWN, { kind: 'branch', branchId: 'br_main' })).toBe(SHOWN)
    expect(focusInScope(SHOWN, { kind: 'story', branchIds: ['br_fork', 'br_main'] })).toBe(SHOWN)
  })

  it('drops one another branch, another story or no selection leaves behind', () => {
    expect(focusInScope(SHOWN, { kind: 'branch', branchId: 'br_fork' })).toBeNull()
    expect(focusInScope(SHOWN, { kind: 'story', branchIds: ['br_harbor'] })).toBeNull()
    expect(focusInScope(SHOWN, null)).toBeNull()
    expect(focusInScope(null, { kind: 'branch', branchId: 'br_main' })).toBeNull()
  })
})

describe('deltaLogEmptyState', () => {
  const state = (over: Partial<Parameters<typeof deltaLogEmptyState>[0]> = {}) =>
    deltaLogEmptyState({ slot: slotOf(), focus: null, rows: 0, count: 5, ...over })
  const FILTERED = slotOf({ timeRange: '5m' })

  it('is null with rows on screen, whatever the count says', () => {
    for (const count of [null, 0, 5]) {
      expect(state({ slot: FILTERED, rows: 3, count })).toBeNull()
    }
    expect(state({ rows: 3, focus: SHOWN })).toBeNull()
  })

  it('names the text that hides the focus row before anything else', () => {
    const hidden = { kind: 'focus-hidden', search: 'Aria', focus: KAEL }
    expect(state({ slot: slotOf({ search: 'Aria' }), focus: HIDDEN })).toEqual(hidden)
    expect(state({ focus: HIDDEN, count: null })).toEqual(hidden)
    expect(state({ focus: HIDDEN, count: 0 })).toEqual(hidden)
    expect(state({ focus: HIDDEN, rows: 3 })).toEqual(hidden)
  })

  it('reads the scope as empty when nothing filters it, though the count still trails', () => {
    for (const count of [null, 0, 5]) expect(state({ count })).toEqual({ kind: 'buffer-empty' })
  })

  it('reads the scope as empty under any filter once the count is 0', () => {
    expect(state({ slot: FILTERED, count: 0 })).toEqual({ kind: 'buffer-empty' })
    expect(state({ slot: slotOf({ actionId: 'act_1' }), count: 0 })).toEqual({
      kind: 'buffer-empty',
    })
  })

  it('reads as filtered while no count has landed, which holds whatever the count is', () => {
    expect(state({ slot: FILTERED, count: null })).toEqual({ kind: 'filters' })
    expect(state({ slot: slotOf({ actionId: 'act_1' }), count: null })).toEqual({
      kind: 'filters-with-tag',
      actionId: 'act_1',
      othersAtDefault: true,
    })
  })

  it('tells the filtered forms apart by the tag, and says whether other filters are off', () => {
    expect(state({ slot: FILTERED })).toEqual({ kind: 'filters' })
    expect(state({ slot: slotOf({ actionId: 'act_1' }) })).toEqual({
      kind: 'filters-with-tag',
      actionId: 'act_1',
      othersAtDefault: true,
    })
    expect(state({ slot: slotOf({ actionId: 'act_1', tables: [] }) })).toEqual({
      kind: 'filters-with-tag',
      actionId: 'act_1',
      othersAtDefault: false,
    })
  })
})

describe('the option lists', () => {
  const pairs = (options: readonly { value: string; label?: string }[]) =>
    options.map(({ value, label }) => [value, label])

  it('words each source as its rows do', () => {
    expect(pairs(sourceOptions())).toEqual([
      ['ai_classifier', 'classifier'],
      ['piggyback_tagged_block', 'piggyback'],
      ['per_turn_classifier', 'per-turn classifier'],
      ['periodic_classifier', 'periodic classifier'],
      ['user_edit', 'user'],
      ['lore_agent', 'lore agent'],
      ['chapter_close', 'chapter close'],
    ])
  })

  it("words each of the twelve tables with its rows' own prefix", () => {
    expect(tableOptions().map((option) => option.value)).toEqual(DIFF_TABLES)
    expect(tableOptions().map((option) => option.label)).toEqual([
      'Entity',
      'Lore',
      'Thread',
      'Happening',
      'Relationship',
      'Involvement',
      'Awareness',
      'Entry',
      'Chapter',
      'Translation',
      'Era flip',
      'Asset',
    ])
  })

  it('words the scope and the time presets as canon does', () => {
    expect(pairs(scopeOptions())).toEqual([
      ['branch', 'This branch'],
      ['all', 'All branches'],
    ])
    expect(pairs(timeOptions())).toEqual([
      ['all', 'All time'],
      ['5m', 'Last 5m'],
      ['15m', 'Last 15m'],
      ['1h', 'Last 1h'],
      ['6h', 'Last 6h'],
      ['24h', 'Last 24h'],
    ])
  })
})

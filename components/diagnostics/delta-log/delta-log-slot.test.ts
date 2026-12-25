import { describe, expect, it } from 'vitest'

import type { Delta } from '@/lib/db'
import { DELTA_LOG_SLOT_DEFAULTS, type DeltaLogFocus, type DeltaLogSlot } from '@/lib/stores'

import {
  clearDeltaLogFilters,
  deltaLogFiltersAtDefault,
  nudgeDeltaLog,
  withDeltaShown,
} from './delta-log-slot'

const NOW = 100_000_000

function slot(over: Partial<DeltaLogSlot> = {}): DeltaLogSlot {
  return { ...DELTA_LOG_SLOT_DEFAULTS, ...over }
}

function row(over: Partial<Delta> = {}): Delta {
  return {
    id: 'd_1',
    branchId: 'br_main',
    entryId: 'e_1',
    actionId: 'act_1',
    logPosition: 7,
    source: 'user_edit',
    targetTable: 'entities',
    targetId: 'char_kael',
    op: 'update',
    undoPayload: { name: 'Kael' },
    encodingVersion: 1,
    createdAt: NOW,
    ...over,
  }
}

function focusOn(over: Partial<Delta> = {}, hiddenBy: string | null = null): DeltaLogFocus {
  return { row: row(over), hiddenBy }
}

const shown = (over: Partial<DeltaLogSlot>, delta: Partial<Delta> = {}) =>
  withDeltaShown(slot(over), row(delta), 'br_main', NOW)

describe('withDeltaShown', () => {
  it.each<[string, Partial<DeltaLogSlot>]>([
    ['every filter at its default', {}],
    [
      'selections that hold the row',
      { sources: ['lore_agent', 'user_edit'], tables: ['entities'], timeRange: '5m' },
    ],
    ['All branches', { scope: 'all' }],
  ])('returns the slot it was given for %s', (_, over) => {
    const given = slot(over)
    expect(withDeltaShown(given, row(), 'br_main', NOW)).toBe(given)
  })

  it("widens the scope for another branch's row, and leaves it for the selected one's", () => {
    expect(shown({}, { branchId: 'br_fork' }).scope).toBe('all')
    expect(shown({}, { branchId: 'br_main' }).scope).toBe('branch')
  })

  it("adds the row's source and table to selections that lack them, an empty one included", () => {
    expect(shown({ sources: ['lore_agent'], tables: ['lore', 'threads'] })).toMatchObject({
      sources: ['lore_agent', 'user_edit'],
      tables: ['lore', 'threads', 'entities'],
    })
    expect(shown({ sources: [], tables: [] })).toMatchObject({
      sources: ['user_edit'],
      tables: ['entities'],
    })
  })

  it('stores a selection the row completes as null, which every reader takes for all', () => {
    const next = shown({
      sources: [
        'ai_classifier',
        'piggyback_tagged_block',
        'per_turn_classifier',
        'periodic_classifier',
        'lore_agent',
        'chapter_close',
      ],
      tables: [
        'lore',
        'threads',
        'happenings',
        'character_relationships',
        'happening_involvements',
        'happening_awareness',
        'story_entries',
        'chapters',
        'translations',
        'branch_era_flips',
        'entry_assets',
      ],
    })
    expect(next.sources).toBeNull()
    expect(next.tables).toBeNull()
  })

  it('lists every table for a row whose table is none of the twelve', () => {
    expect(shown({ tables: ['lore'] }, { targetTable: 'widgets' }).tables).toBeNull()
    expect(shown({ tables: null }, { targetTable: 'widgets' }).tables).toBeNull()
  })

  it("goes to all time for a row before the window's floor, and keeps it for one on the floor", () => {
    expect(shown({ timeRange: '5m' }, { createdAt: 99_700_000 }).timeRange).toBe('5m')
    expect(shown({ timeRange: '5m' }, { createdAt: 99_699_999 }).timeRange).toBe('all')
  })

  it('keeps the text, the Turn tag and the focus through every nudge at once', () => {
    const focus = focusOn()
    const given = slot({
      search: 'Oss',
      sources: ['lore_agent'],
      tables: ['lore'],
      timeRange: '1h',
      actionId: 'act_tag',
      focus,
    })
    const hidden = row({ branchId: 'br_fork', createdAt: 1 })
    expect(withDeltaShown(given, hidden, 'br_main', NOW)).toStrictEqual({
      scope: 'all',
      search: 'Oss',
      sources: ['lore_agent', 'user_edit'],
      tables: ['lore', 'entities'],
      timeRange: 'all',
      actionId: 'act_tag',
      focus,
    })
  })
})

describe('nudgeDeltaLog', () => {
  it('sets the Turn tag and drops an earlier focus for a broad arrival, moving no filter', () => {
    const given = slot({
      search: 'Oss',
      sources: ['lore_agent'],
      timeRange: '5m',
      actionId: 'act_old',
      focus: focusOn(),
    })
    const broad = { ...given, actionId: 'act_new', focus: null }
    expect(nudgeDeltaLog(given, 'act_new', null, 'br_main', NOW)).toStrictEqual(broad)
    expect(nudgeDeltaLog(given, 'act_new', null, null, NOW)).toStrictEqual(broad)
  })

  it('takes the focus with its tag and nudges, a row the text hides included', () => {
    const focus = focusOn({ branchId: 'br_fork' }, 'Oss')
    const given = slot({ search: 'Oss', sources: ['lore_agent'], focus: focusOn({ id: 'd_0' }) })
    expect(nudgeDeltaLog(given, 'act_1', focus, 'br_main', NOW)).toStrictEqual({
      scope: 'all',
      search: 'Oss',
      sources: ['lore_agent', 'user_edit'],
      tables: null,
      timeRange: 'all',
      actionId: 'act_1',
      focus,
    })
  })

  it("reads the selected branch and the window for a focus row's nudges", () => {
    const given = slot({ timeRange: '5m' })
    const onFloor = focusOn({ createdAt: 99_700_000 })
    const before = focusOn({ createdAt: 99_699_999 })
    expect(nudgeDeltaLog(given, 'act_1', onFloor, 'br_main', NOW)).toMatchObject({
      scope: 'branch',
      timeRange: '5m',
    })
    expect(nudgeDeltaLog(given, 'act_1', before, 'br_main', NOW).timeRange).toBe('all')
  })

  it('returns the slot it was given for a broad arrival under the tag it already has', () => {
    const given = slot({ actionId: 'act_1' })
    expect(nudgeDeltaLog(given, 'act_1', null, 'br_main', NOW)).toBe(given)
  })

  it('takes a focus with no selected branch and moves no filter for it', () => {
    const focus = focusOn({ branchId: 'br_fork', createdAt: 1 })
    const given = slot({ sources: ['lore_agent'], tables: ['lore'], timeRange: '5m' })
    expect(nudgeDeltaLog(given, 'act_1', focus, null, NOW)).toStrictEqual({
      ...given,
      actionId: 'act_1',
      focus,
    })
  })
})

describe('clearDeltaLogFilters', () => {
  it('returns text, Source, Target and time to their defaults, keeping the scope and the tag', () => {
    const given = slot({
      scope: 'all',
      search: 'Oss',
      sources: [],
      tables: ['lore'],
      timeRange: '24h',
      actionId: 'act_1',
      focus: focusOn(),
    })
    expect(clearDeltaLogFilters(given)).toStrictEqual({
      scope: 'all',
      search: '',
      sources: null,
      tables: null,
      timeRange: 'all',
      actionId: 'act_1',
      focus: null,
    })
  })

  it('returns the slot it was given with nothing to clear', () => {
    const given = slot({ scope: 'all', actionId: 'act_1' })
    expect(clearDeltaLogFilters(given)).toBe(given)
  })

  it('drops a focus with no filter to clear', () => {
    const given = slot({ actionId: 'act_1', focus: focusOn() })
    expect(clearDeltaLogFilters(given)).toStrictEqual(slot({ actionId: 'act_1' }))
  })
})

describe('deltaLogFiltersAtDefault', () => {
  it('looks past the scope, the Turn tag and the focus, and past spaces alone', () => {
    expect(
      deltaLogFiltersAtDefault(
        slot({ scope: 'all', actionId: 'act_1', focus: focusOn(), search: '  ' }),
      ),
    ).toBe(true)
  })

  it.each<[string, Partial<DeltaLogSlot>]>([
    ['a text', { search: 'Oss' }],
    ['a Source selection', { sources: ['user_edit'] }],
    ['an empty Target selection', { tables: [] }],
    ['a time range', { timeRange: '1h' }],
  ])('is false with %s', (_, over) => {
    expect(deltaLogFiltersAtDefault(slot(over))).toBe(false)
  })
})

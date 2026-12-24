import { describe, expect, it } from 'vitest'

import type { LogEntry } from '@/lib/diagnostics'
import { LOGS_SLOT_DEFAULTS, type LogsSlot } from '@/lib/stores'

import {
  clearLogFilters,
  debugChipListed,
  fieldsPreview,
  focusHiddenByKind,
  kindParts,
  logFieldsDisplay,
  logFiltersAtDefault,
  logLevelTone,
  logMatches,
  logsBadgeOf,
  logsEmptyState,
  sortLogs,
  subsystemOptions,
} from './logs-model'

let nextId = 0

function entry(overrides: Partial<LogEntry> = {}): LogEntry {
  nextId += 1
  return {
    id: `log_${nextId}`,
    emittedAt: 1_000,
    level: 'warn',
    kind: 'provider.reply_cut_off',
    fields: {},
    ...overrides,
  }
}

function slot(overrides: Partial<LogsSlot> = {}): LogsSlot {
  return { ...LOGS_SLOT_DEFAULTS, ...overrides }
}

describe('logMatches', () => {
  it('passes every level and subsystem at the all-on defaults', () => {
    expect(logMatches(entry({ level: 'debug', kind: 'history.entry_reverted' }), slot())).toBe(true)
  })

  it('matches the Kind as a substring, ignoring case, across the dot', () => {
    const row = entry({ kind: 'provider.reply_cut_off' })
    expect(logMatches(row, slot({ kind: 'REPLY_CUT' }))).toBe(true)
    expect(logMatches(row, slot({ kind: 'provider.reply' }))).toBe(true)
    expect(logMatches(row, slot({ kind: 'knn' }))).toBe(false)
  })

  it('ignores case in the row kind as well as in the typed text', () => {
    expect(
      logMatches(entry({ kind: 'app.Unhandled_Rejection' }), slot({ kind: 'unhandled' })),
    ).toBe(true)
  })

  it('ignores the spaces around the Kind text, and passes every row for spaces alone', () => {
    const row = entry({ kind: 'provider.reply_cut_off' })
    expect(logMatches(row, slot({ kind: ' reply_cut ' }))).toBe(true)
    expect(logMatches(row, slot({ kind: '   ' }))).toBe(true)
    expect(logMatches(row, slot({ kind: 'reply cut' }))).toBe(false)
  })

  it('hides a level the slot does not show', () => {
    expect(logMatches(entry({ level: 'warn' }), slot({ levels: ['error'] }))).toBe(false)
    expect(logMatches(entry({ level: 'error' }), slot({ levels: ['error'] }))).toBe(true)
  })

  it("reads the subsystem from the kind's prefix, not from anywhere in it", () => {
    const shown = slot({ subsystems: ['app'] })
    expect(logMatches(entry({ kind: 'app.unhandled_rejection' }), shown)).toBe(true)
    expect(logMatches(entry({ kind: 'reader.app_resumed' }), shown)).toBe(false)
  })

  it('applies the Turn tag only while one is set', () => {
    const tagged = slot({ actionId: 'act_a' })
    expect(logMatches(entry({ actionId: 'act_a' }), tagged)).toBe(true)
    expect(logMatches(entry({ actionId: 'act_b' }), tagged)).toBe(false)
    expect(logMatches(entry(), tagged)).toBe(false)
    expect(logMatches(entry(), slot())).toBe(true)
  })

  it('enforces no minimum selection: with no level shown, no row passes', () => {
    expect(logMatches(entry({ level: 'error' }), slot({ levels: [] }))).toBe(false)
  })

  it('enforces no minimum selection for Subsystem: with none shown, no row passes', () => {
    expect(logMatches(entry(), slot({ subsystems: [] }))).toBe(false)
  })
})

describe('sortLogs', () => {
  it('puts the newest emittedAt first', () => {
    const old = entry({ emittedAt: 1 })
    const mid = entry({ emittedAt: 2 })
    const recent = entry({ emittedAt: 3 })
    expect(sortLogs([mid, old, recent])).toEqual([recent, mid, old])
  })

  it('orders equal times newest-arrived first, and keeps that order as rows append', () => {
    const first = entry({ emittedAt: 5 })
    const second = entry({ emittedAt: 5 })
    const older = entry({ emittedAt: 1 })
    expect(sortLogs([first, second, older])).toEqual([second, first, older])
    const third = entry({ emittedAt: 5 })
    expect(sortLogs([first, second, older, third])).toEqual([third, second, first, older])
  })

  it('places a late row by its time, not at the top', () => {
    const early = entry({ emittedAt: 10 })
    const late = entry({ emittedAt: 20 })
    const drained = entry({ emittedAt: 15 })
    expect(sortLogs([early, late, drained])).toEqual([late, drained, early])
  })

  it('leaves the buffer it was given in place', () => {
    const buffer = [entry({ emittedAt: 1 }), entry({ emittedAt: 2 })]
    const before = [...buffer]
    sortLogs(buffer)
    expect(buffer).toEqual(before)
  })
})

describe('logsBadgeOf', () => {
  it('is a neutral zero for an empty buffer', () => {
    expect(logsBadgeOf([])).toEqual({ count: 0, tone: 'neutral' })
  })

  it('stays neutral with debug rows alone', () => {
    expect(logsBadgeOf([entry({ level: 'debug' })])).toEqual({ count: 1, tone: 'neutral' })
  })

  it('turns warning with a warn alone', () => {
    expect(logsBadgeOf([entry({ level: 'warn' })])).toEqual({ count: 1, tone: 'warning' })
  })

  it('turns warning with any warn', () => {
    expect(logsBadgeOf([entry({ level: 'debug' }), entry({ level: 'warn' })])).toEqual({
      count: 2,
      tone: 'warning',
    })
  })

  it('turns danger with an error alone', () => {
    expect(logsBadgeOf([entry({ level: 'error' })])).toEqual({ count: 1, tone: 'danger' })
  })

  it('turns danger with any error, whatever else is resident', () => {
    expect(
      logsBadgeOf([entry({ level: 'warn' }), entry({ level: 'error' }), entry({ level: 'debug' })]),
    ).toEqual({ count: 3, tone: 'danger' })
  })
})

describe('subsystemOptions', () => {
  it("lists the subsystems in the tuple's own order", () => {
    expect(subsystemOptions()).toEqual([
      'pipeline',
      'action_layer',
      'classifier',
      'retrieval',
      'provider',
      'embedder',
      'translation',
      'memory',
      'bootstrap',
      'calendar',
      'app',
      'reader',
      'history',
    ])
  })
})

describe('logLevelTone', () => {
  it('tones warn as warning, error as danger and debug as neutral', () => {
    expect(logLevelTone('warn')).toBe('warning')
    expect(logLevelTone('error')).toBe('danger')
    expect(logLevelTone('debug')).toBe('neutral')
  })
})

describe('debugChipListed', () => {
  it('lists the chip while debug capture is on, with no debug row', () => {
    expect(debugChipListed(true, [entry({ level: 'warn' })])).toBe(true)
  })

  it('lists the chip while capture is on and a debug row is resident', () => {
    expect(debugChipListed(true, [entry({ level: 'debug' })])).toBe(true)
  })

  it('lists it with capture off while a debug row is resident', () => {
    expect(debugChipListed(false, [entry({ level: 'warn' }), entry({ level: 'debug' })])).toBe(true)
  })

  it('unlists it with neither', () => {
    expect(debugChipListed(false, [entry({ level: 'warn' }), entry({ level: 'error' })])).toBe(
      false,
    )
  })
})

describe('kindParts', () => {
  it('splits at the first dot', () => {
    expect(kindParts('provider.reply_cut_off')).toEqual({
      subsystem: 'provider',
      event: 'reply_cut_off',
    })
    expect(kindParts('app.main.nested')).toEqual({ subsystem: 'app', event: 'main.nested' })
  })
})

describe('fieldsPreview', () => {
  it('prints the fields as one line of JSON, in their own order', () => {
    expect(fieldsPreview({ cause: 'unknown', outputTokens: 2048 })).toBe(
      '{"cause":"unknown","outputTokens":2048}',
    )
  })

  it('keeps a multi-line value on one line', () => {
    expect(fieldsPreview({ note: 'a\nb' })).toBe('{"note":"a\\nb"}')
  })

  it("keeps main's process stamp, last, in the text", () => {
    expect(fieldsPreview({ reason: 'boom', process: 'main' })).toBe(
      '{"reason":"boom","process":"main"}',
    )
  })

  it('prints empty fields as {}', () => {
    expect(fieldsPreview({})).toBe('{}')
  })

  it('falls back to String for a bigint instead of throwing', () => {
    expect(fieldsPreview({ tokens: BigInt(12) })).toBe('[object Object]')
  })

  it('falls back to String for a cycle instead of throwing', () => {
    const fields: Record<string, unknown> = { name: 'loop' }
    fields.self = fields
    expect(fieldsPreview(fields)).toBe('[object Object]')
  })

  it('survives a cycle whose own toString is not callable', () => {
    const fields: Record<string, unknown> = { toString: 'label' }
    fields.self = fields
    expect(fieldsPreview(fields)).toBe('[object Object]')
  })

  it('survives a null-prototype object holding a bigint', () => {
    const fields: Record<string, unknown> = Object.assign(Object.create(null), {
      tokens: BigInt(12),
    })
    expect(fieldsPreview(fields)).toBe('[object Object]')
  })
})

describe('logFieldsDisplay', () => {
  it('hands JSON-safe fields to the block as data', () => {
    expect(logFieldsDisplay({ cause: 'unknown' })).toEqual({
      kind: 'json',
      data: { cause: 'unknown' },
    })
  })

  it('hands empty fields over as data, which the block prints as {}', () => {
    expect(logFieldsDisplay({})).toEqual({ kind: 'json', data: {} })
  })

  it('gives text for fields JSON cannot hold', () => {
    expect(logFieldsDisplay({ tokens: BigInt(1) })).toEqual({
      kind: 'text',
      text: '[object Object]',
    })
    const fields: Record<string, unknown> = {}
    fields.self = fields
    expect(logFieldsDisplay(fields)).toEqual({ kind: 'text', text: '[object Object]' })
  })

  it('gives text for a cycle whose own toString is not callable', () => {
    const fields: Record<string, unknown> = { toString: 'label' }
    fields.self = fields
    expect(logFieldsDisplay(fields)).toEqual({ kind: 'text', text: '[object Object]' })
  })

  it('gives text for a null-prototype object holding a bigint', () => {
    const fields: Record<string, unknown> = Object.assign(Object.create(null), {
      tokens: BigInt(1),
    })
    expect(logFieldsDisplay(fields)).toEqual({ kind: 'text', text: '[object Object]' })
  })
})

describe('focusHiddenByKind', () => {
  const focus = entry({ kind: 'retrieval.knn_error', level: 'error' })

  it('is undefined with no focus', () => {
    expect(focusHiddenByKind([focus], slot({ kind: 'provider' }))).toBeUndefined()
  })

  it('gives the resident focus row while the Kind text hides it', () => {
    expect(focusHiddenByKind([focus], slot({ kind: 'provider', focusId: focus.id }))).toBe(focus)
  })

  it('is undefined for Kind text that matches but for the spaces around it, or is all spaces', () => {
    expect(focusHiddenByKind([focus], slot({ kind: ' knn ', focusId: focus.id }))).toBeUndefined()
    expect(focusHiddenByKind([focus], slot({ kind: '  ', focusId: focus.id }))).toBeUndefined()
  })

  it('is undefined once the focus row has left the buffer', () => {
    expect(focusHiddenByKind([], slot({ kind: 'provider', focusId: focus.id }))).toBeUndefined()
  })

  it('is undefined once the focus row has left, even while other rows remain', () => {
    const other = entry({ kind: 'retrieval.knn_other' })
    expect(
      focusHiddenByKind([other], slot({ kind: 'provider', focusId: focus.id })),
    ).toBeUndefined()
  })

  it('finds the focus row by its id, not by its position in the buffer', () => {
    const matching = entry({ kind: 'provider.reply_cut_off' })
    expect(
      focusHiddenByKind([matching, focus], slot({ kind: 'provider', focusId: focus.id })),
    ).toBe(focus)
  })

  it('is undefined for a focus row that matches, whatever other rows the Kind text hides', () => {
    const other = entry({ kind: 'provider.reply_cut_off' })
    expect(
      focusHiddenByKind([other, focus], slot({ kind: 'knn', focusId: focus.id })),
    ).toBeUndefined()
  })

  it('reads the Kind alone, not the other filters', () => {
    expect(
      focusHiddenByKind([focus], slot({ kind: 'knn', levels: ['warn'], focusId: focus.id })),
    ).toBeUndefined()
  })
})

describe('logsEmptyState', () => {
  const tagged = slot({ actionId: 'act_a' })
  const hidden = entry()
  const searched = slot({ actionId: 'act_a', kind: 'knn' })

  it('is buffer-empty with no rows, ahead of everything else', () => {
    expect(logsEmptyState({ total: 0, visible: 0, slot: tagged, hiddenFocus: hidden })).toEqual({
      kind: 'buffer-empty',
    })
  })

  it.each([2, 0])(
    'names the hidden focus ahead of the filter states, %i rows visible',
    (visible) => {
      expect(logsEmptyState({ total: 4, visible, slot: searched, hiddenFocus: hidden })).toEqual({
        kind: 'focus-hidden',
        search: 'knn',
        focus: hidden,
      })
    },
  )

  it('names the tag while one is set and nothing shows, and says whether the rest is off', () => {
    expect(logsEmptyState({ total: 4, visible: 0, slot: tagged, hiddenFocus: undefined })).toEqual({
      kind: 'filters-with-tag',
      actionId: 'act_a',
      othersAtDefault: true,
    })
    expect(
      logsEmptyState({ total: 4, visible: 0, slot: searched, hiddenFocus: undefined }),
    ).toEqual({
      kind: 'filters-with-tag',
      actionId: 'act_a',
      othersAtDefault: false,
    })
  })

  it('is filters with no tag and nothing shown', () => {
    expect(logsEmptyState({ total: 4, visible: 0, slot: slot(), hiddenFocus: undefined })).toEqual({
      kind: 'filters',
    })
  })

  it('is null while rows show', () => {
    expect(
      logsEmptyState({ total: 4, visible: 1, slot: tagged, hiddenFocus: undefined }),
    ).toBeNull()
  })
})

describe('clearLogFilters', () => {
  const filtered = slot({
    kind: 'knn',
    levels: ['error'],
    subsystems: ['retrieval'],
    actionId: 'act_a',
    expandedId: 'log_x',
    focusId: 'log_x',
  })

  it('resets Kind, Level and Subsystem, and keeps the tag, the open row and the focus', () => {
    expect(clearLogFilters(filtered, true)).toEqual({
      kind: '',
      levels: ['warn', 'error', 'debug'],
      subsystems: [
        'pipeline',
        'action_layer',
        'classifier',
        'retrieval',
        'provider',
        'embedder',
        'translation',
        'memory',
        'bootstrap',
        'calendar',
        'app',
        'reader',
        'history',
      ],
      actionId: 'act_a',
      expandedId: 'log_x',
      focusId: 'log_x',
    })
  })

  it('drops the Turn tag when not asked to keep it', () => {
    expect(clearLogFilters(filtered, false).actionId).toBeNull()
  })
})

describe('logFiltersAtDefault', () => {
  it('holds at the defaults, with a Turn tag set, and in any order', () => {
    expect(logFiltersAtDefault(slot())).toBe(true)
    expect(logFiltersAtDefault(slot({ actionId: 'act_a' }))).toBe(true)
    expect(logFiltersAtDefault(slot({ levels: ['debug', 'warn', 'error'] }))).toBe(true)
  })

  it('holds with a Kind of spaces alone, which filters nothing', () => {
    expect(logFiltersAtDefault(slot({ kind: '  ' }))).toBe(true)
  })

  it('fails with Kind text, a level hidden, or a subsystem hidden', () => {
    expect(logFiltersAtDefault(slot({ kind: 'x' }))).toBe(false)
    expect(logFiltersAtDefault(slot({ levels: ['warn', 'error'] }))).toBe(false)
    expect(
      logFiltersAtDefault(
        slot({
          subsystems: [
            'action_layer',
            'classifier',
            'retrieval',
            'provider',
            'embedder',
            'translation',
            'memory',
            'bootstrap',
            'calendar',
            'app',
            'reader',
            'history',
          ],
        }),
      ),
    ).toBe(false)
  })
})

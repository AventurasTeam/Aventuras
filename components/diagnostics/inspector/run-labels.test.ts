import { describe, expect, it } from 'vitest'

import type { TurnCapture } from '@/lib/diagnostics'
import type { TurnBoundary } from '@/lib/history'
import { t } from '@/lib/i18n'

import { groupTurns, type Turn } from './group-turns'
import {
  entryKnownAt,
  entryLabel,
  namedEntries,
  outcomeLabel,
  runDuration,
  runKindLabel,
  runSummary,
  runTarget,
  turnLabel,
  type EntryLabel,
  type RunText,
} from './run-labels'
import type { BoundariesRead } from './use-turn-boundaries'
import { storyRun } from '../stories/turn-fixtures'

/** A read of `br_main` sent at `issuedAt`, holding entry 47 unless told otherwise. */
function readAt(issuedAt: number, entries: Record<string, number> = { entry_47: 47 }) {
  const rows = Object.entries(entries).map(
    ([entryId, position]): TurnBoundary => ({
      entryId,
      position,
      kind: 'ai_reply',
      createPosition: position,
      createActionId: `act_${entryId}`,
    }),
  )
  const read: BoundariesRead = {
    issuedAt,
    rows,
    byId: new Map(rows.map((row) => [row.entryId, row])),
  }
  return read
}

function turnOf(...runs: TurnCapture[]): Turn {
  return groupTurns(runs, 'br_main')[0]
}

const ENTRY_47: EntryLabel = { state: 'entry', text: 'entry #47' }
const PENDING: EntryLabel = { state: 'pending', text: 'entry …' }
const REMOVED: EntryLabel = { state: 'removed', text: 'entry (removed)' }

const perTurn = (over: Partial<TurnCapture> = {}) =>
  storyRun({ actionId: 'act_turn', startedAt: 1_000, endedAt: 5_000, ...over } as Parameters<
    typeof storyRun
  >[0])

const classifierPass = storyRun({
  actionId: 'act_pass',
  kind: 'periodic-classifier',
  anchorEntryId: 'entry_47',
  startedAt: 6_000,
  endedAt: 7_000,
  summary: { kind: 'periodic-classifier', fromPosition: 44, toPosition: 47 },
})

describe('runKindLabel', () => {
  it.each([
    ['per-turn', 'per-turn'],
    ['periodic-classifier', 'classifier'],
    ['chapter-close', 'chapter close'],
    ['chapter-summary-regen', 'summary regen'],
    ['suggestion-refresh', 'suggestions'],
    ['translation-retry', 'translation retry'],
  ])('reads %s as %s', (kind, label) => {
    expect(runKindLabel(kind)).toBe(label)
  })

  it('shows a kind it has no word for as stored', () => {
    expect(runKindLabel('world-sweep')).toBe('world-sweep')
  })
})

describe('outcomeLabel', () => {
  it('names each outcome, and a run with none as in flight', () => {
    expect(outcomeLabel(storyRun({ actionId: 'a' }))).toBe('completed')
    expect(outcomeLabel(storyRun({ actionId: 'a', outcome: 'aborted' }))).toBe('aborted')
    expect(outcomeLabel(storyRun({ actionId: 'a', outcome: 'failed' }))).toBe('failed')
    expect(outcomeLabel(storyRun({ actionId: 'a', endedAt: undefined }))).toBe('in flight')
  })
})

describe('the run count', () => {
  it('reads one run and several', () => {
    expect(t('diagnostics:turns.labels.runCount', { count: 1 })).toBe('1 run')
    expect(t('diagnostics:turns.labels.runCount', { count: 3 })).toBe('3 runs')
  })
})

describe('entryKnownAt', () => {
  it("is a per-turn run's end, since its entry lands while it runs, and null until then", () => {
    expect(entryKnownAt(turnOf(perTurn({ anchorEntryId: 'entry_47' })))).toBe(5_000)
    expect(
      entryKnownAt(turnOf(perTurn({ anchorEntryId: 'entry_47', endedAt: undefined }))),
    ).toBeNull()
  })

  it("is any other run's start, in flight or not: it found its anchor there", () => {
    expect(entryKnownAt(turnOf(classifierPass))).toBe(6_000)
    const open = storyRun({
      actionId: 'act_close',
      kind: 'chapter-close',
      anchorEntryId: 'entry_47',
      startedAt: 8_000,
      endedAt: undefined,
    })
    expect(entryKnownAt(turnOf(open))).toBe(8_000)
  })

  it('is the earliest its runs give', () => {
    expect(entryKnownAt(turnOf(perTurn({ anchorEntryId: 'entry_47' }), classifierPass))).toBe(5_000)
    expect(
      entryKnownAt(
        turnOf(perTurn({ anchorEntryId: 'entry_47', endedAt: undefined }), classifierPass),
      ),
    ).toBe(6_000)
  })
})

describe('entryLabel', () => {
  it.each<[string, number | null, BoundariesRead | null, EntryLabel]>([
    ['an entry the read holds', 5_000, readAt(6_000), ENTRY_47],
    ['one it holds though it was sent before', 5_000, readAt(1_000), ENTRY_47],
    ['one it holds that a run in flight just wrote', null, readAt(1_000), ENTRY_47],
    ['no read yet', 5_000, null, PENDING],
    ['one lacking from a read sent before', 5_000, readAt(4_999, {}), PENDING],
    ['one lacking from a read sent in the same millisecond', 5_000, readAt(5_000, {}), PENDING],
    ['one lacking while its run is in flight', null, readAt(9_000, {}), PENDING],
    ['one lacking from a read sent after', 5_000, readAt(5_001, {}), REMOVED],
  ])('reads %s', (_, knownAt, read, label) => {
    expect(entryLabel('entry_47', knownAt, read)).toEqual(label)
  })
})

describe('turnLabel', () => {
  it('names the anchor, and tells a removed one by the turn as a whole', () => {
    const turn = turnOf(perTurn({ anchorEntryId: 'entry_47' }), classifierPass)
    expect(turnLabel(turn, readAt(9_000))).toEqual(ENTRY_47)
    expect(turnLabel(turn, null)).toEqual(PENDING)
    // Between the two runs' times: the earlier one is enough.
    expect(turnLabel(turn, readAt(5_500, {}))).toEqual(REMOVED)
  })

  it('says a singleton has no entry, and none yet while its run is in flight', () => {
    expect(turnLabel(turnOf(perTurn({ endedAt: undefined })), null)).toEqual({
      state: 'entry',
      text: 'no entry yet',
    })
    expect(turnLabel(turnOf(perTurn({ outcome: 'aborted' })), null)).toEqual({
      state: 'entry',
      text: 'no entry',
    })
  })
})

describe('runTarget', () => {
  const read = readAt(9_000)
  const background = (summary: NonNullable<TurnCapture['summary']>) =>
    storyRun({
      actionId: 'act_bg',
      kind: summary.kind,
      anchorEntryId: 'entry_47',
      startedAt: 6_000,
      endedAt: 7_000,
      summary,
    })
  const text = (value: string): RunText => ({ kind: 'text', text: value })
  const NOTHING: RunText = { kind: 'none' }
  const close = { kind: 'chapter-close', chapterId: 'chap_3' } as const

  it.each<[string, TurnCapture, RunText]>([
    [
      'the entry a per-turn run wrote',
      perTurn({ anchorEntryId: 'entry_47' }),
      { kind: 'entry', label: ENTRY_47 },
    ],
    ['a dash while it has written none', perTurn({ endedAt: undefined }), text('—')],
    [
      'the entry a run in flight has already written',
      perTurn({ anchorEntryId: 'entry_47', endedAt: undefined }),
      { kind: 'entry', label: ENTRY_47 },
    ],
    ['nothing once it ended with none', perTurn({ outcome: 'aborted' }), NOTHING],
    [
      "a suggestion refresh's entry",
      background({ kind: 'suggestion-refresh', targetEntryId: 'entry_47' }),
      { kind: 'entry', label: ENTRY_47 },
    ],
    ["a pass's window", classifierPass, text('#44–47')],
    [
      'a window of one entry',
      background({ kind: 'periodic-classifier', fromPosition: 44, toPosition: 44 }),
      text('#44'),
    ],
    ["a close's chapter", background({ ...close, sequenceNumber: 3 }), text('ch. 3')],
    [
      "a re-run's chapter",
      background({ ...close, sequenceNumber: 3, rerun: true }),
      text('ch. 3 · re-run'),
    ],
    [
      'a close still drawing its boundary, with no summary',
      storyRun({ actionId: 'act_close', kind: 'chapter-close', endedAt: undefined }),
      text('closing…'),
    ],
    [
      'a close with no number yet',
      storyRun({
        actionId: 'act_close',
        kind: 'chapter-close',
        endedAt: undefined,
        summary: close,
      }),
      text('closing…'),
    ],
    [
      'the chapter of a close in flight once it has a number',
      storyRun({
        actionId: 'act_close',
        kind: 'chapter-close',
        endedAt: undefined,
        summary: { ...close, sequenceNumber: 3 },
      }),
      text('ch. 3'),
    ],
    ['nothing for a close that ended with none', background(close), NOTHING],
    [
      "a regenerated summary's chapter",
      background({ kind: 'chapter-summary-regen', chapterId: 'chap_3', sequenceNumber: 3 }),
      text('ch. 3'),
    ],
    [
      'nothing for a translation retry',
      background({ kind: 'translation-retry', targetTable: 'lore', targetId: 'lore_1' }),
      NOTHING,
    ],
    [
      'nothing with no summary',
      storyRun({ actionId: 'act_bg', kind: 'periodic-classifier', anchorEntryId: 'entry_47' }),
      NOTHING,
    ],
    [
      'nothing for a pass in flight with no summary',
      storyRun({ actionId: 'act_bg', kind: 'periodic-classifier', endedAt: undefined }),
      NOTHING,
    ],
    [
      'nothing for a close that ended before its boundary',
      storyRun({ actionId: 'act_close', kind: 'chapter-close', outcome: 'failed' }),
      NOTHING,
    ],
  ])('gives %s', (_, run, expected) => {
    expect(runTarget(run, read)).toEqual(expected)
  })

  it('tells a removed entry by the time its own run gives', () => {
    const run = perTurn({ anchorEntryId: 'entry_47' })
    expect(runTarget(run, readAt(5_000, {}))).toEqual({ kind: 'entry', label: PENDING })
    expect(runTarget(run, readAt(5_001, {}))).toEqual({ kind: 'entry', label: REMOVED })
  })

  it("tells a suggestion refresh's removed entry by the run's start", () => {
    const refresh = storyRun({
      actionId: 'act_refresh',
      kind: 'suggestion-refresh',
      startedAt: 6_000,
      endedAt: 7_000,
      summary: { kind: 'suggestion-refresh', targetEntryId: 'entry_47' },
    })
    expect(runTarget(refresh, readAt(5_999, {}))).toEqual({ kind: 'entry', label: PENDING })
    expect(runTarget(refresh, readAt(6_001, {}))).toEqual({ kind: 'entry', label: REMOVED })
  })
})

describe('runSummary', () => {
  const failedClose = (outcomeReason: string) =>
    storyRun({
      actionId: 'act_close',
      kind: 'chapter-close',
      outcome: 'failed',
      outcomeReason,
      summary: { kind: 'chapter-close', chapterId: 'chap_3', sequenceNumber: 3 },
    })

  it("is a completed run's target", () => {
    expect(runSummary(classifierPass, null)).toEqual({ kind: 'text', text: '#44–47' })
  })

  it.each([
    ['context-window', 'context-window'],
    ['provider: 429\nRetry after 20 s', 'provider: 429'],
    ['\n  \r\n  schema mismatch\r\nat reply.scene', 'schema mismatch'],
  ])("is the first line with text of a failed run's reason: %j", (reason, line) => {
    expect(runSummary(failedClose(reason), null)).toEqual({ kind: 'reason', text: line })
  })

  it("is an aborted run's reason as stored, and its target stays what it worked on", () => {
    const run = storyRun({
      actionId: 'act_close',
      kind: 'chapter-close',
      outcome: 'aborted',
      outcomeReason: 'user-cancel',
      summary: { kind: 'chapter-close', chapterId: 'chap_3', sequenceNumber: 3 },
    })
    expect(runSummary(run, null)).toEqual({ kind: 'reason', text: 'user-cancel' })
    expect(runTarget(run, null)).toEqual({ kind: 'text', text: 'ch. 3' })
  })

  it('falls back to the target for a reason with no text', () => {
    expect(runSummary(failedClose(' \n '), null)).toEqual({ kind: 'text', text: 'ch. 3' })
  })
})

describe('runDuration', () => {
  it("is the hub's one duration form, and a dash while in flight", () => {
    expect(runDuration(storyRun({ actionId: 'a', startedAt: 1_000, endedAt: 9_420 }))).toBe('8.42s')
    expect(runDuration(storyRun({ actionId: 'a', startedAt: 1_000, endedAt: undefined }))).toBe(
      '——',
    )
  })
})

describe('namedEntries', () => {
  it('lists each anchor and each entry a run names, with the time each label goes by', () => {
    const turns = groupTurns(
      [
        perTurn({ anchorEntryId: 'entry_47' }),
        storyRun({
          actionId: 'act_refresh',
          kind: 'suggestion-refresh',
          anchorEntryId: 'entry_47',
          startedAt: 6_000,
          summary: { kind: 'suggestion-refresh', targetEntryId: 'entry_45' },
        }),
        storyRun({
          actionId: 'act_open',
          anchorEntryId: 'entry_49',
          startedAt: 8_000,
          endedAt: undefined,
        }),
        storyRun({ actionId: 'act_none', startedAt: 9_000, endedAt: undefined }),
      ],
      'br_main',
    )

    expect(namedEntries(turns)).toEqual([
      { entryId: 'entry_49', knownAt: null },
      { entryId: 'entry_49', knownAt: null },
      { entryId: 'entry_47', knownAt: 5_000 },
      { entryId: 'entry_47', knownAt: 5_000 },
      { entryId: 'entry_45', knownAt: 6_000 },
    ])
  })
})

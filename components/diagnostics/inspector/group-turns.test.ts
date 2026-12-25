import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  __resetDiagnosticsGate,
  clearBuffers,
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
  type TurnCapture,
} from '@/lib/diagnostics'

import {
  findTurn,
  groupTurns,
  isExpanded,
  residentTurns,
  runsOf,
  scopeOf,
  turnKeyOf,
  visibleRuns,
  type Turn,
} from './group-turns'
import { T0 } from '../stories/at-time'
import { recordRun, storyRun, TURN_BRANCH } from '../stories/turn-fixtures'

/** A background run on the head entry it found. */
function onEntry(actionId: string, entryId: string, startedAt: number): TurnCapture {
  return storyRun({ actionId, kind: 'periodic-classifier', anchorEntryId: entryId, startedAt })
}

const shape = (turns: readonly Turn[]) =>
  turns.map((turn) => [turn.key, turn.runs.map((run) => run.actionId)])

describe('groupTurns', () => {
  it('groups the runs on one anchor into one turn, in start order whatever the buffer holds', () => {
    const turns = groupTurns(
      [
        onEntry('act_close', 'entry_47', 9_000),
        storyRun({ actionId: 'act_turn', anchorEntryId: 'entry_47', startedAt: 1_000 }),
        onEntry('act_pass', 'entry_47', 5_000),
      ],
      'br_main',
    )

    expect(shape(turns)).toEqual([['br_main:entry_47', ['act_turn', 'act_pass', 'act_close']]])
    expect(turns[0]).toMatchObject({ branchId: 'br_main', anchorEntryId: 'entry_47' })
  })

  it('keeps buffer order for runs that start in one millisecond', () => {
    const turns = groupTurns(
      [onEntry('act_b', 'entry_47', 5_000), onEntry('act_a', 'entry_47', 5_000)],
      'br_main',
    )

    expect(shape(turns)).toEqual([['br_main:entry_47', ['act_b', 'act_a']]])
  })

  // The older turn's last run is the newest run of all.
  it('orders turns newest first by their earliest run, not by their latest', () => {
    const turns = groupTurns(
      [
        storyRun({ actionId: 'act_1', anchorEntryId: 'entry_45', startedAt: 1_000 }),
        storyRun({ actionId: 'act_2', anchorEntryId: 'entry_47', startedAt: 5_000 }),
        onEntry('act_3', 'entry_45', 9_000),
      ],
      'br_main',
    )

    expect(shape(turns)).toEqual([
      ['br_main:entry_47', ['act_2']],
      ['br_main:entry_45', ['act_1', 'act_3']],
    ])
  })

  it('puts the later recorded of two turns that start together first', () => {
    const turns = groupTurns(
      [onEntry('act_1', 'entry_45', 5_000), onEntry('act_2', 'entry_47', 5_000)],
      'br_main',
    )

    expect(shape(turns)).toEqual([
      ['br_main:entry_47', ['act_2']],
      ['br_main:entry_45', ['act_1']],
    ])
  })

  it("drops another branch's captures, a fork's turn on the same entry included", () => {
    const captures = [
      onEntry('act_main', 'entry_47', 1_000),
      storyRun({
        actionId: 'act_fork',
        branchId: 'br_fork',
        anchorEntryId: 'entry_47',
        startedAt: 2_000,
      }),
    ]

    expect(shape(groupTurns(captures, 'br_main'))).toEqual([['br_main:entry_47', ['act_main']]])
    expect(shape(groupTurns(captures, 'br_fork'))).toEqual([['br_fork:entry_47', ['act_fork']]])
    expect(groupTurns(captures, 'br_other')).toEqual([])
  })

  it('gives each run with no anchor a turn of its own', () => {
    const turns = groupTurns(
      [
        storyRun({ actionId: 'act_1', startedAt: 1_000, outcome: 'aborted' }),
        storyRun({ actionId: 'act_2', startedAt: 2_000, endedAt: undefined }),
      ],
      'br_main',
    )

    expect(shape(turns)).toEqual([
      ['run:act_2', ['act_2']],
      ['run:act_1', ['act_1']],
    ])
    expect(turns.map((turn) => turn.anchorEntryId)).toEqual([null, null])
  })

  it('makes a normal turn of the runs left once the per-turn capture is gone', () => {
    const turns = groupTurns(
      [onEntry('act_pass', 'entry_47', 5_000), onEntry('act_close', 'entry_47', 9_000)],
      'br_main',
    )

    expect(shape(turns)).toEqual([['br_main:entry_47', ['act_pass', 'act_close']]])
  })
})

describe('a key made in flight', () => {
  const inFlight = storyRun({ actionId: 'act_1', endedAt: undefined })
  const landed = storyRun({ actionId: 'act_1', endedAt: undefined, anchorEntryId: 'entry_47' })
  const before = groupTurns([inFlight], 'br_main')
  const after = groupTurns([landed], 'br_main')

  it('names the singleton while the run has no anchor', () => {
    expect(turnKeyOf(inFlight)).toBe('run:act_1')
    expect(findTurn(before, 'run:act_1')).toBe(before[0])
  })

  it('finds the turn the run joined, for a selection and for an expansion', () => {
    expect(turnKeyOf(landed)).toBe('br_main:entry_47')
    expect(findTurn(after, 'run:act_1')).toBe(after[0])
    expect(isExpanded(after[0], ['run:act_1'])).toBe(true)
    expect(scopeOf(after, { kind: 'turn', key: 'run:act_1' })).toEqual({
      kind: 'turn',
      turn: after[0],
    })
  })

  it("finds nothing for another run's key or another turn's", () => {
    expect(findTurn(after, 'run:act_2')).toBeNull()
    expect(findTurn(after, 'br_main:entry_45')).toBeNull()
    expect(isExpanded(after[0], ['run:act_2', 'br_main:entry_45'])).toBe(false)
    expect(isExpanded(after[0], ['br_main:entry_47'])).toBe(true)
  })
})

describe('scopeOf', () => {
  const captures = [
    storyRun({ actionId: 'act_turn', anchorEntryId: 'entry_47', startedAt: 1_000 }),
    onEntry('act_pass', 'entry_47', 5_000),
    storyRun({ actionId: 'act_fork', branchId: 'br_fork', anchorEntryId: 'entry_47' }),
  ]
  const turns = groupTurns(captures, 'br_main')

  it('gives a turn with every run, and a run with its turn', () => {
    const turnScope = scopeOf(turns, { kind: 'turn', key: 'br_main:entry_47' })
    const runScope = scopeOf(turns, { kind: 'run', actionId: 'act_pass' })

    expect(turnScope).toEqual({ kind: 'turn', turn: turns[0] })
    expect(runScope).toEqual({ kind: 'run', turn: turns[0], run: captures[1] })
    expect(turnScope && runsOf(turnScope)).toEqual([captures[0], captures[1]])
    expect(runScope && runsOf(runScope)).toEqual([captures[1]])
  })

  it('is null with no selection, and for one that has nothing on this branch', () => {
    expect(scopeOf(turns, null)).toBeNull()
    expect(scopeOf(turns, { kind: 'run', actionId: 'act_fork' })).toBeNull()
    expect(scopeOf(turns, { kind: 'turn', key: 'br_fork:entry_47' })).toBeNull()
  })
})

describe('visibleRuns', () => {
  const [turn] = groupTurns(
    [
      storyRun({ actionId: 'act_done', anchorEntryId: 'entry_47', startedAt: 1_000 }),
      storyRun({
        actionId: 'act_failed',
        kind: 'periodic-classifier',
        anchorEntryId: 'entry_47',
        startedAt: 2_000,
        outcome: 'failed',
      }),
      storyRun({
        actionId: 'act_open',
        kind: 'chapter-close',
        anchorEntryId: 'entry_47',
        startedAt: 3_000,
        endedAt: undefined,
      }),
    ],
    'br_main',
  )
  const idsWith = (outcomes: Parameters<typeof visibleRuns>[1]) =>
    visibleRuns(turn, outcomes).map((run) => run.actionId)

  it('keeps the runs whose outcome is on, and a run in flight whatever is on', () => {
    expect(idsWith(['completed', 'aborted', 'failed'])).toEqual([
      'act_done',
      'act_failed',
      'act_open',
    ])
    expect(idsWith(['failed'])).toEqual(['act_failed', 'act_open'])
    expect(idsWith([])).toEqual(['act_open'])
  })
})

describe('residentTurns', () => {
  it("holds each capture's key, its run key and its id, on every branch", () => {
    expect(
      residentTurns([
        storyRun({ actionId: 'act_1', anchorEntryId: 'entry_47' }),
        storyRun({ actionId: 'act_2', branchId: 'br_fork', anchorEntryId: 'entry_47' }),
        storyRun({ actionId: 'act_3', endedAt: undefined }),
      ]),
    ).toEqual({
      turnKeys: new Set([
        'br_main:entry_47',
        'run:act_1',
        'br_fork:entry_47',
        'run:act_2',
        'run:act_3',
      ]),
      runIds: new Set(['act_1', 'act_2', 'act_3']),
    })
  })
})

// Tests build captures with `storyRun` and stories record them: both must be what a run leaves.
describe('the turn fixtures', () => {
  beforeEach(() => {
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
  })
  afterEach(() => {
    clearBuffers()
    __resetDiagnosticsGate()
  })

  it.each<[string, TurnCapture, TurnCapture]>([
    [
      'a completed per-turn run with its phases',
      storyRun({
        actionId: 'act_1',
        anchorEntryId: 'entry_47',
        startedAt: 1_000,
        endedAt: 3_000,
        phaseEvents: [
          { phase: 'narrative', kind: 'enter', at: 1_100 },
          { phase: 'narrative', kind: 'exit', at: 2_900, durationMs: 1_800 },
        ],
      }),
      {
        actionId: 'act_1',
        kind: 'per-turn',
        branchId: 'br_main',
        anchorEntryId: 'entry_47',
        targetEntryId: 'entry_47',
        startedAt: 1_000,
        phaseEvents: [
          { phase: 'narrative', kind: 'enter', at: 1_100 },
          { phase: 'narrative', kind: 'exit', at: 2_900, durationMs: 1_800 },
        ],
        endedAt: 3_000,
        outcome: 'completed',
      },
    ],
    [
      'a failed close with its summary',
      storyRun({
        actionId: 'act_2',
        kind: 'chapter-close',
        anchorEntryId: 'entry_47',
        outcome: 'failed',
        outcomeReason: 'context-window',
        summary: { kind: 'chapter-close', chapterId: 'chap_3', sequenceNumber: 3 },
      }),
      {
        actionId: 'act_2',
        kind: 'chapter-close',
        branchId: 'br_main',
        anchorEntryId: 'entry_47',
        summary: { kind: 'chapter-close', chapterId: 'chap_3', sequenceNumber: 3 },
        startedAt: T0,
        phaseEvents: [],
        endedAt: T0 + 8_420,
        outcome: 'failed',
        outcomeReason: 'context-window',
      },
    ],
    [
      'a run in flight',
      storyRun({ actionId: 'act_3', endedAt: undefined }),
      {
        actionId: 'act_3',
        kind: 'per-turn',
        branchId: 'br_main',
        startedAt: T0,
        phaseEvents: [],
      },
    ],
  ])('record %s as the sink holds it', (_, run, held) => {
    expect(run).toStrictEqual(held)

    recordRun(run)

    expect(getDiagnosticsSnapshot().turnCaptures).toStrictEqual([held])
  })

  it('sit on the branch the builders name', () => {
    expect(TURN_BRANCH).toBe('br_main')
    expect(storyRun({ actionId: 'act_1' }).branchId).toBe('br_main')
  })
})

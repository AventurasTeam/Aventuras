import { describe, expect, it } from 'vitest'

import type { TurnBoundary } from '@/lib/history'
import { RUN_OUTCOMES, type RunOutcome } from '@/lib/stores'

import { planArrival, type EditRead, type HeldTurnsArrival } from './arrival'
import { groupTurns } from './group-turns'
import { storyDelta } from '../stories/delta-fixtures'
import { storyRun, TURN_BRANCH } from '../stories/turn-fixtures'

const NOON = 1_767_268_800_000

const REPLY = storyRun({
  actionId: 'act_reply',
  kind: 'per-turn',
  branchId: 'br_main',
  anchorEntryId: 'entry_47',
  startedAt: NOON,
  endedAt: NOON + 8400,
  outcome: 'completed',
})
const PASS = storyRun({
  actionId: 'act_pass',
  kind: 'periodic-classifier',
  branchId: 'br_main',
  anchorEntryId: 'entry_47',
  startedAt: NOON + 9000,
  endedAt: NOON + 10_200,
  outcome: 'failed',
  outcomeReason: 'timeout',
})
const LIVE = storyRun({
  actionId: 'act_live',
  kind: 'per-turn',
  branchId: 'br_main',
  anchorEntryId: undefined,
  targetEntryId: undefined,
  startedAt: NOON + 20_000,
  endedAt: undefined,
  outcome: undefined,
})

const CAPTURES = [REPLY, PASS, LIVE]
/** What a user edit's plan reads and a run's doesn't. */
const NO_EDIT = { outcomes: RUN_OUTCOMES, edit: { status: 'loading' } } as const
const ON_MAIN = { branchId: 'br_main', turns: groupTurns(CAPTURES, 'br_main'), ...NO_EDIT }

const ready = (actionId: string): HeldTurnsArrival => ({
  tab: 'turns',
  actionId,
  targetBranchId: 'br_main',
  resolution: 'ready',
})

describe('planArrival, a run', () => {
  it('waits while the story its branch belongs to is read', () => {
    const arrival: HeldTurnsArrival = {
      tab: 'turns',
      actionId: 'act_pass',
      targetBranchId: 'br_main',
      resolution: 'resolving',
    }
    expect(planArrival({ arrival, branchId: null, turns: [], ...NO_EDIT })).toEqual({
      kind: 'wait',
    })
  })

  it("lands on a resident run in its turn, with the run's outcome for the chips", () => {
    expect(planArrival({ arrival: ready('act_pass'), ...ON_MAIN })).toEqual({
      kind: 'land',
      landing: {
        selection: { kind: 'run', actionId: 'act_pass' },
        turnKey: 'br_main:entry_47',
        focusKey: 'run:act_pass',
        outcomes: ['failed'],
      },
    })
  })

  it('lands on a run still in flight, which has a turn of its own and no outcome to add', () => {
    expect(planArrival({ arrival: ready('act_live'), ...ON_MAIN })).toEqual({
      kind: 'land',
      landing: {
        selection: { kind: 'run', actionId: 'act_live' },
        turnKey: 'run:act_live',
        focusKey: 'run:act_live',
        outcomes: [],
      },
    })
  })

  it('gives the aged-out state for a run whose capture was gone when the arrival was sent', () => {
    const arrival: HeldTurnsArrival = {
      tab: 'turns',
      actionId: 'act_gone',
      targetBranchId: null,
      resolution: 'aged-out',
    }
    expect(planArrival({ arrival, ...ON_MAIN })).toEqual({
      kind: 'run-aged-out',
      actionId: 'act_gone',
    })
  })

  it("gives the aged-out state when the run's branch couldn't be read, its capture resident", () => {
    const arrival: HeldTurnsArrival = {
      tab: 'turns',
      actionId: 'act_pass',
      targetBranchId: 'br_main',
      resolution: 'aged-out',
    }
    expect(planArrival({ arrival, ...ON_MAIN })).toEqual({
      kind: 'run-aged-out',
      actionId: 'act_pass',
    })
  })

  it('gives the aged-out state for a run evicted since', () => {
    const turns = groupTurns([REPLY, LIVE], 'br_main')
    expect(
      planArrival({ arrival: ready('act_pass'), branchId: 'br_main', turns, ...NO_EDIT }),
    ).toEqual({
      kind: 'run-aged-out',
      actionId: 'act_pass',
    })
  })

  it("gives the aged-out state once the pick has moved off the run's branch", () => {
    const turns = groupTurns(CAPTURES, 'br_fork')
    expect(
      planArrival({ arrival: ready('act_pass'), branchId: 'br_fork', turns, ...NO_EDIT }),
    ).toEqual({
      kind: 'run-aged-out',
      actionId: 'act_pass',
    })
  })

  it('gives the aged-out state once no story is selected', () => {
    expect(
      planArrival({ arrival: ready('act_pass'), branchId: null, turns: [], ...NO_EDIT }),
    ).toEqual({
      kind: 'run-aged-out',
      actionId: 'act_pass',
    })
  })
})

describe('a user edit', () => {
  // Spans: entry_r1 holds 1 to 9, entry_r2 10 to 19; from 20 on, a user action waits for its reply.
  const BOUNDARIES: readonly TurnBoundary[] = [
    {
      entryId: 'entry_open',
      position: 1,
      kind: 'opening',
      createPosition: null,
      createActionId: null,
    },
    {
      entryId: 'entry_u1',
      position: 2,
      kind: 'user_action',
      createPosition: 1,
      createActionId: 'act_t1',
    },
    {
      entryId: 'entry_r1',
      position: 3,
      kind: 'ai_reply',
      createPosition: 2,
      createActionId: 'act_t1',
    },
    {
      entryId: 'entry_u2',
      position: 4,
      kind: 'user_action',
      createPosition: 10,
      createActionId: 'act_t2',
    },
    {
      entryId: 'entry_r2',
      position: 5,
      kind: 'ai_reply',
      createPosition: 11,
      createActionId: 'act_t2',
    },
    {
      entryId: 'entry_u3',
      position: 6,
      kind: 'user_action',
      createPosition: 20,
      createActionId: 'act_t3',
    },
  ]
  const FIRST = storyRun({
    actionId: 'act_t1',
    anchorEntryId: 'entry_r1',
    targetEntryId: 'entry_r1',
  })
  const SECOND = storyRun({
    actionId: 'act_t2',
    anchorEntryId: 'entry_r2',
    targetEntryId: 'entry_r2',
  })
  const TURNS = groupTurns([FIRST, SECOND], TURN_BRANCH)
  const HELD: HeldTurnsArrival = {
    tab: 'turns',
    focusBranchId: TURN_BRANCH,
    focusDeltaId: 'd_edit',
    targetBranchId: TURN_BRANCH,
    resolution: 'ready',
  }

  const editAt = (logPosition: number) =>
    storyDelta({ id: 'd_edit', branchId: TURN_BRANCH, source: 'user_edit', logPosition })
  const readOf = (logPosition: number): EditRead => ({
    status: 'done',
    row: editAt(logPosition),
    boundaries: BOUNDARIES,
  })
  const plan = (over: Partial<Parameters<typeof planArrival>[0]> = {}) =>
    planArrival({
      arrival: HELD,
      branchId: TURN_BRANCH,
      turns: TURNS,
      outcomes: RUN_OUTCOMES,
      edit: readOf(12),
      ...over,
    })
  const landingOn = (key: string, outcomes: readonly RunOutcome[] = []) => ({
    kind: 'land',
    landing: { selection: { kind: 'turn', key }, turnKey: key, focusKey: `turn:${key}`, outcomes },
  })

  it('waits while its branch resolves, and while its reads are in flight', () => {
    expect(plan({ arrival: { ...HELD, resolution: 'resolving' } })).toEqual({ kind: 'wait' })
    expect(plan({ edit: { status: 'loading' } })).toEqual({ kind: 'wait' })
  })

  it.each([
    ['after a reply', 5, 'br_main:entry_r1'],
    ["at the turn's own user action", 10, 'br_main:entry_r2'],
    ['at the end of the last anchored turn', 19, 'br_main:entry_r2'],
  ])('lands on the turn whose span holds it: %s', (_where, position, key) => {
    expect(plan({ edit: readOf(position) })).toEqual(landingOn(key))
  })

  it('has no turn while a user action waits for its reply', () => {
    expect(plan({ edit: readOf(25) })).toEqual({ kind: 'edit-unplaced', delta: editAt(25) })
  })

  it("has no turn while the reply's run is in flight with no anchor to show", () => {
    const writing = storyRun({
      actionId: 'act_live',
      anchorEntryId: undefined,
      targetEntryId: undefined,
      endedAt: undefined,
      outcome: undefined,
    })
    const turns = groupTurns([FIRST, SECOND, writing], TURN_BRANCH)
    expect(plan({ turns, edit: readOf(25) })).toEqual({ kind: 'edit-unplaced', delta: editAt(25) })
  })

  it("has no turn from the kept user action's create on, while its reply is redone", () => {
    const boundaries = BOUNDARIES.filter(
      ({ entryId }) => !['entry_r2', 'entry_u3'].includes(entryId),
    )
    const redone = (position: number): EditRead => ({
      status: 'done',
      row: editAt(position),
      boundaries,
    })
    expect(plan({ edit: redone(10) })).toEqual({ kind: 'edit-unplaced', delta: editAt(10) })
    expect(plan({ edit: redone(9) })).toEqual(landingOn('br_main:entry_r1'))
  })

  it('has no turn to show once every capture of it is gone', () => {
    expect(plan({ turns: groupTurns([FIRST], TURN_BRANCH) })).toEqual({
      kind: 'edit-unplaced',
      delta: editAt(12),
    })
  })

  it('has no turn to show once the pick has left its branch', () => {
    expect(plan({ branchId: 'br_fork', turns: [] })).toEqual({
      kind: 'edit-unplaced',
      delta: editAt(12),
    })
  })

  it("doesn't land on the turn of a fork's copy of the entry, the pick having moved there", () => {
    const copied = storyRun({
      actionId: 'act_f2',
      branchId: 'br_fork',
      anchorEntryId: 'entry_r2',
      targetEntryId: 'entry_r2',
    })
    expect(plan({ branchId: 'br_fork', turns: groupTurns([copied], 'br_fork') })).toEqual({
      kind: 'edit-unplaced',
      delta: editAt(12),
    })
  })

  it('has nothing to open for a row that is gone, nor for a branch that never resolved', () => {
    const nothing = { kind: 'edit-unplaced', delta: null }
    expect(plan({ edit: { status: 'done', row: null, boundaries: BOUNDARIES } })).toEqual(nothing)
    const agedOut: HeldTurnsArrival = { ...HELD, resolution: 'aged-out' }
    expect(plan({ arrival: agedOut })).toEqual(nothing)
    expect(plan({ arrival: agedOut, edit: { status: 'loading' } })).toEqual(nothing)
  })

  it("adds its runs' outcomes only when the chips would hide all of them", () => {
    const aborted = storyRun({
      actionId: 'act_t2b',
      kind: 'periodic-classifier',
      anchorEntryId: 'entry_r2',
      startedAt: SECOND.startedAt + 60_000,
      endedAt: SECOND.startedAt + 61_000,
      outcome: 'aborted',
      outcomeReason: 'user-cancel',
    })
    const turns = groupTurns([SECOND, aborted], TURN_BRANCH)
    expect(plan({ turns, outcomes: ['aborted'] })).toEqual(landingOn('br_main:entry_r2'))
    expect(plan({ turns, outcomes: ['failed'] })).toEqual(
      landingOn('br_main:entry_r2', ['completed', 'aborted']),
    )
  })
})

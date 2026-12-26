import { describe, expect, it } from 'vitest'

import { planArrival, type HeldTurnsArrival } from './arrival'
import { groupTurns } from './group-turns'
import { storyRun } from '../stories/turn-fixtures'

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
const ON_MAIN = { branchId: 'br_main', turns: groupTurns(CAPTURES, 'br_main') }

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
    expect(planArrival({ arrival, branchId: null, turns: [] })).toEqual({ kind: 'wait' })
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
    expect(planArrival({ arrival: ready('act_pass'), branchId: 'br_main', turns })).toEqual({
      kind: 'run-aged-out',
      actionId: 'act_pass',
    })
  })

  it("gives the aged-out state once the pick has moved off the run's branch", () => {
    const turns = groupTurns(CAPTURES, 'br_fork')
    expect(planArrival({ arrival: ready('act_pass'), branchId: 'br_fork', turns })).toEqual({
      kind: 'run-aged-out',
      actionId: 'act_pass',
    })
  })

  it('gives the aged-out state once no story is selected', () => {
    expect(planArrival({ arrival: ready('act_pass'), branchId: null, turns: [] })).toEqual({
      kind: 'run-aged-out',
      actionId: 'act_pass',
    })
  })
})

describe('planArrival, a user edit', () => {
  it.each(['ready', 'aged-out'] as const)(
    'waits, %s as it is: no run names its turn',
    (resolution) => {
      const arrival: HeldTurnsArrival = {
        tab: 'turns',
        focusBranchId: 'br_main',
        focusDeltaId: 'delta_1',
        targetBranchId: 'br_main',
        resolution,
      }
      expect(planArrival({ arrival, ...ON_MAIN })).toEqual({ kind: 'wait' })
    },
  )
})

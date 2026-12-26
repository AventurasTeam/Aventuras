import { describe, expect, it } from 'vitest'

import type { TurnCapture } from '@/lib/diagnostics'
import type { TurnsSlot } from '@/lib/stores'

import { groupTurns } from './group-turns'
import { treeItems } from './tree-items'
import { storyRun, TURN_BRANCH } from '../stories/turn-fixtures'

type Filter = Pick<TurnsSlot, 'outcomes' | 'expandedTurns' | 'selection'>

const DEFAULTS: Filter = {
  outcomes: ['completed', 'aborted', 'failed'],
  expandedTurns: [],
  selection: null,
}

const OLDER = storyRun({
  actionId: 'act_old',
  kind: 'per-turn',
  anchorEntryId: 'entry_45',
  targetEntryId: 'entry_45',
  startedAt: 100,
  endedAt: 200,
})
const REPLY = storyRun({
  actionId: 'act_reply',
  kind: 'per-turn',
  anchorEntryId: 'entry_47',
  targetEntryId: 'entry_47',
  startedAt: 1000,
  endedAt: 2000,
})
const PASS = storyRun({
  actionId: 'act_pass',
  kind: 'periodic-classifier',
  anchorEntryId: 'entry_47',
  targetEntryId: undefined,
  startedAt: 3000,
  endedAt: 4000,
  outcome: 'failed',
  outcomeReason: 'HTTP 500',
})
const LIVE: TurnCapture = {
  actionId: 'act_live',
  kind: 'per-turn',
  branchId: TURN_BRANCH,
  startedAt: 5000,
  phaseEvents: [],
}
const CAPTURES = [OLDER, REPLY, PASS]

const itemsOf = (captures: readonly TurnCapture[], over: Partial<Filter> = {}) =>
  treeItems(groupTurns(captures, TURN_BRANCH), { ...DEFAULTS, ...over })
const keysOf = (captures: readonly TurnCapture[], over?: Partial<Filter>) =>
  itemsOf(captures, over).map((item) => item.key)
const selectedKeys = (captures: readonly TurnCapture[], over: Partial<Filter>) =>
  itemsOf(captures, over)
    .filter((item) => item.selected)
    .map((item) => item.key)

describe('treeItems', () => {
  it('lists the headers alone while every turn is collapsed, newest first', () => {
    expect(keysOf(CAPTURES)).toEqual(['turn:br_main:entry_47', 'turn:br_main:entry_45'])
  })

  it("puts an expanded turn's runs under its header, by start", () => {
    const items = itemsOf(CAPTURES, { expandedTurns: ['br_main:entry_47'] })
    expect(items.map((item) => item.key)).toEqual([
      'turn:br_main:entry_47',
      'run:act_reply',
      'run:act_pass',
      'turn:br_main:entry_45',
    ])
    expect(items.map((item) => (item.kind === 'turn' ? item.expanded : null))).toEqual([
      true,
      null,
      null,
      false,
    ])
  })

  it('filters the runs, hides a turn left with none, and keeps the whole turn on its header', () => {
    const expandedTurns = ['br_main:entry_47', 'br_main:entry_45']
    const failedOnly = itemsOf(CAPTURES, { outcomes: ['failed'], expandedTurns })
    expect(failedOnly.map((item) => item.key)).toEqual(['turn:br_main:entry_47', 'run:act_pass'])
    const [header] = failedOnly
    expect(header?.kind === 'turn' && header.turn.runs.map((run) => run.actionId)).toEqual([
      'act_reply',
      'act_pass',
    ])
    expect(keysOf(CAPTURES, { outcomes: [], expandedTurns })).toEqual([])
  })

  it('keeps a run in flight whatever the filter says', () => {
    const expandedTurns = ['run:act_live']
    expect(keysOf([...CAPTURES, LIVE], { outcomes: [], expandedTurns })).toEqual([
      'turn:run:act_live',
      'run:act_live',
    ])
  })

  it('marks the selected turn on its header alone, and the selected run on its row alone', () => {
    const expandedTurns = ['br_main:entry_47']
    expect(
      selectedKeys(CAPTURES, {
        expandedTurns,
        selection: { kind: 'turn', key: 'br_main:entry_47' },
      }),
    ).toEqual(['turn:br_main:entry_47'])
    expect(
      selectedKeys(CAPTURES, { expandedTurns, selection: { kind: 'run', actionId: 'act_pass' } }),
    ).toEqual(['run:act_pass'])
  })

  it('follows a turn selected and expanded under its run id into the turn that run joined', () => {
    const over: Partial<Filter> = {
      expandedTurns: ['run:act_reply'],
      selection: { kind: 'turn', key: 'run:act_reply' },
    }
    expect(selectedKeys(CAPTURES, over)).toEqual(['turn:br_main:entry_47'])
    expect(keysOf(CAPTURES, over)).toContain('run:act_pass')
  })

  it('marks nothing for a selected run the filter hides', () => {
    expect(
      selectedKeys(CAPTURES, {
        outcomes: ['completed'],
        expandedTurns: ['br_main:entry_47'],
        selection: { kind: 'run', actionId: 'act_pass' },
      }),
    ).toEqual([])
  })
})

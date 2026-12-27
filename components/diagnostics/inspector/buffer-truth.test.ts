import { describe, expect, it } from 'vitest'

import type { TurnBoundary } from '@/lib/history'

import { deltasMayBeMissing, mayHaveLostRows } from './buffer-truth'
import type { Turn } from './group-turns'
import type { BoundariesRead } from './use-turn-boundaries'
import { storyRun, TURN_BRANCH } from '../stories/turn-fixtures'

describe('mayHaveLostRows', () => {
  it('holds for a mark at or after the earliest start', () => {
    expect(mayHaveLostRows(1_000, 1_000)).toBe(true)
    expect(mayHaveLostRows(1_000, 1_001)).toBe(true)
  })

  it('does not hold for a mark before it, nor with nothing dropped', () => {
    expect(mayHaveLostRows(1_000, 999)).toBe(false)
    expect(mayHaveLostRows(1_000, null)).toBe(false)
    expect(mayHaveLostRows(0, null)).toBe(false)
  })
})

describe('deltasMayBeMissing', () => {
  const ROWS: readonly TurnBoundary[] = [
    {
      entryId: 'e_opening',
      position: 1,
      kind: 'opening',
      createPosition: null,
      createActionId: null,
    },
    {
      entryId: 'e_action',
      position: 2,
      kind: 'user_action',
      createPosition: 4,
      createActionId: 'act_turn',
    },
    {
      entryId: 'e_reply',
      position: 3,
      kind: 'ai_reply',
      createPosition: 5,
      createActionId: 'act_turn',
    },
  ]
  const READ: BoundariesRead = {
    issuedAt: 0,
    rows: ROWS,
    byId: new Map(ROWS.map((row) => [row.entryId, row])),
  }
  const run = (kind: string) => storyRun({ actionId: `act_${kind}`, kind })
  const turn = (anchorEntryId: string | null, runs: Turn['runs']): Turn => ({
    key: anchorEntryId === null ? `run:${runs[0].actionId}` : `${TURN_BRANCH}:${anchorEntryId}`,
    branchId: TURN_BRANCH,
    anchorEntryId,
    runs,
  })
  const pass = run('periodic-classifier')

  it('holds for a turn whose per-turn run is gone', () => {
    expect(deltasMayBeMissing(turn('e_reply', [pass, run('chapter-close')]), READ)).toBe(true)
  })

  it('does not hold while the per-turn run is resident', () => {
    expect(deltasMayBeMissing(turn('e_reply', [run('per-turn'), pass]), READ)).toBe(false)
    expect(deltasMayBeMissing(turn('e_reply', [pass, run('per-turn')]), READ)).toBe(false)
  })

  it('does not hold on the opening, which never had one', () => {
    expect(deltasMayBeMissing(turn('e_opening', [pass]), READ)).toBe(false)
  })

  it('holds for a user-action anchor whose per-turn run is gone', () => {
    expect(deltasMayBeMissing(turn('e_action', [pass]), READ)).toBe(true)
  })

  it('does not hold for a run with no anchor', () => {
    expect(deltasMayBeMissing(turn(null, [pass]), READ)).toBe(false)
  })

  it('says nothing before the boundaries are read, and holds for an anchor they lack', () => {
    const gone = turn('e_reversed', [pass])
    expect(deltasMayBeMissing(gone, null)).toBe(false)
    expect(deltasMayBeMissing(gone, READ)).toBe(true)
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { TurnBoundary } from '@/lib/history'

import {
  captureQuestFor,
  lookUpEntryCapture,
  type CaptureQuest,
  type PressedEntry,
} from './entry-capture'
import { __setProbeReads, type ProbeReads } from './reads'
import { __setDeltaLogReads, type DeltaLogReads } from '../delta-log/reads'
import { createDeltaLogStoryReads } from '../stories/delta-log-story-reads'

function row(
  kind: TurnBoundary['kind'],
  position: number,
  createActionId: string | null,
): TurnBoundary {
  return {
    entryId: `entry_${position}`,
    position,
    kind,
    createPosition: createActionId === null ? null : position * 2,
    createActionId,
  }
}

// Reply #47 is a second take: #46 stands from the first, whose id its own create still carries.
const TOWER: readonly TurnBoundary[] = [
  row('opening', 1, null),
  row('user_action', 44, 'act_a'),
  row('ai_reply', 45, 'act_a'),
  row('user_action', 46, 'act_discarded'),
  row('ai_reply', 47, 'act_standing'),
]

const NONE: CaptureQuest = { by: 'none' }
const STANDING: CaptureQuest = { by: 'action', actionId: 'act_standing' }

describe('captureQuestFor', () => {
  it.each<[string, string, CaptureQuest]>([
    ["a reply to its own run's capture", 'entry_47', STANDING],
    ["a user action to the standing reply's, never to its own create's", 'entry_46', STANDING],
    ['the opening, which answers no turn, to none', 'entry_1', NONE],
    [
      'an entry the branch no longer holds to the newest capture taken for it',
      'entry_90',
      { by: 'entry', entryId: 'entry_90', unanswered: false },
    ],
  ])('leads %s', (_what, entryId, quest) => {
    expect(captureQuestFor(TOWER, entryId)).toEqual(quest)
  })

  // The rows leave `system` entries out, so only their positions show one stood between.
  it('takes the next row for the answer across the gap a system entry leaves', () => {
    const rows = [row('user_action', 46, 'act_discarded'), row('ai_reply', 48, 'act_standing')]

    expect(captureQuestFor(rows, 'entry_46')).toEqual(STANDING)
  })

  it('leads both halves to none when the reply has no create to name its run', () => {
    const rows = [row('user_action', 46, 'act_own'), row('ai_reply', 47, null)]

    expect(captureQuestFor(rows, 'entry_47')).toEqual(NONE)
    expect(captureQuestFor(rows, 'entry_46')).toEqual(NONE)
  })

  it('leads the last user action to the newest capture taken for it, unanswered', () => {
    const rows = [...TOWER, row('user_action', 48, 'act_live')]

    expect(captureQuestFor(rows, 'entry_48')).toEqual({
      by: 'entry',
      entryId: 'entry_48',
      unanswered: true,
    })
  })

  // Its reply was deleted, and a run writes for the tail alone: no capture of it is on the way.
  it('leaves only the last of two user actions in a row unanswered', () => {
    const rows = [...TOWER, row('user_action', 48, 'act_b'), row('user_action', 49, 'act_live')]

    expect(captureQuestFor(rows, 'entry_48')).toEqual({
      by: 'entry',
      entryId: 'entry_48',
      unanswered: false,
    })
    expect(captureQuestFor(rows, 'entry_49')).toMatchObject({ by: 'entry', unanswered: true })
  })

  it('never takes the reply to a later action for an earlier one', () => {
    const rows = [
      ...TOWER,
      row('user_action', 48, 'act_b'),
      row('user_action', 49, 'act_c'),
      row('ai_reply', 50, 'act_c'),
    ]

    expect(captureQuestFor(rows, 'entry_48')).toEqual({
      by: 'entry',
      entryId: 'entry_48',
      unanswered: false,
    })
  })
})

describe('lookUpEntryCapture', () => {
  /** The fork's, as it stands at each read. */
  const boundaries: Record<string, readonly TurnBoundary[]> = {}
  const standIn = createDeltaLogStoryReads([], {}, boundaries).reads
  const turnAt = vi.fn<DeltaLogReads['turnAt']>()
  const entryPosition = vi.fn<DeltaLogReads['entryPosition']>()
  const byAction = vi.fn<ProbeReads['byAction']>()
  const latestForEntry = vi.fn<ProbeReads['latestForEntry']>()

  beforeEach(() => {
    boundaries.br_fork = TOWER
    turnAt.mockReset().mockImplementation(standIn.turnAt)
    entryPosition.mockReset().mockImplementation(standIn.entryPosition)
    byAction.mockReset().mockResolvedValue(null)
    latestForEntry.mockReset().mockResolvedValue(null)
    // Any other read of either port rejects: one of the whole branch, a payload or a summary.
    __setDeltaLogReads({ turnAt, entryPosition })
    __setProbeReads({ byAction, latestForEntry })
  })

  afterEach(() => {
    __setDeltaLogReads()
    __setProbeReads()
  })

  /** A press on the fork's entry of that number. */
  const pressed = (entryNumber: number): PressedEntry => ({
    storyId: 'story_tower',
    branchId: 'br_fork',
    entryId: `entry_${entryNumber}`,
    entryNumber,
  })

  const missing = (entryNumber: number, unanswered: boolean) => ({
    kind: 'missing',
    branchId: 'br_fork',
    entryId: `entry_${entryNumber}`,
    entryNumber,
    unanswered,
  })

  it.each([47, 46])(
    "finds the parent's capture from entry #%i, by its story and under the capture's number",
    async (entryNumber) => {
      byAction.mockResolvedValue({ branchId: 'br_main', id: 'pc_1', targetEntryId: 'entry_46' })

      await expect(lookUpEntryCapture(pressed(entryNumber))).resolves.toStrictEqual({
        kind: 'capture',
        branchId: 'br_main',
        captureId: 'pc_1',
        entryNumber: 46,
      })

      expect(turnAt).toHaveBeenCalledExactlyOnceWith('br_fork', `entry_${entryNumber}`)
      expect(byAction).toHaveBeenCalledExactlyOnceWith('story_tower', 'act_standing')
      expect(latestForEntry).not.toHaveBeenCalled()
    },
  )

  it("finds an unanswered action's newest capture, by its branch", async () => {
    boundaries.br_fork = [...TOWER, row('user_action', 48, 'act_live')]
    latestForEntry.mockResolvedValue({
      branchId: 'br_fork',
      id: 'pc_live',
      targetEntryId: 'entry_48',
    })

    await expect(lookUpEntryCapture(pressed(48))).resolves.toStrictEqual({
      kind: 'capture',
      branchId: 'br_fork',
      captureId: 'pc_live',
      entryNumber: 48,
    })

    expect(latestForEntry).toHaveBeenCalledExactlyOnceWith('br_fork', 'entry_48')
    expect(byAction).not.toHaveBeenCalled()
  })

  it('numbers a capture by the entry pressed when no row holds its target', async () => {
    byAction.mockResolvedValue({ branchId: 'br_main', id: 'pc_1', targetEntryId: 'entry_system' })

    await expect(lookUpEntryCapture(pressed(47))).resolves.toMatchObject({
      captureId: 'pc_1',
      entryNumber: 47,
    })
  })

  it.each([47, 46])('says entry #%i has none, by its own number', async (entryNumber) => {
    await expect(lookUpEntryCapture(pressed(entryNumber))).resolves.toStrictEqual(
      missing(entryNumber, false),
    )
  })

  it('says of an action with none whether it is still unanswered', async () => {
    boundaries.br_fork = [
      ...TOWER,
      row('user_action', 48, 'act_b'),
      row('user_action', 49, 'act_live'),
    ]

    await expect(lookUpEntryCapture(pressed(48))).resolves.toStrictEqual(missing(48, false))
    await expect(lookUpEntryCapture(pressed(49))).resolves.toStrictEqual(missing(49, true))
  })

  it('looks for no capture from the opening, which leads to none', async () => {
    await expect(lookUpEntryCapture(pressed(1))).resolves.toStrictEqual(missing(1, false))

    expect(byAction).not.toHaveBeenCalled()
    expect(latestForEntry).not.toHaveBeenCalled()
  })

  // A failed turn takes its user action along and leaves its capture.
  it('finds the capture of a turn that went as it was looked up, under its own number', async () => {
    latestForEntry.mockResolvedValue({
      branchId: 'br_fork',
      id: 'pc_failed',
      targetEntryId: 'entry_90',
    })

    await expect(lookUpEntryCapture(pressed(90))).resolves.toStrictEqual({
      kind: 'capture',
      branchId: 'br_fork',
      captureId: 'pc_failed',
      entryNumber: 90,
    })
  })

  it('says a gone entry with no capture has none, and awaits none', async () => {
    await expect(lookUpEntryCapture(pressed(90))).resolves.toStrictEqual(missing(90, false))
  })

  it.each<[string, () => void, number]>([
    ['the turn', () => turnAt.mockRejectedValue(new Error('disk gone')), 47],
    ['the capture by action', () => byAction.mockRejectedValue(new Error('disk gone')), 47],
    ['the capture by entry', () => latestForEntry.mockRejectedValue(new Error('disk gone')), 48],
  ])("rejects with its read's own error when it can't read %s", async (_, fail, number) => {
    boundaries.br_fork = [...TOWER, row('user_action', 48, 'act_live')]
    fail()

    await expect(lookUpEntryCapture(pressed(number))).rejects.toThrow('disk gone')
  })

  it("rejects when it can't read the number of the capture it found", async () => {
    byAction.mockResolvedValue({ branchId: 'br_main', id: 'pc_1', targetEntryId: 'entry_46' })
    entryPosition.mockRejectedValue(new Error('disk gone'))

    await expect(lookUpEntryCapture(pressed(47))).rejects.toThrow('disk gone')
  })
})

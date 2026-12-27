import { describe, expect, it } from 'vitest'

import type { TurnBoundary } from '@/lib/history'

import { entryStands, notInStoryNow, type StandingFacts } from './standing'
import type { BoundariesRead } from '../turn-boundaries-query'

const CAPTURED_AT = 1_000
const ENDED_AT = 2_000
const LATER = 3_000
const CAPTURE = { actionId: 'act_take', branchId: 'br_main', capturedAt: CAPTURED_AT }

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

const OPENING = row('opening', 1, null)
const OTHER_REPLY = row('ai_reply', 45, 'act_other')
const ITS_REPLY = row('ai_reply', 47, CAPTURE.actionId)

function readAt(issuedAt: number, ...rows: TurnBoundary[]): BoundariesRead {
  return { issuedAt, rows, byId: new Map(rows.map((held) => [held.entryId, held])) }
}

/** The story's facts once `act_take`'s run has ended, unless told otherwise. */
function factsOf(
  reads: Readonly<Record<string, BoundariesRead | null>>,
  over: Partial<StandingFacts> = {},
): StandingFacts {
  return {
    reads: new Map(Object.entries(reads)),
    liveActionIds: new Set(),
    endedAt: new Map([[CAPTURE.actionId, ENDED_AT]]),
    ...over,
  }
}

describe('notInStoryNow', () => {
  it.each<[string, Readonly<Record<string, BoundariesRead>>]>([
    ["the capture's own branch", { br_main: readAt(LATER, OPENING, ITS_REPLY) }],
    [
      'another branch alone',
      { br_main: readAt(LATER, OPENING, OTHER_REPLY), br_fork: readAt(LATER, OPENING, ITS_REPLY) },
    ],
  ])('leaves a capture whose reply stands on %s', (_, reads) => {
    expect(notInStoryNow(CAPTURE, factsOf(reads))).toBe(false)
  })

  it('tags a capture whose reply no branch holds', () => {
    const facts = factsOf({
      br_main: readAt(LATER, OPENING, OTHER_REPLY),
      br_fork: readAt(LATER, OPENING),
    })
    expect(notInStoryNow(CAPTURE, facts)).toBe(true)
  })

  // A first submission's action id covers the user action too, which outlives a regenerate.
  it("never counts the user action's own create", () => {
    const facts = factsOf({ br_main: readAt(LATER, row('user_action', 46, CAPTURE.actionId)) })
    expect(notInStoryNow(CAPTURE, facts)).toBe(true)
  })

  it("tags a regenerate's first take and not its second", () => {
    const facts = factsOf({
      br_main: readAt(
        LATER,
        row('user_action', 46, 'act_first'),
        row('ai_reply', 47, 'act_second'),
      ),
    })
    expect(notInStoryNow({ ...CAPTURE, actionId: 'act_first' }, facts)).toBe(true)
    expect(notInStoryNow({ ...CAPTURE, actionId: 'act_second' }, facts)).toBe(false)
  })

  it('tags nothing while one branch has no landed read', () => {
    const facts = factsOf({ br_main: readAt(LATER, OPENING), br_fork: null })
    expect(notInStoryNow(CAPTURE, facts)).toBe(false)
  })

  it('tags nothing with no reads at all, nor a capture whose branch has none', () => {
    expect(notInStoryNow(CAPTURE, factsOf({}))).toBe(false)
    expect(notInStoryNow(CAPTURE, factsOf({ br_fork: readAt(LATER, OPENING) }))).toBe(false)
  })

  it('leaves a capture whose run is live', () => {
    const facts = factsOf(
      { br_main: readAt(LATER, OPENING) },
      { liveActionIds: new Set([CAPTURE.actionId]), endedAt: new Map() },
    )
    expect(notInStoryNow(CAPTURE, facts)).toBe(false)
  })

  // A read sent in the end's own millisecond may lack the reply too.
  it.each([
    ['before its run ended', ENDED_AT - 1, false],
    ['as its run ended', ENDED_AT, false],
    ['after its run ended', ENDED_AT + 1, true],
  ])('goes by a read sent %s', (_, issuedAt, tagged) => {
    const facts = factsOf({ br_main: readAt(issuedAt, OPENING) })
    expect(notInStoryNow(CAPTURE, facts)).toBe(tagged)
  })

  it("goes by its own branch's read, however late another branch's was sent", () => {
    const facts = factsOf({
      br_main: readAt(ENDED_AT - 1, OPENING),
      br_fork: readAt(LATER, OPENING),
    })
    expect(notInStoryNow(CAPTURE, facts)).toBe(false)
  })

  it.each([
    ['at', CAPTURED_AT, false],
    ['after', CAPTURED_AT + 1, true],
  ])(
    'takes a run the buffer no longer holds as ended at its capture: a read sent %s it',
    (_, issuedAt, tagged) => {
      const facts = factsOf({ br_main: readAt(issuedAt, OPENING) }, { endedAt: new Map() })
      expect(notInStoryNow(CAPTURE, facts)).toBe(tagged)
    },
  )
})

describe('entryStands', () => {
  it("waits for the branch's read, then asks it and no other", () => {
    expect(entryStands(factsOf({ br_main: null }), 'br_main', 'entry_47')).toBe(false)

    const facts = factsOf({ br_main: readAt(LATER, ITS_REPLY), br_fork: readAt(LATER, OPENING) })
    expect(entryStands(facts, 'br_main', 'entry_47')).toBe(true)
    expect(entryStands(facts, 'br_fork', 'entry_47')).toBe(false)
    expect(entryStands(facts, 'br_main', 'entry_99')).toBe(false)
    expect(entryStands(facts, 'br_gone', 'entry_47')).toBe(false)
  })
})

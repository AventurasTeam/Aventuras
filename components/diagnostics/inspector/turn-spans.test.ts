import { describe, expect, it } from 'vitest'

import type { Delta } from '@/lib/db'
import type { TurnBoundary } from '@/lib/history'

import { rowsOfTurn, turnOfPosition, turnSpans, type TurnSpan } from './turn-spans'
import { storyDelta } from '../stories/delta-fixtures'

const OPENING: TurnBoundary = {
  entryId: 'opening',
  position: 1,
  kind: 'opening',
  createPosition: null,
}
const ask = (entryId: string, position: number, createPosition: number | null): TurnBoundary => ({
  entryId,
  position,
  kind: 'user_action',
  createPosition,
})
const reply = (entryId: string, position: number, createPosition: number | null): TurnBoundary => ({
  entryId,
  position,
  kind: 'ai_reply',
  createPosition,
})

/** As the app logs two turns: run writes at 2, 4 (post-reply) and 7; user edits at 5 and 9. */
const PRODUCED: readonly TurnBoundary[] = [
  OPENING,
  ask('ask_1', 2, 1),
  reply('reply_1', 3, 3),
  ask('ask_2', 4, 6),
  reply('reply_2', 5, 8),
]
/** As the seed logs them: the creates back to back, each under an action id of its own. */
const SEEDED: readonly TurnBoundary[] = [
  OPENING,
  ask('ask_1', 2, 1),
  reply('reply_1', 3, 2),
  ask('ask_2', 4, 3),
  reply('reply_2', 5, 4),
]

const PRODUCED_SPANS: Record<string, TurnSpan> = {
  opening: { from: 0, to: 0 },
  reply_1: { from: 1, to: 5 },
  reply_2: { from: 6, to: null },
}

const spansOf = (rows: readonly TurnBoundary[]): Record<string, TurnSpan> =>
  Object.fromEntries(turnSpans(rows))

describe('turnSpans', () => {
  it.each<[string, readonly TurnBoundary[], Record<string, TurnSpan>]>([
    ["the app's log", PRODUCED, PRODUCED_SPANS],
    [
      "the seed's log",
      SEEDED,
      {
        opening: { from: 0, to: 0 },
        reply_1: { from: 1, to: 2 },
        reply_2: { from: 3, to: null },
      },
    ],
  ])('runs from each first create to one before the next in %s', (_name, rows, expected) => {
    expect(spansOf(rows)).toEqual(expected)
  })

  it('gives the opening everything before the first create, and all of a log with none', () => {
    expect(spansOf([OPENING, ask('ask_1', 2, 3), reply('reply_1', 3, 4)])).toEqual({
      opening: { from: 0, to: 2 },
      reply_1: { from: 3, to: null },
    })
    expect(spansOf([OPENING])).toEqual({ opening: { from: 0, to: null } })
    expect(spansOf([])).toEqual({})
  })

  it("ends a turn at a pending user action's create, which starts no span", () => {
    expect(spansOf([...PRODUCED, ask('ask_3', 6, 12)])).toEqual({
      opening: { from: 0, to: 0 },
      reply_1: { from: 1, to: 5 },
      reply_2: { from: 6, to: 11 },
    })
  })

  it('starts a turn at the first of two user actions', () => {
    const rows = [
      OPENING,
      ask('ask_1', 2, 1),
      reply('reply_1', 3, 3),
      ask('ask_2', 4, 6),
      ask('ask_3', 5, 9),
      reply('reply_3', 6, 11),
    ]
    expect(spansOf(rows)).toEqual({
      opening: { from: 0, to: 0 },
      reply_1: { from: 1, to: 5 },
      reply_3: { from: 6, to: null },
    })
    expect(turnOfPosition(rows, 7)).toBe('reply_3')
  })

  it('takes the entries in the order of their creates, whatever their order in the story', () => {
    const shuffled = [
      reply('reply_2', 2, 8),
      ask('ask_1', 5, 1),
      ask('ask_2', 3, 6),
      OPENING,
      reply('reply_1', 4, 3),
    ]
    expect(spansOf(shuffled)).toEqual(PRODUCED_SPANS)
  })

  it('takes nothing from an entry with no create', () => {
    const rows = [...PRODUCED, ask('ask_x', 6, null), reply('reply_x', 7, null)]
    expect(spansOf(rows)).toEqual(PRODUCED_SPANS)
  })
})

describe('turnOfPosition', () => {
  it.each<[string, readonly TurnBoundary[], number, string | null]>([
    ["an edit after a reply, that reply's turn in the app's log", PRODUCED, 5, 'reply_1'],
    ["an edit after the last reply, its turn in the app's log", PRODUCED, 9, 'reply_2'],
    ["an edit after the last reply, its turn in the seed's log", SEEDED, 5, 'reply_2'],
    ["the next turn's user action, its own turn in the app's log", PRODUCED, 6, 'reply_2'],
    ["the next turn's user action, its own turn in the seed's log", SEEDED, 3, 'reply_2'],
    ["a run's write before its reply, that reply's turn", PRODUCED, 7, 'reply_2'],
  ])('gives %s', (_name, rows, position, expected) => {
    expect(turnOfPosition(rows, position)).toBe(expected)
  })

  it('gives an edit before the first turn the opening', () => {
    const rows = [OPENING, ask('ask_1', 2, 3), reply('reply_1', 3, 4)]
    expect(turnOfPosition(rows, 1)).toBe('opening')
    expect(turnOfPosition(rows, 2)).toBe('opening')
    expect(turnOfPosition(rows, 3)).toBe('reply_1')
  })

  it('gives an edit after a pending user action no turn', () => {
    const rows = [...PRODUCED, ask('ask_3', 6, 12)]
    expect(turnOfPosition(rows, 11)).toBe('reply_2')
    expect(turnOfPosition(rows, 12)).toBeNull()
    expect(turnOfPosition(rows, 13)).toBeNull()
  })

  it("lets a removed turn's edits fall to the turn before it", () => {
    const reversed = PRODUCED.filter(({ entryId }) => !['ask_2', 'reply_2'].includes(entryId))
    expect(turnSpans(reversed).has('reply_2')).toBe(false)
    expect(turnOfPosition(reversed, 9)).toBe('reply_1')

    const wentOn = [...reversed, ask('ask_3', 4, 12), reply('reply_3', 5, 13)]
    expect(turnOfPosition(wentOn, 9)).toBe('reply_1')
    expect(turnOfPosition(wentOn, 12)).toBe('reply_3')
  })

  it('reads across the gaps a prune leaves', () => {
    const rows = [
      OPENING,
      ask('ask_1', 2, 1),
      reply('reply_1', 3, 3),
      ask('ask_2', 4, 40),
      reply('reply_2', 5, 52),
    ]
    expect(turnOfPosition(rows, 39)).toBe('reply_1')
    expect(turnOfPosition(rows, 40)).toBe('reply_2')
    expect(turnOfPosition(rows, 60)).toBe('reply_2')
  })

  // A regenerate prunes the old reply's create and keeps the user action's, with its old action id.
  it("gives a regenerated reply its kept user action, and the edits since the old one's create", () => {
    const rows = [
      OPENING,
      ask('ask_1', 2, 1),
      reply('reply_1', 3, 3),
      ask('ask_2', 4, 6),
      reply('reply_2_again', 5, 15),
    ]
    expect(turnSpans(rows).get('reply_2_again')).toEqual({ from: 6, to: null })
    expect(turnOfPosition(rows, 6)).toBe('reply_2_again')
    expect(turnOfPosition(rows, 9)).toBe('reply_2_again')
  })

  it('gives no turn where there is no opening to hold the position', () => {
    expect(turnOfPosition([ask('ask_1', 2, 3), reply('reply_1', 3, 4)], 2)).toBeNull()
    expect(turnOfPosition([], 1)).toBeNull()
  })
})

describe('rowsOfTurn', () => {
  /** Sent at 1000, when the second turn of `PRODUCED` was the last. */
  const READ = { issuedAt: 1_000, byId: new Map(PRODUCED.map((row) => [row.entryId, row])) }
  const LAST = { span: { from: 6, to: null }, actionIds: ['act_2', 'act_pass'] }

  const edit = (logPosition: number, over: Partial<Delta> = {}): Delta =>
    storyDelta({
      id: `d_${logPosition}`,
      logPosition,
      source: 'user_edit',
      actionId: `act_edit_${logPosition}`,
      createdAt: 1_500,
      ...over,
    })
  const create = (entryId: string, logPosition: number, over: Partial<Delta> = {}): Delta =>
    edit(logPosition, { op: 'create', targetTable: 'story_entries', targetId: entryId, ...over })
  const positions = (rows: readonly Delta[]) => rows.map(({ logPosition }) => logPosition)

  it("ends an open span at the create of an entry the boundaries' read came before", () => {
    const rows = [edit(14), create('ask_3', 12), edit(11), create('ask_2', 6)]
    expect(positions(rowsOfTurn(rows, LAST, READ))).toEqual([11, 6])
  })

  it('ends it at the first of several such creates', () => {
    const rows = [create('ask_4', 17), edit(15), create('reply_3', 14), create('ask_3', 12)]
    expect(positions(rowsOfTurn([...rows, edit(11)], LAST, READ))).toEqual([11])
  })

  it("keeps what the turn's own runs wrote past that end", () => {
    const own = { source: 'ai_classifier', actionId: 'act_pass' } as const
    const rows = [edit(14), edit(13, own), create('ask_3', 12), edit(11)]
    expect(positions(rowsOfTurn(rows, LAST, READ))).toEqual([13, 11])
  })

  it("ends the opening's open span the same way", () => {
    const read = { issuedAt: 1_000, byId: new Map([[OPENING.entryId, OPENING]]) }
    const opening = { span: { from: 0, to: null }, actionIds: [] }
    const rows = [edit(4), create('ask_1', 3), edit(2), edit(1)]
    expect(positions(rowsOfTurn(rows, opening, read))).toEqual([2, 1])
  })

  it.each<[string, Delta]>([
    ['of an entry removed since', create('ask_gone', 12, { createdAt: 999 })],
    ['of an entry the read holds', create('reply_2', 12)],
    ['of another table', create('lore_3', 12, { targetTable: 'lore' })],
  ])('is not ended by a create %s', (_name, row) => {
    expect(positions(rowsOfTurn([edit(14), row, edit(11)], LAST, READ))).toEqual([14, 12, 11])
  })

  it('is not ended by a later write that creates nothing', () => {
    const update = create('ask_3', 12, { op: 'update' })
    expect(positions(rowsOfTurn([edit(14), update], LAST, READ))).toEqual([14, 12])
  })

  // A create in the millisecond the read was sent may have missed it.
  it("is ended by a create in the read's own millisecond", () => {
    const rows = [edit(14), create('ask_3', 12, { createdAt: 1_000 }), edit(11)]
    expect(positions(rowsOfTurn(rows, LAST, READ))).toEqual([11])
  })

  it('leaves the rows of a span that has its end, and drops held ones past it', () => {
    const closed = { span: { from: 6, to: 11 }, actionIds: ['act_2'] }
    const rows = [edit(20, { actionId: 'act_2' }), edit(11), create('ask_2', 6)]
    expect(positions(rowsOfTurn(rows, closed, READ))).toEqual([20, 11, 6])
    const held = [create('ask_4', 17), edit(14), edit(12), ...rows]
    expect(positions(rowsOfTurn(held, closed, READ))).toEqual([20, 11, 6])
  })
})

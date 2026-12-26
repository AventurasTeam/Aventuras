import { describe, expect, it } from 'vitest'

import type { HttpCall, LogEntry, TurnCapture } from '@/lib/diagnostics'

import { groupTurns, type Turn, type TurnsScope } from './group-turns'
import { createPaneItems, type PaneInput, type PaneItem } from './pane-items'
import { T0 } from '../stories/at-time'
import { storyDelta, storyDeltaView } from '../stories/delta-fixtures'
import { storyRun, TURN_BRANCH } from '../stories/turn-fixtures'

const REPLY = storyRun({
  actionId: 'act_aaaaaa01',
  kind: 'per-turn',
  startedAt: T0,
  endedAt: T0 + 2000,
  outcome: 'completed',
  anchorEntryId: 'entry_47',
})
const PASS = storyRun({
  actionId: 'act_bbbbbb02',
  kind: 'periodic-classifier',
  startedAt: T0 + 3000,
  endedAt: T0 + 4000,
  outcome: 'completed',
  anchorEntryId: 'entry_47',
})
const failedWith = (outcomeReason: string): TurnCapture =>
  storyRun({
    actionId: 'act_cccccc03',
    kind: 'chapter-close',
    startedAt: T0 + 5000,
    endedAt: T0 + 6000,
    outcome: 'failed',
    outcomeReason,
    anchorEntryId: 'entry_47',
  })

const turnOf = (...runs: [TurnCapture, ...TurnCapture[]]): Turn => ({
  key: 'br_main:entry_47',
  branchId: 'br_main',
  anchorEntryId: 'entry_47',
  runs,
})
const turnScope = (...runs: [TurnCapture, ...TurnCapture[]]): TurnsScope => ({
  kind: 'turn',
  turn: turnOf(...runs),
})
const runScope = (run: TurnCapture): TurnsScope => ({ kind: 'run', turn: turnOf(run), run })

const call = (id: string): Extract<HttpCall, { state: 'in_flight' }> => ({
  id,
  startedAt: T0,
  method: 'GET',
  url: 'https://api.example.com/v1/models',
  requestHeaders: {},
  actionId: 'act_aaaaaa01',
  state: 'in_flight',
})
const line = (id: string): LogEntry => ({
  id,
  emittedAt: T0,
  level: 'warn',
  kind: 'provider.reply_cut_off',
  fields: {},
  actionId: 'act_aaaaaa01',
})

function inputOf(
  scope: TurnsScope,
  calls: readonly HttpCall[] = [],
  logs: readonly LogEntry[] = [],
): PaneInput {
  return {
    scope,
    calls: { rows: calls, mayBeMissing: false },
    logs: { rows: logs, mayBeMissing: false },
    deltas: { status: 'ready', views: [], mayBeMissing: false },
  }
}

const keysOf = (items: readonly PaneItem[]) => items.map((item) => item.key)
function itemAt(items: readonly PaneItem[], key: string): PaneItem {
  const found = items.find((item) => item.key === key)
  if (found === undefined) throw new Error(`No item ${key}`)
  return found
}

describe('the items of a pane', () => {
  it("puts the timeline first, then each section's heading over its rows in their order", () => {
    const [first, second] = [call('call_2'), call('call_1')]
    const only = line('log_1')
    const items = createPaneItems()(inputOf(turnScope(REPLY, PASS), [first, second], [only]))
    expect(items).toEqual([
      { kind: 'timeline', key: 'timeline', runs: [REPLY, PASS], grouped: true },
      { kind: 'heading', key: 'heading:calls', section: 'calls', count: 2, mayBeMissing: false },
      { kind: 'call', key: 'call:call_2', call: first },
      { kind: 'call', key: 'call:call_1', call: second },
      { kind: 'heading', key: 'heading:logs', section: 'logs', count: 1, mayBeMissing: false },
      { kind: 'log', key: 'log:log_1', entry: only },
      { kind: 'heading', key: 'heading:deltas', section: 'deltas', count: 0, mayBeMissing: false },
      { kind: 'empty', key: 'empty:deltas', section: 'deltas' },
    ])
  })

  it('puts an empty line under the heading of a section with no rows', () => {
    const items = createPaneItems()(inputOf(runScope(REPLY)))
    expect(items).toEqual([
      { kind: 'timeline', key: 'timeline', runs: [REPLY], grouped: false },
      { kind: 'heading', key: 'heading:calls', section: 'calls', count: 0, mayBeMissing: false },
      { kind: 'empty', key: 'empty:calls', section: 'calls' },
      { kind: 'heading', key: 'heading:logs', section: 'logs', count: 0, mayBeMissing: false },
      { kind: 'empty', key: 'empty:logs', section: 'logs' },
      { kind: 'heading', key: 'heading:deltas', section: 'deltas', count: 0, mayBeMissing: false },
      { kind: 'empty', key: 'empty:deltas', section: 'deltas' },
    ])
  })

  it("carries each section's caveat on its own heading", () => {
    const items = createPaneItems()({
      scope: runScope(REPLY),
      calls: { rows: [], mayBeMissing: false },
      logs: { rows: [], mayBeMissing: true },
      deltas: { status: 'ready', views: [], mayBeMissing: false },
    })
    expect(itemAt(items, 'heading:calls')).toMatchObject({ mayBeMissing: false })
    expect(itemAt(items, 'heading:logs')).toMatchObject({ mayBeMissing: true })
  })

  it("opens a failed or aborted run's pane with its whole reason", () => {
    const reason = 'The metadata call failed\nHTTP 500 from the provider'
    expect(createPaneItems()(inputOf(runScope(failedWith(reason))))[0]).toEqual({
      kind: 'reason',
      key: 'reason',
      text: reason,
    })
    const aborted = storyRun({
      actionId: 'act_dddddd04',
      startedAt: T0,
      endedAt: T0 + 10,
      outcome: 'aborted',
      outcomeReason: 'user-cancel',
    })
    expect(createPaneItems()(inputOf(runScope(aborted)))[0]).toMatchObject({ text: 'user-cancel' })
  })

  it('shows no reason at turn-scope, for a run that completed, or for a blank one', () => {
    const first = (scope: TurnsScope) => createPaneItems()(inputOf(scope))[0]?.key
    expect(first(turnScope(REPLY, failedWith('It failed')))).toBe('timeline')
    expect(first(runScope(REPLY))).toBe('timeline')
    expect(first(runScope(failedWith(' \n')))).toBe('timeline')
  })
})

describe("an item's identity", () => {
  it('hands back the same list for the same rows, however the scope was built', () => {
    const build = createPaneItems()
    const [one, entry] = [call('call_1'), line('log_1')]
    const before = build(inputOf(turnScope(REPLY, PASS), [one], [entry]))
    expect(build(inputOf(turnScope(REPLY, PASS), [one], [entry]))).toBe(before)
  })

  it('replaces only the row that changed', () => {
    const build = createPaneItems()
    const [one, two, entry] = [call('call_1'), call('call_2'), line('log_1')]
    const before = build(inputOf(runScope(REPLY), [two, one], [entry]))
    const settled: HttpCall = {
      ...one,
      state: 'completed',
      endedAt: T0 + 5,
      durationMs: 5,
      status: 200,
      responseHeaders: {},
    }
    const after = build(inputOf(runScope(REPLY), [two, settled], [entry]))
    expect(itemAt(after, 'call:call_1')).toEqual({
      kind: 'call',
      key: 'call:call_1',
      call: settled,
    })
    for (const key of ['timeline', 'heading:calls', 'call:call_2', 'heading:logs', 'log:log_1']) {
      expect(itemAt(after, key)).toBe(itemAt(before, key))
    }
  })

  it('replaces the heading and adds the row when one lands', () => {
    const build = createPaneItems()
    const [one, two] = [call('call_1'), call('call_2')]
    const before = build(inputOf(runScope(REPLY), [one]))
    const after = build(inputOf(runScope(REPLY), [two, one]))
    expect(keysOf(after)).toEqual([
      'timeline',
      'heading:calls',
      'call:call_2',
      'call:call_1',
      'heading:logs',
      'empty:logs',
      'heading:deltas',
      'empty:deltas',
    ])
    expect(itemAt(after, 'heading:calls')).toMatchObject({ count: 2 })
    expect(itemAt(after, 'call:call_1')).toBe(itemAt(before, 'call:call_1'))
  })

  it('replaces the timeline when a run joins the turn', () => {
    const build = createPaneItems()
    build(inputOf(turnScope(REPLY)))
    expect(itemAt(build(inputOf(turnScope(REPLY, PASS))), 'timeline')).toMatchObject({
      runs: [REPLY, PASS],
    })
  })

  it('replaces the timeline alone when a run in it changes', () => {
    const build = createPaneItems()
    const one = call('call_1')
    const before = build(inputOf(turnScope(REPLY, PASS), [one]))
    const moved: TurnCapture = {
      ...PASS,
      phaseEvents: [{ phase: 'classify', kind: 'enter', at: T0 + 3100 }],
    }
    const after = build(inputOf(turnScope(REPLY, moved), [one]))
    expect(itemAt(after, 'timeline')).toMatchObject({ runs: [REPLY, moved] })
    expect(itemAt(after, 'timeline')).not.toBe(itemAt(before, 'timeline'))
    expect(itemAt(after, 'call:call_1')).toBe(itemAt(before, 'call:call_1'))
  })
})

describe('the Deltas section', () => {
  const SCOPE: TurnsScope = {
    kind: 'turn',
    turn: groupTurns(
      [storyRun({ actionId: 'act_turn', anchorEntryId: 'entry_47' })],
      TURN_BRANCH,
    )[0],
  }
  const viewOf = (id: string) => storyDeltaView({ delta: storyDelta({ id }) })
  const inputOf = (deltas: PaneInput['deltas']): PaneInput => ({
    scope: SCOPE,
    calls: { rows: [], mayBeMissing: false },
    logs: { rows: [], mayBeMissing: false },
    deltas,
  })
  const sectionOf = (items: readonly PaneItem[]) =>
    items.slice(items.findIndex((item) => item.kind === 'heading' && item.section === 'deltas'))

  it('comes after Logs, its rows in the order given and keyed by branch and id', () => {
    const views = [viewOf('d_2'), viewOf('d_1')]
    const items = createPaneItems()(inputOf({ status: 'ready', views, mayBeMissing: true }))
    const section = sectionOf(items)

    expect(items.at(-section.length - 1)).toMatchObject({ kind: 'empty', section: 'logs' })
    expect(section[0]).toMatchObject({ kind: 'heading', count: 2, mayBeMissing: true })
    expect(section.slice(1).map(({ kind, key }) => [kind, key])).toEqual([
      ['delta', 'br_main:d_2'],
      ['delta', 'br_main:d_1'],
    ])
  })

  it.each<[string, PaneInput['deltas'], number | null, Partial<PaneItem>]>([
    [
      'its read is out',
      { status: 'loading', views: [], mayBeMissing: false },
      null,
      { kind: 'note', note: 'loading' },
    ],
    [
      'its read failed',
      { status: 'failed', views: [], mayBeMissing: false },
      null,
      { kind: 'note', note: 'failed' },
    ],
    [
      'there are none',
      { status: 'ready', views: [], mayBeMissing: false },
      0,
      { kind: 'empty', section: 'deltas' },
    ],
  ])(
    'holds one line under its heading while %s, with Calls and Logs above',
    (_name, deltas, count, line) => {
      const items = createPaneItems()(inputOf(deltas))
      const section = sectionOf(items)

      expect(section).toHaveLength(2)
      // No count but one that was read.
      expect(section[0]).toMatchObject({ kind: 'heading', count })
      expect(section[1]).toMatchObject(line)
      expect(items.flatMap((item) => (item.kind === 'heading' ? [item.section] : []))).toEqual([
        'calls',
        'logs',
        'deltas',
      ])
    },
  )

  // A long close has hundreds of rows, and wording one is slow: a mounted row words its own.
  it('words no row, and renews only the item whose view changed', () => {
    const unworded = (id: string) =>
      Object.defineProperty({ ...viewOf(id) }, 'row', {
        get: () => {
          throw new Error(`${id} was worded`)
        },
      })
    const [kept, changed] = [unworded('d_2'), unworded('d_1')]
    const build = createPaneItems()
    const before = sectionOf(
      build(inputOf({ status: 'ready', views: [kept, changed], mayBeMissing: false })),
    )
    const after = sectionOf(
      build(inputOf({ status: 'ready', views: [kept, unworded('d_1')], mayBeMissing: false })),
    )

    expect(after.map((item, index) => item === before[index])).toEqual([true, true, false])
  })
})

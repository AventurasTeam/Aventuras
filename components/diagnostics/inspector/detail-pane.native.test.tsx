// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Delta } from '@/lib/db'
import {
  __resetDiagnosticsGate,
  clearBuffers,
  configureDiagnosticsGate,
  httpCallSink,
} from '@/lib/diagnostics'
import { diagnosticsHubStore } from '@/lib/stores'

import { DetailPane } from './detail-pane'
import { groupTurns, type TurnsScope } from './group-turns'
import type { PaneItem } from './pane-items'
import type { CallLogRowProps } from '../call-log/call-log-row'
import type { DeltaLogHubRowProps } from '../delta-log/delta-log-hub-row'
import type { HubRowListProps } from '../row-list-shared'
import { T0 } from '../stories/at-time'
import { storyDelta } from '../stories/delta-fixtures'
import { createHubStoryReads, HUB_STORY_DB } from '../stories/hub-story-reads'
import { storyRun, TURN_BRANCH } from '../stories/turn-fixtures'

const platform = vi.hoisted(() => ({ OS: 'android' }))
const layout = vi.hoisted(() => ({ stacked: true }))
const list = vi.hoisted(() => ({ openKeys: undefined as readonly string[] | undefined }))
/** Each row's own close, as its Sheet calls it. */
const closers = vi.hoisted(() => new Map<string, () => void>())

vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return {
    ...rn,
    Platform: {
      ...rn.Platform,
      get OS() {
        return platform.OS
      },
    },
  }
})
vi.mock('@/hooks/use-is-route-focused', () => ({ useIsRouteFocused: () => true }))
vi.mock('./use-stacked-rows', () => ({ useStackedRows: () => layout.stacked }))
// The list draws every item, and a row is a button that toggles itself.
vi.mock('../row-list', () => ({
  HubRowList: ({ items, keyOf, renderRow, openKeys }: HubRowListProps<PaneItem>) => {
    list.openKeys = openKeys
    return items.map((item) => (
      <div key={keyOf(item)} data-testid="item" data-key={keyOf(item)}>
        {renderRow(item, undefined)}
      </div>
    ))
  },
}))
vi.mock('../call-log/call-log-row', () => ({
  CallLogRow: ({ call, expanded, onExpandedChange }: CallLogRowProps) => {
    closers.set(call.id, () => onExpandedChange(false))
    return (
      <button aria-expanded={expanded} onClick={() => onExpandedChange(!expanded)}>
        {`${call.id} ${call.state}`}
      </button>
    )
  },
}))
const turnDeltas = vi.hoisted(() => ({ rows: [] as Delta[] }))
vi.mock('./use-turn-deltas', () => ({
  useTurnDeltas: () => ({ status: 'ready', rows: turnDeltas.rows }),
}))
// Stubbed: the real one reads the navigation stack and the router.
vi.mock('../delta-log/use-delta-row-views', async () => {
  const { useMemo } = await import('react')
  const { storyDeltaView } = await import('../stories/delta-fixtures')
  return {
    useDeltaRowViews: (rows: readonly Delta[]) =>
      useMemo(() => rows.map((delta) => storyDeltaView({ delta })), [rows]),
  }
})
vi.mock('../delta-log/delta-log-hub-row', () => ({
  DeltaLogHubRow: ({ view, expanded, onExpandedChange }: DeltaLogHubRowProps) => (
    <button
      data-testid="delta-row"
      aria-expanded={expanded}
      onClick={() => onExpandedChange(!expanded)}
    >
      {view.key}
    </button>
  ),
}))
vi.mock('../logs/log-row', () => ({ LogRow: () => null }))
vi.mock('./context-header', () => ({ ContextHeader: () => null }))
vi.mock('./phase-gantt', () => ({ PhaseGantt: () => null }))
// Stubbed: these ship JSX or Flow the unit bundler can't load.
vi.mock('lucide-react-native', () => ({ ArrowUpRight: null }))
vi.mock('@/components/ui/icon-action', () => ({ IconAction: () => null }))
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children: ReactNode }) => children,
}))

const ACTION_ID = 'act_3f9a2c11-5b7e-4c2d-9a8e-1f2b3c4d5e6f'

/** A fresh scope each time, as grouping gives. */
function pane() {
  const run = storyRun({ actionId: ACTION_ID, startedAt: T0, anchorEntryId: 'entry_47' })
  const turn = {
    key: `${TURN_BRANCH}:entry_47`,
    branchId: TURN_BRANCH,
    anchorEntryId: 'entry_47',
    runs: [run],
  } as const
  return <DetailPane scope={{ kind: 'run', turn, run }} read={null} />
}

const beginCall = () =>
  httpCallSink.beginCall({
    method: 'GET',
    url: 'https://api.example.com/v1/models',
    requestHeaders: {},
    actionId: ACTION_ID,
  })

const landCalls = (count: number) =>
  act(() => {
    for (let landed = 0; landed < count; landed += 1) beginCall()
  })

const itemKeys = () => screen.getAllByTestId('item').map((item) => item.dataset.key)
const rowOf = (id: string) => screen.getByRole('button', { name: new RegExp(id) })
const isOpen = (id: string) => rowOf(id).getAttribute('aria-expanded') === 'true'
const slot = () => diagnosticsHubStore.getHub().slots.turns

beforeEach(() => {
  platform.OS = 'android'
  layout.stacked = true
  turnDeltas.rows = []
  diagnosticsHubStore.reset()
  configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
  clearBuffers()
})

afterEach(() => {
  cleanup()
  clearBuffers()
  __resetDiagnosticsGate()
  diagnosticsHubStore.reset()
  diagnosticsHubStore.__setReads()
})

describe('a row open in its Sheet', () => {
  it('holds the list on native, its rows still updating, until the Sheet closes', () => {
    const id = beginCall()
    render(pane())
    const before = itemKeys()
    fireEvent.click(rowOf(id))
    expect(isOpen(id)).toBe(true)

    landCalls(40)
    act(() => httpCallSink.completeCall(id, { status: 200, responseHeaders: {} }))
    expect(itemKeys()).toEqual(before)
    expect(rowOf(id).textContent).toBe(`${id} completed`)
    expect(isOpen(id)).toBe(true)

    fireEvent.click(rowOf(id))
    expect(isOpen(id)).toBe(false)
    expect(itemKeys()).toHaveLength(before.length + 40)
  })

  it('holds nothing on web, where the list is told which row is open', () => {
    platform.OS = 'web'
    const id = beginCall()
    render(pane())
    const before = itemKeys()
    fireEvent.click(rowOf(id))
    expect(list.openKeys).toEqual([`call:${id}`])

    landCalls(40)
    expect(itemKeys()).toHaveLength(before.length + 40)
    expect(isOpen(id)).toBe(true)
    fireEvent.click(rowOf(id))
    expect(list.openKeys).toEqual([])
  })

  it("is the pane's own state, one Sheet at a time, and never the slot's", () => {
    const [first, second] = [beginCall(), beginCall()]
    render(pane())
    fireEvent.click(rowOf(first))
    fireEvent.click(rowOf(second))
    expect([isOpen(first), isOpen(second)]).toEqual([false, true])
    expect(slot().openCallId).toBeNull()
  })

  it('stays open when the one before it closes late', () => {
    const [first, second] = [beginCall(), beginCall()]
    render(pane())
    fireEvent.click(rowOf(first))
    fireEvent.click(rowOf(second))
    act(() => closers.get(first)!())
    expect(isOpen(second)).toBe(true)
    act(() => closers.get(second)!())
    expect(isOpen(second)).toBe(false)
  })

  it('ends with its row on native too, though the held list would still have it', () => {
    const id = beginCall()
    render(pane())
    fireEvent.click(rowOf(id))
    act(() => clearBuffers())
    expect(screen.queryByRole('button', { name: new RegExp(id) })).toBeNull()

    landCalls(1)
    expect(itemKeys().filter((key) => key?.startsWith('call:'))).toHaveLength(1)
    expect(screen.queryAllByRole('button', { expanded: true })).toHaveLength(0)
  })

  it('ends with the stacked form, whose return opens no Sheet', () => {
    const id = beginCall()
    const { rerender } = render(pane())
    fireEvent.click(rowOf(id))
    layout.stacked = false
    rerender(pane())
    expect(isOpen(id)).toBe(false)
    layout.stacked = true
    rerender(pane())
    expect(isOpen(id)).toBe(false)
  })
})

// Its reads land later and move the selection, which would take a Sheet just opened with it.
describe("a user edit's arrival, its reads still out", () => {
  const EDIT = { tab: 'turns', focusBranchId: TURN_BRANCH, focusDeltaId: 'd_edit' } as const
  const held = () => diagnosticsHubStore.getHub().arrival

  it.each([true, false])('ends as a row opens, stacked %s', async (stacked) => {
    layout.stacked = stacked
    diagnosticsHubStore.__setReads(
      createHubStoryReads({
        stories: [{ id: 'story_1', currentBranchId: TURN_BRANCH }],
        branches: [
          {
            id: TURN_BRANCH,
            storyId: 'story_1',
            name: 'main',
            parentBranchId: null,
            forkEntryId: null,
            createdAt: 1,
          },
        ],
      }),
    )
    await diagnosticsHubStore.arrive(EDIT, HUB_STORY_DB)
    expect(held()).toMatchObject({ resolution: 'ready' })
    const id = beginCall()
    render(pane())

    fireEvent.click(rowOf(id))

    expect(isOpen(id)).toBe(true)
    expect(held()).toBeNull()
  })
})

describe('a row open in place', () => {
  it("is the slot's, and holds nothing on native", () => {
    layout.stacked = false
    const id = beginCall()
    render(pane())
    const before = itemKeys()
    fireEvent.click(rowOf(id))
    expect(slot().openCallId).toBe(id)
    expect(list.openKeys).toEqual([`call:${id}`])

    landCalls(3)
    expect(itemKeys()).toHaveLength(before.length + 3)
    fireEvent.click(rowOf(id))
    expect(slot().openCallId).toBeNull()
  })
})

describe("a delta row's viewer, a Sheet at every tier", () => {
  const [D1, D2, D3] = [1, 2, 3].map((logPosition) =>
    storyDelta({ id: `d_${logPosition}`, logPosition }),
  )
  const RUN = storyRun({ actionId: 'act_turn', anchorEntryId: 'entry_47' })
  // A fresh object each time: compiled, the pane would skip a render whose props are the same.
  const paneNow = () => {
    const scope: TurnsScope = { kind: 'turn', turn: groupTurns([RUN], TURN_BRANCH)[0] }
    return <DetailPane scope={scope} read={null} />
  }
  const shown = () => screen.getAllByTestId('delta-row').map((row) => row.textContent)
  const openRows = () =>
    screen.queryAllByRole('button', { expanded: true }).map((row) => row.textContent)
  const press = (key: string) => fireEvent.click(screen.getByRole('button', { name: key }))

  it.each([true, false])(
    'holds the rows still while it is open, stacked %s, and shows what landed once it closes',
    (stacked) => {
      layout.stacked = stacked
      turnDeltas.rows = [D2, D1]
      const { rerender } = render(paneNow())
      press('br_main:d_1')
      expect(openRows()).toEqual(['br_main:d_1'])

      turnDeltas.rows = [D3, D2, D1]
      rerender(paneNow())
      expect(shown()).toEqual(['br_main:d_2', 'br_main:d_1'])
      expect(openRows()).toEqual(['br_main:d_1'])

      press('br_main:d_1')
      expect(openRows()).toEqual([])
      expect(shown()).toEqual(['br_main:d_3', 'br_main:d_2', 'br_main:d_1'])
    },
  )

  it('ends with its row, and stays closed when a redo brings the row back', () => {
    turnDeltas.rows = [D2, D1]
    const { rerender } = render(paneNow())
    press('br_main:d_1')

    turnDeltas.rows = [D2]
    rerender(paneNow())
    expect(shown()).toEqual(['br_main:d_2'])

    turnDeltas.rows = [D2, D1]
    rerender(paneNow())
    expect(shown()).toEqual(['br_main:d_2', 'br_main:d_1'])
    expect(openRows()).toEqual([])
  })

  it("takes the place of a call's Sheet, and leaves a call open in place beside it", () => {
    turnDeltas.rows = [D1]
    const id = beginCall()
    const { rerender } = render(pane())
    fireEvent.click(rowOf(id))
    press('br_main:d_1')
    expect(isOpen(id)).toBe(false)
    expect(list.openKeys).toEqual(['br_main:d_1'])

    // The viewer is a Sheet in both forms, so a change of form leaves it open.
    layout.stacked = false
    rerender(pane())
    expect(list.openKeys).toEqual(['br_main:d_1'])
    fireEvent.click(rowOf(id))
    expect(list.openKeys).toEqual([`call:${id}`, 'br_main:d_1'])
    press('br_main:d_1')
    expect(list.openKeys).toEqual([`call:${id}`])
  })
})

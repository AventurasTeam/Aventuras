// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/lib/cache'
import type { Delta } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  DELTA_LOG_SLOT_DEFAULTS,
  diagnosticsHubStore,
  type DeltaLogSlot,
  type HubArrival,
} from '@/lib/stores'

import { DeltaLogBadge } from './delta-log-badge'
import { DeltaLogTab } from './delta-log-tab'
import { __setDeltaLogReads } from './reads'
import type { DeltaRowView } from './use-delta-row-views'
import type { HubRowListProps } from '../row-list-shared'
import { storyDelta } from '../stories/delta-fixtures'
import { createDeltaLogStoryReads } from '../stories/delta-log-story-reads'
import { createHubStoryReads, HUB_STORY_DB, type HubStoryFixture } from '../stories/hub-story-reads'
import { stubNavigation } from '../stories/stub-navigation'

// The real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return {
    NavigationContext: createContext<unknown>(undefined),
    NavigationRouteContext: createContext<unknown>(undefined),
  }
})
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))
vi.mock('@/components/ui/button', () => ({
  Button: ({
    children,
    onPress,
    loading,
  }: {
    children: ReactNode
    onPress: () => void
    loading?: boolean
  }) => (
    <button onClick={onPress} disabled={loading}>
      {children}
    </button>
  ),
}))
vi.mock('../filter-empty-state', () => ({
  FilterEmptyState: ({
    title,
    actions = [],
  }: {
    title: string
    actions?: readonly { label: string; onPress: () => void }[]
  }) => (
    <div>
      <output>{title}</output>
      {actions.map(({ label, onPress }) => (
        <button key={label} onClick={onPress}>
          {label}
        </button>
      ))}
    </div>
  ),
}))
// The pill ships icons the unit bundler can't load.
vi.mock('../tab-badge', () => ({
  HubTabBadge: ({ count }: { count: number }) => <output data-testid="badge">{count}</output>,
}))
vi.mock('./delta-log-toolbar', () => ({
  DeltaLogToolbar: () => <div data-testid="toolbar" />,
}))
vi.mock('./delta-log-empty', () => ({
  DeltaLogEmpty: ({ state }: { state: { kind: string } }) => (
    <output data-testid="empty">{state.kind}</output>
  ),
}))
vi.mock('./delta-log-hub-row', () => ({
  DeltaLogHubRow: ({ view }: { view: DeltaRowView }) => <div data-testid="hub-row">{view.key}</div>,
}))
vi.mock('./use-delta-row-views', async () => {
  const { deltaRowKey } = await import('@/lib/history')
  return {
    useDeltaRowViews: (deltas: readonly Delta[]) =>
      deltas.map((delta) => ({ key: deltaRowKey(delta), delta })),
  }
})
const list = vi.hoisted(() => ({ props: null as unknown }))
// Never lands on a row by itself, but as the real one ends at once a focus that no item has.
vi.mock('../row-list', async () => {
  const { useEffect, useLayoutEffect } = await import('react')
  const { useIsRouteFocused } = await import('@/hooks/use-is-route-focused')
  return {
    HubRowList: (props: HubRowListProps<DeltaRowView>) => {
      const { items, keyOf, renderRow, focusId, onFocusDone, footer } = props
      const routeFocused = useIsRouteFocused()
      const missing = focusId != null && !items.some((item) => keyOf(item) === focusId)
      // With the commit: a test that has just seen its rows reads the props that came with them.
      useLayoutEffect(() => {
        list.props = props
      })
      useEffect(() => {
        if (missing && routeFocused) onFocusDone?.()
      })
      return (
        <ul>
          {items.map((item) => (
            <li key={keyOf(item)}>{renderRow(item, undefined)}</li>
          ))}
          {footer}
        </ul>
      )
    },
  }
})

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']
type FocusArrival = Extract<HubArrival, { tab: 'deltas'; focusBranchId: string }>

const FIXTURE: HubStoryFixture = {
  stories: [{ id: 'story_1', currentBranchId: 'br_main' }],
  branches: [
    {
      id: 'br_main',
      storyId: 'story_1',
      name: 'main',
      parentBranchId: null,
      forkEntryId: null,
      createdAt: 1,
    },
    {
      id: 'br_fork',
      storyId: 'story_1',
      name: 'fork-1',
      parentBranchId: 'br_main',
      forkEntryId: 'entry_7',
      createdAt: 2,
    },
  ],
}

// 10,000 rows a second apart. One close wrote positions 5,001 to 5,400, the rest are turns' of 8.
const NOW = Date.now()
const LOG: readonly Delta[] = Array.from({ length: 10_000 }, (_, index) => {
  const position = index + 1
  const closing = position > 5000 && position <= 5400
  return storyDelta({
    id: `d_${position}`,
    branchId: 'br_main',
    logPosition: position,
    actionId: closing ? 'act_close' : `act_turn_${Math.ceil(position / 8)}`,
    source: closing ? 'chapter_close' : 'ai_classifier',
    targetTable: closing ? 'lore' : 'entities',
    targetId: `row_${position}`,
    entryId: null,
    op: 'create',
    undoPayload: null,
    createdAt: NOW - (10_000 - position) * 1000,
  })
})
// The fork copied the close's first ten.
const FORK_COPIES = LOG.slice(5000, 5010).map((row) => ({ ...row, branchId: 'br_fork' }))

// 250 rows down the close's 400, newest first.
const DEEP: FocusArrival = {
  tab: 'deltas',
  actionId: 'act_close',
  focusBranchId: 'br_main',
  focusDeltaId: 'd_5151',
}
const DEEP_KEY = 'br_main:d_5151'
const TINT = 'diagnostics-focus-tint'

const ALL_ROWS = [...LOG, ...FORK_COPIES]
const createLog = () => createDeltaLogStoryReads(ALL_ROWS, { row_7: 'Entity · Seven' })

function spied({ reads }: ReturnType<typeof createLog>) {
  return {
    page: vi.fn(reads.page),
    countThrough: vi.fn(reads.countThrough),
    count: vi.fn(reads.count),
    row: vi.fn(reads.row),
    nameMap: vi.fn(reads.nameMap),
    lookups: vi.fn(reads.lookups),
  }
}

let log = createLog()
let reads = spied(log)

beforeEach(async () => {
  list.props = null
  log = createLog()
  reads = spied(log)
  __setDeltaLogReads(reads)
  diagnosticsHubStore.__setReads(createHubStoryReads(FIXTURE))
  await diagnosticsHubStore.pickStory('story_1', HUB_STORY_DB)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  diagnosticsHubStore.reset()
  diagnosticsHubStore.__setReads()
  __setDeltaLogReads()
})

function renderTab({ focused = true }: { focused?: boolean } = {}) {
  const navigation = stubNavigation(focused)
  const { container } = render(
    <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
      <QueryClientProvider client={createQueryClient()}>
        <DeltaLogBadge />
        <DeltaLogTab />
      </QueryClientProvider>
    </NavigationContext.Provider>,
  )
  return { container, navigation }
}

const listProps = () => list.props as HubRowListProps<DeltaRowView>
const slot = () => diagnosticsHubStore.getHub().slots.deltas
const held = () => diagnosticsHubStore.getHub().arrival
const rows = () => screen.queryAllByTestId('hub-row')
const LOADING = 'Loading the delta log…'
/** What keeps the drawn rows out of sight, if anything does. */
const hiddenList = () => rows()[0]?.closest('[aria-hidden="true"]') ?? null
const writeSlot = (over: Partial<DeltaLogSlot>) =>
  diagnosticsHubStore.setSlot('deltas', (current) => ({ ...current, ...over }))
// The app's order: the arrival switches the tab, and the body mounts with it held.
const arrive = (arrival: FocusArrival) => diagnosticsHubStore.arrive(arrival, HUB_STORY_DB)
/** Another read of the list by each tab mounted, as after a write; resolves once all have landed. */
async function refreshed(tabs = 1): Promise<void> {
  const before = reads.page.mock.calls.length
  act(() => diagnosticsHubStore.bumpFocusTick())
  await waitFor(() => expect(reads.page.mock.calls.length).toBe(before + tabs))
  await act(async () => {
    await Promise.all(reads.page.mock.results.slice(before).map(({ value }) => value))
  })
}
/** Past the passive effects of the last commit, so a "no read" check can fail. */
const idle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)))
const expectRows = (count: number) => waitFor(() => expect(rows()).toHaveLength(count))

describe('an arrival at a row deep in its action', () => {
  it('loads down to the row in one read, hands it to the list, then tints it', async () => {
    await arrive(DEEP)
    renderTab()
    // 250 rows to the focus, and a page past it.
    await expectRows(300)
    expect(held()).toBeNull()
    expect(reads.countThrough).toHaveBeenCalledTimes(1)
    expect(reads.page).toHaveBeenCalledTimes(1)
    expect(reads.page.mock.calls[0]?.[0]).toMatchObject({
      scope: { kind: 'branch', branchId: 'br_main' },
      filters: { actionId: 'act_close' },
      cursor: null,
      limit: 300,
    })
    expect(listProps().focusId).toBe(DEEP_KEY)
    expect(rows()[249]?.textContent).toBe(DEEP_KEY)
    // Not while the list is still on its way: a deep scroll on native outlasts the tint.
    expect(screen.queryByTestId(TINT)).toBeNull()
    expect(screen.getByText(LOADING)).toBeDefined()
    expect(hiddenList()).not.toBeNull()

    vi.useFakeTimers()
    act(() => listProps().onFocusDone?.())
    expect(slot().focus).toBeNull()
    expect(slot().actionId).toBe('act_close')
    expect(listProps().focusId).toBeNull()
    expect(screen.queryByText(LOADING)).toBeNull()
    expect(hiddenList()).toBeNull()
    expect(screen.getAllByTestId(TINT)).toHaveLength(1)
    expect(screen.getByTestId(TINT).nextElementSibling?.textContent).toBe(DEEP_KEY)
    act(() => vi.advanceTimersByTime(1499))
    expect(screen.getAllByTestId(TINT)).toHaveLength(1)
    act(() => vi.advanceTimersByTime(1))
    expect(screen.queryByTestId(TINT)).toBeNull()
  })

  it('shows the loading line and reads no page under the old filters meanwhile', async () => {
    const read = Promise.withResolvers<Delta | null>()
    reads.row.mockReturnValueOnce(read.promise)
    await arrive(DEEP)
    renderTab()
    expect(await screen.findByText('Loading the delta log…')).toBeDefined()
    expect(screen.getByTestId('toolbar')).toBeDefined()
    await idle()
    expect(reads.page).not.toHaveBeenCalled()
    read.resolve(LOG[5150] ?? null)
    await expectRows(300)
  })

  it('stops at the two row reads when the text hides the row', async () => {
    writeSlot({ search: 'Seven' })
    await arrive(DEEP)
    renderTab()
    await waitFor(() => expect(screen.getByTestId('empty').textContent).toBe('focus-hidden'))
    await idle()
    expect(held()).toBeNull()
    expect(slot()).toMatchObject({
      actionId: 'act_close',
      search: 'Seven',
      focus: { row: { id: 'd_5151' }, hiddenBy: 'Seven' },
    })
    expect(reads.row).toHaveBeenCalledTimes(2)
    expect(reads.nameMap).toHaveBeenCalledTimes(1)
    expect(reads.page).not.toHaveBeenCalled()
    expect(reads.countThrough).not.toHaveBeenCalled()
    expect(rows()).toHaveLength(0)
  })

  it('widens the scope, the source, the target and the time only as far as the row needs', async () => {
    writeSlot({ sources: ['user_edit'], tables: ['entities'], timeRange: '5m' })
    await arrive({ ...DEEP, focusBranchId: 'br_fork', focusDeltaId: 'd_5005' })
    renderTab()
    await waitFor(() => expect(listProps()?.focusId).toBe('br_fork:d_5005'))
    const { sources, tables, ...rest } = slot()
    expect(rest).toMatchObject({ scope: 'all', search: '', timeRange: 'all' })
    expect([...(sources ?? [])].sort()).toEqual(['chapter_close', 'user_edit'])
    expect([...(tables ?? [])].sort()).toEqual(['entities', 'lore'])
    expect(reads.page.mock.calls[0]?.[0].scope).toEqual({
      kind: 'story',
      branchIds: ['br_main', 'br_fork'],
    })
    expect(rows().map((row) => row.textContent)).toContain('br_main:d_5005')
  })
})

describe('an arrival with nothing to land on', () => {
  it('arrives broad for a row a reversal took: the tag, a plain first page, no focus', async () => {
    writeSlot({ sources: ['chapter_close'] })
    await arrive({ ...DEEP, focusDeltaId: 'd_gone' })
    renderTab()
    await expectRows(50)
    expect(slot()).toEqual({
      ...DELTA_LOG_SLOT_DEFAULTS,
      sources: ['chapter_close'],
      actionId: 'act_close',
    })
    expect(reads.countThrough).not.toHaveBeenCalled()
    expect(listProps().focusId).toBeNull()
  })

  it('sets the tag, consumes the arrival and draws nothing with no story selected', async () => {
    diagnosticsHubStore.reset()
    await arrive(DEEP)
    const { container } = renderTab()
    await waitFor(() => expect(held()).toBeNull())
    await idle()
    expect(slot()).toEqual({ ...DELTA_LOG_SLOT_DEFAULTS, actionId: 'act_close' })
    expect(container.innerHTML).toBe('')
    for (const read of Object.values(reads)) expect(read).not.toHaveBeenCalled()
  })

  it('applies and consumes nothing in a covered hub until it is focused again', async () => {
    await arrive(DEEP)
    const { navigation } = renderTab({ focused: false })
    // The covered body goes on under its own filters.
    await expectRows(50)
    await idle()
    expect(reads.row).not.toHaveBeenCalled()
    expect(held()).toEqual(DEEP)
    expect(slot()).toEqual(DELTA_LOG_SLOT_DEFAULTS)

    act(() => navigation.emit('focus'))
    await expectRows(300)
    expect(held()).toBeNull()
    expect(listProps().focusId).toBe(DEEP_KEY)
  })
})

describe('a focus whose row the list never shows', () => {
  // The newest of its turn's eight, so nothing else of the turn is in a window it has left.
  const EDGE: FocusArrival = {
    tab: 'deltas',
    actionId: 'act_turn_1215',
    focusBranchId: 'br_main',
    focusDeltaId: 'd_9720',
  }
  const without = (...ids: readonly string[]) => ALL_ROWS.filter((row) => !ids.includes(row.id))

  it('ends when a late Retry finds the row out of the window, and no refresh brings it back', async () => {
    writeSlot({ timeRange: '5m' })
    reads.countThrough.mockRejectedValueOnce(new Error('the database is busy'))
    // 280 s old: inside the window by more than the nudge's 10 s.
    const now = vi.spyOn(Date, 'now').mockReturnValue(NOW)
    await arrive(EDGE)
    renderTab()
    const retry = await screen.findByText('Retry')
    expect(slot()).toMatchObject({ timeRange: '5m', focus: { row: { id: 'd_9720' } } })

    now.mockReturnValue(NOW + 60_000)
    fireEvent.click(retry)
    await waitFor(() => expect(screen.getByTestId('empty').textContent).toBe('filters-with-tag'))
    await waitFor(() => expect(slot().focus).toBeNull())
    expect(slot()).toMatchObject({ timeRange: '5m', actionId: 'act_turn_1215' })

    now.mockReturnValue(NOW)
    await refreshed()
    await expectRows(8)
    expect(listProps().focusId).toBeNull()
    expect(screen.queryByTestId(TINT)).toBeNull()
  })

  it('ends when the row went before the list read, with the rest of its action on screen', async () => {
    const page = Promise.withResolvers<void>()
    reads.page.mockImplementationOnce(async (query) => {
      await page.promise
      return log.reads.page(query)
    })
    await arrive(DEEP)
    renderTab()
    await waitFor(() => expect(reads.page).toHaveBeenCalledTimes(1))
    expect(slot().focus?.row.id).toBe('d_5151')
    log.setRows(without('d_5151'))
    page.resolve()
    await waitFor(() => expect(slot().focus).toBeNull())
    expect(rows().length).toBeGreaterThan(0)
    await waitFor(() => expect(listProps().focusId).toBeNull())
    expect(screen.queryByText(LOADING)).toBeNull()
    expect(hiddenList()).toBeNull()

    log.setRows(ALL_ROWS)
    await refreshed()
    expect(rows().map((row) => row.textContent)).toContain(DEEP_KEY)
    expect(listProps().focusId).toBeNull()
    expect(screen.queryByTestId(TINT)).toBeNull()
  })

  it('tints nothing when a refresh takes the row on the way to it and the next brings it back', async () => {
    await arrive(DEEP)
    renderTab()
    await expectRows(300)
    log.setRows(without('d_5151'))
    await refreshed()
    expect(slot().focus).toBeNull()
    log.setRows(ALL_ROWS)
    await refreshed()
    expect(rows().map((row) => row.textContent)).toContain(DEEP_KEY)
    expect(screen.queryByTestId(TINT)).toBeNull()
  })

  it('ends when the scope leaves its branch, and is not there on the way back', async () => {
    writeSlot({ search: 'Seven' })
    await arrive(DEEP)
    renderTab()
    await waitFor(() => expect(screen.getByTestId('empty').textContent).toBe('focus-hidden'))
    act(() => diagnosticsHubStore.pickBranch('br_fork'))
    await waitFor(() => expect(slot().focus).toBeNull())
    expect(slot()).toMatchObject({ actionId: 'act_close', search: 'Seven' })
    act(() => diagnosticsHubStore.pickBranch('br_main'))
    await waitFor(() => expect(screen.getByTestId('empty').textContent).toBe('filters-with-tag'))
  })

  it("is left to the hub on top by a covered one, whose rows don't hold it", async () => {
    writeSlot({ actionId: 'act_close' })
    renderTab({ focused: false })
    await expectRows(50)
    await arrive(DEEP)
    renderTab()
    await expectRows(350)
    await refreshed(2)
    expect(slot().focus?.row.id).toBe('d_5151')
  })
})

describe('a focus and what replaced it', () => {
  it('gives way to the loading line while the next arrival is applied over a hidden one', async () => {
    writeSlot({ search: 'Seven' })
    await arrive(DEEP)
    renderTab()
    await waitFor(() => expect(screen.getByTestId('empty').textContent).toBe('focus-hidden'))
    const read = Promise.withResolvers<Delta | null>()
    reads.row.mockReturnValueOnce(read.promise)
    await act(() => arrive({ ...DEEP, focusDeltaId: 'd_5150' }))
    expect(screen.queryByTestId('empty')).toBeNull()
    expect(screen.getByText('Loading the delta log…')).toBeDefined()
    read.resolve(LOG[5149] ?? null)
    await waitFor(() => expect(slot().focus?.row.id).toBe('d_5150'))
    await waitFor(() => expect(screen.getByTestId('empty').textContent).toBe('focus-hidden'))
  })

  it('outlives the done report of the arrival before it, at the same row too', async () => {
    await arrive(DEEP)
    renderTab()
    await expectRows(300)
    const done = listProps().onFocusDone
    await arrive({ ...DEEP })
    await waitFor(() => expect(held()).toBeNull())
    await expectRows(300)
    act(() => done?.())
    expect(slot().focus?.row.id).toBe('d_5151')
    expect(listProps().focusId).toBe(DEEP_KEY)
  })

  it('reads under the text it was tested against, typed but not settled yet', async () => {
    renderTab()
    await expectRows(50)
    reads.page.mockClear()
    // `lore` is the table's own word, so the text holds the row.
    act(() => writeSlot({ search: 'lore', focus: null }))
    await arrive(DEEP)
    await expectRows(300)
    expect(reads.page).toHaveBeenCalledTimes(1)
    expect(reads.page.mock.calls[0]?.[0].filters.text).toMatchObject({ tables: ['lore'] })
    expect(listProps().focusId).toBe(DEEP_KEY)
  })
})

describe('the request', () => {
  it('reads the names again with the rows on a refresh', async () => {
    writeSlot({ search: 'Seven' })
    renderTab()
    await expectRows(1)
    expect(reads.nameMap).toHaveBeenCalledTimes(1)
    await refreshed()
    expect(reads.nameMap).toHaveBeenCalledTimes(2)
  })

  it('pages on from Load older, which is disabled while its page is on the way', async () => {
    const page = Promise.withResolvers<void>()
    renderTab()
    await expectRows(50)
    reads.page.mockImplementationOnce(async (query) => {
      await page.promise
      return log.reads.page(query)
    })
    const loadOlder = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Load older' })
    expect(loadOlder().disabled).toBe(false)
    fireEvent.click(loadOlder())
    expect(loadOlder().disabled).toBe(true)
    expect(rows()).toHaveLength(50)
    page.resolve()
    await expectRows(100)
    expect(loadOlder().disabled).toBe(false)
  })

  it("brings the tab's badge back with the rows on Retry", async () => {
    vi.spyOn(logger, 'error').mockImplementation(() => {})
    reads.page.mockRejectedValueOnce(new Error('the database is busy'))
    reads.count.mockRejectedValueOnce(new Error('the database is busy'))
    renderTab()
    const retry = await screen.findByText('Retry')
    await waitFor(() => expect(logger.error).toHaveBeenCalledTimes(2))
    expect(screen.queryByTestId('badge')).toBeNull()

    fireEvent.click(retry)
    await expectRows(50)
    await waitFor(() => expect(screen.getByTestId('badge').textContent).toBe('10000'))
  })

  it('keeps its rows when the hub re-reads a selection that has not changed', async () => {
    renderTab()
    await expectRows(50)
    reads.page.mockClear()
    await act(async () => {
      await diagnosticsHubStore.refreshSelection(HUB_STORY_DB)
    })
    expect(reads.page).not.toHaveBeenCalled()
    expect(rows()).toHaveLength(50)
  })

  it('reads a typed text once it has held still for 250 ms, and a cleared one at once', async () => {
    vi.useFakeTimers()
    const tick = (ms: number) =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(ms)
      })
    const type = (search: string) => act(() => writeSlot({ search, focus: null }))
    renderTab()
    await tick(0)
    expect(rows()).toHaveLength(50)
    reads.page.mockClear()

    type('Se')
    await tick(200)
    type('Seven')
    await tick(249)
    await tick(0)
    expect(reads.page).not.toHaveBeenCalled()
    await tick(1)
    await tick(0)
    expect(reads.page).toHaveBeenCalledTimes(1)
    expect(rows().map((row) => row.textContent)).toEqual(['br_main:d_7'])

    reads.page.mockClear()
    type('')
    await tick(0)
    expect(reads.page).toHaveBeenCalledTimes(1)
    expect(reads.page.mock.calls[0]?.[0].filters.text).toBeNull()
    // Typed again before the old text's wait would have ended: the old one never comes back.
    type('S')
    await tick(100)
    expect(reads.page).toHaveBeenCalledTimes(1)
  })
})

// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Delta } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import type { DeltaNameMap } from '@/lib/history'
import {
  DELTA_LOG_SLOT_DEFAULTS,
  diagnosticsHubStore,
  type DeltaLogFocus,
  type DeltaLogSlot,
  type HubArrival,
} from '@/lib/stores'

import { __setDeltaLogReads, type DeltaLogReads } from './reads'
import { useDeltaLogArrival } from './use-delta-log-arrival'
import type { DeltaNameMaps } from './use-delta-name-maps'
import { createHubStoryReads, HUB_STORY_DB, type HubStoryFixture } from '../stories/hub-story-reads'
import { stubNavigation } from '../stories/stub-navigation'

// The real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']
type DeltaArrival = Extract<HubArrival, { tab: 'deltas' }>
type FocusArrival = Extract<DeltaArrival, { focusBranchId: string }>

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

const HOUR_MS = 3_600_000
const NOON = 1_767_268_800_000

const KAEL: Delta = {
  id: 'd_kael',
  branchId: 'br_main',
  entryId: null,
  actionId: 'act_run',
  logPosition: 40,
  source: 'lore_agent',
  targetTable: 'entities',
  targetId: 'char_kael',
  op: 'create',
  undoPayload: null,
  encodingVersion: 1,
  createdAt: Date.now(),
}
const ARIA: Delta = {
  ...KAEL,
  id: 'd_aria',
  branchId: 'br_fork',
  actionId: 'act_newer',
  targetId: 'char_aria',
  createdAt: Date.now() - HOUR_MS,
}

const NAMES: DeltaNameMap = [
  { table: 'entities', id: 'char_kael', name: 'Entity · Kael' },
  { table: 'entities', id: 'char_aria', name: 'Entity · Aria' },
]

const BROAD: DeltaArrival = { tab: 'deltas', actionId: 'act_run' }
const TO_KAEL: FocusArrival = {
  tab: 'deltas',
  actionId: 'act_run',
  focusBranchId: 'br_main',
  focusDeltaId: 'd_kael',
}
const TO_ARIA: FocusArrival = {
  tab: 'deltas',
  actionId: 'act_newer',
  focusBranchId: 'br_fork',
  focusDeltaId: 'd_aria',
}

const row = vi.fn<DeltaLogReads['row']>()
const mapsFor = vi.fn<DeltaNameMaps>()

/** The database's answer: the branch's own row, unless the text matches another target. */
const readRow: DeltaLogReads['row'] = async (branchId, id, text) => {
  const found = [KAEL, ARIA].find((delta) => delta.branchId === branchId && delta.id === id)
  if (found === undefined) return null
  const shown = text == null || text.targets.some((target) => target.id === found.targetId)
  return shown ? found : null
}

beforeEach(async () => {
  row.mockReset().mockImplementation(readRow)
  mapsFor
    .mockReset()
    .mockImplementation(async (branchIds) => new Map(branchIds.map((id) => [id, NAMES])))
  __setDeltaLogReads({ row })
  diagnosticsHubStore.__setReads(createHubStoryReads(FIXTURE))
  await diagnosticsHubStore.pickStory('story_1', HUB_STORY_DB)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
  diagnosticsHubStore.reset()
  diagnosticsHubStore.__setReads()
  __setDeltaLogReads()
})

type Shown = { applying: boolean; actionId: string | null; focus: DeltaLogFocus | null }

function renderArrival({ focused = true }: { focused?: boolean } = {}) {
  const navigation = stubNavigation(focused)
  const shown: Shown[] = []
  const wrapper = ({ children }: { children: ReactNode }) => (
    <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
      {children}
    </NavigationContext.Provider>
  )
  const { rerender } = renderHook(
    ({ maps }) => {
      const applying = useDeltaLogArrival(maps)
      const { actionId, focus } = diagnosticsHubStore.useHub((state) => state.slots.deltas)
      shown.push({ applying, actionId, focus })
    },
    { wrapper, initialProps: { maps: mapsFor as DeltaNameMaps } },
  )
  return { navigation, shown, setMaps: (maps: DeltaNameMaps) => rerender({ maps }) }
}

const slot = () => diagnosticsHubStore.getHub().slots.deltas
const held = () => diagnosticsHubStore.getHub().arrival
const writeSlot = (over: Partial<DeltaLogSlot>) =>
  diagnosticsHubStore.setSlot('deltas', (current) => ({ ...current, ...over }))
const arrive = (arrival: DeltaArrival) =>
  act(async () => {
    await diagnosticsHubStore.arrive(arrival, HUB_STORY_DB)
  })
const applied = () => waitFor(() => expect(held()).toBeNull())
/** The database without the branches named, as the hub reads it again on focus. */
const refreshWithout = (...gone: string[]) =>
  act(async () => {
    diagnosticsHubStore.__setReads(
      createHubStoryReads({
        ...FIXTURE,
        branches: FIXTURE.branches.filter((branch) => !gone.includes(branch.id)),
      }),
    )
    await diagnosticsHubStore.refreshSelection(HUB_STORY_DB)
  })
/** Past every microtask of a read that has just landed. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe('an arrival with no row to show', () => {
  it('sets the Turn tag alone for a broad arrival, with no read', async () => {
    writeSlot({ search: 'Aria', tables: ['lore'], timeRange: '5m' })
    renderArrival()
    await arrive(BROAD)
    await applied()
    expect(slot()).toEqual({
      ...DELTA_LOG_SLOT_DEFAULTS,
      search: 'Aria',
      tables: ['lore'],
      timeRange: '5m',
      actionId: 'act_run',
    })
    expect(row).not.toHaveBeenCalled()
  })

  it('sets the Turn tag alone while no story is selected, with no read', async () => {
    diagnosticsHubStore.reset()
    renderArrival()
    await arrive(TO_KAEL)
    await applied()
    expect(slot()).toEqual({ ...DELTA_LOG_SLOT_DEFAULTS, actionId: 'act_run' })
    expect(row).not.toHaveBeenCalled()
  })

  it("arrives broad for a branch that isn't the selected story's, with no read", async () => {
    renderArrival()
    await arrive({ ...TO_KAEL, focusBranchId: 'br_elsewhere' })
    await applied()
    expect(slot()).toEqual({ ...DELTA_LOG_SLOT_DEFAULTS, actionId: 'act_run' })
    expect(row).not.toHaveBeenCalled()
  })

  it('arrives broad for a row a reversal took, leaving the filters as they were', async () => {
    writeSlot({ sources: ['user_edit'] })
    renderArrival()
    await arrive({ ...TO_KAEL, focusDeltaId: 'd_gone' })
    await applied()
    expect(slot()).toEqual({
      ...DELTA_LOG_SLOT_DEFAULTS,
      sources: ['user_edit'],
      actionId: 'act_run',
    })
    expect(row).toHaveBeenCalledTimes(1)
  })

  it('logs a failed read and arrives broad', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    row.mockRejectedValueOnce(new Error('the database is busy'))
    renderArrival()
    await arrive(TO_KAEL)
    await applied()
    expect(slot()).toEqual({ ...DELTA_LOG_SLOT_DEFAULTS, actionId: 'act_run' })
    expect(error).toHaveBeenCalledTimes(1)
    expect(error).toHaveBeenCalledWith('app.delta_log_arrival_failed', {
      actionId: 'act_run',
      branchId: 'br_main',
      deltaId: 'd_kael',
      error: 'the database is busy',
    })
  })

  it.each([
    ['the name map', () => mapsFor.mockRejectedValueOnce(new Error('no map'))],
    [
      "the text's own read",
      () => row.mockImplementationOnce(readRow).mockRejectedValueOnce(new Error('no map')),
    ],
  ])('arrives broad when %s fails', async (_read, fail) => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    writeSlot({ search: 'kael' })
    fail()
    renderArrival()
    await arrive(TO_KAEL)
    await applied()
    expect(slot()).toEqual({ ...DELTA_LOG_SLOT_DEFAULTS, search: 'kael', actionId: 'act_run' })
    expect(error).toHaveBeenCalledTimes(1)
  })
})

describe('an arrival at a row', () => {
  it('reads the row once and focuses it, with no name map while no text is typed', async () => {
    writeSlot({ search: '   ' })
    renderArrival()
    await arrive(TO_KAEL)
    await applied()
    expect(slot()).toMatchObject({ actionId: 'act_run', focus: { row: KAEL, hiddenBy: null } })
    expect(row).toHaveBeenCalledTimes(1)
    expect(row.mock.calls[0]?.slice(0, 2)).toEqual(['br_main', 'd_kael'])
    expect(row.mock.calls[0]?.[2] ?? null).toBeNull()
    expect(mapsFor).not.toHaveBeenCalled()
  })

  it('names the text that hides the row, tested on a second read of that row alone', async () => {
    writeSlot({ search: 'aria' })
    renderArrival()
    await arrive(TO_KAEL)
    await applied()
    expect(slot()).toMatchObject({
      search: 'aria',
      actionId: 'act_run',
      focus: { row: KAEL, hiddenBy: 'aria' },
    })
    expect(mapsFor.mock.calls).toEqual([[['br_main']]])
    expect(row).toHaveBeenCalledTimes(2)
    expect(row.mock.calls[1]?.[2]?.targets).toEqual([
      { branchId: 'br_main', table: 'entities', id: 'char_aria' },
    ])
  })

  it('hides nothing when the text matches the row', async () => {
    writeSlot({ search: 'kael' })
    renderArrival()
    await arrive(TO_KAEL)
    await applied()
    expect(slot().focus).toEqual({ row: KAEL, hiddenBy: null })
    expect(row).toHaveBeenCalledTimes(2)
  })

  it('nudges the filters against the selected branch and the present time', async () => {
    writeSlot({ timeRange: '5m' })
    renderArrival()
    await arrive(TO_ARIA)
    await applied()
    expect(slot()).toMatchObject({
      scope: 'all',
      timeRange: 'all',
      actionId: 'act_newer',
      focus: { row: ARIA, hiddenBy: null },
    })
  })

  it.each([
    ['at the floor', 300_000, 'all'],
    ['9 s inside the floor', 291_000, 'all'],
    ['11 s inside the floor', 289_000, '5m'],
  ])('leaves a row %s in a window that still holds it as its page is read', async (...at) => {
    const [, age, timeRange] = at
    vi.useFakeTimers({ toFake: ['Date'], now: NOON })
    const aged = { ...KAEL, createdAt: NOON - age }
    row.mockResolvedValue(aged)
    writeSlot({ timeRange: '5m' })
    renderArrival()
    await arrive(TO_KAEL)
    await applied()
    expect(slot()).toMatchObject({ timeRange, focus: { row: aged } })
  })

  it('stops applying in the render that shows the new slot, never before', async () => {
    const { shown } = renderArrival()
    await arrive(TO_KAEL)
    await applied()
    const during = shown.slice(shown.findIndex((render) => render.applying))
    expect(during.length).toBeGreaterThan(1)
    for (const { applying, actionId, focus } of during) {
      expect({ actionId, focus }).toEqual(
        applying
          ? { actionId: null, focus: null }
          : { actionId: 'act_run', focus: { row: KAEL, hiddenBy: null } },
      )
    }
  })
})

describe('a store that moves under the reads', () => {
  describe.each([
    ['the row', 'another row', TO_ARIA],
    ['the row', 'the same row', { ...TO_KAEL }],
    ['the name map', 'another row', TO_ARIA],
    ['the name map', 'the same row', { ...TO_KAEL }],
    ["the text's own read", 'another row', TO_ARIA],
    ["the text's own read", 'the same row', { ...TO_KAEL }],
  ])('waiting on %s, with a newer arrival at %s', (stage, _at, newer) => {
    // The store holds the newer one a microtask before React drops the older one's effect, and the
    // older read's last step has to fall in that gap: each distance from its landing is tried.
    it.each([0, 1, 2, 3, 4, 5, 6, 7])(
      'writes only for the arrival held, %i microtasks on',
      async (ticks) => {
        const read = Promise.withResolvers<Delta | null>()
        const maps = Promise.withResolvers<Awaited<ReturnType<DeltaNameMaps>>>()
        if (stage === 'the row') row.mockReturnValueOnce(read.promise)
        else if (stage === 'the name map') mapsFor.mockReturnValueOnce(maps.promise)
        else row.mockImplementationOnce(readRow).mockReturnValueOnce(read.promise)
        writeSlot({ search: 'a' })
        renderArrival()
        await arrive(TO_KAEL)
        expect(held()).toBe(TO_KAEL)

        const heldAtWrites: unknown[] = []
        const setSlot = diagnosticsHubStore.setSlot
        vi.spyOn(diagnosticsHubStore, 'setSlot').mockImplementation((tab, update) => {
          heldAtWrites.push(held())
          setSlot(tab, update)
        })
        await act(async () => {
          read.resolve(KAEL)
          maps.resolve(new Map([['br_main', NAMES]]))
          for (let tick = 0; tick < ticks; tick++) await Promise.resolve()
          void diagnosticsHubStore.arrive(newer, HUB_STORY_DB)
          await settle()
        })
        await applied()
        // One write each at most: the older's own, if it got in first, then the newer's.
        expect(heldAtWrites.at(-1)).toBe(newer)
        expect(heldAtWrites.slice(0, -1).filter((arrival) => arrival !== TO_KAEL)).toEqual([])
        expect(heldAtWrites.length).toBeLessThanOrEqual(2)
        expect(slot()).toMatchObject({
          actionId: newer.actionId,
          focus: { row: { id: newer.focusDeltaId }, hiddenBy: null },
        })
      },
    )
  })

  it('says nothing of a read that fails once a newer arrival has landed', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const older = Promise.withResolvers<Delta | null>()
    row.mockReturnValueOnce(older.promise)
    renderArrival()
    await arrive(TO_KAEL)
    await act(async () => {
      void diagnosticsHubStore.arrive(TO_ARIA, HUB_STORY_DB)
      older.reject(new Error('the database is busy'))
      await settle()
    })
    await applied()
    expect(error).not.toHaveBeenCalled()
    expect(slot().focus).toEqual({ row: ARIA, hiddenBy: null })
  })

  it('nudges against the branch selected as the reads end, not as they start', async () => {
    const read = Promise.withResolvers<Delta | null>()
    row.mockReturnValueOnce(read.promise)
    diagnosticsHubStore.pickBranch('br_fork')
    renderArrival()
    await arrive(TO_KAEL)
    await refreshWithout('br_fork')
    expect(diagnosticsHubStore.getHub().selection).toMatchObject({ branchId: 'br_main' })
    read.resolve(KAEL)
    await applied()
    expect(slot()).toMatchObject({ scope: 'branch', focus: { row: KAEL, hiddenBy: null } })
  })

  it.each([
    ["the row's branch", ['br_fork']],
    ['the story', ['br_main', 'br_fork']],
  ])('arrives broad when %s goes during the reads', async (_what, gone) => {
    const read = Promise.withResolvers<Delta | null>()
    row.mockReturnValueOnce(read.promise)
    writeSlot({ timeRange: '5m' })
    renderArrival()
    await arrive(TO_ARIA)
    await refreshWithout(...gone)
    read.resolve(ARIA)
    await applied()
    expect(slot()).toEqual({
      ...DELTA_LOG_SLOT_DEFAULTS,
      timeRange: '5m',
      actionId: 'act_newer',
    })
  })

  it('judges the time range as the reads end', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOON })
    const read = Promise.withResolvers<Delta | null>()
    row.mockReturnValueOnce(read.promise)
    writeSlot({ timeRange: '5m' })
    renderArrival()
    await arrive(TO_KAEL)
    vi.setSystemTime(NOON + 300_000)
    read.resolve({ ...KAEL, createdAt: NOON - 1000 })
    await applied()
    expect(slot().timeRange).toBe('all')
  })

  it('keeps its reads through a refresh, and takes the newest name maps for the next', async () => {
    const read = Promise.withResolvers<Delta | null>()
    row.mockReturnValueOnce(read.promise)
    writeSlot({ search: 'kael' })
    const { setMaps } = renderArrival()
    await arrive(TO_KAEL)
    const refreshed = vi.fn<DeltaNameMaps>(mapsFor.getMockImplementation())
    setMaps(refreshed)
    expect(row).toHaveBeenCalledTimes(1)
    await act(async () => {
      read.resolve(KAEL)
      await settle()
    })
    await applied()
    expect(refreshed).not.toHaveBeenCalled()

    await arrive(TO_ARIA)
    await applied()
    expect(refreshed.mock.calls).toEqual([[['br_fork']]])
  })

  it('drops the focus when the text changes during the reads, as typing does', async () => {
    const read = Promise.withResolvers<Delta | null>()
    row.mockReturnValueOnce(read.promise)
    renderArrival()
    await arrive(TO_KAEL)
    act(() => writeSlot({ search: 'Aria' }))
    read.resolve(KAEL)
    await applied()
    expect(slot()).toMatchObject({ actionId: 'act_run', search: 'Aria', focus: null })
  })

  it('reads, applies and consumes nothing in a covered hub, then applies it once focused', async () => {
    const { navigation, shown } = renderArrival({ focused: false })
    await arrive(TO_KAEL)
    await act(settle)
    expect(row).not.toHaveBeenCalled()
    expect(slot()).toEqual(DELTA_LOG_SLOT_DEFAULTS)
    expect(held()).toEqual(TO_KAEL)
    expect(shown.some((render) => render.applying)).toBe(false)

    act(() => navigation.emit('focus'))
    await applied()
    expect(slot().focus).toEqual({ row: KAEL, hiddenBy: null })
  })

  it('writes nothing once the hub is covered during the reads', async () => {
    const read = Promise.withResolvers<Delta | null>()
    row.mockReturnValueOnce(read.promise)
    const { navigation } = renderArrival()
    await arrive(TO_KAEL)
    act(() => navigation.emit('blur'))
    await act(async () => {
      read.resolve(KAEL)
      await settle()
    })
    expect(slot()).toEqual(DELTA_LOG_SLOT_DEFAULTS)
    expect(held()).toEqual(TO_KAEL)
  })
})

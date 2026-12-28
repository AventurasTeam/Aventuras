// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
  type MockInstance,
} from 'vitest'

import type { StoryEntry } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { diagnosticsHubStore, entriesStore, resetAllStores } from '@/lib/stores'
import { toast } from '@/lib/toast'

import { useOpenProbe } from './use-open-probe'

type Navigate = (href: string) => void

const nav = vi.hoisted(() => ({
  navigate: vi.fn<(href: string) => void>(),
  handed: [] as Mock<(href: string) => void>[],
}))
// React Compiler memoizes the shipped hook's function, which would hide a press that closes over it.
vi.mock('@/hooks/use-above-story-navigate', () => ({
  useAboveStoryNavigate: (): Navigate => {
    const navigate = vi.fn<Navigate>((href) => nav.navigate(href))
    nav.handed.push(navigate)
    return navigate
  },
}))

// The runtime `db` is a bridge client; the press only hands it to the mocked `arrive`.
vi.mock('@/lib/db', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  db: {},
}))

type Guard = (proceed: () => void) => void

const BRANCH = 'br_fork'
const ENTRY = 'entry_47'

function reply(id: string, position: number): StoryEntry {
  return {
    id,
    branchId: BRANCH,
    position,
    kind: 'ai_reply',
    content: `Entry ${position}`,
    contentTokens: null,
    chapterId: null,
    metadata: null,
    createdAt: position,
  }
}

const letThrough: Guard = (proceed) => proceed()

const renderPress = (guard: Guard = letThrough) =>
  renderHook(() => useOpenProbe({ branchId: BRANCH, guard }))

let arrive: MockInstance<typeof diagnosticsHubStore.arrive>
let logWarn: MockInstance<typeof logger.warn>
let logError: MockInstance<typeof logger.error>
let toastError: MockInstance<typeof toast.error>

beforeEach(() => {
  resetAllStores()
  entriesStore.hydrate(BRANCH, [reply(ENTRY, 47)])
  nav.navigate.mockReset()
  nav.handed.length = 0
  arrive = vi.spyOn(diagnosticsHubStore, 'arrive').mockResolvedValue(undefined)
  logWarn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
  logError = vi.spyOn(logger, 'error').mockImplementation(() => {})
  toastError = vi.spyOn(toast, 'error').mockReturnValue('')
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  resetAllStores()
})

function expectNothingOpened(): void {
  expect(arrive).not.toHaveBeenCalled()
  expect(nav.navigate).not.toHaveBeenCalled()
}

describe('useOpenProbe', () => {
  it('hands the hub the entry and its number, then opens the hub with no param', async () => {
    const order: string[] = []
    arrive.mockImplementation(async () => {
      order.push('arrive')
    })
    nav.navigate.mockImplementation(() => {
      order.push('navigate')
    })
    const press = renderPress()
    await act(() => press.result.current(ENTRY))
    expect(order).toStrictEqual(['arrive', 'navigate'])
    expect(arrive).toHaveBeenCalledExactlyOnceWith(
      { tab: 'probe', branchId: BRANCH, entryId: ENTRY, entryNumber: 47 },
      {},
    )
    // Exact: a `branch` or `story` param would drop the arrival it was just handed.
    expect(nav.navigate).toHaveBeenCalledExactlyOnceWith('/diagnostics')
  })

  it('does neither when the guard drops the press, and says nothing', async () => {
    const press = renderPress(() => {})
    await act(() => press.result.current(ENTRY))
    expectNothingOpened()
    expect(logWarn).not.toHaveBeenCalled()
    expect(logError).not.toHaveBeenCalled()
    expect(toastError).not.toHaveBeenCalled()
  })

  // On native the inline-edit guard answers after a round trip to the document.
  it('settles at once, and opens when the guard lets the press through later', async () => {
    let proceed = (): void => {}
    const press = renderPress((later) => {
      proceed = later
    })
    await act(() => press.result.current(ENTRY))
    expectNothingOpened()
    act(() => proceed())
    expect(arrive).toHaveBeenCalledTimes(1)
    expect(nav.navigate).toHaveBeenCalledExactlyOnceWith('/diagnostics')
  })

  it('keeps its identity across renders, and goes where the latest render does', async () => {
    const press = renderPress()
    const first = press.result.current
    press.rerender()
    press.rerender()
    // The mock did hand out another function each time, or the next line would be no proof.
    expect(nav.handed.length).toBeGreaterThanOrEqual(3)
    expect(new Set(nav.handed).size).toBe(nav.handed.length)
    expect(press.result.current).toBe(first)
    await act(() => press.result.current(ENTRY))
    expect(nav.handed.at(-1)).toHaveBeenCalledExactlyOnceWith('/diagnostics')
    expect(nav.handed[0]).not.toHaveBeenCalled()
  })

  it('stays, and logs it, for an entry the store no longer holds', async () => {
    const press = renderPress()
    await act(() => press.result.current('entry_gone'))
    expectNothingOpened()
    expect(logWarn).toHaveBeenCalledExactlyOnceWith('reader.open_probe_entry_missing', {
      branchId: BRANCH,
      entryId: 'entry_gone',
    })
    expect(toastError).not.toHaveBeenCalled()
  })

  it('settles when the navigate throws: logs and toasts', async () => {
    nav.navigate.mockImplementation(() => {
      throw new Error('no navigator')
    })
    const press = renderPress()
    let settled = false
    await act(async () => {
      await press.result.current(ENTRY)
      settled = true
    })
    expect(settled).toBe(true)
    expect(logError).toHaveBeenCalledExactlyOnceWith('reader.open_probe_failed', {
      branchId: BRANCH,
      entryId: ENTRY,
      error: 'no navigator',
    })
    expect(toastError).toHaveBeenCalledExactlyOnceWith("Couldn't open this turn's capture.")
  })

  // `arrive` runs before the navigate, so a navigate that throws would leave the arrival held for
  // whichever hub opens next.
  it.each([
    ['its own entry', BRANCH, ENTRY, 1],
    ['another entry', BRANCH, 'entry_45', 0],
    // A fork keeps its entries' ids.
    ['the same entry on another branch', 'br_main', ENTRY, 0],
  ] as const)(
    'when the navigate throws, an arrival held for %s',
    async (_name, heldBranch, heldEntry, consumed) => {
      const held = {
        tab: 'probe',
        branchId: heldBranch,
        entryId: heldEntry,
        entryNumber: 47,
        resolution: 'resolving',
      } as const
      const state = diagnosticsHubStore.getHub()
      vi.spyOn(diagnosticsHubStore, 'getHub').mockReturnValue({ ...state, arrival: held })
      const consume = vi.spyOn(diagnosticsHubStore, 'consumeArrival').mockImplementation(() => {})
      nav.navigate.mockImplementation(() => {
        throw new Error('no navigator')
      })
      const press = renderPress()
      await act(async () => {
        await press.result.current(ENTRY)
      })
      expect(consume).toHaveBeenCalledTimes(consumed)
      if (consumed === 1) expect(consume).toHaveBeenCalledWith(held)
    },
  )
})

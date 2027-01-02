// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useLayoutEffect, type ReactElement, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/lib/cache'
import { flushReads } from '@/lib/cache/__tests__/flush-reads'
import { STORY_SETTINGS_DEFAULTS } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import type { TurnBoundary } from '@/lib/history'
import { __resetBus, pipelineEventBus } from '@/lib/pipeline'
import { __resetCaptureChanges, capturesChanged, type CaptureColumns } from '@/lib/probe'
import { diagnosticsHubStore, rehydrateStories, storiesStore, type ProbeSlot } from '@/lib/stores'

import type { DeleteCaptureTarget } from './capture-confirms'
import { captureRow, readableSummary } from './fixtures/capture-rows'
import { ProbeListPane } from './probe-list-pane'
import { __setProbeReads, type ProbeReads } from './reads'
import { useStandingRefresh } from './use-standing-replies'
import { __setDeltaLogReads, type DeltaLogReads } from '../delta-log/reads'
import { formatCaptureTime } from '../format'
import { createHubStoryReads, HUB_STORY_DB } from '../stories/hub-story-reads'
import { createProbeStoryReads } from '../stories/probe-story-reads'
import { storiesDb } from '../stories/stories-db'

// Stubbed: the chrome ships JSX or Flow the unit bundler can't load, and what is under test is
// which part the pane shows and when it takes a question back.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})
vi.mock('react-native', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  const ScrollView = ({ children }: { children?: ReactNode }) => {
    useLayoutEffect(noteCommit)
    return <div>{children}</div>
  }
  return {
    View: Box,
    ScrollView,
    Platform: { OS: 'web', select: (options: { web?: unknown }) => options.web },
  }
})
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}))
vi.mock('@/lib/keyboard', () => ({ webEnterProps: () => undefined }))
vi.mock('../filter-empty-state', () => ({
  FilterEmptyState: ({ title }: { title: string }) => <p>{title}</p>,
}))
const storySettingsLink = vi.hoisted(() => vi.fn((_storyId: string) => () => {}))
vi.mock('./use-story-settings-link', () => ({ useStorySettingsLink: storySettingsLink }))
vi.mock('./status-line', () => ({ StatusLine: () => null }))
vi.mock('./failed-writes-line', () => ({ FailedWritesLine: () => null }))
vi.mock('./empty-with-action', () => ({
  EmptyWithAction: ({ title, onPress }: { title: string; onPress: () => void }) => (
    <button onClick={onPress}>{title}</button>
  ),
}))
vi.mock('./capture-filter-row', () => ({
  CaptureFilterRow: ({ filter, sort, onClear }: ControlsShown & { onClear: () => void }) => {
    controls = { filter, sort }
    useLayoutEffect(noteCommit)
    return <button onClick={onClear}>Clear all captures</button>
  },
}))
vi.mock('./capture-card', () => ({
  CaptureCard: ({
    row,
    tagged,
    nowMs,
    onOpen,
    onDelete,
  }: {
    row: CaptureColumns
    tagged: boolean
    nowMs: number
    onOpen: () => void
    onDelete: () => void
  }) => {
    const render = cardRenders.push(row.id)
    onCardRender(render)
    return (
      <article data-id={row.id} data-tagged={tagged} data-render={render}>
        <time>{formatCaptureTime(row.capturedAt, nowMs)}</time>
        <button onClick={onOpen}>{`open ${row.id}`}</button>
        <button onClick={onDelete}>{`delete ${row.id}`}</button>
      </article>
    )
  },
}))
vi.mock('./capture-confirms', () => ({
  DeleteCaptureConfirm: ({
    target,
    onClose,
  }: {
    target: DeleteCaptureTarget | null
    onClose: () => void
  }) =>
    target === null ? null : (
      <dialog open>
        {`delete ${target.branchId}/${target.captureId}?`}
        {'time' in target ? <time>{target.time}</time> : null}
        <button onClick={onClose}>Cancel</button>
      </dialog>
    ),
  ClearCapturesConfirm: ({
    open,
    onOpenChange,
    storyId,
  }: {
    open: boolean
    onOpenChange: (open: boolean) => void
    storyId: string
  }) =>
    open ? (
      <dialog open>
        {`clear all of ${storyId}?`}
        <button onClick={() => onOpenChange(false)}>Cancel</button>
      </dialog>
    ) : null,
}))

type ControlsShown = Pick<ProbeSlot, 'filter' | 'sort'>
/** What one commit left on screen: the controls, and the cards or the words in their place. */
type Commit = ControlsShown & { cards: string[]; places: string[]; text: string }

let controls: ControlsShown = { filter: 'all', sort: 'newest' }
let commits: Commit[] = []
let cardRenders: string[] = []
/** Told how many cards have rendered since the last `forget`. */
let onCardRender: (count: number) => void = () => {}

const cardsNow = () =>
  Array.from(document.querySelectorAll('article'), (card) => card.dataset.id ?? '')
/** What a screen reader says of each card's place: `n of m`. */
const placesNow = () =>
  Array.from(
    document.querySelectorAll('[role="list"] > [role="listitem"]'),
    (item) => `${item.getAttribute('aria-posinset')} of ${item.getAttribute('aria-setsize')}`,
  )
// A function declaration: the mocks above reach it.
function noteCommit(): void {
  const text = document.body.textContent ?? ''
  commits.push({ ...controls, cards: cardsNow(), places: placesNow(), text })
}

const LOADING = /^Loading the captures…/
const FAILED = "The captures couldn't be read"
const PROBE_ON = /^No captures yet\./
const PROBE_OFF = /^The probe is off for this story/
const ON_BRANCH = /^No captures on this branch\./

const ON_MAIN = captureRow({ id: 'pc_1', branchId: 'br_main' })
const ON_FORK = captureRow({ id: 'pc_2', branchId: 'br_fork' })

/** `pc_00` the newest and the smallest; every other one failed, and none is deep. */
const MANY = Array.from({ length: 25 }, (_, index) =>
  captureRow({
    id: `pc_${String(index).padStart(2, '0')}`,
    branchId: 'br_main',
    capturedAt: ON_MAIN.capturedAt - index * 1_000,
    actionId: `act_${index}`,
    storedSize: 1_000 + index,
    failureReason: index % 2 === 0 ? null : 'unexpected',
    summary: readableSummary({ entry_number: 60 - index }),
  }),
)
const idsOf = (rows: readonly CaptureColumns[]) => rows.map((row) => row.id)
const ALL_IDS = idsOf(MANY)
const FAILED_IDS = idsOf(MANY.filter((row) => row.failureReason !== null))

const setControls = (next: Partial<ControlsShown>) =>
  act(() => diagnosticsHubStore.setSlot('probe', (slot) => ({ ...slot, ...next })))

/** Drops what was noted so far, so a case reads its own commits and renders. */
function forget(): void {
  commits = []
  cardRenders = []
}

/** As the app runs: `act` would draw what React puts off before it returns. */
async function outsideAct(run: () => Promise<void>): Promise<void> {
  const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  environment.IS_REACT_ACT_ENVIRONMENT = false
  try {
    await run()
  } finally {
    environment.IS_REACT_ACT_ENVIRONMENT = true
  }
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const loadStory = (probe: boolean) =>
  act(async () => {
    await rehydrateStories(
      storiesDb([
        {
          id: 's1',
          title: 'The Tower of Aria',
          settings: { ...STORY_SETTINGS_DEFAULTS, probe_mode_active: probe },
        },
      ]),
    )
  })

function pane(branchId: string): ReactElement {
  return <ProbeListPane storyId="s1" branchId={branchId} />
}

function renderPane(rows: readonly CaptureColumns[]) {
  const story = createProbeStoryReads(rows)
  __setProbeReads(story.reads)
  const client = createQueryClient()
  const show = () =>
    render(pane('br_main'), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    })
  /** Leaves one read out, whatever it was asked, until the returned call. */
  const hold = (read: 'list' | 'totals') => {
    const { promise, resolve } = Promise.withResolvers<void>()
    const held: Partial<ProbeReads> =
      read === 'list'
        ? { list: (id) => promise.then(() => story.reads.list(id)) }
        : { totals: (id) => promise.then(() => story.reads.totals(id)) }
    __setProbeReads({ ...story.reads, ...held })
    return () => act(async () => resolve())
  }
  return { story, show, hold }
}

beforeEach(() => {
  controls = { filter: 'all', sort: 'newest' }
  onCardRender = () => {}
  forget()
  storySettingsLink.mockClear()
  vi.spyOn(logger, 'error').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  __setProbeReads()
  __resetCaptureChanges()
  diagnosticsHubStore.reset()
  diagnosticsHubStore.__setReads()
  __setDeltaLogReads()
  __resetBus()
  storiesStore.__reset()
})

describe("the story's id", () => {
  it('is what the totals and the settings link are asked with, not the branch', async () => {
    const { story, show } = renderPane([ON_MAIN])
    const totals = vi.fn(story.reads.totals)
    __setProbeReads({ ...story.reads, totals })
    show()
    await waitFor(() => expect(totals.mock.calls).toEqual([['s1']]))
    expect(await screen.findByText('open pc_1')).not.toBeNull()
    expect(new Set(storySettingsLink.mock.calls.flat())).toEqual(new Set(['s1']))
  })
})

describe('what stands in for the cards', () => {
  it('is the loading line until the totals say which empty state is true', async () => {
    await loadStory(true)
    const { story, show, hold } = renderPane([ON_FORK])
    const land = hold('totals')
    show()
    await waitFor(() => expect(story.calls.list).toBe(1))
    await flushReads()
    expect(screen.getByText(LOADING)).not.toBeNull()

    await land()
    expect(await screen.findByText(ON_BRANCH)).not.toBeNull()
    expect(screen.queryByText(LOADING)).toBeNull()
  })

  it.each([
    ['off', false, PROBE_OFF],
    ['on', true, PROBE_ON],
  ])(
    "is the loading line, not a guess, until the story's switch is known to be %s",
    async (_switch, probe, words) => {
      const { story, show } = renderPane([])
      show()
      await waitFor(() => expect(story.calls.totals).toBe(1))
      await flushReads()
      expect(screen.getByText(LOADING)).not.toBeNull()
      expect(screen.queryByText(PROBE_OFF)).toBeNull()

      await loadStory(probe)
      expect(screen.getByText(words)).not.toBeNull()
      expect(screen.queryByText(LOADING)).toBeNull()
    },
  )

  it("is the branch's own sentence, though the switch is unknown, with captures elsewhere", async () => {
    const { show } = renderPane([ON_FORK])
    show()
    expect(await screen.findByText(ON_BRANCH)).not.toBeNull()
    expect(screen.queryByText(LOADING)).toBeNull()
  })

  it("is the failed state while the list's first read has failed, and Retry reads it again", async () => {
    await loadStory(true)
    const { story, show } = renderPane([ON_MAIN])
    story.setFailing('list', true)
    show()
    expect(await screen.findByText(FAILED)).not.toBeNull()

    story.setFailing('list', false)
    press(FAILED)
    expect(await screen.findByText('open pc_1')).not.toBeNull()
    expect(screen.queryByText(FAILED)).toBeNull()
  })

  it('is the failed state over an empty branch whose totals failed, and Retry reads them', async () => {
    await loadStory(true)
    const { story, show } = renderPane([])
    story.setFailing('totals', true)
    show()
    expect(await screen.findByText(FAILED)).not.toBeNull()
    expect(screen.queryByText(PROBE_ON)).toBeNull()

    story.setFailing('totals', false)
    press(FAILED)
    expect(await screen.findByText(PROBE_ON)).not.toBeNull()
  })

  it('is the failed state, with the filter row, over an empty list whose refresh failed', async () => {
    await loadStory(true)
    const { story, show } = renderPane([])
    show()
    expect(await screen.findByText(PROBE_ON)).not.toBeNull()
    expect(screen.queryByText('Clear all captures')).toBeNull()

    // The totals count the capture that the list couldn't read.
    story.setFailing('list', true)
    story.addRow(ON_MAIN)
    act(() => capturesChanged())
    expect(await screen.findByText(FAILED)).not.toBeNull()
    await flushReads()
    expect(screen.queryByText(PROBE_ON)).toBeNull()
    expect(screen.getByText('Clear all captures')).not.toBeNull()

    story.setFailing('list', false)
    press(FAILED)
    expect(await screen.findByText('open pc_1')).not.toBeNull()
    expect(screen.queryByText(FAILED)).toBeNull()
  })

  // Totals held from before a change that couldn't be counted tell the empty states apart wrongly.
  it("is the failed state, not the branch's sentence, once a clear's totals fail", async () => {
    await loadStory(true)
    const { story, show } = renderPane([ON_MAIN, ON_FORK])
    show()
    expect(await screen.findByText('open pc_1')).not.toBeNull()
    await waitFor(() => expect(story.calls.totals).toBe(1))
    await flushReads()

    story.setRows([])
    story.setFailing('totals', true)
    act(() => capturesChanged())
    expect(await screen.findByText(FAILED)).not.toBeNull()
    await flushReads()
    expect(screen.queryByText(ON_BRANCH)).toBeNull()

    story.setFailing('totals', false)
    press(FAILED)
    expect(await screen.findByText(PROBE_ON)).not.toBeNull()
    expect(screen.queryByText(FAILED)).toBeNull()
  })

  it("is the failed state, with the filter row, once another branch's first capture isn't counted", async () => {
    await loadStory(true)
    const { story, show } = renderPane([])
    show()
    expect(await screen.findByText(PROBE_ON)).not.toBeNull()
    expect(screen.queryByText('Clear all captures')).toBeNull()

    story.addRow(ON_FORK)
    story.setFailing('totals', true)
    act(() => capturesChanged())
    expect(await screen.findByText(FAILED)).not.toBeNull()
    await flushReads()
    expect(screen.queryByText(PROBE_ON)).toBeNull()
    expect(screen.getByText('Clear all captures')).not.toBeNull()

    story.setFailing('totals', false)
    press(FAILED)
    expect(await screen.findByText(ON_BRANCH)).not.toBeNull()
    expect(screen.queryByText(FAILED)).toBeNull()
  })

  it('is nothing over cards when a refresh of the totals fails', async () => {
    const { story, show } = renderPane([ON_MAIN])
    show()
    expect(await screen.findByText('open pc_1')).not.toBeNull()
    await waitFor(() => expect(story.calls.totals).toBe(1))
    await flushReads()

    story.setFailing('totals', true)
    act(() => capturesChanged())
    await waitFor(() => expect(logger.error).toHaveBeenCalled())
    await flushReads()
    expect(screen.getByText('open pc_1')).not.toBeNull()
    expect(screen.queryByText(FAILED)).toBeNull()
  })

  it('is nothing over cards, though the totals failed and the switch is unknown', async () => {
    const { story, show } = renderPane([ON_MAIN])
    story.setFailing('totals', true)
    show()
    expect(await screen.findByText('open pc_1')).not.toBeNull()
    await flushReads()
    expect(screen.queryByText(FAILED)).toBeNull()
    expect(screen.queryByText(LOADING)).toBeNull()
  })
})

// The list and the totals land apart, and only captures elsewhere make the branch's sentence true.
describe("the story's only capture, on this branch", () => {
  const showOnlyCapture = async () => {
    const pane = renderPane([ON_MAIN])
    pane.show()
    expect(await screen.findByText('open pc_1')).not.toBeNull()
    await waitFor(() => expect(pane.story.calls.totals).toBe(1))
    await flushReads()
    return pane
  }

  it('leaves the story with none as the list says so, before the totals do', async () => {
    await loadStory(true)
    const { story, hold } = await showOnlyCapture()
    const land = hold('totals')

    story.deleteRow('pc_1')
    act(() => capturesChanged())
    await waitFor(() => expect(screen.queryByText('open pc_1')).toBeNull())
    expect(screen.queryByText(ON_BRANCH)).toBeNull()
    expect(screen.getByText(PROBE_ON)).not.toBeNull()

    await land()
    await flushReads()
    expect(screen.getByText(PROBE_ON)).not.toBeNull()
  })

  it('leaves the failed state when the refresh of the totals fails, and Retry reads them', async () => {
    await loadStory(true)
    const { story } = await showOnlyCapture()

    story.deleteRow('pc_1')
    story.setFailing('totals', true)
    act(() => capturesChanged())
    expect(await screen.findByText(FAILED)).not.toBeNull()
    await flushReads()
    expect(screen.queryByText('open pc_1')).toBeNull()
    expect(screen.queryByText(ON_BRANCH)).toBeNull()
    expect(screen.queryByText(PROBE_ON)).toBeNull()

    story.setFailing('totals', false)
    press(FAILED)
    expect(await screen.findByText(PROBE_ON)).not.toBeNull()
    expect(screen.queryByText(FAILED)).toBeNull()
  })

  it('shows as the list lands it, with no word of the branch while only the totals count it', async () => {
    await loadStory(true)
    const { story, show, hold } = renderPane([])
    show()
    expect(await screen.findByText(PROBE_ON)).not.toBeNull()
    const land = hold('list')

    story.addRow(ON_MAIN)
    act(() => capturesChanged())
    await waitFor(() => expect(story.calls.totals).toBe(2))
    await flushReads()
    expect(screen.queryByText(ON_BRANCH)).toBeNull()
    expect(screen.getByText(PROBE_ON)).not.toBeNull()

    await land()
    expect(await screen.findByText('open pc_1')).not.toBeNull()
  })

  it('goes to the loading line while the switch is unknown', async () => {
    const { story, hold } = await showOnlyCapture()
    hold('totals')

    story.deleteRow('pc_1')
    act(() => capturesChanged())
    await waitFor(() => expect(screen.queryByText('open pc_1')).toBeNull())
    expect(screen.getByText(LOADING)).not.toBeNull()
    expect(screen.queryByText(PROBE_OFF)).toBeNull()
  })
})

describe("a card's time", () => {
  it('gains its date once a list left open past midnight lands the same rows again', async () => {
    // Only the clock: the reads settle on real timers. The row is of the 22nd, 14:22:07.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 22, 23, 50) })
    const { story, show } = renderPane([ON_MAIN])
    show()
    expect(await screen.findByText('14:22:07')).not.toBeNull()

    vi.setSystemTime(new Date(2026, 11, 23, 0, 10))
    act(() => capturesChanged())
    await waitFor(() => expect(story.calls.list).toBe(2))
    expect(await screen.findByText('22 Dec 14:22:07')).not.toBeNull()
  })
})

/** A list at the cap, its oldest going as a new one comes. */
const AT_THE_CAP = Array.from({ length: 100 }, (_, index) =>
  captureRow({
    id: `cap_${index}`,
    branchId: 'br_main',
    capturedAt: ON_MAIN.capturedAt - index * 1_000,
  }),
)

describe('the cards after the first ten', () => {
  it('come twenty at a time', async () => {
    const { show } = renderPane(AT_THE_CAP)
    show()
    await waitFor(() => expect(cardsNow()).toHaveLength(100))
    expect([...new Set(commits.map(({ cards }) => cards.length))]).toEqual([
      0, 10, 30, 50, 70, 90, 100,
    ])
  })

  it('come while captures are written faster than they all could', async () => {
    const { story, show } = renderPane(AT_THE_CAP)
    let rows = AT_THE_CAP
    const write = () => {
      const newest = rows[0]!
      const row = captureRow({
        id: `new_${newest.capturedAt}`,
        branchId: 'br_main',
        capturedAt: newest.capturedAt + 1_000,
      })
      rows = [row, ...rows.slice(0, -1)]
      story.setRows(rows)
      capturesChanged()
    }
    onCardRender = (count) => {
      // Slow enough that React stops between cards, and lets a write in.
      const until = performance.now() + 2
      while (performance.now() < until);
      // Room for one step, never for the other ninety.
      if (count % 45 === 0) setTimeout(write)
    }
    show()
    await waitFor(() => expect(cardsNow()).toHaveLength(100), { timeout: 3_000 })

    expect(rows).not.toBe(AT_THE_CAP)
    // On the way no write took cards away, and none was made up for in one long render.
    const landed = commits.map(({ cards }) => cards.length).filter((length) => length > 0)
    const gains = landed.slice(1).map((length, index) => length - landed[index]!)
    expect(Math.min(...gains)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...gains)).toBeLessThanOrEqual(20)
  })

  it('take none of the ten away when a capture lands before the first of them', async () => {
    const { story, show } = renderPane(AT_THE_CAP)
    const written = captureRow({
      id: 'new',
      branchId: 'br_main',
      capturedAt: ON_MAIN.capturedAt + 1_000,
    })
    const write = () => {
      story.setRows([written, ...AT_THE_CAP.slice(0, -1)])
      capturesChanged()
    }
    onCardRender = (count) => {
      if (cardsNow().includes('new')) return
      // Slow enough that React stops within the first step, and lets the write in.
      const until = performance.now() + 5
      while (performance.now() < until);
      if (count === 11) setTimeout(write)
    }
    show()
    await waitFor(() => expect(cardsNow()).toHaveLength(100))
    expect(commits.find(({ cards }) => cards.includes('new'))?.cards).toEqual([
      'new',
      ...idsOf(AT_THE_CAP.slice(0, 10)),
    ])
  })

  it('stay when a filter is let go before the step it asked for', async () => {
    const { show } = renderPane(
      AT_THE_CAP.map((row, index) =>
        index % 2 === 0 ? row : { ...row, failureReason: 'unexpected' },
      ),
    )
    show()
    await waitFor(() => expect(cardsNow()).toHaveLength(100))
    await flushReads()
    forget()
    const pick = async (filter: ProbeSlot['filter']) => {
      diagnosticsHubStore.setSlot('probe', (slot) => ({ ...slot, filter }))
      // React draws a press in a microtask, and a step of the list only after them all.
      await Promise.resolve()
    }
    await outsideAct(async () => {
      await pick('failed')
      await pick('all')
      await pause(50)
    })
    expect(commits.find(({ filter }) => filter === 'failed')?.cards).toHaveLength(50)
    const all = commits.filter(({ filter, cards }) => filter === 'all' && cards.length > 0)
    expect(new Set(all.map(({ cards }) => cards.length))).toEqual(new Set([100]))
  })
})

describe('which cards are drawn', () => {
  async function showMany(rows: readonly CaptureColumns[] = MANY) {
    const { story, show } = renderPane(rows)
    const view = show()
    await waitFor(() =>
      expect(cardsNow()).toEqual(idsOf(rows.filter((row) => row.branchId === 'br_main'))),
    )
    await flushReads()
    return { story, ...view }
  }

  it('is the first ten as a list lands, and all of them in a later commit', async () => {
    await showMany()
    expect(commits.map(({ cards }) => cards).find((cards) => cards.length > 0)).toEqual(
      ALL_IDS.slice(0, 10),
    )
  })

  it('says the place of each among all the rows, the ones not drawn yet included', async () => {
    const placed = (ids: readonly string[]) => ids.map((id) => `${ALL_IDS.indexOf(id) + 1} of 25`)
    await showMany()
    expect(commits.find(({ cards }) => cards.length > 0)?.places).toEqual(
      placed(ALL_IDS.slice(0, 10)),
    )

    // What the filter before had drawn stands past rows that wait.
    setControls({ filter: 'failed' })
    await flushReads()
    expect(placesNow()).toEqual(FAILED_IDS.map((_, index) => `${index + 1} of 12`))
    forget()
    setControls({ filter: 'all' })
    expect(commits.find(({ filter }) => filter === 'all')?.places.slice(10)).toEqual(
      placed(FAILED_IDS.slice(5)),
    )
    expect(placesNow()).toEqual(placed(ALL_IDS))
  })

  it('is never fewer than were there as the data changes', async () => {
    const { story } = await showMany()
    const written = captureRow({
      id: 'pc_new',
      branchId: 'br_main',
      capturedAt: ON_MAIN.capturedAt + 1_000,
    })
    const changes: [CaptureColumns[], string[]][] = [
      [
        [written, ...MANY],
        ['pc_new', ...ALL_IDS],
      ],
      // The oldest makes room for it, as at the cap.
      [
        [written, ...MANY.slice(0, -1)],
        ['pc_new', ...ALL_IDS.slice(0, -1)],
      ],
      [
        [written, ...MANY.slice(1, -1)],
        ['pc_new', ...ALL_IDS.slice(1, -1)],
      ],
    ]
    for (const [rows, ids] of changes) {
      forget()
      story.setRows(rows)
      act(() => capturesChanged())
      await waitFor(() => expect(cardsNow()).toEqual(ids))
      await flushReads()
      // Every commit drew the list before the change or the one after it, whole.
      const lengths = commits.map(({ cards }) => cards.length)
      expect(lengths.length).toBeGreaterThan(0)
      expect(Math.min(...lengths)).toBeGreaterThanOrEqual(24)
    }
  })

  it("is the pressed filter's from the first commit, its first ten among them", async () => {
    await showMany()
    forget()
    setControls({ filter: 'failed' })
    expect(commits.find(({ filter }) => filter === 'failed')?.cards).toEqual(FAILED_IDS)
    await flushReads()

    forget()
    setControls({ filter: 'all' })
    const first = commits.find(({ filter }) => filter === 'all')
    expect(first?.cards.slice(0, 10)).toEqual(ALL_IDS.slice(0, 10))
    // The rest wait, but for those the filter before had drawn.
    expect(first?.cards.slice(10)).toEqual(FAILED_IDS.slice(5))
    expect(cardsNow()).toEqual(ALL_IDS)
  })

  it('is every card in the new order as a sort is pressed', async () => {
    await showMany()
    forget()
    setControls({ sort: 'size' })
    expect(commits.find(({ sort }) => sort === 'size')?.cards).toEqual([...ALL_IDS].reverse())
  })

  it('is none, under the words for none, from the first commit of a filter that keeps none', async () => {
    await showMany()
    forget()
    setControls({ filter: 'deep' })
    const first = commits.find(({ filter }) => filter === 'deep')
    expect(first?.cards).toEqual([])
    expect(first?.text).toContain('No captures match this filter.')
  })

  it("is another branch's own from its first commit", async () => {
    const { rerender } = await showMany([...MANY, ON_FORK])
    rerender(pane('br_fork'))
    await waitFor(() => expect(cardsNow()).toEqual(['pc_2']))
    forget()
    // Its list is cached, so its cards show with no loading line between.
    rerender(pane('br_main'))
    expect(commits[0]?.cards).toEqual(ALL_IDS.slice(0, 10))
    expect(cardsNow()).toEqual(ALL_IDS)
  })
})

/** The replies of these runs, as a branch's log holds them. */
const repliesOf = (rows: readonly CaptureColumns[]): TurnBoundary[] =>
  rows.map(({ actionId }, index) => ({
    entryId: `entry_${index}`,
    position: index,
    kind: 'ai_reply',
    createPosition: index,
    createActionId: actionId,
  }))

async function pickStory(): Promise<void> {
  const branch = { storyId: 's1', parentBranchId: null, forkEntryId: null }
  diagnosticsHubStore.__setReads(
    createHubStoryReads({
      stories: [{ id: 's1', currentBranchId: 'br_main' }],
      branches: [
        { ...branch, id: 'br_main', name: 'main', createdAt: 1 },
        { ...branch, id: 'br_fork', name: 'fork-1', createdAt: 2 },
      ],
    }),
  )
  await diagnosticsHubStore.pickStory('s1', HUB_STORY_DB)
}

const taggedNow = () =>
  Array.from(document.querySelectorAll('article'))
    .filter((card) => card.dataset.tagged === 'true')
    .map((card) => card.dataset.id)

function endARun(): void {
  pipelineEventBus.emit({
    type: 'run_complete',
    runId: 'run_1',
    kind: 'per-turn',
    actionId: 'act_1',
    beforeTurn: false,
    outcome: 'completed',
  })
}

describe('a card renders again', () => {
  const read = vi.fn<DeltaLogReads['turnBoundaries']>()

  /** The pane as the tab mounts it, with a reply standing for every capture on `br_main`. */
  function Tab(): ReactElement {
    useStandingRefresh()
    return pane('br_main')
  }

  async function showTab() {
    read.mockReset()
    read.mockImplementation(async (id) => (id === 'br_main' ? repliesOf(MANY) : []))
    __setDeltaLogReads({ turnBoundaries: read })
    await pickStory()
    const story = createProbeStoryReads(MANY)
    // The database's rows are decoded anew by every read.
    __setProbeReads({
      ...story.reads,
      list: async (id) => structuredClone(await story.reads.list(id)),
    })
    render(
      <QueryClientProvider client={createQueryClient()}>
        <Tab />
      </QueryClientProvider>,
    )
    await waitFor(() => expect(cardsNow()).toEqual(ALL_IDS))
    await flushReads()
    forget()
    return story
  }

  it('for its own tag, and no other as the log settles', async () => {
    await showTab()
    read.mockClear()
    act(endARun)
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    await flushReads()
    expect(cardRenders).toEqual([])

    read.mockImplementation(async (id) => (id === 'br_main' ? repliesOf(MANY.slice(1)) : []))
    act(endARun)
    await waitFor(() => expect(taggedNow()).toEqual(['pc_00']))
    await flushReads()
    expect(cardRenders).toEqual(['pc_00'])
  })

  it('for no sort and no question', async () => {
    await showTab()
    setControls({ sort: 'size' })
    fireEvent.click(screen.getByText('delete pc_03'))
    expect(screen.getByText('delete br_main/pc_03?')).not.toBeNull()
    expect(cardRenders).toEqual([])
  })

  it('for no other capture written, gone or landed as it was', async () => {
    const story = await showTab()
    act(() => capturesChanged())
    await waitFor(() => expect(story.calls.list).toBe(2))
    await flushReads()
    expect(cardRenders).toEqual([])

    const written = captureRow({
      id: 'pc_new',
      branchId: 'br_main',
      capturedAt: ON_MAIN.capturedAt + 1_000,
    })
    story.setRows([written, ...MANY.slice(0, -1)])
    act(() => capturesChanged())
    await waitFor(() => expect(cardsNow()).toEqual(['pc_new', ...ALL_IDS.slice(0, -1)]))
    await flushReads()
    expect(new Set(cardRenders)).toEqual(new Set(['pc_new']))
  })

  it('for a row of its own that changed', async () => {
    const story = await showTab()
    story.setRows(MANY.map((row) => (row.id === 'pc_04' ? { ...row, storedSize: 9 } : row)))
    act(() => capturesChanged())
    await waitFor(() => expect(cardRenders).toEqual(['pc_04']))
  })
})

describe('the reads behind the tag', () => {
  it("start with the list's, and tag nothing until every branch has landed", async () => {
    const fork = Promise.withResolvers<TurnBoundary[]>()
    const read = vi.fn<DeltaLogReads['turnBoundaries']>((id) =>
      id === 'br_main' ? Promise.resolve(repliesOf(MANY.slice(1))) : fork.promise,
    )
    __setDeltaLogReads({ turnBoundaries: read })
    await pickStory()
    const { show, hold } = renderPane(MANY)
    const land = hold('list')
    show()
    await waitFor(() => expect(read.mock.calls).toEqual([['br_main'], ['br_fork']]))
    await flushReads()
    expect(cardsNow()).toEqual([])

    await land()
    await waitFor(() => expect(cardsNow()).toEqual(ALL_IDS))
    await flushReads()
    expect(taggedNow()).toEqual([])

    await act(async () => fork.resolve([]))
    await waitFor(() => expect(taggedNow()).toEqual(['pc_00']))
  })
})

describe('a press on a card', () => {
  it("opens the capture under its summary's entry number", async () => {
    const { show } = renderPane([ON_MAIN])
    show()
    fireEvent.click(await screen.findByText('open pc_1'))
    expect(diagnosticsHubStore.getHub().slots.probe.open).toEqual({
      kind: 'capture',
      branchId: 'br_main',
      captureId: 'pc_1',
      entryNumber: 46,
      simulate: null,
    })
  })
})

describe('an open question', () => {
  it("names its capture by the time on its card, the list's day and not the clock's", async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 22, 23, 50) })
    const { story, show } = renderPane([ON_MAIN])
    show()
    const timesShown = () => Array.from(document.querySelectorAll('time'), (at) => at.textContent)
    fireEvent.click(await screen.findByText('delete pc_1'))
    vi.setSystemTime(new Date(2026, 11, 23, 0, 10))
    setControls({ filter: 'all', sort: 'size' })
    expect(timesShown()).toEqual(['14:22:07', '14:22:07'])

    act(() => capturesChanged())
    await waitFor(() => expect(story.calls.list).toBe(2))
    await flushReads()
    expect(timesShown()).toEqual(['22 Dec 14:22:07', '22 Dec 14:22:07'])
  })

  it('is about the branch and the story shown, and a Cancel ends it', async () => {
    renderPane([ON_MAIN]).show()
    fireEvent.click(await screen.findByText('delete pc_1'))
    expect(screen.getByText('delete br_main/pc_1?')).not.toBeNull()
    press('Cancel')
    expect(screen.queryByRole('dialog')).toBeNull()

    await flushReads()
    press('Clear all captures')
    expect(screen.getByText('clear all of s1?')).not.toBeNull()
    press('Cancel')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('ends with its branch, and is not asked again on the way back', async () => {
    const { show } = renderPane([ON_MAIN, ON_FORK])
    const { rerender } = show()
    fireEvent.click(await screen.findByText('delete pc_1'))
    expect(screen.getByText('delete br_main/pc_1?')).not.toBeNull()

    rerender(pane('br_fork'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await screen.findByText('open pc_2')).not.toBeNull()
    rerender(pane('br_main'))
    expect(await screen.findByText('open pc_1')).not.toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('about them all ends with its branch, and is not asked again on the way back', async () => {
    const { show } = renderPane([ON_MAIN, ON_FORK])
    const { rerender } = show()
    expect(await screen.findByText('open pc_1')).not.toBeNull()
    await flushReads()
    press('Clear all captures')
    expect(screen.getByText('clear all of s1?')).not.toBeNull()

    rerender(pane('br_fork'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await screen.findByText('open pc_2')).not.toBeNull()
    rerender(pane('br_main'))
    expect(await screen.findByText('open pc_1')).not.toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('ends with the capture it asks about', async () => {
    const { story, show } = renderPane([ON_MAIN])
    show()
    fireEvent.click(await screen.findByText('delete pc_1'))
    expect(screen.getByText('delete br_main/pc_1?')).not.toBeNull()

    story.deleteRow('pc_1')
    act(() => capturesChanged())
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('about them all ends once there are none, and a later capture does not ask it again', async () => {
    await loadStory(true)
    const { story, show } = renderPane([ON_MAIN])
    show()
    await screen.findByText('open pc_1')
    await flushReads()
    press('Clear all captures')
    expect(screen.getByText('clear all of s1?')).not.toBeNull()

    story.setRows([])
    act(() => capturesChanged())
    expect(await screen.findByText(PROBE_ON)).not.toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    story.addRow(ON_MAIN)
    act(() => capturesChanged())
    expect(await screen.findByText('open pc_1')).not.toBeNull()
    await flushReads()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

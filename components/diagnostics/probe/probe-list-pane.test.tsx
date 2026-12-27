// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactElement, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/lib/cache'
import { STORY_SETTINGS_DEFAULTS } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { __resetCaptureChanges, capturesChanged, type CaptureColumns } from '@/lib/probe'
import { diagnosticsHubStore, rehydrateStories, storiesStore } from '@/lib/stores'

import type { DeleteCaptureTarget } from './capture-confirms'
import { captureRow } from './fixtures/capture-rows'
import { ProbeListPane } from './probe-list-pane'
import { __setProbeReads, type ProbeReads } from './reads'
import { formatCaptureTime } from '../format'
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
  return { View: Box, ScrollView: Box, Platform: { OS: 'web' } }
})
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}))
vi.mock('@/lib/keyboard', () => ({ webEnterProps: () => undefined }))
vi.mock('../filter-empty-state', () => ({
  FilterEmptyState: ({ title }: { title: string }) => <p>{title}</p>,
}))
vi.mock('./use-story-settings-link', () => ({ useStorySettingsLink: () => () => {} }))
vi.mock('./status-line', () => ({ StatusLine: () => null }))
vi.mock('./failed-writes-line', () => ({ FailedWritesLine: () => null }))
vi.mock('./read-failed', () => ({
  ReadFailed: ({ title, onRetry }: { title: string; onRetry: () => void }) => (
    <button onClick={onRetry}>{title}</button>
  ),
}))
vi.mock('./capture-filter-row', () => ({
  CaptureFilterRow: ({ onClear }: { onClear: () => void }) => (
    <button onClick={onClear}>Clear all captures</button>
  ),
}))
vi.mock('./capture-card', () => ({
  CaptureCard: ({
    row,
    nowMs,
    onOpen,
    onDelete,
  }: {
    row: CaptureColumns
    nowMs: number
    onOpen: () => void
    onDelete: () => void
  }) => (
    <article>
      <time>{formatCaptureTime(row.capturedAt, nowMs)}</time>
      <button onClick={onOpen}>{`open ${row.id}`}</button>
      <button onClick={onDelete}>{`delete ${row.id}`}</button>
    </article>
  ),
}))
vi.mock('./capture-confirms', () => ({
  DeleteCaptureConfirm: ({ target }: { target: DeleteCaptureTarget | null }) =>
    target === null ? null : <dialog open>{`delete ${target.captureId}?`}</dialog>,
  ClearCapturesConfirm: ({ open }: { open: boolean }) =>
    open ? <dialog open>clear all?</dialog> : null,
}))

const LOADING = /^Loading the captures…/
const FAILED = "The captures couldn't be read"
const PROBE_ON = /^No captures yet\./
const PROBE_OFF = /^The probe is off for this story/
const ON_BRANCH = /^No captures on this branch\./

const ON_MAIN = captureRow({ id: 'pc_1', branchId: 'br_main' })
const ON_FORK = captureRow({ id: 'pc_2', branchId: 'br_fork' })

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)))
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
  vi.spyOn(logger, 'error').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  __setProbeReads()
  __resetCaptureChanges()
  diagnosticsHubStore.reset()
  storiesStore.__reset()
})

describe('what stands in for the cards', () => {
  it('is the loading line until the totals say which empty state is true', async () => {
    await loadStory(true)
    const { story, show, hold } = renderPane([ON_FORK])
    const land = hold('totals')
    show()
    await waitFor(() => expect(story.calls.list).toBe(1))
    await settle()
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
      await settle()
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

  it('is nothing over cards, though the totals failed and the switch is unknown', async () => {
    const { story, show } = renderPane([ON_MAIN])
    story.setFailing('totals', true)
    show()
    expect(await screen.findByText('open pc_1')).not.toBeNull()
    await settle()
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
    await settle()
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
    await settle()
    expect(screen.getByText(PROBE_ON)).not.toBeNull()
  })

  it('leaves the story with none when the refresh of the totals fails', async () => {
    await loadStory(true)
    const { story } = await showOnlyCapture()

    story.deleteRow('pc_1')
    story.setFailing('totals', true)
    act(() => capturesChanged())
    await waitFor(() => expect(logger.error).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByText('open pc_1')).toBeNull())
    expect(screen.queryByText(ON_BRANCH)).toBeNull()
    expect(screen.getByText(PROBE_ON)).not.toBeNull()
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
    await settle()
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
    })
  })
})

describe('an open question', () => {
  it('ends with its branch, and is not asked again on the way back', async () => {
    const { show } = renderPane([ON_MAIN, ON_FORK])
    const { rerender } = show()
    fireEvent.click(await screen.findByText('delete pc_1'))
    expect(screen.getByText('delete pc_1?')).not.toBeNull()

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
    await settle()
    press('Clear all captures')
    expect(screen.getByText('clear all?')).not.toBeNull()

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
    expect(screen.getByText('delete pc_1?')).not.toBeNull()

    story.deleteRow('pc_1')
    act(() => capturesChanged())
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('about them all ends once there are none, and a later capture does not ask it again', async () => {
    await loadStory(true)
    const { story, show } = renderPane([ON_MAIN])
    show()
    await screen.findByText('open pc_1')
    await settle()
    press('Clear all captures')
    expect(screen.getByText('clear all?')).not.toBeNull()

    story.setRows([])
    act(() => capturesChanged())
    expect(await screen.findByText(PROBE_ON)).not.toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    story.addRow(ON_MAIN)
    act(() => capturesChanged())
    expect(await screen.findByText('open pc_1')).not.toBeNull()
    await settle()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

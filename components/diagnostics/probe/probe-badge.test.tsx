// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/lib/cache'
import { logger } from '@/lib/diagnostics'
import { __resetCaptureChanges, type StoryCaptureTotals } from '@/lib/probe'
import { diagnosticsHubStore } from '@/lib/stores'

import { CAPTURE_ROWS, captureRow } from './fixtures/capture-rows'
import { ProbeBadge } from './probe-badge'
import { __setProbeReads } from './reads'
import { createHubStoryReads, HUB_STORY_DB, type HubStoryFixture } from '../stories/hub-story-reads'
import { createProbeStoryReads } from '../stories/probe-story-reads'

// The real package reaches react-native's Flow source. No provider is mounted below, as none
// reaches the badge in the tab Select's portal.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})
// Stubbed: the pill ships icons the unit bundler can't load, and only what it is handed matters.
vi.mock('../tab-badge', () => ({
  HubTabBadge: ({ tab, count, tone }: { tab: string; count: number; tone: string }) => (
    <output>{`${tab} ${count} ${tone}`}</output>
  ),
}))

const FIXTURE: HubStoryFixture = {
  stories: [{ id: 's1', currentBranchId: 'br_main' }],
  branches: [
    {
      id: 'br_main',
      storyId: 's1',
      name: 'main',
      parentBranchId: null,
      forkEntryId: null,
      createdAt: 1,
    },
    {
      id: 'br_fork',
      storyId: 's1',
      name: 'fork-1',
      parentBranchId: 'br_main',
      forkEntryId: 'entry_40',
      createdAt: 2,
    },
  ],
}

// One of the two failed: it tones nothing.
const ROWS = [
  captureRow({ id: 'pc_1', branchId: 'br_main' }),
  { ...CAPTURE_ROWS.failed, id: 'pc_2', branchId: 'br_main' },
]

const pickStory = () => act(() => diagnosticsHubStore.pickStory('s1', HUB_STORY_DB))
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)))

function renderBadge(): HTMLElement {
  const client = createQueryClient()
  return render(<ProbeBadge />, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  }).container
}

beforeEach(() => {
  diagnosticsHubStore.__setReads(createHubStoryReads(FIXTURE))
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  __setProbeReads()
  __resetCaptureChanges()
  diagnosticsHubStore.reset()
  diagnosticsHubStore.__setReads()
})

describe('ProbeBadge', () => {
  it('reads and shows nothing until a story is ready, then its branch count, neutral', async () => {
    const { reads } = createProbeStoryReads(ROWS)
    const totals = vi.fn(reads.totals)
    __setProbeReads({ ...reads, totals })
    const container = renderBadge()
    await settle()
    expect(container.innerHTML).toBe('')
    expect(totals).not.toHaveBeenCalled()

    await pickStory()
    expect(await screen.findByText('probe 2 neutral')).not.toBeNull()
    // The stand-in answers for any id: the database would count none for the branch's.
    expect(totals.mock.calls).toEqual([['s1']])
  })

  it('counts what the filter hides', async () => {
    __setProbeReads(createProbeStoryReads(ROWS).reads)
    diagnosticsHubStore.setSlot('probe', (slot) => ({ ...slot, filter: 'deep' }))
    await pickStory()
    renderBadge()
    expect(await screen.findByText('probe 2 neutral')).not.toBeNull()
  })

  it('shows a zero for a branch the totals have no row for', async () => {
    __setProbeReads(createProbeStoryReads(ROWS).reads)
    await pickStory()
    renderBadge()
    expect(await screen.findByText('probe 2 neutral')).not.toBeNull()

    act(() => diagnosticsHubStore.pickBranch('br_fork'))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('probe 0 neutral'))
  })

  it('shows nothing while its first read is out', async () => {
    let land: (totals: StoryCaptureTotals) => void = () => {}
    __setProbeReads({ totals: () => new Promise((resolve) => (land = resolve)) })
    await pickStory()
    const container = renderBadge()
    await settle()
    expect(container.innerHTML).toBe('')

    await act(async () =>
      land({
        count: 3,
        storedBytes: 9000,
        byBranch: new Map([['br_main', { count: 3, storedBytes: 9000 }]]),
        oldest: null,
        newest: null,
      }),
    )
    expect(await screen.findByText('probe 3 neutral')).not.toBeNull()
  })

  it('shows nothing once its first read has failed', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const story = createProbeStoryReads(ROWS)
    story.setFailing('totals', true)
    __setProbeReads(story.reads)
    await pickStory()
    const container = renderBadge()
    await waitFor(() => expect(error).toHaveBeenCalled())
    await settle()
    expect(container.innerHTML).toBe('')
  })
})

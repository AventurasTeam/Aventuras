// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { logger } from '@/lib/diagnostics'
import { EVENT_NAME_REGEX, eventNameOf } from '@/lib/diagnostics/kinds'
import { resetAllStores } from '@/lib/stores'

import { useColdOpenStory } from './use-cold-open-story'

const mocks = vi.hoisted(() => ({ load: vi.fn(), leave: vi.fn() }))

vi.mock('@/lib/db', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  db: {},
}))
vi.mock('@/lib/actions', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  loadOpenStory: mocks.load,
}))
vi.mock('@/lib/stores', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  rehydrateStories: () => Promise.resolve(),
}))
vi.mock('./use-leave-failed-story-open', () => ({ useLeaveFailedStoryOpen: () => mocks.leave }))
// Its own test covers the busy-story question; here it is the load, through `loadOpenStory`.
const openRouteStory = vi.hoisted(
  () => (branchId: string, isCurrent: () => boolean) => mocks.load(branchId, {}, isCurrent),
)
vi.mock('./use-open-route-story', () => ({
  useOpenRouteStory: () => ({ openRouteStory, dialog: null }),
}))

function Probe({ branchId }: { branchId: string }) {
  useColdOpenStory(branchId, 'plot')
  return null
}

function TimelineProbe({ branchId }: { branchId: string }) {
  useColdOpenStory(branchId, 'chapter_timeline')
  return null
}

describe('useColdOpenStory', () => {
  beforeEach(() => {
    resetAllStores()
    mocks.load.mockReset()
    mocks.leave.mockReset()
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('leaves and logs a branch that has no story', async () => {
    const warn = vi.spyOn(logger, 'warn')
    mocks.load.mockResolvedValue({ status: 'no-story' })
    render(<Probe branchId="br_gone" />)
    await waitFor(() => expect(mocks.leave).toHaveBeenCalledOnce())
    expect(warn).toHaveBeenCalledWith('app.plot_story_not_found', { branchId: 'br_gone' })
  })

  it('leaves without a second log when the open failed where it was detected', async () => {
    const warn = vi.spyOn(logger, 'warn')
    mocks.load.mockResolvedValue({ status: 'failed', kind: 'definition-corrupt' })
    render(<Probe branchId="br_1" />)
    await waitFor(() => expect(mocks.leave).toHaveBeenCalledOnce())
    expect(warn).not.toHaveBeenCalled()
  })

  it('leaves and logs a rejected load', async () => {
    const error = vi.spyOn(logger, 'error')
    mocks.load.mockRejectedValue(new Error('bridge down'))
    render(<Probe branchId="br_1" />)
    await waitFor(() => expect(mocks.leave).toHaveBeenCalledOnce())
    expect(error).toHaveBeenCalledWith('app.plot_story_load_failed', {
      branchId: 'br_1',
      error: 'bridge down',
    })
  })

  it('leaves and logs an empty branch id without loading', () => {
    const warn = vi.spyOn(logger, 'warn')
    render(<Probe branchId="" />)
    expect(mocks.leave).toHaveBeenCalledOnce()
    expect(mocks.load).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledWith('app.plot_story_not_found', { branchId: '' })
  })

  it('logs the Chapter Timeline under a surface the event-name check accepts', async () => {
    const warn = vi.spyOn(logger, 'warn')
    mocks.load.mockResolvedValue({ status: 'no-story' })
    render(<TimelineProbe branchId="br_gone" />)
    await waitFor(() => expect(mocks.leave).toHaveBeenCalledOnce())
    expect(warn).toHaveBeenCalledWith('app.chapter_timeline_story_not_found', {
      branchId: 'br_gone',
    })
    // Exactly one warn, and its event name passes the logger's drift check.
    expect(warn.mock.calls.map(([kind]) => EVENT_NAME_REGEX.test(eventNameOf(kind)))).toEqual([
      true,
    ])
  })

  it('logs a rejected Chapter Timeline load under its own event', async () => {
    const error = vi.spyOn(logger, 'error')
    mocks.load.mockRejectedValue(new Error('bridge down'))
    render(<TimelineProbe branchId="br_1" />)
    await waitFor(() => expect(mocks.leave).toHaveBeenCalledOnce())
    expect(error).toHaveBeenCalledWith('app.chapter_timeline_story_load_failed', {
      branchId: 'br_1',
      error: 'bridge down',
    })
  })

  // The user chose to stay with the busy story, and the hook has gone back.
  it('does not leave when the open was declined', async () => {
    mocks.load.mockResolvedValue({ status: 'stayed' })
    render(<Probe branchId="br_b" />)
    await waitFor(() => expect(mocks.load).toHaveBeenCalledOnce())
    await Promise.resolve()
    expect(mocks.leave).not.toHaveBeenCalled()
  })

  it('does not leave once the load is cancelled by an unmount', async () => {
    let resolve: (value: { status: 'no-story' }) => void = () => {}
    mocks.load.mockReturnValue(new Promise((r) => (resolve = r)))
    const { unmount } = render(<Probe branchId="br_1" />)
    unmount()
    resolve({ status: 'no-story' })
    await Promise.resolve()
    await Promise.resolve()
    expect(mocks.leave).not.toHaveBeenCalled()
  })
})

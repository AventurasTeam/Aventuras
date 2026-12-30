// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { useState, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  diagnosticsHubStore,
  withCaptureOpen,
  withListShown,
  withNoCapture,
  type BranchRow,
  type ProbeOpen,
  type ProbeOpenCapture,
  type ProbeOpenMissing,
} from '@/lib/stores'

import { ProbeTab } from './probe-tab'
import { createHubStoryReads, HUB_STORY_DB } from '../stories/hub-story-reads'

// Stubbed: the chrome ships JSX or Flow the unit bundler can't load, and what is under test is
// which of the two panes the tab shows.
const platform = vi.hoisted(() => ({ OS: 'web' }))
/** The list's box, laid out again at a height. */
let layOut: (height: number) => void = () => {}
vi.mock('react-native', () => ({
  Platform: platform,
  View: ({
    children,
    className,
    accessibilityElementsHidden,
    importantForAccessibility,
    onLayout,
    style,
  }: {
    children?: ReactNode
    className?: string
    accessibilityElementsHidden?: boolean
    importantForAccessibility?: string
    onLayout?: (event: { nativeEvent: { layout: { height: number } } }) => void
    style?: { height?: number }
  }) => {
    if (onLayout !== undefined) {
      layOut = (height) => onLayout({ nativeEvent: { layout: { height } } })
    }
    return (
      <div
        className={className}
        style={style}
        data-ios-hidden={accessibilityElementsHidden}
        data-android-a11y={importantForAccessibility}
      >
        {children}
      </div>
    )
  },
}))
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}))
vi.mock('./use-standing-replies', () => ({ useStandingRefresh: () => {} }))
const useProbeArrival = vi.hoisted(() => vi.fn<() => boolean>())
vi.mock('./use-probe-arrival', () => ({ useProbeArrival }))
const useMissingCapture = vi.hoisted(() =>
  vi.fn<(open: ProbeOpen | null, storyId: string | null) => boolean>(),
)
vi.mock('./use-missing-capture', () => ({ useMissingCapture }))
let mounts = 0
vi.mock('./probe-list-pane', () => ({
  ProbeListPane: ({ storyId, branchId }: { storyId: string; branchId: string }) => {
    const [mount] = useState(() => (mounts += 1))
    return <p data-testid="list">{`${storyId} ${branchId}, mount ${mount}`}</p>
  },
}))
vi.mock('./opened-capture', () => ({
  OpenedCapture: ({ open }: { open: ProbeOpenCapture }) => (
    <p data-testid="opened">{open.captureId}</p>
  ),
}))
vi.mock('./no-capture', () => ({
  NoCapture: ({ missing }: { missing: ProbeOpenMissing }) => (
    <p data-testid="missing">{missing.entryId}</p>
  ),
}))

const branch = (id: string): BranchRow & { storyId: string } => ({
  id,
  name: id,
  parentBranchId: null,
  forkEntryId: null,
  createdAt: 1,
  storyId: 's1',
})

const openOn = (branchId: string) =>
  act(() =>
    diagnosticsHubStore.setSlot('probe', (slot) =>
      withCaptureOpen(slot, { branchId, captureId: 'pc_1', entryNumber: 46 }),
    ),
  )

/** The list, and how each platform is told whether to show and speak it. */
function listShown() {
  const list = screen.getByTestId('list')
  const { classList, dataset } = list.parentElement as HTMLElement
  return {
    list: list.textContent,
    drawn: !classList.contains('hidden') && !classList.contains('invisible'),
    laidOut: !classList.contains('hidden'),
    ios: dataset.iosHidden === 'false',
    android: dataset.androidA11y === 'auto',
  }
}
const opened = () => screen.queryByTestId('opened')?.textContent ?? null
const missing = () => screen.queryByTestId('missing')?.textContent ?? null
const missOn = (branchId: string) =>
  act(() =>
    diagnosticsHubStore.setSlot('probe', (slot) =>
      withNoCapture(slot, {
        branchId,
        entryId: 'entry_47',
        entryNumber: 47,
        unanswered: false,
      }),
    ),
  )

beforeEach(async () => {
  mounts = 0
  platform.OS = 'web'
  useProbeArrival.mockReset().mockReturnValue(false)
  useMissingCapture.mockReset()
  diagnosticsHubStore.__setReads(
    createHubStoryReads({
      stories: [{ id: 's1', currentBranchId: 'br_main' }],
      branches: [branch('br_main'), branch('br_fork')],
    }),
  )
  await diagnosticsHubStore.pickStory('s1', HUB_STORY_DB)
})

afterEach(() => {
  cleanup()
  diagnosticsHubStore.reset()
  diagnosticsHubStore.__setReads()
})

describe('ProbeTab', () => {
  it("shows the selected branch's list while nothing is open", () => {
    render(<ProbeTab />)
    expect(listShown()).toEqual({
      list: 's1 br_main, mount 1',
      drawn: true,
      laidOut: true,
      ios: true,
      android: true,
    })
    expect(opened()).toBeNull()
  })

  // A browser holds the cards' place only in a list with a layout.
  it.each([
    ['web', true],
    ['android', false],
    ['ios', false],
  ])('shows an open capture on %s over the list, mounted, undrawn and unspoken', (os, laidOut) => {
    platform.OS = os
    render(<ProbeTab />)
    openOn('br_main')
    expect(opened()).toBe('pc_1')
    expect(listShown()).toEqual({
      list: 's1 br_main, mount 1',
      drawn: false,
      laidOut,
      ios: false,
      android: false,
    })

    act(() => diagnosticsHubStore.setSlot('probe', withListShown))
    expect(opened()).toBeNull()
    expect(listShown()).toEqual({
      list: 's1 br_main, mount 1',
      drawn: true,
      laidOut: true,
      ios: true,
      android: true,
    })
  })

  // Another screen over the hub takes it out of the layout, and the capture can open there.
  it('keeps the covered list the height it last had on screen', () => {
    render(<ProbeTab />)
    const height = () => screen.getByTestId('list').parentElement!.style.height
    act(() => layOut(400))
    act(() => layOut(0))
    openOn('br_main')
    expect(height()).toBe('400px')

    act(() => layOut(700))
    expect(height()).toBe('400px')
  })

  it('keeps the list for a capture of a branch that is not the selected one', () => {
    render(<ProbeTab />)
    openOn('br_fork')
    expect(opened()).toBeNull()
    expect(listShown()).toMatchObject({ drawn: true, ios: true, android: true })
  })

  it('draws nothing over a hidden list while an arrival is held, whatever is open', () => {
    useProbeArrival.mockReturnValue(true)
    const { container, rerender } = render(<ProbeTab />)
    openOn('br_main')
    expect(opened()).toBeNull()
    expect(container.textContent).toBe('s1 br_main, mount 1')
    expect(listShown()).toEqual({
      list: 's1 br_main, mount 1',
      drawn: false,
      laidOut: true,
      ios: false,
      android: false,
    })

    useProbeArrival.mockReturnValue(false)
    act(() => diagnosticsHubStore.setSlot('probe', withListShown))
    rerender(<ProbeTab />)
    expect(listShown()).toMatchObject({ list: 's1 br_main, mount 1', drawn: true })
  })

  // The shell mounts the tab at `none` for a held arrival alone.
  it('takes an arrival with no story selected, and draws nothing', () => {
    act(() => diagnosticsHubStore.reset())
    const { container } = render(<ProbeTab />)
    expect(useProbeArrival).toHaveBeenCalled()
    expect(container.innerHTML).toBe('')
  })

  it('shows a turn with no capture over the list, on its own branch alone', () => {
    render(<ProbeTab />)
    missOn('br_main')
    expect(missing()).toBe('entry_47')
    expect(opened()).toBeNull()
    expect(listShown()).toEqual({
      list: 's1 br_main, mount 1',
      drawn: false,
      laidOut: true,
      ios: false,
      android: false,
    })

    missOn('br_fork')
    expect(missing()).toBeNull()
    expect(listShown()).toMatchObject({ drawn: true, ios: true, android: true })
  })

  it('hands on what stands open on the selected branch alone, with its story', () => {
    render(<ProbeTab />)
    expect(useMissingCapture).toHaveBeenLastCalledWith(null, 's1')

    missOn('br_main')
    const standing = diagnosticsHubStore.getHub().slots.probe.open
    expect(useMissingCapture).toHaveBeenLastCalledWith(standing, 's1')
    // By identity: a late answer is checked against the very state it was asked for.
    expect(useMissingCapture.mock.lastCall?.[0]).toBe(standing)

    missOn('br_fork')
    expect(useMissingCapture).toHaveBeenLastCalledWith(null, 's1')
    openOn('br_main')
    expect(useMissingCapture.mock.lastCall?.[0]).toBe(diagnosticsHubStore.getHub().slots.probe.open)

    // The hook still runs with nothing selected.
    act(() => diagnosticsHubStore.reset())
    expect(useMissingCapture).toHaveBeenLastCalledWith(null, null)
  })
})

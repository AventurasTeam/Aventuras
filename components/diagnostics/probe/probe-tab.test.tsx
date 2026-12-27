// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { useState, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  diagnosticsHubStore,
  withCaptureOpen,
  withListShown,
  type BranchRow,
  type ProbeOpenCapture,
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
vi.mock('./use-standing-replies', () => ({ useStandingRefresh: () => {} }))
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

beforeEach(async () => {
  mounts = 0
  platform.OS = 'web'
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
})

// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  diagnosticsHubStore,
  HUB_INITIAL_STATE,
  PROBE_SLOT_DEFAULTS,
  withCaptureOpen,
  withNoCapture,
  withSimulateEntered,
  withSimulation,
  type BranchRow,
  type HubSelection,
  type HubState,
  type ProbeSlot,
} from '@/lib/stores'

import { probeBack } from './probe-back'
import { createHubStoryReads, HUB_STORY_DB } from '../stories/hub-story-reads'

vi.mock('@/components/ui/text', () => ({
  Text: ({
    children,
    numberOfLines,
    className,
  }: {
    children: ReactNode
    numberOfLines?: number
    className?: string
  }) => (
    <output data-lines={numberOfLines} className={className}>
      {children}
    </output>
  ),
}))

const ON_MAIN = { branchId: 'br_main', captureId: 'pc_1', entryNumber: 46 } as const

const branch = (id: string): BranchRow => ({
  id,
  name: id,
  parentBranchId: null,
  forkEntryId: null,
  createdAt: 1,
})

const readyOn = (branchId: string): HubSelection => ({
  status: 'ready',
  storyId: 's1',
  branchId,
  branches: [branch('br_main'), branch('br_fork')],
})

/** The hub with a capture of `br_main` open, whatever is selected. */
const openUnder = (selection: HubSelection): HubState => ({
  ...HUB_INITIAL_STATE,
  selection,
  slots: {
    ...HUB_INITIAL_STATE.slots,
    probe: withCaptureOpen(PROBE_SLOT_DEFAULTS, ON_MAIN),
  },
})

const PRESSED = {
  branchId: 'br_main',
  entryId: 'entry_47',
  entryNumber: 47,
  unanswered: false,
} as const

/** The hub with `No capture for this turn` standing on `br_main`, whatever is selected. */
const missingUnder = (selection: HubSelection): HubState => ({
  ...HUB_INITIAL_STATE,
  selection,
  slots: { ...HUB_INITIAL_STATE.slots, probe: withNoCapture(PROBE_SLOT_DEFAULTS, PRESSED) },
})

const slot = () => diagnosticsHubStore.getHub().slots.probe

afterEach(() => {
  cleanup()
  diagnosticsHubStore.reset()
  diagnosticsHubStore.__setReads()
})

describe('probeBack', () => {
  it('is pushed while a capture is open and its branch is the selected one', () => {
    expect(probeBack.isPushed(openUnder(readyOn('br_main')))).toBe(true)
  })

  it.each<[string, HubSelection]>([
    ['nothing is selected', { status: 'none' }],
    ['a story is being read', { status: 'resolving', storyId: 's1', branchId: null }],
    // Its own branch, but not read yet.
    ['its branch is being read', { status: 'resolving', storyId: null, branchId: 'br_main' }],
    ['another branch is selected', readyOn('br_fork')],
  ])('is not pushed while %s, with the capture still in the slot', (_what, selection) => {
    expect(probeBack.isPushed(openUnder(selection))).toBe(false)
  })

  it('is not pushed on the list', () => {
    expect(probeBack.isPushed({ ...HUB_INITIAL_STATE, selection: readyOn('br_main') })).toBe(false)
  })

  it('steps back to the list, and keeps the filter and the sort', () => {
    diagnosticsHubStore.setSlot('probe', (current) =>
      withCaptureOpen({ ...current, filter: 'failed', sort: 'size' }, ON_MAIN),
    )
    probeBack.stepBack()
    expect(slot()).toEqual({ ...PROBE_SLOT_DEFAULTS, filter: 'failed', sort: 'size' })
  })
})

const inSimulate = (current: ProbeSlot): ProbeSlot =>
  withSimulation(
    withSimulateEntered(withCaptureOpen(current, ON_MAIN), ON_MAIN.captureId),
    ON_MAIN.captureId,
    () => ({ draft: { 'retrievalBudgets.lore': 900 }, applied: { budgets: { lore: 900 } } }),
  )

describe('probeBack over a capture in simulate', () => {
  it('is pushed while its branch is selected', () => {
    const { slots } = HUB_INITIAL_STATE
    const hub: HubState = {
      ...HUB_INITIAL_STATE,
      selection: readyOn('br_main'),
      slots: { ...slots, probe: inSimulate(slots.probe) },
    }
    expect(probeBack.isPushed(hub)).toBe(true)
  })

  // Coming back to the tab reads the capture again, and the step stands meanwhile: a press must
  // not wait for that read.
  it('steps back to inspect with no edits, then to the list, with no read of it mounted', () => {
    diagnosticsHubStore.setSlot('probe', (current) =>
      inSimulate({ ...current, filter: 'failed', sort: 'size' }),
    )

    probeBack.stepBack()
    expect(slot()).toEqual({
      filter: 'failed',
      sort: 'size',
      open: { kind: 'capture', ...ON_MAIN, simulate: null },
      view: { section: 'selected', rowFilter: 'all', expanded: [] },
    })

    probeBack.stepBack()
    expect(slot()).toEqual({ ...PROBE_SLOT_DEFAULTS, filter: 'failed', sort: 'size' })
  })
})

describe('probeBack over a turn with no capture', () => {
  it.each<[string, HubSelection, boolean]>([
    ['is pushed while its branch is selected', readyOn('br_main'), true],
    ['is not pushed while another branch is selected', readyOn('br_fork'), false],
    [
      'is not pushed while its branch is being read',
      { status: 'resolving', storyId: null, branchId: 'br_main' },
      false,
    ],
  ])('%s', (_what, selection, pushed) => {
    expect(probeBack.isPushed(missingUnder(selection))).toBe(pushed)
  })

  it('steps back to the list, and keeps the filter and the sort', () => {
    diagnosticsHubStore.setSlot('probe', (current) =>
      withNoCapture({ ...current, filter: 'failed', sort: 'size' }, PRESSED),
    )
    probeBack.stepBack()
    expect(slot()).toEqual({ ...PROBE_SLOT_DEFAULTS, filter: 'failed', sort: 'size' })
  })

  it('is cleared by a pick of another branch', async () => {
    diagnosticsHubStore.__setReads(
      createHubStoryReads({
        stories: [{ id: 's1', currentBranchId: 'br_main' }],
        branches: [
          { ...branch('br_main'), storyId: 's1' },
          { ...branch('br_fork'), storyId: 's1' },
        ],
      }),
    )
    await diagnosticsHubStore.pickStory('s1', HUB_STORY_DB)
    diagnosticsHubStore.setSlot('probe', (current) => withNoCapture(current, PRESSED))
    expect(probeBack.isPushed(diagnosticsHubStore.getHub())).toBe(true)

    diagnosticsHubStore.pickBranch('br_fork')

    expect(slot().open).toBeNull()
  })
})

describe('the subtitle', () => {
  it("reads the slot's entry number, with no read of the capture mounted", () => {
    const { Subtitle } = probeBack
    diagnosticsHubStore.setSlot('probe', (current) => withCaptureOpen(current, ON_MAIN))
    const { container } = render(<Subtitle />)

    const line = screen.getByRole('status')
    expect(line.textContent).toBe('entry #46')
    // One line that shrinks, so it never overruns the top bar's actions.
    expect(line.dataset.lines).toBe('1')
    expect(line.classList).toContain('shrink')
    expect(line.classList).toContain('!leading-[20px]')

    act(() => probeBack.stepBack())
    expect(container.innerHTML).toBe('')
  })

  it("reads the pressed entry's own number for a turn with no capture", () => {
    const { Subtitle } = probeBack
    diagnosticsHubStore.setSlot('probe', (current) => withNoCapture(current, PRESSED))
    render(<Subtitle />)

    expect(screen.getByRole('status').textContent).toBe('entry #47')
  })
})

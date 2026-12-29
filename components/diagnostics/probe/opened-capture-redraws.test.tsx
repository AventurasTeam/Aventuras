// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

import {
  diagnosticsHubStore,
  withCaptureOpen,
  withSimulateEntered,
  withSimulation,
} from '@/lib/stores'

import { storedCaptureOf } from './fixtures/build-capture'
import { CAPTURES } from './fixtures/captures'
import { OpenedCapture } from './opened-capture'
import { withLeafSet } from './simulate/simulate-edit'
import type { OpenedCaptureRead } from './use-opened-capture'

const drawn = vi.hoisted(() => ({ rows: vi.fn<(label: string) => void>() }))

// The chrome ships JSX or Flow the unit bundler can't load, and what is under test is how often
// `Selected` draws its rows.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})
vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'desktop' }))
vi.mock('@/components/ui/heading', () => ({
  Heading: ({ children }: { children: string }) => <h4>{children}</h4>,
}))
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))
vi.mock('@/components/ui/empty-state', () => ({ EmptyState: () => null }))
vi.mock('../row-disclosure', () => ({ useRowSheet: (open: boolean) => ({ open }) }))
vi.mock('./capture-header', () => ({ CaptureHeader: () => null }))
vi.mock('./read-failed', () => ({ ReadFailed: () => null }))
vi.mock('./probe-notice', () => ({ ProbeNotice: () => null }))
vi.mock('./simulate/diff-line', () => ({
  DiffLine: ({ badValue }: { badValue: boolean }) => <p>{badValue ? 'bad value' : 'sound'}</p>,
}))
vi.mock('./simulate/values-sheet', () => ({ ValuesSheet: () => null }))
vi.mock('./simulate/values-panel', () => ({
  ValuesPanel: ({ draft }: { draft: object }) => <output>{Object.keys(draft).join()}</output>,
}))
vi.mock('./sections/section-strip', () => ({
  SectionStrip: () => null,
  sectionTabElementId: () => 'tab',
}))
vi.mock('./sections/type-section', () => ({ TypeSection: () => null }))
vi.mock('./sections/queries-section', () => ({ QueriesSection: () => null }))
vi.mock('./sections/failed-notice', () => ({ FailedNotice: () => null }))
vi.mock('./sections/capped-notice', () => ({ CappedNotice: () => null }))
vi.mock('./sections/group-row', () => ({
  GroupRow: ({ label, children }: { label: string; children?: ReactNode }) => {
    drawn.rows(label)
    return <div>{children}</div>
  },
  RowStandIn: () => null,
}))
const useOpenedCapture = vi.hoisted(() => vi.fn<() => OpenedCaptureRead>())
vi.mock('./use-opened-capture', () => ({ useOpenedCapture }))

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  diagnosticsHubStore.reset()
})

function Opened() {
  const open = diagnosticsHubStore.useHub((state) => state.slots.probe.open)
  return open?.kind === 'capture' ? <OpenedCapture open={open} /> : null
}

it('draws no row of `Selected` again as a value is typed or said to be bad, until the result changes', () => {
  vi.useFakeTimers()
  const capture = storedCaptureOf(CAPTURES.light())
  useOpenedCapture.mockReturnValue({ status: 'ready', capture } as OpenedCaptureRead)
  const { setSlot } = diagnosticsHubStore
  setSlot('probe', (slot) =>
    withCaptureOpen(slot, { branchId: 'br_main', captureId: 'pc_1', entryNumber: 46 }),
  )
  setSlot('probe', (slot) => withSimulateEntered(slot, 'pc_1'))
  const type = (value: number) =>
    act(() =>
      setSlot('probe', (slot) =>
        withSimulation(slot, 'pc_1', (step) =>
          withLeafSet(step, capture.payload, 'retrievalBudgets.entities', value),
        ),
      ),
    )
  render(<Opened />)
  expect(drawn.rows).toHaveBeenCalled()

  drawn.rows.mockClear()
  type(1)
  // The panel did hear it.
  expect(screen.getByRole('status').textContent).toBe('retrievalBudgets.entities')
  type(Number.NaN)
  expect(screen.queryByText('bad value')).toBeNull()
  act(() => vi.advanceTimersByTime(5000))
  expect(screen.getByText('bad value')).toBeTruthy()
  expect(drawn.rows).not.toHaveBeenCalled()

  type(1)
  act(() => vi.advanceTimersByTime(250))
  expect(drawn.rows).toHaveBeenCalled()
})

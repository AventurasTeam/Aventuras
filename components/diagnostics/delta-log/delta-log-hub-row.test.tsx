// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import { db, type Delta } from '@/lib/db'
import {
  __resetDiagnosticsGate,
  clearBuffers,
  configureDiagnosticsGate,
  turnCaptureSink,
} from '@/lib/diagnostics'
import { diagnosticsHubStore } from '@/lib/stores'
import { toast } from '@/lib/toast'

import { DeltaLogHubRow } from './delta-log-hub-row'
import { storyDelta, storyDeltaView } from '../stories/delta-fixtures'

const hub = vi.hoisted(() => ({ focused: true }))
vi.mock('@/hooks/use-is-route-focused', () => ({ useIsRouteFocused: () => hub.focused }))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'desktop' }))
// Stubbed: these ship JSX or Flow the unit bundler can't load.
vi.mock('lucide-react-native', () => ({ ChevronDown: null }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@/components/ui/text', async () => {
  const { createContext } = await import('react')
  return {
    Text: ({ children }: { children: ReactNode }) => children,
    TextClassContext: createContext<string | undefined>(undefined),
  }
})
vi.mock('@/lib/keyboard', () => ({ webEnterProps: () => undefined }))
vi.mock('@/components/compounds/json-viewer', () => ({
  JSONViewer: ({ open }: { open: boolean }) => <div data-testid="viewer" data-open={open} />,
}))
vi.mock('@/components/compounds/delta-log-row', () => ({
  DeltaLogRow: ({ footer }: { footer?: ReactNode }) => footer ?? null,
}))
vi.mock('../action-id-chip', () => ({
  ActionIdChip: (props: { actionId?: string; hint?: string; onPress?: () => void }) => (
    <button onClick={props.onPress} data-hint={props.hint}>
      {props.actionId}
    </button>
  ),
}))

const ACTION_ID = 'act_3f9a2c11-5b7e-4c2d-9a8e-1f2b3c4d5e6f'
const AGED_OUT = "This turn's diagnostic data has aged out — only its deltas remain"

let arrive: MockInstance<typeof diagnosticsHubStore.arrive>
let info: MockInstance<typeof toast.info>

function renderChip(over: Partial<Delta> = {}): HTMLElement {
  render(
    <DeltaLogHubRow
      view={storyDeltaView({ delta: storyDelta(over), entry: null })}
      expanded={false}
      onExpandedChange={() => {}}
      showActionChip
    />,
  )
  return screen.getByRole('button', { name: ACTION_ID })
}

const captureRun = () =>
  turnCaptureSink.beginTurn({ actionId: ACTION_ID, kind: 'per-turn', branchId: 'br_main' })

beforeEach(() => {
  hub.focused = true
  configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
  clearBuffers()
  arrive = vi.spyOn(diagnosticsHubStore, 'arrive').mockResolvedValue(undefined)
  info = vi.spyOn(toast, 'info').mockReturnValue('toast-1')
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  clearBuffers()
  __resetDiagnosticsGate()
})

describe("a delta row's turn chip", () => {
  it('opens the inspector on its run while the run is captured', () => {
    captureRun()
    const chip = renderChip()
    fireEvent.click(chip)

    expect(arrive).toHaveBeenCalledTimes(1)
    const [arrival, usedDb] = arrive.mock.calls[0]
    expect(arrival).toStrictEqual({ tab: 'turns', actionId: ACTION_ID })
    expect(usedDb).toBe(db)
    expect(info).not.toHaveBeenCalled()
    expect(chip.closest('[title]')).toBeNull()
    expect(chip.dataset.hint).toBeUndefined()
  })

  // A turn's own user entry is written as a user edit, under the action id of the run it starts.
  it("opens a turn's own user entry on its run while that is captured", () => {
    captureRun()
    fireEvent.click(renderChip({ source: 'user_edit' }))

    expect(arrive.mock.calls.map(([arrival]) => arrival)).toStrictEqual([
      { tab: 'turns', actionId: ACTION_ID },
    ])
  })

  it('says the run has aged out, and sends nothing, once its capture is gone', () => {
    captureRun()
    const chip = renderChip()
    act(() => clearBuffers())
    expect(chip.closest('[title]')?.getAttribute('title')).toBe(AGED_OUT)
    expect(chip.dataset.hint).toBe(AGED_OUT)
    fireEvent.click(chip)

    expect(info.mock.calls).toEqual([[AGED_OUT]])
    expect(arrive).not.toHaveBeenCalled()
  })

  it("takes another run's capture for none of its own", () => {
    turnCaptureSink.beginTurn({ actionId: 'act_other', kind: 'per-turn', branchId: 'br_main' })
    fireEvent.click(renderChip())

    expect(info.mock.calls).toEqual([[AGED_OUT]])
    expect(arrive).not.toHaveBeenCalled()
  })

  it('opens a user edit by its own delta, with no run to age out', () => {
    const chip = renderChip({ source: 'user_edit', branchId: 'br_fork' })
    fireEvent.click(chip)

    expect(arrive).toHaveBeenCalledTimes(1)
    const [arrival, usedDb] = arrive.mock.calls[0]
    expect(arrival).toStrictEqual({
      tab: 'turns',
      focusBranchId: 'br_fork',
      focusDeltaId: 'delta_1',
    })
    expect(usedDb).toBe(db)
    expect(info).not.toHaveBeenCalled()
    expect(chip.closest('[title]')).toBeNull()
  })
})

describe("a delta row's viewer", () => {
  const view = storyDeltaView()
  const onExpandedChange = vi.fn<(expanded: boolean) => void>()
  const row = (expanded: boolean) => (
    <DeltaLogHubRow
      view={view}
      expanded={expanded}
      onExpandedChange={onExpandedChange}
      showActionChip={false}
    />
  )
  const viewerOpen = () => screen.queryByTestId('viewer')?.getAttribute('data-open') ?? null

  beforeEach(() => onExpandedChange.mockClear())

  it('is mounted by its first open, and stays mounted to close', () => {
    const { rerender } = render(row(false))
    expect(viewerOpen()).toBeNull()
    rerender(row(true))
    expect(viewerOpen()).toBe('true')
    rerender(row(false))
    expect(viewerOpen()).toBe('false')
  })

  it('closes once the hub is covered', () => {
    const { rerender } = render(row(true))
    expect(onExpandedChange).not.toHaveBeenCalled()
    hub.focused = false
    rerender(row(true))

    expect(viewerOpen()).toBe('false')
    expect(onExpandedChange.mock.calls).toEqual([[false]])
  })
})

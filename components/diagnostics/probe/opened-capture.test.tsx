// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { decodeCapture, decodeCaptureColumns } from '@/lib/probe'
import {
  diagnosticsHubStore,
  withCaptureOpen,
  withListShown,
  type ProbeOpenCapture,
  type ProbeView,
} from '@/lib/stores'

import { lightCaptureRow } from './fixtures/light-capture'
import { OpenedCapture } from './opened-capture'
import type { CaptureSections } from './sections'
import type { OpenedCaptureRead } from './use-opened-capture'

// Stubbed: the chrome ships JSX or Flow the unit bundler can't load, and what is under test is
// what each state of the read shows.
vi.mock('react-native', () => ({
  View: ({ children, testID }: { children?: ReactNode; testID?: string }) => (
    <div data-testid={testID}>{children}</div>
  ),
  ScrollView: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Platform: { OS: 'web' },
}))
vi.mock('@/components/ui/empty-state', () => ({
  EmptyState: ({ title }: { title: string }) => <p>{title}</p>,
}))
vi.mock('./read-failed', () => ({
  ReadFailed: ({
    title,
    retryLabel,
    onRetry,
  }: {
    title: string
    retryLabel: string
    onRetry: () => void
  }) => (
    <div>
      <p>{title}</p>
      <button onClick={onRetry}>{retryLabel}</button>
    </div>
  ),
}))
// Its own test covers it; here it would add its words to what each state shows.
vi.mock('./capture-header', () => ({ CaptureHeader: () => null }))
// Their own stories cover them. No words of theirs here: what they are handed is under test.
let handed: ComponentProps<typeof CaptureSections> | null = null
vi.mock('./sections', () => ({
  CaptureSections: (props: ComponentProps<typeof CaptureSections>) => {
    handed = props
    return <div data-testid="sections" />
  },
}))
const useOpenedCapture = vi.hoisted(() => vi.fn())
vi.mock('./use-opened-capture', () => ({ useOpenedCapture }))

const OPEN: ProbeOpenCapture = {
  kind: 'capture',
  branchId: 'br_main',
  captureId: 'pc_1',
  entryNumber: 46,
  simulate: null,
}

function renderRead(read: OpenedCaptureRead) {
  useOpenedCapture.mockReturnValue(read)
  render(<OpenedCapture open={OPEN} />)
  return screen.getByTestId('diagnostics-opened-capture')
}

const readRow = () => {
  const row = lightCaptureRow({ id: 'pc_1' })
  return { columns: decodeCaptureColumns(row), capture: decodeCapture(row) }
}

afterEach(() => {
  cleanup()
  useOpenedCapture.mockReset()
  handed = null
  diagnosticsHubStore.reset()
})

describe('OpenedCapture', () => {
  it('reads the capture the slot names', () => {
    renderRead({ status: 'loading' })
    expect(useOpenedCapture).toHaveBeenLastCalledWith({ branchId: 'br_main', captureId: 'pc_1' })
  })

  it.each<['older-version' | 'damaged', string]>([
    ['older-version', 'Unreadable: written by an older version of the app'],
    ['damaged', 'Unreadable: this capture is damaged'],
  ])('says why it is unreadable when %s', (status, sentence) => {
    expect(renderRead({ status, columns: readRow().columns }).textContent).toBe(sentence)
  })

  it('says its read failed, with a Retry', () => {
    const retry = vi.fn()
    const pane = renderRead({ status: 'failed', retry })
    expect(pane.textContent).toBe("This capture couldn't be readRetry")
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it.each<[string, () => OpenedCaptureRead]>([
    ['it loads', () => ({ status: 'loading' })],
    ['it is ready', () => ({ status: 'ready', ...readRow() })],
  ])('adds no words of its own while %s', (_when, read) => {
    expect(renderRead(read()).textContent).toBe('')
  })

  it.each<[string, () => OpenedCaptureRead]>([
    ['it loads', () => ({ status: 'loading' })],
    ['its read failed', () => ({ status: 'failed', retry: () => {} })],
    ['an older version wrote it', () => ({ status: 'older-version', columns: readRow().columns })],
    ['it is damaged', () => ({ status: 'damaged', columns: readRow().columns })],
  ])('draws no sections while %s', (_when, read) => {
    renderRead(read())
    expect(screen.queryByTestId('sections')).toBeNull()
  })

  // A box kept for another capture would hand its sections the last one's scroll.
  it.each<[string, Pick<ProbeOpenCapture, 'branchId' | 'captureId'>, boolean]>([
    ['keeps its box as the same capture lands', { branchId: 'br_main', captureId: 'pc_1' }, true],
    ['draws a new box for another id', { branchId: 'br_main', captureId: 'pc_2' }, false],
    [
      'draws a new box for the id on another branch',
      { branchId: 'br_fork', captureId: 'pc_1' },
      false,
    ],
  ])('%s', (_what, next, kept) => {
    useOpenedCapture.mockReturnValue({ status: 'loading' })
    const { rerender } = render(<OpenedCapture open={OPEN} />)
    const pane = screen.getByTestId('diagnostics-opened-capture')
    const box = pane.lastElementChild
    expect(box).not.toBeNull()
    useOpenedCapture.mockReturnValue({ status: 'ready', ...readRow() })
    rerender(<OpenedCapture open={{ ...OPEN, ...next }} />)
    expect(screen.getByTestId('diagnostics-opened-capture')).toBe(pane)
    expect(pane.lastElementChild === box).toBe(kept)
  })
})

const LORE: ProbeView = { section: 'lore', rowFilter: 'seated', expanded: ['floor:items'] }
const QUERIES: ProbeView = { section: 'queries', rowFilter: 'all', expanded: ['scan'] }
const openInSlot = (capture: Omit<ProbeOpenCapture, 'kind'>) =>
  diagnosticsHubStore.setSlot('probe', (slot) => withCaptureOpen(slot, capture))
const slotNow = () => diagnosticsHubStore.getHub().slots.probe

describe("a readable capture's sections", () => {
  const drawOpen = () => {
    openInSlot(OPEN)
    diagnosticsHubStore.setSlot('probe', (slot) => ({
      ...slot,
      filter: 'deep',
      sort: 'size',
      view: LORE,
    }))
    const read: OpenedCaptureRead = { status: 'ready', ...readRow() }
    const pane = renderRead(read)
    return { capture: read.capture, pane }
  }

  it("are drawn in the box under the header, handed the decoded capture and the slot's view", () => {
    const { capture, pane } = drawOpen()
    expect(screen.getByTestId('sections').parentElement).toBe(pane.lastElementChild)
    expect(handed?.capture).toBe(capture)
    expect(handed?.view).toEqual({
      section: 'lore',
      rowFilter: 'seated',
      expanded: ['floor:items'],
    })
  })

  it('write each new view whole to the slot, touch nothing else there, and are handed it back', () => {
    drawOpen()
    act(() => handed?.onViewChange(QUERIES))
    expect(slotNow()).toEqual({
      filter: 'deep',
      sort: 'size',
      open: {
        kind: 'capture',
        branchId: 'br_main',
        captureId: 'pc_1',
        entryNumber: 46,
        simulate: null,
      },
      view: { section: 'queries', rowFilter: 'all', expanded: ['scan'] },
    })
    expect(handed?.view).toEqual({ section: 'queries', rowFilter: 'all', expanded: ['scan'] })
  })

  // The slot is written at once and the sections drawn anew later: a press can fall between.
  it.each<[string, () => void]>([
    ['another capture', () => openInSlot({ ...OPEN, captureId: 'pc_2' })],
    ['the same id on another branch', () => openInSlot({ ...OPEN, branchId: 'br_fork' })],
    [
      'the list',
      () =>
        diagnosticsHubStore.setSlot('probe', (slot) => ({ ...withListShown(slot), view: LORE })),
    ],
  ])('write nothing once the slot has moved to %s', (_to, move) => {
    drawOpen()
    const write = handed?.onViewChange
    act(move)
    const moved = slotNow()
    act(() => write?.(QUERIES))
    expect(write).toBeTypeOf('function')
    expect(slotNow()).toBe(moved)
  })
})

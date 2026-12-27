// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { decodeCapture, decodeCaptureColumns } from '@/lib/probe'
import type { ProbeOpenCapture } from '@/lib/stores'

import { lightCaptureRow } from './fixtures/light-capture'
import { OpenedCapture } from './opened-capture'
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
const useOpenedCapture = vi.hoisted(() => vi.fn())
vi.mock('./use-opened-capture', () => ({ useOpenedCapture }))

const OPEN: ProbeOpenCapture = {
  kind: 'capture',
  branchId: 'br_main',
  captureId: 'pc_1',
  entryNumber: 46,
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
  ])('says nothing while %s', (_when, read) => {
    expect(renderRead(read()).textContent).toBe('')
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

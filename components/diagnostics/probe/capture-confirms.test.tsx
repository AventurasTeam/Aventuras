// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import type { DeleteConfirmDialog } from '@/components/compounds/delete-confirm-dialog'
import type { clearProbeCaptures, deleteProbeCapture } from '@/lib/actions'
import { db, runInTransaction } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import type { StoryCaptureTotals } from '@/lib/probe'

import {
  ClearCapturesConfirm,
  DeleteCaptureConfirm,
  type DeleteCaptureTarget,
} from './capture-confirms'

const actions = vi.hoisted(() => ({
  deleteProbeCapture: vi.fn<typeof deleteProbeCapture>(),
  clearProbeCaptures: vi.fn<typeof clearProbeCaptures>(),
}))
vi.mock('@/lib/actions', () => actions)
const toastError = vi.hoisted(() => vi.fn<(message: string) => void>())
vi.mock('@/lib/toast', () => ({ toast: { error: toastError } }))
const route = vi.hoisted(() => ({ focused: true }))
vi.mock('@/hooks/use-is-route-focused', () => ({ useIsRouteFocused: () => route.focused }))
// The unit project can't load the dialog's chrome; this shows its props and stays open on a press.
vi.mock('@/components/compounds/delete-confirm-dialog', () => ({
  DeleteConfirmDialog: (props: ComponentProps<typeof DeleteConfirmDialog>) =>
    props.open ? (
      <div role="alertdialog" aria-label={props.title}>
        <p data-testid="description">{props.description}</p>
        <ul>
          {props.impacts.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <button onClick={props.onConfirm}>{props.confirmLabel}</button>
        <button onClick={() => props.onOpenChange(false)}>Cancel</button>
      </div>
    ) : null,
}))

const FIRST: DeleteCaptureTarget = { branchId: 'br_main', captureId: 'cap_1', entryNumber: 46 }
const SECOND: DeleteCaptureTarget = { branchId: 'br_main', captureId: 'cap_2', time: '14:22:07' }
const CTX = { db, runInTransaction }

const TOTALS: StoryCaptureTotals = {
  count: 47,
  storedBytes: 4_600_000,
  byBranch: new Map([['br_main', { count: 47, storedBytes: 4_600_000 }]]),
  oldest: null,
  newest: null,
}

function deferred() {
  let resolve: () => void = () => {}
  let reject: (error: unknown) => void = () => {}
  const promise = new Promise<void>((onResolve, onReject) => {
    resolve = onResolve
    reject = onReject
  })
  return { promise, resolve, reject }
}

const dialog = () => screen.queryByRole('alertdialog')
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const description = () => screen.getByTestId('description').textContent
const impacts = () => screen.queryAllByRole('listitem').map((line) => line.textContent)
const settle = (run: () => void) =>
  act(async () => {
    run()
  })

let logged: MockInstance<typeof logger.error>

beforeEach(() => {
  route.focused = true
  actions.deleteProbeCapture.mockReset()
  actions.clearProbeCaptures.mockReset()
  toastError.mockReset()
  logged = vi.spyOn(logger, 'error').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('DeleteCaptureConfirm', () => {
  const onClose = vi.fn<() => void>()
  const onDeleted = vi.fn<(captureId: string) => void>()
  const confirmFor = (target: DeleteCaptureTarget | null) => (
    <DeleteCaptureConfirm target={target} onClose={onClose} onDeleted={onDeleted} />
  )

  beforeEach(() => {
    onClose.mockReset()
    onDeleted.mockReset()
  })

  it('sends one delete for two presses, and says so once it has committed', async () => {
    const write = deferred()
    actions.deleteProbeCapture.mockReturnValue(write.promise)
    render(confirmFor(FIRST))
    press('Delete')
    press('Delete')
    expect(actions.deleteProbeCapture).toHaveBeenCalledExactlyOnceWith(
      { branchId: 'br_main', captureId: 'cap_1' },
      CTX,
    )
    expect(onDeleted).not.toHaveBeenCalled()

    await settle(write.resolve)
    expect(onDeleted).toHaveBeenCalledExactlyOnceWith('cap_1')
    expect(toastError).not.toHaveBeenCalled()
  })

  it('names its own capture when another one is asked about meanwhile', async () => {
    const [first, second] = [deferred(), deferred()]
    actions.deleteProbeCapture
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
    const { rerender } = render(confirmFor(FIRST))
    press('Delete')
    rerender(confirmFor(SECOND))
    // Another capture's confirm isn't the first one's second press.
    press('Delete')
    expect(actions.deleteProbeCapture).toHaveBeenLastCalledWith(
      { branchId: 'br_main', captureId: 'cap_2' },
      CTX,
    )

    await settle(first.resolve)
    expect(onDeleted.mock.calls).toEqual([['cap_1']])
    await settle(second.resolve)
    expect(onDeleted.mock.calls).toEqual([['cap_1'], ['cap_2']])
  })

  it('toasts and logs a failed delete once, reports nothing, and can be tried again', async () => {
    const write = deferred()
    // Every call gets the same write, so a second one would toast too.
    actions.deleteProbeCapture.mockReturnValue(write.promise)
    render(confirmFor(FIRST))
    press('Delete')
    press('Delete')
    await settle(() => write.reject(new Error('disk full')))
    expect(toastError).toHaveBeenCalledExactlyOnceWith("Couldn't delete the capture.")
    expect(logged).toHaveBeenCalledExactlyOnceWith('app.probe_capture_delete_failed', {
      branchId: 'br_main',
      captureId: 'cap_1',
      error: 'disk full',
    })
    expect(onDeleted).not.toHaveBeenCalled()

    actions.deleteProbeCapture.mockResolvedValueOnce(undefined)
    await settle(() => press('Delete'))
    expect(onDeleted).toHaveBeenCalledExactlyOnceWith('cap_1')
  })

  it('names the entry, or for a card without one its time, and says the turn stays', () => {
    const { rerender } = render(confirmFor(FIRST))
    expect(screen.getByRole('alertdialog', { name: 'Delete this capture?' })).toBeTruthy()
    expect(description()).toBe(
      "Removes the capture for entry #46. The turn itself isn't touched. This can't be undone.",
    )
    expect(impacts()).toEqual([])
    rerender(confirmFor(SECOND))
    expect(description()).toBe(
      "Removes the capture from 14:22:07. The turn itself isn't touched. This can't be undone.",
    )
  })

  it('is closed with no target and under a covering screen, and hands on a dismissal', () => {
    const { rerender } = render(confirmFor(null))
    expect(dialog()).toBeNull()
    rerender(confirmFor(FIRST))
    press('Cancel')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(actions.deleteProbeCapture).not.toHaveBeenCalled()

    route.focused = false
    rerender(confirmFor(SECOND))
    expect(dialog()).toBeNull()
  })
})

describe('ClearCapturesConfirm', () => {
  const onOpenChange = vi.fn<(open: boolean) => void>()
  const confirmWith = (over: Partial<ComponentProps<typeof ClearCapturesConfirm>> = {}) => (
    <ClearCapturesConfirm
      open
      onOpenChange={onOpenChange}
      storyId="story_tower"
      totals={TOTALS}
      probeOn
      {...over}
    />
  )

  beforeEach(() => {
    onOpenChange.mockReset()
  })

  it('names the count and the size, every branch, and a probe that stays on', () => {
    const { rerender } = render(confirmWith())
    expect(
      screen.getByRole('alertdialog', { name: 'Delete all captures for this story?' }),
    ).toBeTruthy()
    expect(description()).toBe("Removes all 47 captures and frees 4.6 MB. This can't be undone.")
    expect(impacts()).toEqual(['Covers every branch of the story', 'The probe stays on'])

    rerender(confirmWith({ probeOn: false }))
    expect(impacts()).toEqual(['Covers every branch of the story'])
    rerender(confirmWith({ totals: { ...TOTALS, count: 1, storedBytes: 97_000 } }))
    expect(description()).toBe("Removes 1 capture and frees 97 KB. This can't be undone.")
  })

  it('clears the story once for two presses', async () => {
    const write = deferred()
    actions.clearProbeCaptures.mockReturnValue(write.promise)
    render(confirmWith())
    press('Delete all')
    press('Delete all')
    expect(actions.clearProbeCaptures).toHaveBeenCalledExactlyOnceWith(
      { storyId: 'story_tower' },
      CTX,
    )
    await settle(write.resolve)
    expect(toastError).not.toHaveBeenCalled()
  })

  it('toasts and logs a failed clear once', async () => {
    const write = deferred()
    actions.clearProbeCaptures.mockReturnValue(write.promise)
    render(confirmWith())
    press('Delete all')
    press('Delete all')
    await settle(() => write.reject(new Error('disk full')))
    expect(toastError).toHaveBeenCalledExactlyOnceWith("Couldn't delete the captures.")
    expect(logged).toHaveBeenCalledExactlyOnceWith('app.probe_captures_clear_failed', {
      storyId: 'story_tower',
      error: 'disk full',
    })
  })

  it('is closed when told to be and under a covering screen, and hands on a dismissal', () => {
    const { rerender } = render(confirmWith({ open: false }))
    expect(dialog()).toBeNull()
    rerender(confirmWith())
    press('Cancel')
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false)
    expect(actions.clearProbeCaptures).not.toHaveBeenCalled()

    route.focused = false
    rerender(confirmWith({ probeOn: false }))
    expect(dialog()).toBeNull()
  })
})

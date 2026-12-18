// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { toast } from '@/lib/toast'

import type { RowEditorHandle } from './row-editor'
import { useRowEditorWrite, type RowEditorWriteOutcome } from './use-row-editor-write'

type Kind = 'save' | 'clear'

const failedAfterClose = (kind: Kind) => `couldn't ${kind}`

function renderWriter(initial: { stored: string } = { stored: '512' }) {
  const keepFocus = vi.fn()
  const hook = renderHook(
    ({ stored }) => useRowEditorWrite<string, Kind>({ stored, failedAfterClose, keepFocus }),
    { initialProps: initial },
  )
  const close = vi.fn(async () => {})
  hook.result.current.editor.current = { open: vi.fn(), close, whenGone: vi.fn(async () => {}) }
  return { ...hook, close, keepFocus }
}

/** A write the test settles itself. */
function held() {
  const { promise, resolve, reject } = Promise.withResolvers<RowEditorWriteOutcome>()
  return { write: vi.fn(() => promise), resolve, reject }
}

let toastError: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  toastError = vi.spyOn(toast, 'error')
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('useRowEditorWrite', () => {
  it('shows the stored value until an edit, and each open drops the last edit', () => {
    const { result, rerender } = renderWriter()
    act(() => result.current.changeOpen(true))
    expect(result.current.draft).toBe('512')
    rerender({ stored: '1024' })
    expect(result.current.draft).toBe('1024')

    act(() => result.current.edit(() => '2048'))
    rerender({ stored: '4096' })
    expect(result.current.draft).toBe('2048')

    act(() => result.current.changeOpen(false))
    act(() => result.current.changeOpen(true))
    expect(result.current.draft).toBe('4096')
  })

  it('builds an edit on the latest one, not on the last render', () => {
    const { result } = renderWriter()
    act(() => {
      result.current.edit((current) => `${current}1`)
      result.current.edit((current) => `${current}2`)
    })
    expect(result.current.draft).toBe('51212')
  })

  it('builds the first edit after a reopen on what is stored', () => {
    const { result } = renderWriter()
    act(() => result.current.changeOpen(true))
    act(() => result.current.edit((current) => `${current}1`))
    act(() => result.current.changeOpen(false))
    act(() => result.current.changeOpen(true))
    act(() => result.current.edit((current) => `${current}2`))
    expect(result.current.draft).toBe('5122')
  })

  it('holds a pending write as busy, ignores a second, and closes once it lands', async () => {
    const { result, close, keepFocus } = renderWriter()
    act(() => result.current.changeOpen(true))
    const first = held()
    const second = vi.fn(async (): Promise<RowEditorWriteOutcome> => 'ok')
    let running!: Promise<void>
    act(() => {
      running = result.current.run('save', first.write)
    })
    expect(result.current.busy).toBe('save')
    expect(keepFocus).toHaveBeenCalledTimes(1)
    await act(() => result.current.run('clear', second))
    expect(second).not.toHaveBeenCalled()
    expect(result.current.busy).toBe('save')

    await act(async () => {
      first.resolve('ok')
      await running
    })
    expect(result.current.busy).toBeNull()
    expect(result.current.failed).toBe(false)
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('closes on a stale outcome, which landed', async () => {
    const { result, close } = renderWriter()
    act(() => result.current.changeOpen(true))
    await act(() => result.current.run('save', async () => 'stale'))
    expect(close).toHaveBeenCalledTimes(1)
    expect(result.current.failed).toBe(false)
    expect(toastError).not.toHaveBeenCalled()
  })

  it.each<[string, () => Promise<RowEditorWriteOutcome>]>([
    ['a failed outcome', async () => 'failed'],
    ['a rejecting writer', async () => Promise.reject(new Error('disk full'))],
  ])('shows %s inline while open, closing nothing', async (_name, write) => {
    const { result, close } = renderWriter()
    act(() => result.current.changeOpen(true))
    await act(() => result.current.run('save', write))
    expect(result.current.failed).toBe(true)
    expect(close).not.toHaveBeenCalled()
    expect(toastError).not.toHaveBeenCalled()

    act(() => result.current.changeOpen(false))
    act(() => result.current.changeOpen(true))
    expect(result.current.failed).toBe(false)
  })

  it.each([
    ['closed', false],
    ['closed and reopened', true],
  ])('toasts a failure that lands once the editor %s', async (_name, reopen) => {
    const { result, close } = renderWriter()
    act(() => result.current.changeOpen(true))
    const write = held()
    let running!: Promise<void>
    act(() => {
      running = result.current.run('clear', write.write)
    })
    act(() => result.current.changeOpen(false))
    if (reopen) act(() => result.current.changeOpen(true))

    await act(async () => {
      write.resolve('failed')
      await running
    })
    expect(toastError).toHaveBeenCalledTimes(1)
    expect(toastError).toHaveBeenCalledWith("couldn't clear")
    expect(result.current.failed).toBe(false)
    expect(close).not.toHaveBeenCalled()
  })

  it('leaves a reopened editor open when the earlier write lands', async () => {
    const { result, close } = renderWriter()
    act(() => result.current.changeOpen(true))
    const write = held()
    let running!: Promise<void>
    act(() => {
      running = result.current.run('save', write.write)
    })
    act(() => result.current.changeOpen(false))
    act(() => result.current.changeOpen(true))

    await act(async () => {
      write.resolve('ok')
      await running
    })
    expect(close).not.toHaveBeenCalled()
  })

  it.each<RowEditorWriteOutcome>(['ok', 'stale'])(
    'keeps the editor open on a draft changed during the pending write (%s)',
    async (outcome) => {
      const { result, close } = renderWriter()
      act(() => result.current.changeOpen(true))
      act(() => result.current.edit(() => '2048'))
      const write = held()
      let running!: Promise<void>
      act(() => {
        running = result.current.run('save', write.write)
      })
      act(() => result.current.edit(() => '20481'))

      await act(async () => {
        write.resolve(outcome)
        await running
      })
      expect(close).not.toHaveBeenCalled()
      expect(result.current.draft).toBe('20481')
    },
  )

  it('counts a first edit during a write started unedited as a change', async () => {
    const { result, close } = renderWriter()
    act(() => result.current.changeOpen(true))
    const write = held()
    let running!: Promise<void>
    act(() => {
      running = result.current.run('clear', write.write)
    })
    act(() => result.current.edit(() => '5121'))

    await act(async () => {
      write.resolve('ok')
      await running
    })
    expect(close).not.toHaveBeenCalled()
  })

  it('closes when the draft is back to what the write started with', async () => {
    const { result, close } = renderWriter()
    act(() => result.current.changeOpen(true))
    act(() => result.current.edit(() => '2048'))
    const write = held()
    let running!: Promise<void>
    act(() => {
      running = result.current.run('save', write.write)
    })
    act(() => result.current.edit(() => '20481'))
    act(() => result.current.edit(() => '2048'))

    await act(async () => {
      write.resolve('ok')
      await running
    })
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('compares drafts with the given equality', async () => {
    const keepFocus = vi.fn()
    const { result } = renderHook(() =>
      useRowEditorWrite<{ on: boolean }, Kind>({
        stored: { on: false },
        sameDraft: (a, b) => a.on === b.on,
        failedAfterClose,
        keepFocus,
      }),
    )
    const close = vi.fn(async () => {})
    result.current.editor.current = { open: vi.fn(), close, whenGone: vi.fn(async () => {}) }
    act(() => result.current.changeOpen(true))
    act(() => result.current.edit(() => ({ on: true })))
    const write = held()
    let running!: Promise<void>
    act(() => {
      running = result.current.run('save', write.write)
    })
    act(() => result.current.edit(() => ({ on: true })))

    await act(async () => {
      write.resolve('ok')
      await running
    })
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('forwards the caller handle to the editor', async () => {
    const ref = createRef<RowEditorHandle>()
    const { result } = renderHook(() =>
      useRowEditorWrite<string, Kind>({ stored: '', failedAfterClose, keepFocus: vi.fn(), ref }),
    )
    const handle = { open: vi.fn(), close: vi.fn(async () => {}), whenGone: vi.fn(async () => {}) }
    result.current.editor.current = handle
    ref.current?.open()
    await ref.current?.close()
    await ref.current?.whenGone()
    expect(handle.open).toHaveBeenCalledTimes(1)
    expect(handle.close).toHaveBeenCalledTimes(1)
    expect(handle.whenGone).toHaveBeenCalledTimes(1)
  })
})

// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useRowShiftGuard } from './use-row-shift-guard'

const ROWS = 'my-a\nmy-b\nmy-c'
const ROWS_AFTER_REMOVE = 'my-b\nmy-c'
const ROWS_AFTER_REFRESH = 'aardvark\nmy-a\nmy-b\nmy-c'

function renderGuard() {
  return renderHook(({ shownKey }) => useRowShiftGuard(shownKey), {
    initialProps: { shownKey: ROWS },
  })
}

/** Presses through the guard; resolves whether the press reached its write. */
async function press(guard: ReturnType<typeof useRowShiftGuard>): Promise<boolean> {
  const write = vi.fn(async () => {})
  await act(async () => {
    await guard(write)
  })
  return write.mock.calls.length === 1
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('useRowShiftGuard', () => {
  it("drops presses for 200 ms after the section's own write changes its rows", async () => {
    const { result, rerender } = renderGuard()
    const write = Promise.withResolvers<void>()
    let first: Promise<void> = Promise.resolve()
    act(() => {
      first = result.current(() => write.promise)
    })
    // The store re-read commits inside the write, before it settles.
    rerender({ shownKey: ROWS_AFTER_REMOVE })
    await act(async () => {
      write.resolve()
      await first
    })

    expect(await press(result.current)).toBe(false)
    act(() => {
      vi.advanceTimersByTime(199)
    })
    expect(await press(result.current)).toBe(false)
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(await press(result.current)).toBe(true)
  })

  it('takes a press as a refresh lands with no write of its own behind it', async () => {
    const { result, rerender } = renderGuard()
    rerender({ shownKey: ROWS_AFTER_REFRESH })

    expect(await press(result.current)).toBe(true)
  })

  it('takes a press after its own write leaves the rows as they were', async () => {
    const { result } = renderGuard()
    await act(async () => {
      await result.current(async () => {})
    })

    expect(await press(result.current)).toBe(true)
  })

  it('takes a press as a refresh lands after its own write has settled', async () => {
    const { result, rerender } = renderGuard()
    await act(async () => {
      await result.current(async () => {})
    })
    rerender({ shownKey: ROWS_AFTER_REFRESH })

    expect(await press(result.current)).toBe(true)
  })
})

// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  __resetCaptureMode,
  commitCaptureMode,
  isDeepRequested,
  reserveCaptureMode,
  setDeepRequested,
} from '@/lib/probe'

import { useDeepRequest } from './use-deep-request'

const subscriptions = vi.hoisted(() => ({ live: 0 }))
vi.mock('@/lib/probe', async (importOriginal) => {
  const probe = await importOriginal<{
    onDeepRequestsChanged: (listener: () => void) => () => void
  }>()
  return {
    ...probe,
    onDeepRequestsChanged: (listener: () => void) => {
      const off = probe.onDeepRequestsChanged(listener)
      subscriptions.live += 1
      return () => {
        off()
        subscriptions.live -= 1
      }
    },
  }
})

const MAIN = 'br_main'
const FORK = 'br_fork'

const mount = (branchId = MAIN) =>
  renderHook((props: { branchId: string }) => useDeepRequest(props.branchId), {
    initialProps: { branchId },
  })

afterEach(() => {
  cleanup()
  __resetCaptureMode()
})

describe('useDeepRequest', () => {
  it('asks and withdraws on its own branch', () => {
    const { result } = mount()
    expect(result.current.requested).toBe(false)

    act(() => result.current.onChange(true))
    expect(result.current.requested).toBe(true)
    expect([isDeepRequested(MAIN), isDeepRequested(FORK)]).toEqual([true, false])

    act(() => result.current.onChange(false))
    expect(result.current.requested).toBe(false)
    expect(isDeepRequested(MAIN)).toBe(false)
  })

  it('follows the branch it is given, and finds a request left on one still ticked on return', () => {
    const { result, rerender } = mount()
    act(() => result.current.onChange(true))

    rerender({ branchId: FORK })
    expect(result.current.requested).toBe(false)

    rerender({ branchId: MAIN })
    expect(result.current.requested).toBe(true)
  })

  // The reader's body is keyed on the branch, so coming back to one is a new mount.
  it('finds a request left on a branch still ticked in a later mount', () => {
    const first = mount()
    act(() => first.result.current.onChange(true))
    first.unmount()
    mount(FORK).unmount()

    expect(mount().result.current.requested).toBe(true)
  })

  it('clears as a capture spends the request', () => {
    setDeepRequested(MAIN, true)
    const { result } = mount()
    expect(result.current.requested).toBe(true)

    act(() => commitCaptureMode(reserveCaptureMode(MAIN)))

    expect(result.current.requested).toBe(false)
  })

  it('hears a withdrawal made elsewhere, as a delete makes one', () => {
    setDeepRequested(MAIN, true)
    const { result } = mount()
    expect(result.current.requested).toBe(true)

    act(() => setDeepRequested(MAIN, false))

    expect(result.current.requested).toBe(false)
  })

  it('keeps one onChange for a branch across renders', () => {
    const { result, rerender } = mount()
    const { onChange } = result.current

    act(() => onChange(true))
    rerender({ branchId: MAIN })
    expect(result.current.onChange).toBe(onChange)

    rerender({ branchId: FORK })
    expect(result.current.onChange).not.toBe(onChange)
  })

  it('unsubscribes as it unmounts', () => {
    const { unmount } = mount()
    expect(subscriptions.live).toBe(1)

    unmount()

    expect(subscriptions.live).toBe(0)
  })
})

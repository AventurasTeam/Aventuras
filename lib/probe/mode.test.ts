import { afterEach, describe, expect, it, vi } from 'vitest'

import { logger } from '@/lib/diagnostics'

import {
  __resetCaptureMode,
  commitCaptureMode,
  isDeepRequested,
  onDeepRequestsChanged,
  reserveCaptureMode,
  setDeepRequested,
} from './mode'

const MAIN = 'br_main'
const FORK = 'br_fork'

afterEach(() => {
  vi.restoreAllMocks()
  __resetCaptureMode()
})

describe('the deep request', () => {
  it('reads light on a branch nobody asked on', () => {
    expect(isDeepRequested(MAIN)).toBe(false)
    expect(reserveCaptureMode(MAIN)).toEqual({ mode: 'light', request: null })
  })

  it('asks on one branch and leaves another light', () => {
    setDeepRequested(MAIN, true)

    expect([isDeepRequested(MAIN), isDeepRequested(FORK)]).toEqual([true, false])
    expect(reserveCaptureMode(MAIN).mode).toBe('deep')
    expect(reserveCaptureMode(FORK).mode).toBe('light')
  })

  it('withdraws one branch and leaves the other asked', () => {
    setDeepRequested(MAIN, true)
    setDeepRequested(FORK, true)

    setDeepRequested(MAIN, false)

    expect([isDeepRequested(MAIN), isDeepRequested(FORK)]).toEqual([false, true])
    expect(reserveCaptureMode(MAIN).mode).toBe('light')
  })

  it('stands while nothing commits it, and is spent once', () => {
    setDeepRequested(MAIN, true)
    setDeepRequested(FORK, true)

    // A write that failed: reserved, never committed.
    expect(reserveCaptureMode(MAIN).mode).toBe('deep')
    expect(reserveCaptureMode(MAIN).mode).toBe('deep')
    commitCaptureMode(reserveCaptureMode(MAIN))

    expect([isDeepRequested(MAIN), isDeepRequested(FORK)]).toEqual([false, true])
  })

  // The write awaits a transaction, and the user can ask again while it does.
  it.each([
    { read: 'none', askedBefore: false },
    { read: 'an earlier one', askedBefore: true },
  ])('keeps a request made after a reservation that read $read', ({ askedBefore }) => {
    if (askedBefore) setDeepRequested(MAIN, true)
    const reservation = reserveCaptureMode(MAIN)
    setDeepRequested(MAIN, true)

    commitCaptureMode(reservation)

    expect(isDeepRequested(MAIN)).toBe(true)
    expect(reserveCaptureMode(MAIN).mode).toBe('deep')
  })

  it('drops requests and listeners on a reset, and no reservation from before it spends a new request', () => {
    const heard = vi.fn()
    onDeepRequestsChanged(heard)
    setDeepRequested(MAIN, true)
    const before = reserveCaptureMode(MAIN)
    heard.mockClear()

    __resetCaptureMode()
    expect(isDeepRequested(MAIN)).toBe(false)
    setDeepRequested(MAIN, true)
    commitCaptureMode(before)

    expect(isDeepRequested(MAIN)).toBe(true)
    expect(heard).not.toHaveBeenCalled()
  })
})

describe('onDeepRequestsChanged', () => {
  it('hears a request, a withdrawal and a commit, each already in place', () => {
    const heard: boolean[] = []
    onDeepRequestsChanged(() => {
      heard.push(isDeepRequested(MAIN))
    })

    setDeepRequested(MAIN, true)
    setDeepRequested(MAIN, false)
    setDeepRequested(MAIN, true)
    commitCaptureMode(reserveCaptureMode(MAIN))

    expect(heard).toEqual([true, false, true, false])
  })

  it('raises again for a second request on a branch that has one', () => {
    const heard = vi.fn()
    onDeepRequestsChanged(heard)

    setDeepRequested(MAIN, true)
    setDeepRequested(MAIN, true)

    expect(heard).toHaveBeenCalledTimes(2)
  })

  it('raises nothing for a withdrawal or a commit that finds no request to clear', () => {
    setDeepRequested(MAIN, true)
    const spent = reserveCaptureMode(MAIN)
    commitCaptureMode(spent)
    const heard = vi.fn()
    onDeepRequestsChanged(heard)

    setDeepRequested(MAIN, false)
    commitCaptureMode(spent)
    commitCaptureMode(reserveCaptureMode(MAIN))

    expect(heard).not.toHaveBeenCalled()
  })

  it('calls a function registered twice twice, until both registrations unsubscribe', () => {
    const listener = vi.fn()
    const first = onDeepRequestsChanged(listener)
    const second = onDeepRequestsChanged(listener)

    setDeepRequested(MAIN, true)
    expect(listener).toHaveBeenCalledTimes(2)
    first()
    setDeepRequested(MAIN, false)
    expect(listener).toHaveBeenCalledTimes(3)
    second()
    setDeepRequested(MAIN, true)
    expect(listener).toHaveBeenCalledTimes(3)
  })

  it('calls every listener once in a raise where one unsubscribes itself and another', () => {
    const calls: string[] = []
    const offs: (() => void)[] = []
    offs.push(
      onDeepRequestsChanged(() => {
        calls.push('first')
        for (const off of offs) off()
      }),
    )
    offs.push(
      onDeepRequestsChanged(() => {
        calls.push('second')
      }),
    )
    onDeepRequestsChanged(() => {
      calls.push('third')
    })

    setDeepRequested(MAIN, true)
    expect(calls).toEqual(['first', 'second', 'third'])
    setDeepRequested(MAIN, false)
    expect(calls).toEqual(['first', 'second', 'third', 'third'])
  })

  it('logs a listener that throws once, calls the next, and the commit still spends the request', () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    setDeepRequested(MAIN, true)
    const reservation = reserveCaptureMode(MAIN)
    const next = vi.fn()
    onDeepRequestsChanged(() => {
      throw new Error('listener boom')
    })
    onDeepRequestsChanged(next)

    expect(() => commitCaptureMode(reservation)).not.toThrow()

    expect(isDeepRequested(MAIN)).toBe(false)
    expect(next).toHaveBeenCalledTimes(1)
    expect(error.mock.calls).toEqual([
      ['memory.probe_deep_listener_failed', { error: 'listener boom' }],
    ])
  })
})

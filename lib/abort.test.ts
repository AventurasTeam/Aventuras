import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { abortCauseOf, boundedSignal, linkedAbort } from './abort'

describe('boundedSignal', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  // Callers route an expiry to a provider fault and a cancel to the abort arm.
  // Both abort the same call, so this flag is the only thing separating them.
  it('reports expired for a timeout and not for an outer cancel', () => {
    const outer = new AbortController()
    const cancelled = boundedSignal(outer.signal, 1000)
    outer.abort()

    const timedOut = boundedSignal(new AbortController().signal, 1000)
    vi.advanceTimersByTime(1000)

    expect(timedOut.signal.aborted).toBe(true)
    expect(timedOut.expired()).toBe(true)
    expect(cancelled.signal.aborted).toBe(true)
    expect(cancelled.expired()).toBe(false)
  })

  it('relays an already-aborted outer signal without waiting for the timer', () => {
    const outer = new AbortController()
    outer.abort()

    const bounded = boundedSignal(outer.signal, 1000)

    expect(bounded.signal.aborted).toBe(true)
    expect(bounded.expired()).toBe(false)
  })

  // A timer left armed past the call fires while it winds down, flipping a clean
  // cancellation into an apparent provider timeout.
  it('does not expire after an outer cancel clears the timer', () => {
    const outer = new AbortController()
    const bounded = boundedSignal(outer.signal, 1000)

    outer.abort()
    vi.advanceTimersByTime(5000)

    expect(bounded.expired()).toBe(false)
  })

  it('does not expire after dispose', () => {
    const bounded = boundedSignal(undefined, 1000)

    bounded.dispose()
    vi.advanceTimersByTime(5000)

    expect(bounded.expired()).toBe(false)
    expect(bounded.signal.aborted).toBe(false)
  })
})

// React Native's setUpXHR installs abort-controller@3, whose abort() drops its argument,
// so on device the cause cannot ride `signal.reason`.
class ReasonDroppingAbortController extends AbortController {
  override abort(): void {
    super.abort()
  }
}

describe('abortCauseOf under an AbortController that drops the reason', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('AbortController', ReasonDroppingAbortController)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('reads an expiry as a timeout', () => {
    const bounded = boundedSignal(new AbortController().signal, 1000)
    vi.advanceTimersByTime(1000)

    expect(bounded.signal.aborted).toBe(true)
    expect(abortCauseOf(bounded.signal)).toBe('timeout')
  })

  it('reads an outer cancel as a stop', () => {
    const outer = new AbortController()
    const bounded = boundedSignal(outer.signal, 1000)
    outer.abort()

    expect(bounded.signal.aborted).toBe(true)
    expect(abortCauseOf(bounded.signal)).toBe('stop')
  })

  // fetch rejects some time after the bound fires, and a stop can land in between.
  it('keeps an expiry a timeout when the outer stops after it', () => {
    const outer = new AbortController()
    const bounded = boundedSignal(outer.signal, 1000)
    vi.advanceTimersByTime(1000)
    outer.abort()

    expect(bounded.expired()).toBe(true)
    expect(abortCauseOf(bounded.signal)).toBe('timeout')
  })

  it('carries an outer expiry through the relay', () => {
    const outer = boundedSignal(undefined, 1000)
    const inner = boundedSignal(outer.signal, 5000)
    vi.advanceTimersByTime(1000)

    expect(inner.signal.aborted).toBe(true)
    expect(inner.expired()).toBe(false)
    expect(abortCauseOf(inner.signal)).toBe('timeout')
  })

  it('carries an outer expiry through linkedAbort', () => {
    const outer = boundedSignal(undefined, 1000)
    const linked = linkedAbort(outer.signal)
    vi.advanceTimersByTime(1000)

    expect(linked.signal.aborted).toBe(true)
    expect(abortCauseOf(linked.signal)).toBe('timeout')
  })

  it('carries an expiry linkedAbort is handed after it fired', () => {
    const outer = boundedSignal(undefined, 1000)
    vi.advanceTimersByTime(1000)

    const linked = linkedAbort(outer.signal)

    expect(linked.signal.aborted).toBe(true)
    expect(abortCauseOf(linked.signal)).toBe('timeout')
  })

  it('reads an outer stop through linkedAbort as a stop', () => {
    const outer = new AbortController()
    const linked = linkedAbort(outer.signal)
    outer.abort()

    expect(abortCauseOf(linked.signal)).toBe('stop')
  })

  // A chunk's failure aborts its siblings; the caller's bound can still expire before dispose.
  it("keeps linkedAbort's own abort() a stop when the outer expires after it", () => {
    const outer = boundedSignal(undefined, 1000)
    const linked = linkedAbort(outer.signal)
    linked.abort()
    vi.advanceTimersByTime(1000)

    expect(outer.signal.aborted).toBe(true)
    expect(abortCauseOf(linked.signal)).toBe('stop')
  })
})

describe('linkedAbort', () => {
  afterEach(() => vi.restoreAllMocks())

  it('aborts when the outer signal aborts', () => {
    const outer = new AbortController()
    const linked = linkedAbort(outer.signal)

    outer.abort()

    expect(linked.signal.aborted).toBe(true)
  })

  it('starts aborted under an outer signal that already aborted', () => {
    const outer = new AbortController()
    outer.abort()

    expect(linkedAbort(outer.signal).signal.aborted).toBe(true)
  })

  // A chunk's failure aborts its siblings; the caller's signal stays live for the caller's checks.
  it('aborts on its own abort() and leaves the outer signal alone', () => {
    const outer = new AbortController()
    const linked = linkedAbort(outer.signal)

    linked.abort()

    expect(linked.signal.aborted).toBe(true)
    expect(outer.signal.aborted).toBe(false)
  })

  it('aborts on abort() with no outer signal', () => {
    const linked = linkedAbort(undefined)

    linked.abort()

    expect(linked.signal.aborted).toBe(true)
  })

  it('stops following the outer signal once disposed', () => {
    const outer = new AbortController()
    const linked = linkedAbort(outer.signal)

    linked.dispose()
    outer.abort()

    expect(linked.signal.aborted).toBe(false)
  })

  it('composes without AbortSignal.any, which React Native lacks', () => {
    const any = vi.spyOn(AbortSignal, 'any').mockImplementation(() => {
      throw new TypeError('AbortSignal.any is not a function')
    })
    const outer = new AbortController()
    const linked = linkedAbort(outer.signal)

    outer.abort()

    expect(linked.signal.aborted).toBe(true)
    expect(any).not.toHaveBeenCalled()
  })
})

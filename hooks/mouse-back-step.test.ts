import { describe, expect, it, vi } from 'vitest'

import { holdMouseBackStep, mouseBackStep } from './mouse-back-step'

describe('holdMouseBackStep', () => {
  it('gives the held step until its release, and none before or after', () => {
    expect(mouseBackStep()).toBeNull()
    const step = vi.fn()
    const release = holdMouseBackStep(step)
    expect(mouseBackStep()).toBe(step)
    release()
    expect(mouseBackStep()).toBeNull()
  })

  it('gives the latest of two, and the earlier again once the latest releases', () => {
    const earlier = vi.fn()
    const latest = vi.fn()
    const releaseEarlier = holdMouseBackStep(earlier)
    const releaseLatest = holdMouseBackStep(latest)
    expect(mouseBackStep()).toBe(latest)
    releaseLatest()
    expect(mouseBackStep()).toBe(earlier)
    releaseEarlier()
    expect(mouseBackStep()).toBeNull()
  })

  it('leaves the latest in place when the earlier releases first', () => {
    const latest = vi.fn()
    const releaseEarlier = holdMouseBackStep(vi.fn())
    const releaseLatest = holdMouseBackStep(latest)
    releaseEarlier()
    expect(mouseBackStep()).toBe(latest)
    releaseLatest()
    expect(mouseBackStep()).toBeNull()
  })

  // React Compiler can hand two screens one shared function.
  it('releases two holds of one function apart', () => {
    const shared = vi.fn()
    const releaseFirst = holdMouseBackStep(shared)
    const releaseSecond = holdMouseBackStep(shared)
    releaseFirst()
    expect(mouseBackStep()).toBe(shared)
    releaseSecond()
    expect(mouseBackStep()).toBeNull()
  })
})

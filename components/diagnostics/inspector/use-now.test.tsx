// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useNow } from './use-now'

const T0 = 1_000_000
const shown: number[] = []

function Shown({ now }: { now: number }) {
  shown.push(now)
  return null
}

function Probe({ active }: { active: boolean }) {
  return <Shown now={useNow(active)} />
}

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(T0)
  shown.length = 0
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('useNow', () => {
  it('moves every 200 ms while active, one render each', () => {
    render(<Probe active />)
    advance(199)
    expect(shown).toEqual([T0])
    advance(1)
    advance(200)
    advance(200)
    expect(shown).toEqual([T0, T0 + 200, T0 + 400, T0 + 600])
  })

  it('reads the clock when a tick comes late', () => {
    render(<Probe active />)
    vi.setSystemTime(T0 + 5000)
    advance(200)
    expect(shown.at(-1)).toBe(T0 + 5200)
  })

  it('runs one interval however often it renders', () => {
    const started = vi.spyOn(globalThis, 'setInterval')
    const { rerender } = render(<Probe active />)
    for (let renders = 0; renders < 3; renders += 1) {
      advance(50)
      rerender(<Probe active />)
    }
    expect(shown.at(-1)).toBe(T0)
    advance(50)
    expect(shown.at(-1)).toBe(T0 + 200)
    expect(started).toHaveBeenCalledTimes(1)
  })

  it('starts no interval while inactive', () => {
    render(<Probe active={false} />)
    expect(shown).toEqual([T0])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops once inactive', () => {
    const { rerender } = render(<Probe active />)
    rerender(<Probe active={false} />)
    const renders = shown.length
    advance(1000)
    expect(shown).toHaveLength(renders)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stands still once inactive, at the last tick', () => {
    const { rerender } = render(<Probe active />)
    advance(200)
    advance(50)
    rerender(<Probe active={false} />)
    expect(shown.at(-1)).toBe(T0 + 200)
  })

  it('stops on unmount', () => {
    const { unmount } = render(<Probe active />)
    expect(vi.getTimerCount()).toBe(1)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('is current in the first commit after it becomes active', () => {
    const { rerender } = render(<Probe active={false} />)
    advance(5000)
    const before = shown.length
    rerender(<Probe active />)
    expect(shown.slice(before)).toEqual([T0 + 5000])
  })

  it('is current, and ticks, each time it becomes active again', () => {
    const { rerender } = render(<Probe active />)
    rerender(<Probe active={false} />)
    advance(5000)
    const before = shown.length
    rerender(<Probe active />)
    advance(200)
    expect(shown.slice(before)).toEqual([T0 + 5000, T0 + 5200])
  })
})

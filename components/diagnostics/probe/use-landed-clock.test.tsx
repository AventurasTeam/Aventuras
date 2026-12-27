// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { useLandedClock } from './use-landed-clock'

const T0 = 1_000_000

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(T0)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('reads the clock as each list lands, and not on any other render', () => {
  const first = ['pc_1']
  const { result, rerender } = renderHook(({ rows }) => useLandedClock(rows), {
    initialProps: { rows: first },
  })
  expect(result.current).toBe(T0)

  vi.setSystemTime(T0 + 5000)
  rerender({ rows: first })
  expect(result.current).toBe(T0)

  rerender({ rows: ['pc_2', 'pc_1'] })
  expect(result.current).toBe(T0 + 5000)
})

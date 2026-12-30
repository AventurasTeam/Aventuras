import { afterEach, describe, expect, it, vi } from 'vitest'

import { logger } from '@/lib/diagnostics'

import {
  __resetCaptureChanges,
  __setFailedCaptureWrites,
  capturesChanged,
  failedCaptureWrites,
  forgetFailedCaptureWrites,
  noteCaptureWrite,
  onCapturesChanged,
} from './changes'

afterEach(() => {
  vi.restoreAllMocks()
  __resetCaptureChanges()
})

describe('onCapturesChanged', () => {
  it('calls each listener once a raise, in the order they subscribed', () => {
    const calls: string[] = []
    onCapturesChanged(() => {
      calls.push('a')
    })
    onCapturesChanged(() => {
      calls.push('b')
    })

    capturesChanged()
    expect(calls).toEqual(['a', 'b'])
    capturesChanged()
    expect(calls).toEqual(['a', 'b', 'a', 'b'])
  })

  it('logs a listener that throws, calls the next and does not rethrow', () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const next = vi.fn()
    onCapturesChanged(() => {
      throw new Error('listener boom')
    })
    onCapturesChanged(next)

    expect(() => capturesChanged()).not.toThrow()

    expect(next).toHaveBeenCalledTimes(1)
    expect(error.mock.calls).toEqual([
      ['memory.probe_capture_listener_failed', { error: 'listener boom' }],
    ])
  })
})

describe('failedCaptureWrites', () => {
  it("counts a story's failures in a row, a save dropping them and leaving another story's", () => {
    expect(failedCaptureWrites('st_1')).toBe(0)
    noteCaptureWrite('st_1', 'failed')
    noteCaptureWrite('st_1', 'failed')
    noteCaptureWrite('st_2', 'failed')
    expect([failedCaptureWrites('st_1'), failedCaptureWrites('st_2')]).toEqual([2, 1])

    noteCaptureWrite('st_1', 'saved')
    expect([failedCaptureWrites('st_1'), failedCaptureWrites('st_2')]).toEqual([0, 1])
    noteCaptureWrite('st_1', 'failed')
    expect(failedCaptureWrites('st_1')).toBe(1)
  })

  it('forgets one story alone, raising nothing', () => {
    noteCaptureWrite('st_1', 'failed')
    noteCaptureWrite('st_2', 'failed')
    const heard = vi.fn()
    onCapturesChanged(heard)

    forgetFailedCaptureWrites('st_1')

    expect([failedCaptureWrites('st_1'), failedCaptureWrites('st_2')]).toEqual([0, 1])
    expect(heard).not.toHaveBeenCalled()
  })
})

describe('the seams for tests and stories', () => {
  it('sets a count, then raises the signal; 0 drops it', () => {
    const heard: number[] = []
    onCapturesChanged(() => {
      heard.push(failedCaptureWrites('st_1'))
    })

    __setFailedCaptureWrites('st_1', 3)
    __setFailedCaptureWrites('st_1', 0)

    expect(heard).toEqual([3, 0])
  })

  it('drops every listener and count on a reset', () => {
    const listener = vi.fn()
    onCapturesChanged(listener)
    noteCaptureWrite('st_1', 'failed')

    __resetCaptureChanges()
    capturesChanged()

    expect(listener).not.toHaveBeenCalled()
    expect(failedCaptureWrites('st_1')).toBe(0)
  })
})

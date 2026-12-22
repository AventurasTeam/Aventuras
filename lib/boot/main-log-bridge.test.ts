import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  __resetDiagnosticsGate,
  clearBuffers,
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
} from '@/lib/diagnostics'
import type { MainLogRecord } from '@/types/native'

import { subscribeMainProcessLogs } from './main-log-bridge'

type Listener = (record: MainLogRecord) => void

const RECORD: MainLogRecord = {
  level: 'warn',
  kind: 'embedder.session_release_failed',
  fields: { dir: '/models/acme--minilm', error: 'session already released' },
  emittedAt: 1_700_000_000_000,
}

function stubBridge() {
  const off = vi.fn()
  const listeners: Listener[] = []
  const onMainLog = vi.fn((listener: Listener) => {
    listeners.push(listener)
    return off
  })
  vi.stubGlobal('window', { native: { onMainLog } })
  return { onMainLog, off, listeners }
}

beforeEach(() => {
  clearBuffers()
  configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
})

afterEach(() => {
  __resetDiagnosticsGate()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('subscribeMainProcessLogs', () => {
  it('returns a no-op where there is no window', () => {
    expect(typeof window).toBe('undefined')

    const unsubscribe = subscribeMainProcessLogs()

    expect(unsubscribe).toBeTypeOf('function')
    expect(() => unsubscribe()).not.toThrow()
  })

  it.each([
    ['a window without the bridge', {}],
    ['a bridge without onMainLog', { native: {} }],
  ])('returns a no-op with %s', (_case, stubbedWindow) => {
    vi.stubGlobal('window', stubbedWindow)

    const unsubscribe = subscribeMainProcessLogs()

    expect(unsubscribe).toBeTypeOf('function')
    expect(() => unsubscribe()).not.toThrow()
  })

  it("feeds each record main sends into the log, stamped as main's", () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { onMainLog, listeners } = stubBridge()

    subscribeMainProcessLogs()

    expect(onMainLog).toHaveBeenCalledOnce()
    listeners[0](RECORD)
    expect(getDiagnosticsSnapshot().logEntries).toEqual([
      expect.objectContaining({
        level: 'warn',
        kind: 'embedder.session_release_failed',
        emittedAt: 1_700_000_000_000,
        fields: {
          dir: '/models/acme--minilm',
          error: 'session already released',
          process: 'main',
        },
      }),
    ])
  })

  it('returns the unsubscribe onMainLog handed back', () => {
    const { off } = stubBridge()

    const unsubscribe = subscribeMainProcessLogs()

    expect(off).not.toHaveBeenCalled()
    unsubscribe()
    expect(off).toHaveBeenCalledOnce()
  })
})

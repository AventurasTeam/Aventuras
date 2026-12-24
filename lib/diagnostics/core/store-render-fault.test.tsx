// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { useLayoutEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { __resetDiagnosticsGate, configureDiagnosticsGate } from './gate'
import { clearBuffers, getDiagnosticsSnapshot, useDiagnosticsStore } from './store'
import { allowSubscriberFaults } from '../__tests__/subscriber-faults'
import { httpCallSink } from '../sinks/http-call-sink'

function beginCall(): string {
  return httpCallSink.beginCall({ method: 'GET', url: 'https://example.test', requestHeaders: {} })
}

// Past the 50 nested updates React allows.
const WRITES = 80
const ids: string[] = []

function WritesAsItRenders() {
  const count = useDiagnosticsStore((state) => state.httpCalls.length)
  useLayoutEffect(() => {
    if (count < WRITES) ids.push(beginCall())
  }, [count])
  return <output>{count}</output>
}

describe('useDiagnosticsStore under a render fault', () => {
  beforeEach(() => {
    allowSubscriberFaults()
    ids.length = 0
    clearBuffers()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    cleanup()
    clearBuffers()
    __resetDiagnosticsGate()
    vi.restoreAllMocks()
  })

  it("keeps React's update-depth error from the call being recorded", () => {
    expect(() => render(<WritesAsItRenders />)).not.toThrow()

    expect(console.error).toHaveBeenCalledWith(
      '[diagnostics] a store subscriber threw and missed an update:',
      expect.objectContaining({ message: expect.stringContaining('Maximum update depth') }),
    )
    expect(ids).toEqual(getDiagnosticsSnapshot().httpCalls.map((call) => call.id))
  })
})

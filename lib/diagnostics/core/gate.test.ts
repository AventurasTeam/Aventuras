import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  __resetDiagnosticsGate,
  configureDiagnosticsGate,
  isDevDiagnosticsForced,
  isDiagnosticsDebugEnabled,
  isDiagnosticsEnabled,
} from './gate'

beforeEach(() => __resetDiagnosticsGate())

describe('diagnostics gate', () => {
  it('defaults to off before configuration', () => {
    expect(isDiagnosticsEnabled()).toBe(false)
    expect(isDiagnosticsDebugEnabled()).toBe(false)
  })

  it('reads the configured thunks live, not a captured value', () => {
    let enabled = false
    configureDiagnosticsGate({ isEnabled: () => enabled, isDebugEnabled: () => false })
    expect(isDiagnosticsEnabled()).toBe(false)
    enabled = true
    expect(isDiagnosticsEnabled()).toBe(true)
  })

  it('debug thunk is independent of the enabled thunk', () => {
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
    expect(isDiagnosticsDebugEnabled()).toBe(true)
  })
})

describe('isDevDiagnosticsForced', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('is false where __DEV__ is undefined, as under vitest', () => {
    expect(typeof __DEV__).toBe('undefined')
    expect(isDevDiagnosticsForced()).toBe(false)
  })

  it('is true in a dev build, read at call time after the module loaded', () => {
    vi.stubGlobal('__DEV__', true)
    expect(isDevDiagnosticsForced()).toBe(true)
  })

  it('is false in a release build, where __DEV__ is false', () => {
    vi.stubGlobal('__DEV__', false)
    expect(isDevDiagnosticsForced()).toBe(false)
  })
})

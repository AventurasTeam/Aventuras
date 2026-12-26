import { describe, expect, it } from 'vitest'

describe('lib/diagnostics public-API surface', () => {
  it('omits the relocated / deleted diagnostics-toggle symbols', async () => {
    const diagnostics = await import('@/lib/diagnostics')
    expect('setDiagnosticsEnabled' in diagnostics).toBe(false)
    expect('setDebugLevelEnabled' in diagnostics).toBe(false)
    expect('useDiagnosticsHydration' in diagnostics).toBe(false)
    expect('hydrateDiagnostics' in diagnostics).toBe(false)
  })

  it('still exposes the injected-gate + buffer infrastructure surface', async () => {
    const diagnostics = await import('@/lib/diagnostics')
    expect(typeof diagnostics.configureDiagnosticsGate).toBe('function')
    expect(typeof diagnostics.clearBuffers).toBe('function')
    expect(typeof diagnostics.logger).toBe('object')
  })

  it('exposes the log cap and both eviction marks', async () => {
    const diagnostics = await import('@/lib/diagnostics')
    expect(diagnostics.LOG_ENTRIES_CAP).toBe(500)
    expect(diagnostics.getDiagnosticsSnapshot().lastEvictedTurnCallAt).toBeNull()
    expect(diagnostics.getDiagnosticsSnapshot().lastEvictedTurnLogAt).toBeNull()
  })

  it('exposes the retained-body byte ceilings and their setter', async () => {
    const diagnostics = await import('@/lib/diagnostics')
    expect(diagnostics.HTTP_BODIES_BYTE_CEILING_DESKTOP).toBe(50 * 1024 * 1024)
    expect(diagnostics.HTTP_BODIES_BYTE_CEILING_NATIVE).toBe(20 * 1024 * 1024)
    expect(typeof diagnostics.setHttpBodyByteCeiling).toBe('function')
  })

  it('exposes the main-process ingest and the subsystem tuple, not the logger internals', async () => {
    const diagnostics = await import('@/lib/diagnostics')
    expect(typeof diagnostics.ingestMainLog).toBe('function')
    expect(diagnostics.LOG_SUBSYSTEMS).toContain('embedder')
    expect('emit' in diagnostics).toBe(false)
    expect('isGated' in diagnostics).toBe(false)
    expect('ALWAYS_RECORDED' in diagnostics).toBe(false)
  })
})

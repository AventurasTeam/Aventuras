import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { __resetDiagnosticsGate, configureDiagnosticsGate } from './gate'
import { holdGatedLogs, logger } from './logger'
import { diagnosticsStore } from './store'

describe('logger', () => {
  beforeEach(() => {
    diagnosticsStore.getState().__reset()
    __resetDiagnosticsGate()
  })
  afterEach(() => vi.restoreAllMocks())

  it('writes a LogEntry and mirrors to console when master is ON', () => {
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    logger.warn('provider.retry_succeeded', { attempt: 2 })
    const entries = diagnosticsStore.getState().logEntries
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      level: 'warn',
      kind: 'provider.retry_succeeded',
      fields: { attempt: 2 },
    })
    expect(typeof entries[0].id).toBe('string')
    expect(entries[0].actionId).toBeUndefined()
    expect(warnSpy).toHaveBeenCalled()
  })

  it('no-ops at every level when master is OFF', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    logger.error('pipeline.run_aborted', {})
    logger.warn('pipeline.recovered', {})
    expect(diagnosticsStore.getState().logEntries).toHaveLength(0)
    expect(errSpy).not.toHaveBeenCalled()
    expect(warnSpy).not.toHaveBeenCalled()
  })

  it('records app.unhandled_rejection when master is OFF, but nothing else', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    logger.error('app.unhandled_rejection', { error: 'boom' })
    logger.error('pipeline.run_aborted', {})
    const { logEntries } = diagnosticsStore.getState()
    expect(logEntries, 'only the bypassing kind is recorded').toHaveLength(1)
    expect(logEntries[0].kind).toBe('app.unhandled_rejection')
    expect(errSpy, 'the gated kind reached neither surface').toHaveBeenCalledTimes(1)
  })

  // Store write and console mirror bypass on the same condition: a bypassing kind
  // lands on both surfaces or neither. Per-surface asserts localize a regression.
  it.each([
    ['app.unhandled_rejection', 'error'],
    ['app.rejection_handled_late', 'warn'],
    ['app.rejection_tracker_unavailable', 'error'],
    ['bootstrap.app_settings_insert_failed', 'error'],
    ['bootstrap.app_settings_hydrate_failed', 'error'],
    ['bootstrap.settings_reset_failed', 'error'],
  ] as const)('mirrors %s to console when master is OFF', (kind, level) => {
    const spy = vi.spyOn(console, level).mockImplementation(() => {})
    logger[level](kind, { error: 'boom' })
    expect(diagnosticsStore.getState().logEntries, 'store entry').toHaveLength(1)
    expect(spy, 'console mirror').toHaveBeenCalledWith(kind, { error: 'boom' })
  })

  it('keeps every other bootstrap kind behind the gate', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    logger.error('bootstrap.recovery_failed', { error: 'boom' })
    logger.error('bootstrap.app_settings_normalize_failed', { error: 'boom' })
    expect(diagnosticsStore.getState().logEntries).toEqual([])
  })

  it('debug no-ops when debug_level is OFF, but warn/error emit', () => {
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
    vi.spyOn(console, 'debug').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    logger.debug('pipeline.recovered', {})
    expect(diagnosticsStore.getState().logEntries).toHaveLength(0)
    logger.warn('pipeline.recovered', {})
    expect(diagnosticsStore.getState().logEntries).toHaveLength(1)
  })

  it('debug emits when both master and debug_level are ON', () => {
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
    vi.spyOn(console, 'debug').mockImplementation(() => {})
    logger.debug('pipeline.recovered', { detail: 1 })
    expect(diagnosticsStore.getState().logEntries).toHaveLength(1)
  })

  describe('holdGatedLogs', () => {
    it('re-emits what the gate dropped during the hold through the gate as it reads on release', () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      vi.spyOn(console, 'debug').mockImplementation(() => {})
      vi.spyOn(Date, 'now').mockReturnValue(1_000)
      const release = holdGatedLogs()
      logger.error('pipeline.recovery_failed', { runId: 'r1' }, { actionId: 'a1' })
      logger.debug('pipeline.recovered', { runId: 'r2' })
      expect(diagnosticsStore.getState().logEntries).toEqual([])

      vi.spyOn(Date, 'now').mockReturnValue(2_000)
      configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
      release()

      expect(diagnosticsStore.getState().logEntries).toMatchObject([
        { kind: 'pipeline.recovery_failed', emittedAt: 1_000, actionId: 'a1' },
        { kind: 'pipeline.recovered', emittedAt: 1_000 },
      ])
    })

    it('records an always-recorded kind at once, never twice', () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const release = holdGatedLogs()
      logger.error('app.unhandled_rejection', { error: 'boom' })
      expect(diagnosticsStore.getState().logEntries).toHaveLength(1)

      release()

      expect(diagnosticsStore.getState().logEntries).toHaveLength(1)
    })

    it('drops a held entry the gate still drops on release, and holds nothing after it', () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const release = holdGatedLogs()
      logger.error('pipeline.recovery_failed', {})
      release()
      logger.error('pipeline.run_aborted', {})

      configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
      release()

      expect(diagnosticsStore.getState().logEntries).toEqual([])
    })
  })

  it('warns on a non-snake_case event name in a dev build', () => {
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    logger.warn('pipeline.phaseFailed', {}) // camelCase event name
    expect(warnSpy.mock.calls.some((c) => String(c[0]).includes('non-snake_case'))).toBe(true)
    expect(diagnosticsStore.getState().logEntries).toHaveLength(1)
  })

  it('ring buffer caps at 500 and evicts the first 100 when 600 emit through the logger', () => {
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (let i = 0; i < 600; i++) logger.warn('pipeline.recovered', { i })
    const { logEntries } = diagnosticsStore.getState()
    expect(logEntries).toHaveLength(500)
    expect(logEntries[0].fields.i).toBe(100) // first 100 emissions evicted
    expect(logEntries[499].fields.i).toBe(599)
  })
})

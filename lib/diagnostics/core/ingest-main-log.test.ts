import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MainLogRecord } from '@/types/native'

import { __resetDiagnosticsGate, configureDiagnosticsGate } from './gate'
import { ingestMainLog } from './ingest-main-log'
import { holdGatedLogs } from './logger'
import { diagnosticsStore } from './store'
import { __resetHttpCallKnownSecrets, registerProviderSecrets } from '../sinks/http-redaction'

const GATE_ON = { isEnabled: () => true, isDebugEnabled: () => true }
const DEBUG_OFF = { isEnabled: () => true, isDebugEnabled: () => false }
const SECRET = 'sk-main-process-secret'

function mainRecord(overrides: Partial<MainLogRecord> = {}): MainLogRecord {
  return {
    level: 'warn',
    kind: 'embedder.session_release_failed',
    fields: { dir: 'xenova--all-minilm-l6-v2', error: 'busy' },
    emittedAt: 1_000,
    ...overrides,
  }
}

// What the bridge can carry but the type rules out.
function malformed(overrides: Record<string, unknown>): MainLogRecord {
  return { ...mainRecord(), ...overrides } as unknown as MainLogRecord
}

function withCountedFields(record: MainLogRecord): { record: MainLogRecord; reads: () => number } {
  let reads = 0
  const { fields, ...rest } = record
  return {
    record: {
      ...rest,
      get fields() {
        reads += 1
        return fields
      },
    },
    reads: () => reads,
  }
}

const entries = () => diagnosticsStore.getState().logEntries

describe('ingestMainLog', () => {
  beforeEach(() => {
    diagnosticsStore.getState().__reset()
    __resetDiagnosticsGate()
    __resetHttpCallKnownSecrets()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'debug').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it("records main's entry stamped process: 'main', at main's time, with no action id", () => {
    configureDiagnosticsGate(GATE_ON)

    ingestMainLog(mainRecord())

    expect(entries()).toEqual([
      {
        id: expect.any(String),
        emittedAt: 1_000,
        level: 'warn',
        kind: 'embedder.session_release_failed',
        fields: { dir: 'xenova--all-minilm-l6-v2', error: 'busy', process: 'main' },
      },
    ])
    expect(entries()[0]).not.toHaveProperty('actionId')
    expect('rawKind' in entries()[0].fields).toBe(false)
    // Its mirror alone: a valid kind draws no invalid-kind warning.
    expect(console.warn).toHaveBeenCalledTimes(1)
    expect(console.warn).toHaveBeenCalledWith('embedder.session_release_failed', {
      dir: 'xenova--all-minilm-l6-v2',
      error: 'busy',
      process: 'main',
    })
  })

  it("stamps process last, over a field of main's own by that name", () => {
    configureDiagnosticsGate(GATE_ON)

    ingestMainLog(mainRecord({ fields: { process: 'renderer' } }))

    expect(entries()[0].fields).toEqual({ process: 'main' })
  })

  it('redacts a known secret in every string leaf, nested in objects and arrays', () => {
    configureDiagnosticsGate(GATE_ON)
    registerProviderSecrets({ apiKey: SECRET })

    ingestMainLog(
      mainRecord({
        fields: {
          error: `refused ${SECRET}`,
          detail: { attempts: [`first ${SECRET}`, 2, { echoed: SECRET }] },
          count: 3,
          ok: false,
          cause: null,
        },
      }),
    )

    expect(entries()[0].fields).toEqual({
      error: 'refused ***',
      detail: { attempts: ['first ***', 2, { echoed: '***' }] },
      count: 3,
      ok: false,
      cause: null,
      process: 'main',
    })
  })

  it('writes the fallback for a leaf the scrub throws on, and scrubs the rest', () => {
    configureDiagnosticsGate(GATE_ON)
    registerProviderSecrets({ apiKey: SECRET })
    // The scrub logs a URL it can't parse, so a throwing subscriber makes the scrub itself throw.
    const unsubscribe = diagnosticsStore.subscribe(() => {
      unsubscribe()
      throw new Error('subscriber failed')
    })

    ingestMainLog(mainRecord({ fields: { first: 'http://[', second: `refused ${SECRET}` } }))

    expect(entries().at(-1)?.fields).toEqual({
      first: '<unreportable rejection reason>',
      second: 'refused ***',
      process: 'main',
    })
  })

  it('records an unknown subsystem as app.main_log_invalid_kind with its raw kind, warning in dev', () => {
    configureDiagnosticsGate(GATE_ON)

    ingestMainLog(mainRecord({ level: 'error', kind: 'telemetry.sent', fields: { n: 1 } }))

    expect(entries()).toMatchObject([{ level: 'error', kind: 'app.main_log_invalid_kind' }])
    expect(entries()[0].fields).toEqual({ n: 1, rawKind: 'telemetry.sent', process: 'main' })
    expect(console.warn).toHaveBeenCalledTimes(1)
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('"telemetry.sent"'))
  })

  it("reads a kind's subsystem up to its first dot", () => {
    configureDiagnosticsGate(GATE_ON)

    ingestMainLog(mainRecord({ kind: 'embedder.cache.evicted', fields: { n: 1 } }))

    expect(entries()).toHaveLength(1)
    expect(entries()[0].kind).toBe('embedder.cache.evicted')
    expect(entries()[0].fields).toEqual({ n: 1, process: 'main' })
  })

  it("stamps an invalid record's raw kind over a field of main's own by that name", () => {
    configureDiagnosticsGate(GATE_ON)

    ingestMainLog(mainRecord({ kind: 'telemetry.sent', fields: { rawKind: 'app.started' } }))

    expect(entries()[0].fields).toEqual({ rawKind: 'telemetry.sent', process: 'main' })
  })

  it('says nothing about an invalid kind on the console of a release build', async () => {
    vi.stubGlobal('__DEV__', false)
    vi.resetModules()
    const release = await import('./ingest-main-log')

    release.ingestMainLog(mainRecord({ kind: 'telemetry.sent' }))

    expect(console.warn).not.toHaveBeenCalled()
  })

  it('redacts a known secret in the raw kind of an invalid record', () => {
    configureDiagnosticsGate(GATE_ON)
    registerProviderSecrets({ apiKey: SECRET })

    ingestMainLog(mainRecord({ kind: `telemetry.${SECRET}`, fields: {} }))

    expect(entries()[0].fields).toEqual({ rawKind: 'telemetry.***', process: 'main' })
  })

  it('redacts a known secret in the raw kind its dev warning prints', () => {
    registerProviderSecrets({ apiKey: SECRET })

    ingestMainLog(mainRecord({ kind: `telemetry.${SECRET}` }))

    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('"telemetry.***"'))
  })

  it('drops a gated record without reading its fields, while app.unhandled_rejection still lands', () => {
    const gated = withCountedFields(mainRecord())
    ingestMainLog(gated.record)
    expect(gated.reads()).toBe(0)
    expect(entries()).toEqual([])

    ingestMainLog(
      mainRecord({
        level: 'error',
        kind: 'app.unhandled_rejection',
        fields: { error: 'Error: boom', id: 'main:0' },
      }),
    )
    expect(entries()).toMatchObject([
      {
        level: 'error',
        kind: 'app.unhandled_rejection',
        fields: { error: 'Error: boom', id: 'main:0', process: 'main' },
      },
    ])
  })

  it('does not hold a dropped record for a later release', () => {
    const release = holdGatedLogs()
    ingestMainLog(mainRecord())

    configureDiagnosticsGate(GATE_ON)
    release()

    expect(entries()).toEqual([])
  })

  it('drops an invalid kind with the gate off, also without reading its fields', () => {
    const gated = withCountedFields(malformed({ kind: 'telemetry.sent' }))

    ingestMainLog(gated.record)

    expect(gated.reads()).toBe(0)
    expect(entries()).toEqual([])
  })

  it('needs the debug gate for a debug record', () => {
    configureDiagnosticsGate(DEBUG_OFF)
    const dropped = withCountedFields(mainRecord({ level: 'debug' }))
    ingestMainLog(dropped.record)
    expect(dropped.reads()).toBe(0)
    expect(entries()).toEqual([])

    configureDiagnosticsGate(GATE_ON)
    ingestMainLog(mainRecord({ level: 'debug' }))
    expect(entries()).toMatchObject([{ level: 'debug', kind: 'embedder.session_release_failed' }])
  })

  describe('a record the type rules out', () => {
    beforeEach(() => {
      configureDiagnosticsGate(GATE_ON)
    })

    it.each([
      ['null', null],
      ['an array', ['busy', 2]],
      ['a string', 'busy'],
      ['a number', 7],
    ] as const)('treats %s fields as empty', (_label, fields) => {
      ingestMainLog(malformed({ fields }))

      expect(entries()).toHaveLength(1)
      expect(entries()[0].fields).toEqual({ process: 'main' })
    })

    it.each([
      ['a number', 42, '42'],
      ['undefined', undefined, 'undefined'],
      ['an object', { kind: 'app.started' }, '[object Object]'],
      ['a dotless kind', 'app', 'app'],
      ['a dotless kind one letter past a subsystem', 'apps', 'apps'],
      ['an empty subsystem', '.started', '.started'],
    ] as const)(
      'records %s as app.main_log_invalid_kind with its raw kind',
      (_label, kind, rawKind) => {
        ingestMainLog(malformed({ kind, fields: {} }))

        expect(entries()).toHaveLength(1)
        expect(entries()[0].kind).toBe('app.main_log_invalid_kind')
        expect(entries()[0].fields).toEqual({ rawKind, process: 'main' })
      },
    )

    it('records a kind String() cannot convert with the unreportable fallback, without throwing', () => {
      expect(() =>
        ingestMainLog(malformed({ kind: Object.create(null), fields: {} })),
      ).not.toThrow()

      expect(entries()[0].kind).toBe('app.main_log_invalid_kind')
      expect(entries()[0].fields).toEqual({
        rawKind: '<unreportable rejection reason>',
        process: 'main',
      })
    })

    it.each([
      ['NaN', Number.NaN],
      ['Infinity', Number.POSITIVE_INFINITY],
      ['missing', undefined],
      ['a numeric string', '1000'],
    ] as const)('stamps the time of ingest for a %s emittedAt', (_label, emittedAt) => {
      vi.spyOn(Date, 'now').mockReturnValue(7_777)

      ingestMainLog(malformed({ emittedAt }))

      expect(entries()[0].emittedAt).toBe(7_777)
    })

    it.each([
      ['an unknown level', 'info'],
      ['a missing level', undefined],
      ['a non-string level', 2],
    ] as const)('records %s at error', (_label, level) => {
      ingestMainLog(malformed({ level }))

      expect(entries()).toHaveLength(1)
      expect(entries()[0].level).toBe('error')
    })

    it('replaces a cycle in fields instead of overflowing', () => {
      const fields: Record<string, unknown> = { name: 'loop' }
      fields.self = fields

      ingestMainLog(mainRecord({ fields }))

      expect(entries()[0].fields).toEqual({ name: 'loop', self: '[Circular]', process: 'main' })
    })

    it('replaces an array that holds itself instead of overflowing', () => {
      const list: unknown[] = ['first']
      list.push(list)

      ingestMainLog(mainRecord({ fields: { list } }))

      expect(entries()[0].fields).toEqual({ list: ['first', '[Circular]'], process: 'main' })
    })

    it('copies a value referenced twice both times, since sharing is no cycle', () => {
      const shared = { dir: 'model' }

      ingestMainLog(mainRecord({ fields: { first: shared, second: [shared, shared] } }))

      expect(entries()[0].fields).toEqual({
        first: { dir: 'model' },
        second: [{ dir: 'model' }, { dir: 'model' }],
        process: 'main',
      })
    })
  })
})

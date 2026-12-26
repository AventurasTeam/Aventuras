import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'

import { __resetDiagnosticsGate, configureDiagnosticsGate } from './gate'
import { logger } from './logger'
import { clearBuffers, diagnosticsStore, getDiagnosticsSnapshot } from './store'
import { allowSubscriberFaults } from '../__tests__/subscriber-faults'
import { HTTP_BODIES_BYTE_CEILING_DESKTOP, setHttpBodyByteCeiling } from '../sinks/http-body-bytes'
import { httpCallSink } from '../sinks/http-call-sink'
import { turnCaptureSink } from '../sinks/turn-capture-sink'
import type { HttpCall, LogEntry, TurnCapture } from '../types'

beforeEach(() => diagnosticsStore.getState().__reset())

const log: LogEntry = {
  id: 'l1',
  emittedAt: 1,
  level: 'warn',
  kind: 'pipeline.run_aborted',
  fields: {},
}
const call: HttpCall = {
  id: 'c1',
  startedAt: 1,
  method: 'POST',
  url: 'x',
  requestHeaders: {},
  state: 'in_flight',
}
const turn: TurnCapture = {
  actionId: 'a1',
  kind: 'per-turn',
  branchId: 'b1',
  startedAt: 1,
  phaseEvents: [],
}

function entry(i: number): LogEntry {
  return { id: String(i), emittedAt: i, level: 'warn', kind: 'pipeline.run_aborted', fields: { i } }
}

describe('diagnostics store buffers', () => {
  it('pushLog appends entries', () => {
    diagnosticsStore.getState().pushLog(log)
    expect(getDiagnosticsSnapshot().logEntries).toHaveLength(1)
  })

  it('evicts logEntries FIFO at cap 500', () => {
    for (let i = 0; i < 501; i++) diagnosticsStore.getState().pushLog(entry(i))
    const { logEntries } = getDiagnosticsSnapshot()
    expect(logEntries).toHaveLength(500)
    expect(logEntries[0].id).toBe('1') // entry 0 evicted
    expect(logEntries[499].id).toBe('500')
  })

  it('clearBuffers empties all three slices', () => {
    diagnosticsStore.getState().pushLog(log)
    diagnosticsStore.setState({ httpCalls: [call], turnCaptures: [turn] })
    clearBuffers()
    const after = getDiagnosticsSnapshot()
    expect(after.logEntries).toEqual([])
    expect(after.httpCalls).toEqual([])
    expect(after.turnCaptures).toEqual([])
  })

  // Gated by pnpm typecheck, not by the run.
  it('hands out slices a reader can not edit in place', () => {
    const snapshot = getDiagnosticsSnapshot()
    expectTypeOf(snapshot.logEntries).not.toExtend<unknown[]>()
    expectTypeOf(snapshot.httpCalls).not.toExtend<unknown[]>()
    expectTypeOf(snapshot.turnCaptures).not.toExtend<unknown[]>()
    expectTypeOf(turn.phaseEvents).not.toExtend<unknown[]>()
  })
})

describe('lastEvictedTurnCallAt', () => {
  it('starts null', () => {
    expect(diagnosticsStore.getInitialState().lastEvictedTurnCallAt).toBeNull()
    expect(getDiagnosticsSnapshot().lastEvictedTurnCallAt).toBeNull()
  })

  it('reads through getDiagnosticsSnapshot', () => {
    diagnosticsStore.setState({ lastEvictedTurnCallAt: 1_234 })
    expect(getDiagnosticsSnapshot().lastEvictedTurnCallAt).toBe(1_234)
  })

  it('is reset to null by clearBuffers', () => {
    diagnosticsStore.setState({ lastEvictedTurnCallAt: 1_234 })
    clearBuffers()
    expect(getDiagnosticsSnapshot().lastEvictedTurnCallAt).toBeNull()
  })

  it('is reset to null by __reset', () => {
    diagnosticsStore.setState({ lastEvictedTurnCallAt: 1_234 })
    diagnosticsStore.getState().__reset()
    expect(getDiagnosticsSnapshot().lastEvictedTurnCallAt).toBeNull()
  })
})

describe('lastEvictedTurnLogAt', () => {
  const mark = () => getDiagnosticsSnapshot().lastEvictedTurnLogAt

  function push(emittedAt: number, actionId?: string): void {
    diagnosticsStore
      .getState()
      .pushLog({ ...entry(emittedAt), ...(actionId === undefined ? {} : { actionId }) })
  }

  /** Lines with no run, up to the cap, so that the next push drops the oldest arrival. */
  function fill(): void {
    while (getDiagnosticsSnapshot().logEntries.length < 500) push(9_000)
  }

  it('starts null', () => {
    expect(diagnosticsStore.getInitialState().lastEvictedTurnLogAt).toBeNull()
    expect(mark()).toBeNull()
  })

  it("rises to a dropped line's time, and never falls for one that arrived late", () => {
    push(1_000, 'act_1')
    push(3_000, 'act_1')
    push(2_000, 'act_2')
    fill()
    expect(mark(), 'nothing dropped yet').toBeNull()

    push(9_000)
    expect(mark()).toBe(1_000)
    push(9_000)
    expect(mark()).toBe(3_000)
    push(9_000)
    expect(mark()).toBe(3_000)
  })

  it('moves for no line without a run', () => {
    push(5_000)
    push(2_000, 'act_1')
    fill()

    push(9_000)
    expect(mark()).toBeNull()
    push(9_000)
    expect(mark()).toBe(2_000)
    push(9_000)
    expect(mark(), 'a dropped 9,000 with no run').toBe(2_000)
  })

  it.each([
    ['clearBuffers', () => clearBuffers()],
    ['__reset', () => diagnosticsStore.getState().__reset()],
  ])('is reset to null by %s', (_, reset) => {
    diagnosticsStore.setState({ lastEvictedTurnLogAt: 1_234 })
    expect(mark()).toBe(1_234)
    reset()
    expect(mark()).toBeNull()
  })
})

describe('a subscriber', () => {
  it('hears the state before the write as well as the one after', () => {
    const seen: [now: number, before: number][] = []
    const unsubscribe = diagnosticsStore.subscribe((state, previous) =>
      seen.push([state.logEntries.length, previous.logEntries.length]),
    )
    diagnosticsStore.getState().pushLog(log)
    unsubscribe()
    expect(seen).toEqual([[1, 0]])
  })
})

describe('a subscriber that throws', () => {
  const unsubscribes: (() => void)[] = []
  let now = 0

  function subscribe(listener: () => void): () => void {
    const unsubscribe = diagnosticsStore.subscribe(listener)
    unsubscribes.push(unsubscribe)
    return unsubscribe
  }

  function throwing(message = 'render fault'): () => void {
    return () => {
      throw new Error(message)
    }
  }

  beforeEach(() => {
    allowSubscriberFaults()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
    // The guard's clock outlives a test, so each one starts long after the last fault.
    now += 60_000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    for (const unsubscribe of unsubscribes.splice(0)) unsubscribe()
    setHttpBodyByteCeiling(HTTP_BODIES_BYTE_CEILING_DESKTOP)
    vi.restoreAllMocks()
    __resetDiagnosticsGate()
  })

  function beginCall(): string {
    return httpCallSink.beginCall({
      method: 'POST',
      url: 'https://example.test/v1/chat',
      requestHeaders: {},
      requestBody: 'ask',
    })
  }

  it('leaves beginCall returning its id, with the row stored', () => {
    subscribe(throwing())
    let id: string | undefined
    expect(() => {
      id = beginCall()
    }).not.toThrow()
    expect(getDiagnosticsSnapshot().httpCalls).toMatchObject([{ id, state: 'in_flight' }])
  })

  it('leaves completeCall returning, with the row completed', () => {
    const id = beginCall()
    subscribe(throwing())
    expect(() =>
      httpCallSink.completeCall(id, { status: 200, responseHeaders: {}, responseBody: 'answer' }),
    ).not.toThrow()
    expect(getDiagnosticsSnapshot().httpCalls).toMatchObject([
      { state: 'completed', status: 200, responseBody: 'answer' },
    ])
  })

  it('leaves the capture sink returning, with the turn stored', () => {
    subscribe(throwing())
    expect(() => {
      turnCaptureSink.beginTurn({ actionId: 'a1', kind: 'per-turn', branchId: 'b1' })
      turnCaptureSink.endTurn('a1', 'completed')
    }).not.toThrow()
    expect(getDiagnosticsSnapshot().turnCaptures).toMatchObject([
      { actionId: 'a1', outcome: 'completed' },
    ])
  })

  it('leaves a logger call returning, with the line stored and mirrored', () => {
    subscribe(throwing())
    expect(() => logger.warn('provider.retry_succeeded', { attempt: 2 })).not.toThrow()
    expect(getDiagnosticsSnapshot().logEntries).toMatchObject([
      { kind: 'provider.retry_succeeded', fields: { attempt: 2 } },
    ])
    expect(console.warn).toHaveBeenCalledWith('provider.retry_succeeded', { attempt: 2 })
  })

  it('leaves a lowered byte ceiling applied', () => {
    const id = beginCall()
    httpCallSink.completeCall(id, { status: 200, responseHeaders: {}, responseBody: 'answer' })
    subscribe(throwing())
    expect(() => setHttpBodyByteCeiling(1)).not.toThrow()
    expect(getDiagnosticsSnapshot().httpCalls).toMatchObject([{ bodiesEvicted: true }])
  })

  it('leaves clearBuffers clearing', () => {
    diagnosticsStore.setState({ httpCalls: [call], logEntries: [log], turnCaptures: [turn] })
    subscribe(throwing())
    expect(() => clearBuffers()).not.toThrow()
    expect(getDiagnosticsSnapshot()).toEqual({
      httpCalls: [],
      logEntries: [],
      turnCaptures: [],
      lastEvictedTurnCallAt: null,
      lastEvictedTurnLogAt: null,
    })
  })

  it('does not keep the subscribers after it from the write', () => {
    subscribe(throwing())
    const seen: number[] = []
    subscribe(() => seen.push(getDiagnosticsSnapshot().logEntries.length))
    expect(() => diagnosticsStore.getState().pushLog(log)).not.toThrow()
    expect(seen).toEqual([1])
  })

  it('hears the next write, and none after it unsubscribes', () => {
    const heard = vi.fn(throwing())
    const unsubscribe = subscribe(heard)
    expect(() => diagnosticsStore.getState().pushLog(log)).not.toThrow()
    diagnosticsStore.getState().pushLog(log)
    unsubscribe()
    diagnosticsStore.getState().pushLog(log)
    expect(heard).toHaveBeenCalledTimes(2)
  })

  it('is reported once a burst, which ends after a second with no fault', () => {
    subscribe(throwing('first'))
    subscribe(throwing('second'))
    const push = () => diagnosticsStore.getState().pushLog(log)

    expect(push).not.toThrow()
    expect(console.error).toHaveBeenCalledTimes(1)
    expect(console.error).toHaveBeenCalledWith(
      '[diagnostics] a store subscriber threw and missed an update:',
      expect.objectContaining({ message: 'first' }),
    )

    for (let i = 0; i < 3; i++) {
      now += 999
      push()
    }
    expect(console.error, 'each fault within a second of the last').toHaveBeenCalledTimes(1)

    now += 1_000
    push()
    expect(console.error, 'a fault after a quiet second').toHaveBeenCalledTimes(2)
  })

  it('stays contained when console.error throws', () => {
    vi.mocked(console.error).mockImplementation(throwing('no console'))
    subscribe(throwing())
    expect(() => diagnosticsStore.getState().pushLog(log)).not.toThrow()
    expect(console.error).toHaveBeenCalledTimes(1)
  })

  it('is reported once when console.error itself writes to the store', () => {
    vi.mocked(console.error).mockImplementation(() => diagnosticsStore.getState().pushLog(log))
    subscribe(throwing())
    expect(() => diagnosticsStore.getState().pushLog(log)).not.toThrow()
    expect(console.error).toHaveBeenCalledTimes(1)
    expect(getDiagnosticsSnapshot().logEntries).toHaveLength(2)
  })
})

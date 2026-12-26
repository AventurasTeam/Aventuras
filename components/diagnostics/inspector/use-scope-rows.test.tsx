// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import {
  __resetDiagnosticsGate,
  clearBuffers,
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
  httpCallSink,
  logger,
  type LogKind,
  type TurnCapture,
} from '@/lib/diagnostics'

import type { Turn, TurnsScope } from './group-turns'
import { useScopeRows } from './use-scope-rows'
import { atTime, T0 } from '../stories/at-time'
import { storyRun } from '../stories/turn-fixtures'

vi.mock('@/hooks/use-is-route-focused', () => ({ useIsRouteFocused: () => true }))

const REPLY = storyRun({ actionId: 'act_aaaaaa01', startedAt: T0, anchorEntryId: 'entry_47' })
const PASS = storyRun({ actionId: 'act_bbbbbb02', startedAt: T0, anchorEntryId: 'entry_47' })
const ELSEWHERE = 'act_ffffff09'

const TURN: Turn = {
  key: 'br_main:entry_47',
  branchId: 'br_main',
  anchorEntryId: 'entry_47',
  runs: [REPLY, PASS],
}
const TURN_SCOPE: TurnsScope = { kind: 'turn', turn: TURN }
const runScope = (run: TurnCapture): TurnsScope => ({ kind: 'run', turn: TURN, run })

function beginCall(actionId: string | undefined, after: number): string {
  return atTime(T0 + after, () =>
    httpCallSink.beginCall({
      method: 'GET',
      url: 'https://api.example.com/v1/models',
      requestHeaders: {},
      ...(actionId === undefined ? {} : { actionId }),
    }),
  )
}

function warn(kind: LogKind, actionId: string | undefined, after: number): string {
  atTime(T0 + after, () => logger.warn(kind, {}, actionId === undefined ? undefined : { actionId }))
  return getDiagnosticsSnapshot().logEntries.at(-1)!.id
}

const idsOf = (rows: readonly { id: string }[]) => rows.map((row) => row.id)

beforeEach(() => {
  configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
  clearBuffers()
})

afterEach(() => {
  cleanup()
  clearBuffers()
  __resetDiagnosticsGate()
})

it("gives a run its own rows and a turn all its runs' rows, newest first", () => {
  const early = beginCall(REPLY.actionId, 10)
  const passed = beginCall(PASS.actionId, 20)
  const late = beginCall(REPLY.actionId, 30)
  beginCall(ELSEWHERE, 40)
  beginCall(undefined, 50)
  const cut = warn('provider.reply_cut_off', REPLY.actionId, 10)
  const clamped = warn('classifier.delta_clamped', PASS.actionId, 20)
  warn('app.unrelated_line', undefined, 30)

  const { result, rerender } = renderHook(({ scope }) => useScopeRows(scope), {
    initialProps: { scope: TURN_SCOPE as TurnsScope },
  })
  expect(idsOf(result.current.calls)).toEqual([late, passed, early])
  expect(idsOf(result.current.logs)).toEqual([clamped, cut])

  rerender({ scope: runScope(REPLY) })
  expect(idsOf(result.current.calls)).toEqual([late, early])
  expect(idsOf(result.current.logs)).toEqual([cut])
})

it('puts a row that landed late in its place by time', () => {
  const [second, first] = [beginCall(REPLY.actionId, 20), beginCall(REPLY.actionId, 10)]
  const later = warn('provider.reply_cut_off', REPLY.actionId, 20)
  const earlier = warn('provider.retry_scheduled', REPLY.actionId, 10)
  const { result } = renderHook(() => useScopeRows(runScope(REPLY)))
  expect(idsOf(result.current.calls)).toEqual([second, first])
  expect(idsOf(result.current.logs)).toEqual([later, earlier])
})

it('keeps each array while its own rows are the same', () => {
  const id = beginCall(REPLY.actionId, 10)
  warn('provider.reply_cut_off', REPLY.actionId, 10)
  // A fresh scope each render, as grouping gives.
  const { result, rerender } = renderHook(() => useScopeRows({ ...runScope(REPLY) }))
  const before = result.current

  act(() => {
    warn('app.unrelated_line', undefined, 20)
    beginCall(ELSEWHERE, 20)
  })
  rerender()
  expect(result.current.calls).toBe(before.calls)
  expect(result.current.logs).toBe(before.logs)

  act(() => void warn('provider.retry_scheduled', REPLY.actionId, 30))
  expect(result.current.logs).toHaveLength(2)
  expect(result.current.calls).toBe(before.calls)

  act(() => httpCallSink.completeCall(id, { status: 200, responseHeaders: {} }))
  expect(result.current.calls).not.toBe(before.calls)
  expect(result.current.calls[0]).toMatchObject({ id, state: 'completed' })
})

it('gives up rows that leave from the old end of each array', () => {
  beginCall(PASS.actionId, 10)
  warn('classifier.delta_clamped', PASS.actionId, 10)
  const call = beginCall(REPLY.actionId, 20)
  const line = warn('provider.reply_cut_off', REPLY.actionId, 20)
  const { result, rerender } = renderHook(({ scope }) => useScopeRows(scope), {
    initialProps: { scope: TURN_SCOPE as TurnsScope },
  })

  rerender({ scope: runScope(REPLY) })
  expect(idsOf(result.current.calls)).toEqual([call])
  expect(idsOf(result.current.logs)).toEqual([line])
})

/** How often `field` of a resident row is read from here on: the filter and the sort each read one. */
function countReads(row: object, field: 'actionId' | 'startedAt' | 'emittedAt'): () => number {
  const value: unknown = Reflect.get(row, field)
  let reads = 0
  Object.defineProperty(row, field, {
    enumerable: true,
    get: () => {
      reads += 1
      return value
    },
  })
  return () => reads
}

it('filters and sorts once for a burst of writes, however many they are', () => {
  beginCall(REPLY.actionId, 10)
  beginCall(REPLY.actionId, 20)
  warn('provider.reply_cut_off', REPLY.actionId, 10)
  warn('provider.retry_scheduled', REPLY.actionId, 20)
  // A fresh scope each render, as grouping gives.
  const { rerender } = renderHook(() => useScopeRows({ ...runScope(REPLY) }))
  const [call] = getDiagnosticsSnapshot().httpCalls
  const [line] = getDiagnosticsSnapshot().logEntries
  const counts = [
    countReads(call!, 'actionId'),
    countReads(call!, 'startedAt'),
    countReads(line!, 'actionId'),
    countReads(line!, 'emittedAt'),
  ]

  act(() => {
    for (let at = 0; at < 40; at += 1) {
      beginCall(ELSEWHERE, 30 + at)
      warn('app.unrelated_line', undefined, 30 + at)
    }
  })
  expect(counts.map((reads) => reads())).toEqual([1, 1, 1, 1])

  // New runs of the same ids are no work: the buffers are the ones already read.
  rerender()
  expect(counts.map((reads) => reads())).toEqual([1, 1, 1, 1])
})

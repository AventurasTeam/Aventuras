import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { turnCaptureSink } from './turn-capture-sink'
import { __resetDiagnosticsGate, configureDiagnosticsGate } from '../core/gate'
import { diagnosticsStore } from '../core/store'
import type { PhaseEvent, TurnCapture, TurnCaptureSummary } from '../types'

beforeEach(() => __resetDiagnosticsGate())
afterEach(() => diagnosticsStore.getState().__reset())

function enable() {
  configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
}

describe('turnCaptureSink', () => {
  it('begins, appends phase events, finalizes', () => {
    enable()
    turnCaptureSink.beginTurn({ actionId: 'act_1', kind: 'per-turn', branchId: 'b1' })
    turnCaptureSink.appendPhaseEvent('act_1', { phase: 'synthetic', kind: 'enter', at: 1 })
    turnCaptureSink.appendPhaseEvent('act_1', {
      phase: 'synthetic',
      kind: 'exit',
      at: 2,
      durationMs: 1,
    })
    turnCaptureSink.endTurn('act_1', 'completed')
    const [t] = diagnosticsStore.getState().turnCaptures
    expect(t.kind).toBe('per-turn')
    expect(t.outcome).toBe('completed')
    expect(t.phaseEvents).toHaveLength(2)
    expect(t.endedAt).toBeDefined()
  })

  it('recordTargetEntry sets both targetEntryId and anchorEntryId', () => {
    enable()
    turnCaptureSink.beginTurn({ actionId: 'act_t', kind: 'per-turn', branchId: 'b1' })
    turnCaptureSink.recordTargetEntry('act_t', 'entry_9')
    const [t] = diagnosticsStore.getState().turnCaptures
    expect(t.targetEntryId).toBe('entry_9')
    expect(t.anchorEntryId).toBe('entry_9')
  })

  it('beginTurn carries a passed anchorEntryId for a background run', () => {
    enable()
    turnCaptureSink.beginTurn({
      actionId: 'act_bg',
      kind: 'periodic-classifier',
      branchId: 'b1',
      anchorEntryId: 'head_entry',
    })
    const [t] = diagnosticsStore.getState().turnCaptures
    expect(t.anchorEntryId).toBe('head_entry')
    expect(t.targetEntryId).toBeUndefined()
  })

  it('evicts the oldest FINALIZED turn at cap, protecting in-flight', () => {
    enable()
    // 100 finalized + push beyond, but keep two in-flight in the oldest slots
    turnCaptureSink.beginTurn({ actionId: 'inflight_a', kind: 'per-turn', branchId: 'b1' }) // never ended
    turnCaptureSink.beginTurn({ actionId: 'inflight_b', kind: 'per-turn', branchId: 'b1' }) // never ended
    for (let i = 0; i < 98; i++) {
      turnCaptureSink.beginTurn({ actionId: `done_${i}`, kind: 'per-turn', branchId: 'b1' })
      turnCaptureSink.endTurn(`done_${i}`, 'completed')
    }
    // buffer now at 100. One more finalized turn forces an eviction.
    turnCaptureSink.beginTurn({ actionId: 'done_new', kind: 'per-turn', branchId: 'b1' })
    turnCaptureSink.endTurn('done_new', 'completed')

    const ids = diagnosticsStore.getState().turnCaptures.map((t) => t.actionId)
    expect(ids).toContain('inflight_a') // protected
    expect(ids).toContain('inflight_b') // protected
    expect(ids).not.toContain('done_0') // oldest finalized evicted
    expect(ids).toContain('done_new')
    expect(ids.length).toBe(100)
  })
})

describe('turnCaptureSink.endTurn', () => {
  it("keeps no reason of an earlier end on a run that then ends 'completed'", () => {
    enable()
    turnCaptureSink.beginTurn({ actionId: 'act_1', kind: 'per-turn', branchId: 'b1' })
    turnCaptureSink.endTurn('act_1', 'failed', 'unwound')
    expect(diagnosticsStore.getState().turnCaptures[0].outcomeReason).toBe('unwound')

    turnCaptureSink.endTurn('act_1', 'completed')

    const [t] = diagnosticsStore.getState().turnCaptures
    expect(t.outcome).toBe('completed')
    expect(t).not.toHaveProperty('outcomeReason')
  })

  // Gated by pnpm typecheck, not by the run: each line must stay a type error.
  it('refuses an end that contradicts its outcome', () => {
    const open = { actionId: 'a1', kind: 'per-turn', branchId: 'b1', startedAt: 1, phaseEvents: [] }
    const legal: TurnCapture[] = [
      open,
      { ...open, endedAt: 2, outcome: 'completed' },
      { ...open, endedAt: 2, outcome: 'aborted', outcomeReason: 'user-cancel' },
    ]
    const refused: TurnCapture[] = [
      // @ts-expect-error an open run has no outcome
      { ...open, outcome: 'completed' },
      // @ts-expect-error an ended run has one
      { ...open, endedAt: 2 },
      // @ts-expect-error a failed run says why
      { ...open, endedAt: 2, outcome: 'failed' },
      // @ts-expect-error a completed run has no reason
      { ...open, endedAt: 2, outcome: 'completed', outcomeReason: 'user-cancel' },
    ]
    // @ts-expect-error an aborted run says why
    turnCaptureSink.endTurn('a1', 'aborted')
    // @ts-expect-error a completed run has no reason
    turnCaptureSink.endTurn('a1', 'completed', 'user-cancel')

    expect(legal).toHaveLength(3)
    expect(refused).toHaveLength(4)
  })
})

// Gated by pnpm typecheck, not by the run: each line must stay a type error.
describe('PhaseEvent', () => {
  it('has a duration on an exit and none on an enter', () => {
    const refused: PhaseEvent[] = [
      // @ts-expect-error an exit is timed
      { phase: 'pre', kind: 'exit', at: 2 },
      // @ts-expect-error an enter has nothing to time yet
      { phase: 'pre', kind: 'enter', at: 1, durationMs: 1 },
    ]
    expect(refused).toHaveLength(2)
  })
})

describe('turnCaptureSink.recordSummary', () => {
  it("replaces a resident capture's summary whole and touches no other capture", () => {
    enable()
    turnCaptureSink.beginTurn({ actionId: 'act_close', kind: 'chapter-close', branchId: 'b1' })
    turnCaptureSink.beginTurn({ actionId: 'act_other', kind: 'per-turn', branchId: 'b1' })

    turnCaptureSink.recordSummary('act_close', {
      kind: 'chapter-close',
      chapterId: 'chap_1',
      sequenceNumber: 3,
      rerun: true,
    })
    turnCaptureSink.recordSummary('act_close', { kind: 'chapter-close', chapterId: 'chap_2' })

    const [close, other] = diagnosticsStore.getState().turnCaptures
    expect(close.summary).toStrictEqual({ kind: 'chapter-close', chapterId: 'chap_2' })
    expect(other).not.toHaveProperty('summary')
  })

  it('does nothing for an action id no capture holds', () => {
    enable()
    turnCaptureSink.beginTurn({ actionId: 'act_pass', kind: 'periodic-classifier', branchId: 'b1' })
    const before = diagnosticsStore.getState().turnCaptures

    turnCaptureSink.recordSummary('act_unknown', {
      kind: 'periodic-classifier',
      fromPosition: 4,
      toPosition: 9,
    })

    expect(diagnosticsStore.getState().turnCaptures).toBe(before)
    expect(before[0]).not.toHaveProperty('summary')
  })

  it('does nothing with the gate off from the start, where beginTurn recorded no capture', () => {
    turnCaptureSink.beginTurn({
      actionId: 'act_refresh',
      kind: 'suggestion-refresh',
      branchId: 'b1',
    })

    turnCaptureSink.recordSummary('act_refresh', {
      kind: 'suggestion-refresh',
      targetEntryId: 'e1',
    })

    expect(diagnosticsStore.getState().turnCaptures).toEqual([])
  })

  it.each<TurnCaptureSummary>([
    { kind: 'chapter-close', chapterId: 'chap_1' },
    { kind: 'chapter-summary-regen', chapterId: 'chap_1', sequenceNumber: 2 },
    { kind: 'periodic-classifier', fromPosition: 4, toPosition: 9 },
    { kind: 'suggestion-refresh', targetEntryId: 'e9' },
    { kind: 'translation-retry', targetTable: 'story_entries', targetId: 'e9' },
  ])('stores a $kind summary as given', (summary) => {
    enable()
    turnCaptureSink.beginTurn({ actionId: 'act_1', kind: summary.kind, branchId: 'b1' })

    turnCaptureSink.recordSummary('act_1', summary)

    expect(diagnosticsStore.getState().turnCaptures[0].summary).toStrictEqual(summary)
  })

  // Gated by pnpm typecheck, not by the run: each line must stay a type error.
  it('refuses a summary missing a field its kind requires', () => {
    const refused: TurnCaptureSummary[] = [
      // @ts-expect-error a fresh close names its chapter
      { kind: 'chapter-close' },
      // @ts-expect-error a re-run knows its chapter's number
      { kind: 'chapter-close', chapterId: 'chap_1', rerun: true },
      // @ts-expect-error a fresh close leaves `rerun` out
      { kind: 'chapter-close', chapterId: 'chap_1', sequenceNumber: 2, rerun: false },
      // @ts-expect-error a regen names its chapter
      { kind: 'chapter-summary-regen', sequenceNumber: 2 },
      // @ts-expect-error a regen always knows its chapter's number
      { kind: 'chapter-summary-regen', chapterId: 'chap_1' },
      // @ts-expect-error a pass names both ends of its window
      { kind: 'periodic-classifier', fromPosition: 4 },
      // @ts-expect-error a pass names where its window starts
      { kind: 'periodic-classifier', toPosition: 9 },
      // @ts-expect-error a refresh names its entry
      { kind: 'suggestion-refresh' },
      // @ts-expect-error a retry names its row
      { kind: 'translation-retry', targetTable: 'story_entries' },
      // @ts-expect-error a retry names its row's table
      { kind: 'translation-retry', targetId: 'e9' },
    ]
    expect(refused).toHaveLength(10)
  })
})

import { isDiagnosticsEnabled } from '../core/gate'
import { logger } from '../core/logger'
import { diagnosticsStore } from '../core/store'
import type { PhaseEvent, TurnCapture, TurnCaptureSummary } from '../types'

const TURN_CAPTURES_CAP = 100

type TurnEndArgs =
  | [outcome: 'completed', reason?: undefined]
  | [outcome: 'aborted' | 'failed', reason: string]

function update(actionId: string, fn: (t: TurnCapture) => TurnCapture): void {
  diagnosticsStore.setState((state) => {
    const idx = state.turnCaptures.findIndex((t) => t.actionId === actionId)
    if (idx === -1) return {}
    const next = [...state.turnCaptures]
    next[idx] = fn(next[idx])
    return { turnCaptures: next }
  })
}

export const turnCaptureSink = {
  beginTurn(args: {
    actionId: string
    kind: string
    branchId: string
    anchorEntryId?: string
  }): void {
    if (!isDiagnosticsEnabled()) return
    diagnosticsStore.setState((state) => {
      const row: TurnCapture = {
        actionId: args.actionId,
        kind: args.kind,
        branchId: args.branchId,
        startedAt: Date.now(),
        phaseEvents: [],
        ...(args.anchorEntryId !== undefined ? { anchorEntryId: args.anchorEntryId } : {}),
      }
      if (state.turnCaptures.length < TURN_CAPTURES_CAP) {
        return { turnCaptures: [...state.turnCaptures, row] }
      }
      const evictIdx = state.turnCaptures.findIndex((t) => t.endedAt !== undefined)
      if (evictIdx === -1) {
        // All 100 slots are in-flight; dropping new turn is safer than evicting live runs.
        // warn: the only signal for a dropped turn.
        logger.warn('pipeline.turn_capture_buffer_full', { cap: TURN_CAPTURES_CAP })
        return {}
      }
      return {
        turnCaptures: [
          ...state.turnCaptures.slice(0, evictIdx),
          ...state.turnCaptures.slice(evictIdx + 1),
          row,
        ],
      }
    })
  },

  appendPhaseEvent(actionId: string, event: PhaseEvent): void {
    update(actionId, (t) => ({ ...t, phaseEvents: [...t.phaseEvents, event] }))
  },

  // Per-turn run: the AI entry landing is both the run's product and the turn it
  // anchors to, so targetEntryId and anchorEntryId are set together.
  recordTargetEntry(actionId: string, entryId: string): void {
    update(actionId, (t) => ({ ...t, targetEntryId: entryId, anchorEntryId: entryId }))
  },

  recordSummary(actionId: string, summary: TurnCaptureSummary): void {
    update(actionId, (t) => ({ ...t, summary }))
  },

  endTurn(actionId: string, ...[outcome, reason]: TurnEndArgs): void {
    const end = outcome === 'completed' ? { outcome } : { outcome, outcomeReason: reason }
    update(actionId, ({ outcomeReason: _earlier, ...t }) => ({ ...t, endedAt: Date.now(), ...end }))
  },
}

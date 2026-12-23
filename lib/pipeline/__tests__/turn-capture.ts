import {
  __resetDiagnosticsGate,
  clearBuffers,
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
  turnCaptureSink,
  type TurnCapture,
} from '@/lib/diagnostics'

/**
 * The capture `beginRun` would open, for a test that drives a phase itself; the phase records under
 * its `ctx.actionId`.
 */
export function openCapture(actionId: string, kind: string): void {
  configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
  turnCaptureSink.beginTurn({ actionId, kind, branchId: 'b1' })
}

export function closeCapture(): void {
  clearBuffers()
  __resetDiagnosticsGate()
}

export function captureOf(actionId: string): TurnCapture | undefined {
  return getDiagnosticsSnapshot().turnCaptures.find((t) => t.actionId === actionId)
}

import { logger } from '@/lib/diagnostics'
import { messageOf } from '@/lib/thrown'

type CaptureMode = 'light' | 'deep'

// A new object on every request, so a reservation can tell the one it read from one made since.
type DeepRequest = { readonly branchId: string }

/** A capture's claim on the request it read, redeemed by commitCaptureMode. */
export type CaptureReservation = {
  readonly mode: CaptureMode
  readonly request: DeepRequest | null
}

const requestByBranch = new Map<string, DeepRequest>()

// One entry per registration, so a function registered twice unregisters one at a time.
const registrations = new Set<{ readonly listener: () => void }>()

// Never throws, since a commit runs inside a turn: a listener's throw is logged, the next runs.
function raise(): void {
  // A copy: a listener may subscribe or unsubscribe as it runs.
  for (const { listener } of [...registrations]) {
    try {
      listener()
    } catch (error) {
      logger.error('memory.probe_deep_listener_failed', { error: messageOf(error) })
    }
  }
}

/** Asks for a deep capture of the branch's next turn, or withdraws the request. */
export function setDeepRequested(branchId: string, requested: boolean): void {
  if (requested) requestByBranch.set(branchId, { branchId })
  else if (!requestByBranch.delete(branchId)) return
  raise()
}

export function isDeepRequested(branchId: string): boolean {
  return requestByBranch.has(branchId)
}

/** Raised after a request, a withdrawal and a commit. Returns the unsubscribe. */
export function onDeepRequestsChanged(listener: () => void): () => void {
  const registration = { listener }
  registrations.add(registration)
  return () => {
    registrations.delete(registration)
  }
}

/** The mode one capture on the branch writes, with the request that set it. Spends nothing. */
export function reserveCaptureMode(branchId: string): CaptureReservation {
  const request = requestByBranch.get(branchId) ?? null
  return { mode: request === null ? 'light' : 'deep', request }
}

/**
 * One-shot, as deep captures are costly (probe.md → Capture cost). Spends only the request the
 * reservation read: one made while the write is awaited belongs to the next capture.
 */
export function commitCaptureMode({ request }: CaptureReservation): void {
  if (request === null || requestByBranch.get(request.branchId) !== request) return
  requestByBranch.delete(request.branchId)
  raise()
}

/** Tests and stories only: drops every request and listener. */
export function __resetCaptureMode(): void {
  requestByBranch.clear()
  registrations.clear()
}

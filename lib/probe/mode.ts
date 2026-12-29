import { createSignal } from '@/lib/diagnostics'

type CaptureMode = 'light' | 'deep'

// A new object on every request, so a reservation can tell the one it read from one made since.
type DeepRequest = { readonly branchId: string }

/** A capture's claim on the request it read, redeemed by commitCaptureMode. */
export type CaptureReservation = {
  readonly mode: CaptureMode
  readonly request: DeepRequest | null
}

const requestByBranch = new Map<string, DeepRequest>()

// A raise never throws, which a commit inside a turn relies on.
const requestsChanged = createSignal('memory.probe_deep_listener_failed')

/** Asks for a deep capture of the branch's next turn, or withdraws the request. */
export function setDeepRequested(branchId: string, requested: boolean): void {
  if (requested) requestByBranch.set(branchId, { branchId })
  else if (!requestByBranch.delete(branchId)) return
  requestsChanged.raise()
}

export function isDeepRequested(branchId: string): boolean {
  return requestByBranch.has(branchId)
}

/** Raised after a request, a withdrawal and a commit. Returns the unsubscribe. */
export const onDeepRequestsChanged = requestsChanged.on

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
  requestsChanged.raise()
}

/** Tests and stories only: drops every request and listener. */
export function __resetCaptureMode(): void {
  requestByBranch.clear()
  requestsChanged.reset()
}

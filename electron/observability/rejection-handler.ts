import { mainLog } from './logger'

export type RejectionProcess = {
  on(
    event: 'unhandledRejection',
    listener: (reason: unknown, promise: Promise<unknown>) => void,
  ): unknown
  on(event: 'rejectionHandled', listener: (promise: Promise<unknown>) => void): unknown
}

export const MAIN_REJECTION_SWITCH = 'aventuras-raise-main-rejection'
export const MAIN_REJECTION_MESSAGE = 'Raised by --aventuras-raise-main-rejection'

const UNREPORTABLE_REASON = '<unreportable rejection reason>'

let registered = false
let nextId = 0
let idsByPromise = new WeakMap<Promise<unknown>, string>()

export function __resetMainRejectionHandlerForTest(): void {
  registered = false
  nextId = 0
  idsByPromise = new WeakMap()
}

// lib/boot/rejection-handler.ts's ladder, copied: electron/ can't import lib/. Unredacted here:
// the renderer scrubs main's records on ingest.
function stringifyReason(reason: unknown): string {
  if (typeof reason === 'string') return reason
  if (reason === null || reason === undefined) return String(reason)
  try {
    return JSON.stringify(reason) ?? String(reason)
  } catch {
    return String(reason)
  }
}

function messageFor(reason: unknown): string {
  if (reason instanceof Error) {
    if (typeof reason.stack === 'string') return reason.stack
    if (typeof reason.message === 'string') return reason.message
  }
  return stringifyReason(reason)
}

function report(reason: unknown, id: string): void {
  let error: string
  try {
    error = messageFor(reason)
  } catch {
    error = UNREPORTABLE_REASON
  }
  mainLog.error('app.unhandled_rejection', { error, id })
}

export function registerMainRejectionHandler(target: RejectionProcess = process): void {
  if (registered) return
  registered = true
  // Node passes the Promise, not an id: minting one lets a late handling name what it retracts.
  target.on('unhandledRejection', (reason, promise) => {
    const id = `main:${nextId++}`
    if (promise != null) idsByPromise.set(promise, id)
    report(reason, id)
  })
  target.on('rejectionHandled', (promise) => {
    const id = promise != null ? idsByPromise.get(promise) : undefined
    if (id !== undefined) mainLog.warn('app.rejection_handled_late', { id })
  })
}

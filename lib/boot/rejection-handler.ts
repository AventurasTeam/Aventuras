import { logger, redactSecretsInText } from '@/lib/diagnostics'
import { unwrapQueryError } from '@/lib/thrown'

type RejectionTarget = {
  addEventListener?: (type: string, listener: (ev: unknown) => void) => void
}

type HermesRejectionTracker = {
  enablePromiseRejectionTracker?: (options: {
    allRejections?: boolean
    onUnhandled?: (id: number, rejection?: unknown) => void
    onHandled?: (id: number) => void
  }) => void
}

let registered = false

export function __resetRejectionHandlerForTest(): void {
  registered = false
}

const UNREPORTABLE_REASON = '<unreportable rejection reason>'

function stringifyReason(reason: unknown): string {
  if (typeof reason === 'string') return reason
  if (reason === null || reason === undefined) return String(reason)
  try {
    return JSON.stringify(reason) ?? String(reason)
  } catch {
    return String(reason)
  }
}

// The wrapper's stack leads with its message: the SQL and its parameters, which can run over lines.
function framesOf(wrapper: Error): string {
  const { stack, message } = wrapper
  if (typeof stack !== 'string') return ''
  const start = stack.indexOf(message)
  return start === -1 ? '' : stack.slice(start + message.length)
}

function messageFor(reason: unknown): string {
  const cause = unwrapQueryError(reason)
  // The cause names the fault. The wrapper alone names the read: a cause that crossed Electron's
  // bridge has lost its frames.
  if (cause !== reason && reason instanceof Error) {
    return `${cause instanceof Error ? String(cause) : stringifyReason(cause)}${framesOf(reason)}`
  }
  if (reason instanceof Error) {
    if (typeof reason.stack === 'string') return reason.stack
    if (typeof reason.message === 'string') return reason.message
  }
  return stringifyReason(reason)
}

function report(reason: unknown, id: number): void {
  let error: string
  try {
    error = redactSecretsInText(messageFor(reason))
  } catch {
    error = UNREPORTABLE_REASON
  }
  logger.error('app.unhandled_rejection', { error, id })
}

// Chromium reports a ResizeObserver callback that resized what it observes as an error event
// with no error; the held-back notifications arrive next frame, so nothing failed.
const RESIZE_OBSERVER_LOOP = /^ResizeObserver loop /

// An ErrorEvent from a cross-origin script carries no error, only a message.
function reportUncaught(ev: unknown): void {
  const { error, message } = ev as { error?: unknown; message?: unknown }
  if (error == null && typeof message === 'string' && RESIZE_OBSERVER_LOOP.test(message)) return
  let text: string
  try {
    text = redactSecretsInText(messageFor(error ?? message))
  } catch {
    text = UNREPORTABLE_REASON
  }
  logger.error('app.uncaught_error', { error: text })
}

function reportHandledLate(id: number | undefined): void {
  if (id === undefined) return
  logger.warn('app.rejection_handled_late', { id })
}

// No telemetry backend exists in this app, so an escaped rejection would
// otherwise produce no toast, no log line, and no diagnosticsStore entry.
export function registerRejectionHandler(target: RejectionTarget = globalThis): void {
  if (registered) return
  registered = true

  if (typeof target.addEventListener === 'function') {
    // The DOM events carry a Promise, not a numeric id — mint our own so a
    // rejectionhandled retraction can name the unhandledrejection it corrects.
    let nextId = 0
    const idsByPromise = new WeakMap<Promise<unknown>, number>()
    target.addEventListener('unhandledrejection', (ev) => {
      const { reason, promise } = ev as { reason?: unknown; promise?: Promise<unknown> }
      const id = nextId++
      if (promise != null) idsByPromise.set(promise, id)
      report(reason, id)
    })
    target.addEventListener('rejectionhandled', (ev) => {
      const { promise } = ev as { promise?: Promise<unknown> }
      reportHandledLate(promise != null ? idsByPromise.get(promise) : undefined)
    })
    // A throw in a timer, an idle callback or a render React couldn't recover. Bubble phase, so a
    // failed image or script load, which doesn't bubble, stays out.
    target.addEventListener('error', reportUncaught)
    return
  }

  // RN's and Expo's own dev-mode trackers already cover this; both are __DEV__-gated.
  if (typeof __DEV__ !== 'undefined' && __DEV__) return

  const hermes = (globalThis as { HermesInternal?: HermesRejectionTracker }).HermesInternal
  if (typeof hermes?.enablePromiseRejectionTracker === 'function') {
    hermes.enablePromiseRejectionTracker({
      allRejections: true,
      onUnhandled: (id, rejection) => report(rejection, id),
      onHandled: (id) => reportHandledLate(id),
    })
    return
  }

  // Fires before ensureDiagnosticsGate(), so the gate is still the module default
  // OFF — a kind this warn bypasses on both surfaces, so entry and console both land.
  logger.warn('app.rejection_tracker_unavailable')
}

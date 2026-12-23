// React Native's AbortController is abort-controller@3 (setUpXHR.js): no AbortSignal.timeout (the
// boot shim adds only .any) and abort() drops the reason: build the bound here, cause kept beside.
const BOUNDED_SIGNAL_EXPIRED = 'bounded-signal-expired'

export type AbortCause = 'stop' | 'timeout'

const causes = new WeakMap<AbortSignal, AbortCause>()

/** Which of the two causes aborted `signal`, as recorded by `boundedSignal` and `linkedAbort`. */
export function abortCauseOf(signal: AbortSignal): AbortCause {
  return causes.get(signal) ?? 'stop'
}

export function boundedSignal(
  outer: AbortSignal | undefined,
  ms: number,
): { signal: AbortSignal; expired: () => boolean; dispose: () => void } {
  const controller = new AbortController()
  let expired = false
  const timer = setTimeout(() => {
    expired = true
    causes.set(controller.signal, 'timeout')
    controller.abort(BOUNDED_SIGNAL_EXPIRED)
  }, ms)
  // Clears the timer, not just relays: left armed it can still fire while the
  // aborted call winds down, and `expired` is what tells a cancel from a
  // timeout — a late fire would record a clean cancellation as a timeout.
  const relay = () => {
    clearTimeout(timer)
    // The first abort's cause stands: a later stop doesn't turn an expiry into a stop.
    if (controller.signal.aborted) return
    if (outer) causes.set(controller.signal, abortCauseOf(outer))
    controller.abort(outer?.reason)
  }
  if (outer?.aborted) relay()
  else outer?.addEventListener('abort', relay)
  return {
    signal: controller.signal,
    /**
     * Captured, not derived, so it stays readable after dispose. This signal's own timer
     * only: `abortCauseOf` also reads an expiry relayed from `outer` as a timeout.
     */
    expired: () => expired,
    dispose: () => {
      clearTimeout(timer)
      outer?.removeEventListener('abort', relay)
    },
  }
}

/**
 * A signal that aborts when `outer` does, keeping its cause, or when `abort()` is called, a stop;
 * `dispose` unhooks `outer`.
 */
export function linkedAbort(outer: AbortSignal | undefined): {
  signal: AbortSignal
  abort: () => void
  dispose: () => void
} {
  const controller = new AbortController()
  const relay = () => {
    // The first abort's cause stands: a later outer expiry doesn't turn an abort() into a timeout.
    if (controller.signal.aborted) return
    if (outer) causes.set(controller.signal, abortCauseOf(outer))
    controller.abort(outer?.reason)
  }
  if (outer?.aborted) relay()
  else outer?.addEventListener('abort', relay)
  return {
    signal: controller.signal,
    abort: () => controller.abort(),
    dispose: () => outer?.removeEventListener('abort', relay),
  }
}

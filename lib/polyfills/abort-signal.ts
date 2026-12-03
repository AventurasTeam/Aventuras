// React Native's global AbortSignal is abort-controller 3's (setUpXHR.js), lacking both methods:
// AI SDK v7 calls `any` on every streamText given a signal, `throwIfAborted` on every tool call
// that fails to parse.

type AbortSignalClass = {
  any?: (signals: AbortSignal[]) => AbortSignal
  prototype: { throwIfAborted?: (this: AbortSignal) => void }
}

// From a controller: abort-controller 3 can't construct a signal. Every listener goes once the
// result aborts; until then a source's signal still holds the merged controller.
function anySignal(signals: AbortSignal[]): AbortSignal {
  const sources = [...signals]
  const controller = new AbortController()
  if (sources.some((source) => source.aborted)) {
    controller.abort()
    return controller.signal
  }
  const onAbort = (): void => {
    for (const source of sources) source.removeEventListener('abort', onAbort)
    controller.abort()
  }
  for (const source of sources) source.addEventListener('abort', onAbort)
  return controller.signal
}

// abort-controller 3 drops an abort's reason, so on React Native this throws the AbortError.
function throwIfAborted(this: AbortSignal): void {
  if (!this.aborted) return
  if (this.reason !== undefined) throw this.reason
  const error = new Error('This operation was aborted')
  error.name = 'AbortError'
  throw error
}

/** Installs `any` and `throwIfAborted` where `signalClass` lacks them; returns the names added. */
export function installAbortSignalShims(
  signalClass: AbortSignalClass,
): ('any' | 'throwIfAborted')[] {
  const installed: ('any' | 'throwIfAborted')[] = []
  if (typeof signalClass.any !== 'function') {
    Object.defineProperty(signalClass, 'any', {
      configurable: true,
      writable: true,
      value: anySignal,
    })
    installed.push('any')
  }
  if (typeof signalClass.prototype.throwIfAborted !== 'function') {
    Object.defineProperty(signalClass.prototype, 'throwIfAborted', {
      configurable: true,
      writable: true,
      value: throwIfAborted,
    })
    installed.push('throwIfAborted')
  }
  return installed
}

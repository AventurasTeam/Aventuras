import type { StoreApi } from 'zustand/vanilla'

// A burst is a run of faults with less than this between each and the last.
const FAULT_BURST_GAP_MS = 1_000

type FaultObserver = (error: unknown) => void

let observeFault: FaultObserver | undefined

/** Tests only: hears every fault of every guarded store, those a burst keeps off the console too. */
export function __observeSubscriberFaults(observer: FaultObserver): void {
  observeFault = observer
}

function createFaultReporter(): (error: unknown) => void {
  let lastFaultAt = -Infinity
  return (error) => {
    observeFault?.(error)
    const now = performance.now()
    const inBurst = now - lastFaultAt < FAULT_BURST_GAP_MS
    // Set before the report: a console that writes to the store then can't report again.
    lastFaultAt = now
    if (inBurst) return
    try {
      // Not `logger`, which writes to a guarded store.
      console.error('[diagnostics] a store subscriber threw and missed an update:', error)
    } catch {
      /* the report can't be allowed to throw at the writer either */
    }
  }
}

/**
 * Keeps a throwing subscriber from the store's writer and from the subscribers after it, and
 * reports its fault on the console once a burst. Call it before anything subscribes.
 */
export function guardSubscribers<S>(store: Pick<StoreApi<S>, 'subscribe'>): void {
  const { subscribe } = store
  const reportFault = createFaultReporter()
  store.subscribe = (listener) =>
    subscribe((state, previous) => {
      try {
        listener(state, previous)
      } catch (error) {
        reportFault(error)
      }
    })
}

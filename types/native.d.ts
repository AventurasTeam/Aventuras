// Separate tsconfigs, so the preload has its own copy in electron/native/types.ts.
// electron/native/bridge-sync.test.ts fails unless this file holds that whole copy verbatim.
export type MainLogLevel = 'debug' | 'warn' | 'error'

export type MainLogRecord = {
  level: MainLogLevel
  /** `<subsystem>.<event_name>`; the renderer validates it on ingest. */
  kind: string
  /** Structured-clone-safe plain values. */
  fields: Record<string, unknown>
  /** Epoch milliseconds, stamped in main when the record is emitted. */
  emittedAt: number
}

export type NativeApi = {
  readonly platform: NodeJS.Platform
  readonly osVersion: string
  revealDbFile(): Promise<void>
  /** Arm/disarm the window-close prompt. Disarmed windows close untouched. */
  setCloseGuard(active: boolean): void
  confirmClose(): void
  onCloseRequested(cb: () => void): () => void
  /** Re-issues the reload `onReloadRequested` refused — the original was cancelled, not parked. */
  confirmReload(): void
  onReloadRequested(cb: () => void): () => void
  /** Main's log records: buffered ones for the first listener only, then live while any listens. */
  onMainLog(cb: (record: MainLogRecord) => void): () => void
}

declare global {
  interface Window {
    native?: NativeApi
  }
}

export {}

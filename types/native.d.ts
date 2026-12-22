// types/native.d.ts — renderer + global Window augmentation.
// (Electron preload gets its own copy in electron/native/types.ts — the two
// compile units are separate tsconfigs, so the small duplication is intentional.
// electron/native/bridge-sync.test.ts fails unless this file holds that whole copy verbatim.)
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
  /** Main's buffered, then live, log records; main stays subscribed while any listener is. */
  onMainLog(cb: (record: MainLogRecord) => void): () => void
}

declare global {
  interface Window {
    native?: NativeApi
  }
}

export {}

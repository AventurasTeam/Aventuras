import { ingestMainLog } from '@/lib/diagnostics'

/** Subscribes `ingestMainLog` to Electron main's log; a no-op where there is no main process. */
export function subscribeMainProcessLogs(): () => void {
  if (typeof window === 'undefined') return () => {}
  const native = window.native
  if (native === undefined || native.onMainLog === undefined) return () => {}
  return native.onMainLog(ingestMainLog)
}

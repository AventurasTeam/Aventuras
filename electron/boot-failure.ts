import type { MainStrings } from './main-strings'
import { en } from './strings/en'

export type BootFailureSinks = {
  showErrorBox: (title: string, content: string) => void
  exit: (code: number) => void
}

/**
 * Says why boot failed, then exits. Left unhandled, the rejection is only logged: the windowless
 * process lives on holding the single-instance lock, and every relaunch quits silently.
 */
export function reportBootFailure(
  error: unknown,
  strings: () => Pick<MainStrings, 'bootFailureTitle'>,
  sinks: BootFailureSinks,
): void {
  try {
    sinks.showErrorBox(titleOf(strings), contentOf(error))
  } finally {
    sinks.exit(1)
  }
}

// A rejection value need not stringify: `String()` throws on a null-prototype object.
function contentOf(error: unknown): string {
  if (error instanceof Error) return error.stack ?? error.message
  try {
    return String(error)
  } catch {
    return Object.prototype.toString.call(error)
  }
}

// The read that just failed boot (the OS languages, say) can fail again here.
function titleOf(strings: () => Pick<MainStrings, 'bootFailureTitle'>): string {
  try {
    return strings().bootFailureTitle
  } catch {
    return en.bootFailureTitle
  }
}

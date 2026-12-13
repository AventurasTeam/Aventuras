import type { MainStrings } from './main-strings'

export type BootFailureSinks = {
  showErrorBox: (title: string, content: string) => void
  exit: (code: number) => void
}

/**
 * Says why boot failed, then exits. Left unhandled, the rejection only warns: the windowless
 * process lives on holding the single-instance lock, and every relaunch quits silently.
 */
export function reportBootFailure(
  error: unknown,
  strings: Pick<MainStrings, 'bootFailureTitle'>,
  sinks: BootFailureSinks,
): void {
  sinks.showErrorBox(
    strings.bootFailureTitle,
    error instanceof Error ? (error.stack ?? error.message) : String(error),
  )
  sinks.exit(1)
}

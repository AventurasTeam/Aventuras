type ErrorSource = { on: (event: 'error', listener: () => void) => unknown }

/**
 * A `console` call on a closed stderr doesn't throw: the write's error comes later as an event, and
 * one nobody listens to is an uncaught exception, for which Electron shows a crash dialog. Any code,
 * as a closed terminal gives EIO; there is nowhere left to report it.
 */
export function ignoreStdioErrors(
  streams: readonly ErrorSource[] = [process.stdout, process.stderr],
): void {
  for (const stream of streams) stream.on('error', () => {})
}

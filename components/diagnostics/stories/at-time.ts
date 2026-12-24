/**
 * Runs `run` with the clock at `ms`, as the capture sinks stamp `Date.now()`. Swapped by hand:
 * Storybook's own spies read the clock to log a call, so a spied `Date.now` recurses.
 */
export function atTime<T>(ms: number, run: () => T): T {
  const now = Date.now
  Date.now = () => ms
  try {
    return run()
  } finally {
    Date.now = now
  }
}

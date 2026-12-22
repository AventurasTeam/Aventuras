// pnpm passes its own `--` on after the script's fixed args (`--project=dev -- <yours>`), and
// Playwright reads everything after a `--` as file filters, flags included.
export function playwrightArgs(argv: readonly string[]): string[] {
  const separator = argv.indexOf('--')
  if (separator === -1) return [...argv]
  return [...argv.slice(0, separator), ...argv.slice(separator + 1)]
}

// Flags whose whole purpose is a window a human looks at — routing them to a
// virtual display would hide the inspector they just asked for.
const INTERACTIVE_FLAGS = ['--ui', '--debug', '--headed']

export function interactiveFlagGiven(args: readonly string[]): boolean {
  const separator = args.indexOf('--')
  const flags = separator === -1 ? args : args.slice(0, separator)
  return flags.some((arg) =>
    INTERACTIVE_FLAGS.some((flag) => arg === flag || arg.startsWith(`${flag}=`)),
  )
}

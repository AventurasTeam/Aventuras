/** An error detail's first line, for a one-line toast; undefined when it is blank. */
export function firstLine(text: string | undefined): string | undefined {
  const line = text?.split('\n', 1)[0]?.trim()
  return line == null || line === '' ? undefined : line
}

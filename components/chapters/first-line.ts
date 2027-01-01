/** An error detail's first line, for a one-line toast; undefined when it has no letter or digit,
 * as the bare `[` that opens a `ZodError`'s message has none. */
export function firstLine(text: string | undefined): string | undefined {
  const line = text?.split('\n', 1)[0]?.trim()
  return line != null && /[\p{L}\p{N}]/u.test(line) ? line : undefined
}

import { DrizzleQueryError } from 'drizzle-orm'

/**
 * Any thrown value as text: a string as is, a plain object as its JSON. Never throws: `String()`
 * on a null-prototype object or a circular object's JSON yields `[uncoercible value]`.
 */
export function stringifyThrown(value: unknown): string {
  if (typeof value === 'string') return value
  try {
    const text = String(value)
    // JSON.stringify returns undefined, not a string, for a toJSON that returns nothing.
    return text === '[object Object]' ? (JSON.stringify(value) ?? text) : text
  } catch {
    return '[uncoercible value]'
  }
}

/**
 * What a failed query threw, for Drizzle's wrapper around it, whose own message is the SQL and its
 * parameters. Any other value as is.
 */
export function unwrapQueryError(error: unknown): unknown {
  return error instanceof DrizzleQueryError ? (error.cause ?? error) : error
}

/**
 * A thrown value's message: an `Error`'s own string `message`, a failed query's cause's, anything
 * else stringified. Never throws, even on a `message` whose getter does.
 */
export function messageOf(error: unknown): string {
  let source = error
  let message: unknown
  try {
    source = unwrapQueryError(error)
    message = source instanceof Error ? source.message : undefined
  } catch {
    // stringifyThrown below reads it again, guarded.
  }
  return typeof message === 'string' ? message : stringifyThrown(source)
}

/**
 * The message of an `Error`'s cause; undefined when it has none, or one whose getter throws. Never
 * throws.
 */
export function causeMessageOf(error: unknown): string | undefined {
  try {
    const cause = error instanceof Error ? error.cause : undefined
    return cause === undefined ? undefined : messageOf(cause)
  } catch {
    return undefined
  }
}

export type Attempt<T> = { ok: true; value: T } | { ok: false; error: unknown }

/**
 * `run`'s value, or what it threw. React Compiler can't lower a try/catch whose block holds a
 * value block, so a hook branches on this instead.
 */
export async function attempt<T>(run: () => Promise<T>): Promise<Attempt<T>> {
  try {
    return { ok: true, value: await run() }
  } catch (error) {
    return { ok: false, error }
  }
}

import { DrizzleQueryError } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { attempt, causeMessageOf, messageOf, stringifyThrown } from './thrown'

describe('messageOf', () => {
  it("reads an Error's own message, without its class name", () => {
    expect(messageOf(new TypeError('bad input'))).toBe('bad input')
  })

  it('stringifies an Error whose message is not a string', () => {
    const numericMessage = new Error('replaced')
    Object.defineProperty(numericMessage, 'message', { value: 7 })

    expect(messageOf(numericMessage)).toBe('Error: 7')
  })

  it("reads an Error's message once, so a getter can't change it after the check", () => {
    const shifting = new Error('replaced')
    let reads = 0
    Object.defineProperty(shifting, 'message', { get: () => (reads++ === 0 ? 'first' : 7) })

    expect(messageOf(shifting)).toBe('first')
  })

  it("labels an Error whose message can't be read rather than throwing", () => {
    const unreadable = new Error('replaced')
    Object.defineProperty(unreadable, 'message', {
      get: () => {
        throw new Error('no message')
      },
    })

    expect(messageOf(unreadable)).toBe('[uncoercible value]')
  })

  it('stringifies anything else thrown', () => {
    expect(messageOf('plain')).toBe('plain')
    expect(messageOf(42)).toBe('42')
    expect(messageOf(undefined)).toBe('undefined')
  })

  it('labels a null-prototype value rather than throwing', () => {
    expect(messageOf(Object.create(null))).toBe('[uncoercible value]')
  })

  it('spells out a plain object rather than [object Object]', () => {
    expect(messageOf({ code: 'E_GONE' })).toBe('{"code":"E_GONE"}')
  })

  it('reads a failed query as its cause, never its SQL or parameters', () => {
    const failed = (cause: Error) =>
      new DrizzleQueryError('select "name" from "entities" where "name" = ?', ['Mira'], cause)

    expect(messageOf(failed(new Error('database is locked')))).toBe('database is locked')
    // A driver may reject with a bare value, whatever drizzle's own type says of it.
    expect(messageOf(failed('SQLITE_BUSY' as unknown as Error))).toBe('SQLITE_BUSY')
  })

  it("keeps a failed query's own message when it has no cause", () => {
    expect(messageOf(new DrizzleQueryError('select 1', ['Mira']))).toBe(
      'Failed query: select 1\nparams: Mira',
    )
  })

  it("keeps any other Error's own message over its cause's", () => {
    expect(messageOf(new Error('no scene', { cause: new Error('database is locked') }))).toBe(
      'no scene',
    )
  })

  it('returns its own result unchanged, so a message read twice stays the same text', () => {
    const once = messageOf({ toJSON: () => undefined })
    expect(once).toBe('[object Object]')
    expect(messageOf(once)).toBe(once)
  })
})

describe('causeMessageOf', () => {
  it("reads an Error cause's own message, and stringifies any other", () => {
    expect(causeMessageOf(new Error('refused', { cause: new TypeError('bad input') }))).toBe(
      'bad input',
    )
    expect(causeMessageOf(new Error('refused', { cause: { code: 'E_GONE' } }))).toBe(
      '{"code":"E_GONE"}',
    )
  })

  it('is undefined with no cause, or for a value that is no Error', () => {
    expect(causeMessageOf(new Error('refused'))).toBeUndefined()
    expect(causeMessageOf({ cause: 'busy' })).toBeUndefined()
    expect(causeMessageOf(undefined)).toBeUndefined()
  })

  it("is undefined for a cause that can't be read, rather than throwing", () => {
    const unreadable = new Error('refused')
    Object.defineProperty(unreadable, 'cause', {
      get: () => {
        throw new Error('no cause')
      },
    })

    expect(causeMessageOf(unreadable)).toBeUndefined()
  })
})

describe('stringifyThrown', () => {
  it('labels a circular object rather than throwing', () => {
    const circular: Record<string, unknown> = {}
    circular.self = circular
    expect(stringifyThrown(circular)).toBe('[uncoercible value]')
  })

  it('keeps a string for an object whose toJSON returns nothing', () => {
    expect(stringifyThrown({ toJSON: () => undefined })).toBe('[object Object]')
  })

  it('stringifies a primitive as String does', () => {
    expect(stringifyThrown(null)).toBe('null')
    expect(stringifyThrown(7n)).toBe('7')
  })
})

describe('attempt', () => {
  it('returns the value of a run that resolves', async () => {
    expect(await attempt(() => Promise.resolve(7))).toStrictEqual({ ok: true, value: 7 })
  })

  it('returns what a rejecting run threw, as is', async () => {
    const error = new Error('refused')
    const result = await attempt(() => Promise.reject(error))
    expect(result).toStrictEqual({ ok: false, error })
    if (!result.ok) expect(result.error).toBe(error)
  })

  it('catches a run that throws before it returns a promise', async () => {
    const result = await attempt<number>(() => {
      throw new Error('sync')
    })
    expect(result.ok).toBe(false)
  })
})

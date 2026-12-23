import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { mainLog } from './logger'
import {
  __resetMainRejectionHandlerForTest,
  registerMainRejectionHandler,
  type RejectionProcess,
} from './rejection-handler'

type AnyListener = (...args: unknown[]) => void

function fakeProcess() {
  const listeners = new Map<string, AnyListener[]>()
  const target: RejectionProcess = {
    on(event: string, listener: (...args: never[]) => void) {
      listeners.set(event, [...(listeners.get(event) ?? []), listener as AnyListener])
      return target
    },
  }
  return {
    target,
    events: () => [...listeners.keys()],
    count: (event: string) => listeners.get(event)?.length ?? 0,
    emit: (event: string, ...args: unknown[]) => {
      for (const listener of listeners.get(event) ?? []) listener(...args)
    },
  }
}

// A real rejected promise would trip the test runner's own rejection tracking; the handler only
// needs an identity to key its ids on.
const stillPending = (): Promise<never> => new Promise<never>(() => {})

const noStack = Object.assign(new Error('no stack'), { stack: undefined })

describe('registerMainRejectionHandler', () => {
  beforeEach(() => {
    __resetMainRejectionHandlerForTest()
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("logs an unhandled rejection's stack under a 'main:<n>' id, counting from 0", () => {
    const error = vi.spyOn(mainLog, 'error').mockImplementation(() => {})
    const fake = fakeProcess()
    registerMainRejectionHandler(fake.target)
    const first = new Error('first')
    const second = new Error('second')

    fake.emit('unhandledRejection', first, stillPending())
    fake.emit('unhandledRejection', second, stillPending())

    expect(error.mock.calls).toEqual([
      ['app.unhandled_rejection', { error: first.stack, id: 'main:0' }],
      ['app.unhandled_rejection', { error: second.stack, id: 'main:1' }],
    ])
  })

  it('retracts a rejection handled late under its own id, and nothing for a promise it never saw', () => {
    vi.spyOn(mainLog, 'error').mockImplementation(() => {})
    const warn = vi.spyOn(mainLog, 'warn').mockImplementation(() => {})
    const fake = fakeProcess()
    registerMainRejectionHandler(fake.target)
    const late = stillPending()
    fake.emit('unhandledRejection', new Error('one'), stillPending())
    fake.emit('unhandledRejection', new Error('late'), late)

    fake.emit('rejectionHandled', late)
    fake.emit('rejectionHandled', stillPending())

    expect(warn.mock.calls).toEqual([['app.rejection_handled_late', { id: 'main:1' }]])
  })

  it.each([
    ['an Error without a stack, by its message', noStack, 'no stack'],
    ['a string, as itself', 'plain reason', 'plain reason'],
    ['a plain object, as JSON', { code: 'EBUSY' }, '{"code":"EBUSY"}'],
    ['undefined, as text', undefined, 'undefined'],
    ['a BigInt JSON refuses, as text', 10n, '10'],
  ] as const)('logs %s', (_label, reason, expected) => {
    const error = vi.spyOn(mainLog, 'error').mockImplementation(() => {})
    const fake = fakeProcess()
    registerMainRejectionHandler(fake.target)

    fake.emit('unhandledRejection', reason, stillPending())

    expect(error).toHaveBeenCalledWith('app.unhandled_rejection', { error: expected, id: 'main:0' })
  })

  it("logs the placeholder for a reason that can't be read", () => {
    const error = vi.spyOn(mainLog, 'error').mockImplementation(() => {})
    const fake = fakeProcess()
    registerMainRejectionHandler(fake.target)
    const unreadable = Object.defineProperty(new Error('hidden'), 'stack', {
      get() {
        throw new Error('no stack')
      },
    })
    const unprintable = {
      toJSON() {
        throw new Error('no json')
      },
      toString() {
        throw new Error('no text')
      },
    }

    fake.emit('unhandledRejection', unreadable, stillPending())
    fake.emit('unhandledRejection', unprintable, stillPending())

    expect(error.mock.calls).toEqual([
      ['app.unhandled_rejection', { error: '<unreportable rejection reason>', id: 'main:0' }],
      ['app.unhandled_rejection', { error: '<unreportable rejection reason>', id: 'main:1' }],
    ])
  })

  it('adds no second listener when registered twice, and hooks no uncaught exception', () => {
    const fake = fakeProcess()
    const other = fakeProcess()

    registerMainRejectionHandler(fake.target)
    registerMainRejectionHandler(fake.target)
    registerMainRejectionHandler(other.target)

    expect(fake.events()).toEqual(['unhandledRejection', 'rejectionHandled'])
    expect(fake.count('unhandledRejection')).toBe(1)
    expect(fake.count('rejectionHandled')).toBe(1)
    expect(other.events()).toEqual([])
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'

import { logger } from './logger'
import { createSignal } from './signal'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('createSignal', () => {
  it('calls each listener once a raise, in the order they registered, with its arguments', () => {
    const signal = createSignal<[branchId: string, count: number]>('app.listener_failed')
    const calls: string[] = []
    signal.on((branchId, count) => {
      calls.push(`a:${branchId}:${count}`)
    })
    signal.on((branchId, count) => {
      calls.push(`b:${branchId}:${count}`)
    })

    signal.raise('b1', 1)
    expect(calls).toEqual(['a:b1:1', 'b:b1:1'])
    signal.raise('b2', 2)
    expect(calls).toEqual(['a:b1:1', 'b:b1:1', 'a:b2:2', 'b:b2:2'])
  })

  it('calls a function registered twice twice, until both registrations unregister', () => {
    const signal = createSignal('app.listener_failed')
    const listener = vi.fn()
    const first = signal.on(listener)
    const second = signal.on(listener)

    signal.raise()
    expect(listener).toHaveBeenCalledTimes(2)
    first()
    signal.raise()
    expect(listener).toHaveBeenCalledTimes(3)
    second()
    signal.raise()
    expect(listener).toHaveBeenCalledTimes(3)
  })

  it('finishes a raise in which a listener unregisters itself and the one after it', () => {
    const signal = createSignal('app.listener_failed')
    const calls: string[] = []
    const offs: (() => void)[] = []
    offs.push(
      signal.on(() => {
        calls.push('first')
        for (const off of offs) off()
      }),
    )
    offs.push(
      signal.on(() => {
        calls.push('second')
      }),
    )
    signal.on(() => {
      calls.push('third')
    })

    signal.raise()
    expect(calls).toEqual(['first', 'second', 'third'])
    signal.raise()
    expect(calls).toEqual(['first', 'second', 'third', 'third'])
  })

  it('leaves a listener registered during a raise to the next one', () => {
    const signal = createSignal('app.listener_failed')
    const late = vi.fn()
    const off = signal.on(() => {
      off()
      signal.on(late)
    })

    signal.raise()
    expect(late).not.toHaveBeenCalled()
    signal.raise()
    expect(late).toHaveBeenCalledTimes(1)
  })

  it.each<[string, unknown, string]>([
    ['an Error', new Error('listener boom'), 'listener boom'],
    ['a value with no text', Object.create(null), '[uncoercible value]'],
  ])(
    'logs a listener that throws %s under its kind and fields, calls the next and does not rethrow',
    (_label, thrown, text) => {
      const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
      const signal = createSignal<[string]>('app.listener_failed', (branchId) => ({ branchId }))
      const next = vi.fn()
      signal.on(() => {
        throw thrown
      })
      signal.on(next)

      expect(() => signal.raise('b1')).not.toThrow()

      expect(next).toHaveBeenCalledExactlyOnceWith('b1')
      expect(error.mock.calls).toEqual([['app.listener_failed', { branchId: 'b1', error: text }]])
    },
  )

  it('drops every listener on a reset', () => {
    const signal = createSignal('app.listener_failed')
    const listener = vi.fn()
    signal.on(listener)
    signal.on(listener)

    signal.reset()
    signal.raise()

    expect(listener).not.toHaveBeenCalled()
  })
})

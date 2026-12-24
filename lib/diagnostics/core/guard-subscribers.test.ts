import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createStore } from 'zustand/vanilla'

import { guardSubscribers } from './guard-subscribers'
import { allowSubscriberFaults } from '../__tests__/subscriber-faults'

function guardedStore() {
  const store = createStore(() => ({ writes: 0 }))
  guardSubscribers(store)
  return store
}

function faultOnce(message: string): void {
  const store = guardedStore()
  store.subscribe(() => {
    throw new Error(message)
  })
  store.setState({ writes: 1 })
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  return () => vi.restoreAllMocks()
})

describe('guardSubscribers', () => {
  it("reports a store's first fault inside another store's burst", () => {
    allowSubscriberFaults()

    faultOnce('first store')
    faultOnce('second store')

    expect(vi.mocked(console.error).mock.calls.map(([, error]) => error)).toMatchObject([
      { message: 'first store' },
      { message: 'second store' },
    ])
  })
})

describe('the check in the test setup', () => {
  const store = guardedStore()
  store.subscribe(() => {
    throw new Error('render fault')
  })
  const write = () => store.setState((state) => ({ writes: state.writes + 1 }))

  // Same store, so the later faults fall in the first one's burst and reach no console.
  it.fails('fails a test whose subscriber threw', write)
  it.fails('fails the next one too', write)
  it('passes one that allowed it', () => {
    allowSubscriberFaults()
    write()
  })
  it.fails('takes the allowance back after one test', write)

  it('stops a loop by letting its fault through after ten', () => {
    let looped = 0
    expect(() => {
      for (; looped < 1000; looped += 1) write()
    }).toThrow('render fault')
    // The ten the guard caught would fail this test too.
    allowSubscriberFaults()

    expect(looped).toBe(10)
  })
})

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createStore } from 'zustand/vanilla'

import { guardSubscribers } from './guard-subscribers'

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
    faultOnce('first store')
    faultOnce('second store')

    expect(vi.mocked(console.error).mock.calls.map(([, error]) => error)).toMatchObject([
      { message: 'first store' },
      { message: 'second store' },
    ])
  })
})

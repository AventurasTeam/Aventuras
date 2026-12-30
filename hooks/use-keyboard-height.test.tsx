// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useKeyboardHeight } from './use-keyboard-height'

const events = vi.hoisted(() => ({
  listeners: new Map<string, (event: { height: number }) => void>(),
}))
// Stubbed: it ships native code the unit bundler can't load.
vi.mock('react-native-keyboard-controller', () => ({
  KeyboardEvents: {
    addListener: (name: string, listener: (event: { height: number }) => void) => {
      events.listeners.set(name, listener)
      return { remove: () => events.listeners.delete(name) }
    },
  },
}))

const emit = (name: string, height: number) => act(() => events.listeners.get(name)?.({ height }))

afterEach(cleanup)

describe('useKeyboardHeight', () => {
  it('holds the height from the start of the rise to the end of the fall', () => {
    const hook = renderHook(() => useKeyboardHeight())
    expect(hook.result.current).toBe(0)
    emit('keyboardWillShow', 291)
    expect(hook.result.current).toBe(291)
    emit('keyboardWillHide', 0)
    expect(hook.result.current).toBe(291)
    emit('keyboardDidHide', 0)
    expect(hook.result.current).toBe(0)
  })

  it('follows a keyboard that changes its size while up', () => {
    const hook = renderHook(() => useKeyboardHeight())
    emit('keyboardWillShow', 291)
    emit('keyboardWillShow', 330)
    expect(hook.result.current).toBe(330)
  })

  it('stops listening when it unmounts', () => {
    const hook = renderHook(() => useKeyboardHeight())
    hook.unmount()
    expect(events.listeners.size).toBe(0)
  })
})

// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { createRef } from 'react'
import { View, type TextInput } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Input } from './input'
import { Textarea } from './textarea'

// The native text sync's own ref, which a consumer's ref must not displace.
const sync = vi.hoisted(() => ({ hostRef: { current: null as unknown } }))

vi.mock('./controlled-text-sync', () => ({
  useControlledTextSync: ({ value, defaultValue, onChange }: Record<string, unknown>) => ({
    hostRef: sync.hostRef,
    fieldProps: { value, defaultValue, onChange },
  }),
}))

vi.mock('@/lib/density', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useDensity: () => ({ resolved: 'regular' }),
}))

beforeEach(() => {
  sync.hostRef.current = null
})

afterEach(() => {
  cleanup()
})

describe("a consumer's ref on a text field", () => {
  it('reaches the Input beside the native text sync', () => {
    const consumer = createRef<TextInput>()
    render(<Input ref={consumer} aria-label="name" />)
    expect(sync.hostRef.current).toBeInstanceOf(HTMLElement)
    expect(consumer.current).toBe(sync.hostRef.current)
  })

  it('reaches an adorned Input beside the native text sync', () => {
    const consumer = createRef<TextInput>()
    render(<Input ref={consumer} aria-label="name" leading={<View />} />)
    expect(sync.hostRef.current).toBeInstanceOf(HTMLElement)
    expect(consumer.current).toBe(sync.hostRef.current)
  })

  it('reaches the Textarea beside the native text sync', () => {
    const consumer = createRef<TextInput>()
    render(<Textarea ref={consumer} aria-label="notes" />)
    expect(sync.hostRef.current).toBeInstanceOf(HTMLElement)
    expect(consumer.current).toBe(sync.hostRef.current)
  })
})

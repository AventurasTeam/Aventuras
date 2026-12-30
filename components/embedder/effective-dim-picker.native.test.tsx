// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import type { ComponentProps } from 'react'
import type { TextInput } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { DisclosureCaps } from '@/lib/embedder'

import { EffectiveDimPicker } from './effective-dim-picker'

type FieldProps = ComponentProps<typeof TextInput>

const field = vi.hoisted(() => ({ props: {} as Record<string, unknown> }))
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return { ...rn, Platform: { ...rn.Platform, OS: 'android' } }
})
vi.mock('@/components/ui/input', () => ({
  Input: (props: Record<string, unknown>) => {
    field.props = props
    return null
  },
}))
// Stubbed: it ships JSX the unit bundler can't load.
vi.mock('@/components/ui/text', () => ({ Text: () => null }))

const CAPABILITIES: DisclosureCaps = {
  embeddingDim: 1536,
  matryoshkaDims: [512, 1024],
  matryoshkaSupported: true,
}

afterEach(cleanup)

describe('EffectiveDimPicker on leaving the custom field right after the last key', () => {
  it('writes the dim with that key', () => {
    const onChange = vi.fn()
    render(
      <EffectiveDimPicker
        capabilities={CAPABILITIES}
        modelKey="model"
        value={300}
        suggestion={null}
        onChange={onChange}
        commitCustomOn="blur"
      />,
    )
    act(() => (field.props as FieldProps).onChangeText?.('76'))
    // Android's events for the burst: each finds the handlers of the render before it.
    const props = field.props as FieldProps
    act(() => {
      props.onChangeText?.('768')
      props.onBlur?.({ nativeEvent: { target: 1 } } as never)
      props.onEndEditing?.({ nativeEvent: { text: '768' } } as never)
    })
    expect(onChange.mock.calls).toEqual([[768]])
  })
})

// @vitest-environment jsdom
import { act, cleanup, render, renderHook } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import type { TextInput } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useWindowCloseGuard } from '@/hooks/use-window-close-guard'

import { TagInput } from './tag-input'

type FieldProps = ComponentProps<typeof TextInput>

const field = vi.hoisted(() => ({ props: {} as Record<string, unknown> }))
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return {
    ...rn,
    TextInput: (props: Record<string, unknown>) => {
      field.props = props
      return null
    },
  }
})
// Stubbed: it ships JSX the unit bundler can't load.
vi.mock('@/components/ui/tag', () => ({ Tag: ({ children }: { children: ReactNode }) => children }))

const onChange = vi.fn()
const requests = { close: () => {}, reload: () => {} }
const bridge = {
  setCloseGuard: vi.fn(),
  confirmClose: vi.fn(),
  confirmReload: vi.fn(),
  onCloseRequested: (ask: () => void) => ((requests.close = ask), () => {}),
  onReloadRequested: (ask: () => void) => ((requests.reload = ask), () => {}),
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('native', bridge)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const type = (text: string) => act(() => (field.props as FieldProps).onChangeText?.(text))
const guarded = () => bridge.setCloseGuard.mock.lastCall?.[0] ?? false
const unloadHeld = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))

describe('TagInput when the window is closed or reloaded', () => {
  it.each(['close', 'reload'] as const)('enters a half-typed tag and stops the %s', (ask) => {
    render(<TagInput value={['noir']} onChange={onChange} />)
    type('tow')
    expect([guarded(), unloadHeld()]).toEqual([true, true])

    act(() => requests[ask]())

    expect(onChange.mock.calls).toEqual([[['noir', 'tow']]])
    expect(bridge.confirmClose).not.toHaveBeenCalled()
    expect(bridge.confirmReload).not.toHaveBeenCalled()
    expect([guarded(), unloadHeld()]).toEqual([false, false])
  })

  it('holds nothing for a tag it already has', () => {
    render(<TagInput value={['noir']} onChange={onChange} />)
    type('noir')

    expect([guarded(), unloadHeld()]).toEqual([false, false])
  })

  // A row already dirty asks first, and its dialog takes the focus off the field.
  it('lets the close through once the field has been left', () => {
    let proceed = () => {}
    renderHook(() => useWindowCloseGuard(true, (next) => (proceed = next)))
    render(<TagInput value={[]} onChange={onChange} />)
    type('tow')
    act(() => requests.close())
    act(() =>
      (field.props as FieldProps).onBlur?.({
        nativeEvent: { text: 'tow' },
      } as unknown as Parameters<NonNullable<FieldProps['onBlur']>>[0]),
    )

    act(() => proceed())

    expect(onChange.mock.calls).toEqual([[['tow']]])
    expect(bridge.confirmClose).toHaveBeenCalledOnce()
  })
})

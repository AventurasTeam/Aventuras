// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { SliderField, type SliderTrackProps } from './slider-field'

type InputProps = { value: string; onChangeText: (text: string) => void; onBlur: () => void }

// Props straight from the render, so two keys can reach one render's handlers.
const drawn = vi.hoisted(() => ({
  input: undefined as unknown,
  track: undefined as unknown,
}))
vi.mock('./input', () => ({
  Input: (props: InputProps) => {
    drawn.input = props
    return null
  },
}))
vi.mock('./reason-tooltip', () => ({
  ReasonTooltip: ({ children }: { children: unknown }) => children,
}))
vi.mock('./text', () => ({ Text: () => null }))

function Track(props: SliderTrackProps): null {
  drawn.track = props
  return null
}

const input = () => drawn.input as InputProps
const track = () => drawn.track as SliderTrackProps

afterEach(cleanup)

function mount(first: number | undefined) {
  const host = { value: first, reset: (_next: number | undefined) => {}, reports: 0 }
  function Host() {
    const [value, setValue] = useState(first)
    host.value = value
    host.reset = setValue
    return (
      <SliderField
        value={value}
        onValueChange={(next) => {
          host.reports += 1
          setValue(next)
        }}
        min={0}
        max={100_000}
        step={1}
        allowPastRange
        label="Max output"
        Track={Track}
      />
    )
  }
  render(<Host />)
  return host
}

// Android can send a second key before the field has redrawn after the first.
describe('SliderField, two events before a redraw', () => {
  it.each<[string, string[]]>([
    ['a digit deleted and typed again', ['100', '1000']],
    ['a digit typed and deleted', ['10009', '1000']],
    ['the number typed over itself', ['1', '10', '100', '1000']],
    ['the field emptied and filled again', ['', '1000']],
  ])('ends on the last text: %s', (_name, texts) => {
    const host = mount(1000)
    const { onChangeText } = input()

    act(() => texts.forEach((text) => onChangeText(text)))

    expect([host.value, input().value]).toEqual([1000, '1000'])
  })

  it('keeps the number typed when a letter follows it at once', () => {
    const host = mount(1000)
    const { onChangeText } = input()

    act(() => ['20', '20x'].forEach((text) => onChangeText(text)))

    expect([host.value, input().value]).toEqual([20, '20x'])
  })

  it('ends on the last step of the track', () => {
    const host = mount(1000)
    const { onTrackChange } = track()

    act(() => [1001, 1000].forEach((raw) => onTrackChange(raw)))

    expect(host.value).toBe(1000)
  })

  it('keeps the last key when the field is left before the redraw', () => {
    const host = mount(1000)
    act(() => input().onChangeText('20'))
    const { onChangeText, onBlur } = input()

    act(() => {
      onChangeText('200')
      onBlur()
    })

    expect([host.value, input().value]).toEqual([200, '200'])
  })

  it("keeps the track's step when the field is left before the redraw", () => {
    const host = mount(1000)
    act(() => input().onChangeText('20'))
    const { onBlur } = input()
    const { onTrackChange } = track()

    act(() => {
      onTrackChange(5000)
      onBlur()
    })

    expect(host.value).toBe(5000)
  })

  it('takes a number again that a reset overran', () => {
    const host = mount(1000)
    const { onChangeText } = input()
    act(() => {
      onChangeText('20')
      host.reset(1000)
    })

    act(() => input().onChangeText('20'))

    expect(host.value).toBe(20)
  })
})

describe('SliderField, a redraw after each event', () => {
  it('reports nothing for text that leaves the value as it is', () => {
    const host = mount(1000)
    act(() => input().onChangeText('1000.'))
    act(() => input().onChangeText('1000x'))
    act(() => input().onBlur())

    expect([host.value, host.reports]).toEqual([1000, 0])
  })

  it('falls back to the value a host has reset to, not to the one typed before', () => {
    const host = mount(1000)
    act(() => input().onChangeText('20'))
    act(() => host.reset(1000))

    act(() => input().onChangeText('1000x'))

    expect([host.value, input().value]).toEqual([1000, '1000x'])
  })

  it('goes back to the value before typing when the text ends as no number', () => {
    const host = mount(1000)
    act(() => input().onChangeText('2000'))
    act(() => input().onChangeText('2000x'))
    expect([host.value, input().value]).toEqual([2000, '2000x'])

    act(() => input().onBlur())

    expect([host.value, input().value]).toEqual([1000, '1000'])
  })
})

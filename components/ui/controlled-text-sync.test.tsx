// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { useLayoutEffect, useState } from 'react'
// @ts-expect-error react-dom ships no types here and @types/react-dom is not installed
import { flushSync } from 'react-dom'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  inSheet,
  LAYERS,
  PortalHosts,
  rest,
  sheetLeaving,
  type Layer,
} from './__tests__/late-portals'
import { Input } from './input'

type Host = { text: string; set: (text: string) => void }

async function mountField(
  Layer: Layer,
  {
    text = '',
    accept = (typed) => typed,
  }: { text?: string; accept?: (typed: string) => string } = {},
) {
  const host: Host = { text, set: () => {} }
  function Consumer() {
    const [state, setState] = useState(text)
    useLayoutEffect(() => {
      host.text = state
      host.set = setState
    }, [state])
    return (
      <Layer>
        <Input aria-label="field" value={state} onChangeText={(typed) => setState(accept(typed))} />
      </Layer>
    )
  }
  render(
    <PortalHosts>
      <Consumer />
    </PortalHosts>,
  )
  await rest()
  const field = screen.getByLabelText<HTMLInputElement>('field')
  field.setSelectionRange(text.length, text.length)
  return { field, host }
}

const setText = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!

/** Keys at the caret, as a browser enters them, none waiting for what React left for later. */
function typeFast(field: HTMLInputElement, typed: string) {
  for (const char of typed) {
    const at = field.selectionStart ?? 0
    const [before, after] = [field.value.slice(0, at), field.value.slice(at)]
    setText.call(field, before + char + after)
    field.setSelectionRange(at + 1, at + 1)
    // Not `fireEvent`: it runs in `act`, which leaves React nothing to do later.
    flushSync(() => field.dispatchEvent(new Event('input', { bubbles: true })))
  }
}

beforeAll(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false)
})

afterEach(() => {
  cleanup()
  sheetLeaving.current = false
})

describe.each(LAYERS)('a web field in %s whose text is held outside it', (_, Layer) => {
  it('keeps every key of a fast typist', async () => {
    const { field, host } = await mountField(Layer)
    typeFast(field, 'old port')
    await rest()
    expect([field.value, host.text]).toEqual(['old port', 'old port'])
  })

  it('keeps a word typed into the middle of the text, caret included', async () => {
    const { field, host } = await mountField(Layer, { text: 'the town' })
    field.setSelectionRange(4, 4)
    for (const char of 'old ') {
      typeFast(field, char)
      await rest()
    }
    expect([field.value, host.text, field.selectionStart]).toEqual([
      'the old town',
      'the old town',
      8,
    ])
  })

  it('takes a write of its host’s, an earlier text of its own too', async () => {
    const { field, host } = await mountField(Layer)
    typeFast(field, 'town')
    flushSync(() => host.set('to'))
    await rest()
    expect([field.value, host.text]).toEqual(['to', 'to'])
    flushSync(() => host.set(''))
    await rest()
    expect(field.value).toBe('')
  })

  it('shows what a host holds that refuses keys', async () => {
    const accept = (typed: string) => typed.replace(/\D/g, '').slice(0, 3)
    const { field, host } = await mountField(Layer, { accept })
    typeFast(field, '1a234')
    await rest()
    expect([field.value, host.text]).toEqual(['123', '123'])
  })
})

describe('web fields of one host', () => {
  function Pair({ first, seen }: { first: boolean; seen: { text: string } }) {
    const [text, setText] = useState('')
    useLayoutEffect(() => {
      seen.text = text
    }, [seen, text])
    const field = (label: string) => (
      <Input aria-label={label} value={text} onChangeText={setText} />
    )
    return (
      <>
        {inSheet({ children: first ? field('first') : null })}
        {field('second')}
      </>
    )
  }

  it.each([
    ['plainly', false],
    ['in strict mode', true],
  ])(
    'hand one text to and fro, and one may unmount mid-word, %s',
    async (_mode, reactStrictMode) => {
      const seen = { text: '' }
      const pair = (first: boolean) => (
        <PortalHosts>
          <Pair first={first} seen={seen} />
        </PortalHosts>
      )
      const { rerender } = render(pair(true), { reactStrictMode })
      await rest()
      const [first, second] = ['first', 'second'].map((label) =>
        screen.getByLabelText<HTMLInputElement>(label),
      ) as [HTMLInputElement, HTMLInputElement]
      typeFast(first, 'old ')
      await rest()
      second.setSelectionRange(4, 4)
      typeFast(second, 'port')
      await rest()
      expect([first.value, second.value, seen.text]).toEqual(['old port', 'old port', 'old port'])
      first.setSelectionRange(8, 8)
      typeFast(first, ' town')
      rerender(pair(false))
      await rest()
      expect([second.value, seen.text]).toEqual(['old port town', 'old port town'])
    },
  )
})

describe('a web field in a bottom Sheet that closes mid-word', () => {
  it('keeps the keys that land while it leaves', async () => {
    const { field, host } = await mountField(inSheet)
    typeFast(field, 'to')
    await rest()
    sheetLeaving.current = true
    typeFast(field, 'w')
    await rest()
    typeFast(field, 'n')
    await rest()
    expect([field.value, host.text]).toEqual(['town', 'town'])
  })
})

// @vitest-environment jsdom
import { cleanup, render, renderHook, screen } from '@testing-library/react'
import { useLayoutEffect, useState, type ReactNode } from 'react'
// @ts-expect-error react-dom ships no types here and @types/react-dom is not installed
import { createPortal, flushSync } from 'react-dom'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  inSheet,
  BusyScreen,
  inNoLayer,
  inSheetsThreeDeep,
  inSlowSheets,
  PortalHosts,
  rest,
  sheetLeaving,
  type Layer,
} from './__tests__/late-portals'
import { useControlledTextSync } from './controlled-text-sync'
import { Input } from './input'
import { Textarea } from './textarea'

vi.mock('@/lib/density', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useDensity: () => ({ resolved: 'regular' }),
}))

// Web's Dialog, Select list and Popover are Radix's, over React's own portal.
const inRadix: Layer = ({ children }) => createPortal(children, document.body)

const LAYERS: [string, Layer][] = [
  ['a bottom Sheet', inSheet],
  ['three Sheets, one from another', inSheetsThreeDeep],
  ['a Popover opened from a Sheet', ({ children }) => inSheet({ children: inRadix({ children }) })],
  ['a Dialog', inRadix],
  ['no layer', inNoLayer],
]

type Host = { text: string; set: (text: string) => void }

async function mountField(
  Layer: Layer,
  {
    text = '',
    accept = (typed) => typed,
    beside,
    As = Input,
  }: {
    text?: string
    accept?: (typed: string) => string
    beside?: ReactNode
    As?: typeof Input | typeof Textarea
  } = {},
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
        <As aria-label="field" value={state} onChangeText={(typed) => setState(accept(typed))} />
      </Layer>
    )
  }
  render(
    <PortalHosts>
      <Consumer />
      {beside}
    </PortalHosts>,
  )
  await rest()
  const field = screen.getByLabelText<HTMLInputElement>('field')
  field.setSelectionRange(text.length, text.length)
  return { field, host }
}

function setText(field: HTMLElement, text: string) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, text)
}

/** Every text React DOM writes over a field's own: it writes the `value` attribute with it. */
async function writtenAtRest(field: HTMLElement) {
  const written: (string | null)[] = []
  const later = new MutationObserver((records) => {
    written.push(...records.map((record) => record.oldValue))
  })
  later.observe(field, { attributeFilter: ['value'], attributeOldValue: true })
  await rest()
  later.disconnect()
  return written
}

/** One key at the caret, `<` a Backspace, as a browser enters it. */
function key(field: HTMLInputElement, char: string) {
  const at = field.selectionStart ?? 0
  const kept = field.value.slice(0, char === '<' ? at - 1 : at) + (char === '<' ? '' : char)
  setText(field, kept + field.value.slice(at))
  field.setSelectionRange(kept.length, kept.length)
  // Not `fireEvent`: it runs in `act`, which leaves React nothing to do later.
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

/** Keys that each land before React gets to anything it left for later. */
function typeFast(field: HTMLInputElement, typed: string) {
  for (const char of typed) flushSync(() => key(field, char))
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

  it.each([
    ['ab<', 'a'],
    ['abc<<b', 'ab'],
  ])('shows nothing but what was typed while answers come in, %s', async (keys, typed) => {
    const { field, host } = await mountField(Layer)
    typeFast(field, keys)
    const written = await writtenAtRest(field)
    expect([field.value, host.text, written]).toEqual([typed, typed, []])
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

describe('a web field whose answer takes a slow device long', () => {
  it('waits for it, however long it takes', async () => {
    const { field, host } = await mountField(inSlowSheets)
    typeFast(field, 'to')
    const written = await writtenAtRest(field)
    expect([field.value, host.text, written]).toEqual(['to', 'to', []])
  })
})

describe('a Textarea in a bottom Sheet on web', () => {
  it('keeps a word typed into the middle of the text, caret included', async () => {
    const { field, host } = await mountField(inSheet, { text: 'the town', As: Textarea })
    field.setSelectionRange(4, 4)
    for (const char of 'old ') {
      typeFast(field, char)
      await rest()
    }
    expect(field.tagName).toBe('TEXTAREA')
    expect([field.value, host.text, field.selectionStart]).toEqual([
      'the old town',
      'the old town',
      8,
    ])
  })
})

describe.each(LAYERS)('a web field in %s on a screen that streams', (_, Layer) => {
  it('takes a clear at once, and the next key builds on it', async () => {
    const { field, host } = await mountField(Layer, { beside: <BusyScreen /> })
    typeFast(field, 'foo')
    await rest()
    expect([field.value, host.text]).toEqual(['foo', 'foo'])
    flushSync(() => host.set(''))
    await rest()
    expect([field.value, host.text]).toEqual(['', ''])
    typeFast(field, 'b')
    await rest()
    expect([field.value, host.text]).toEqual(['b', 'b'])
  })
})

describe('keys a host refused in a bottom Sheet on a screen that streams', () => {
  it('are answered by the echo of a later one, so a clear comes through', async () => {
    const accept = (typed: string) => typed.replace(/\D/g, '')
    const { field, host } = await mountField(inSheet, { accept, beside: <BusyScreen /> })
    typeFast(field, '1x<2')
    await rest()
    expect([field.value, host.text]).toEqual(['12', '12'])
    flushSync(() => host.set(''))
    await rest()
    expect([field.value, host.text]).toEqual(['', ''])
  })
})

describe('a web field elsewhere', () => {
  it('is handed exactly the props it was given, the same onChange included', () => {
    const args = { value: 'town', defaultValue: undefined, onChange: () => {} }
    const { result } = renderHook(() => useControlledTextSync(args))
    expect(result.current).toEqual({ hostRef: undefined, fieldProps: args })
    expect(result.current.fieldProps.onChange).toBe(args.onChange)
  })

  it.each([
    ['a Dialog', inRadix],
    ['no layer', inNoLayer],
  ])('takes a refused key back before it is drawn, in %s', async (_, Layer) => {
    const { field } = await mountField(Layer, { accept: (typed) => typed.replace(/\D/g, '') })
    typeFast(field, '1x')
    expect(field.value).toBe('1')
  })

  it('keeps the text of a field nobody holds, and leaves it uncontrolled', async () => {
    const warn = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <PortalHosts>
        {inSheet({ children: <Input aria-label="field" defaultValue="to" /> })}
      </PortalHosts>,
    )
    await rest()
    const field = screen.getByLabelText<HTMLInputElement>('field')
    expect(field.value).toBe('to')
    field.setSelectionRange(2, 2)
    typeFast(field, 'wn')
    await rest()
    expect(field.value).toBe('town')
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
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

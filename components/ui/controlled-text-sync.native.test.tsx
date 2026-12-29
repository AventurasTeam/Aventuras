// @vitest-environment jsdom
import { cleanup, render, renderHook, screen } from '@testing-library/react'
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useReducer,
  useState,
  type Dispatch,
  type ReactNode,
  type RefObject,
} from 'react'
// @ts-expect-error react-dom ships no types here and @types/react-dom is not installed
import { flushSync } from 'react-dom'
import type { TextInput } from 'react-native'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { create } from 'zustand'

import { NumberInput } from '@/components/compounds/number-input'

import { Input } from './input'
import { LayerExitContext } from './layer-exit'
import { Textarea } from './textarea'

const commands = vi.hoisted(() => ({ setTextAndSelection: vi.fn(), built: [] as string[][] }))

// The unit project aliases react-native to react-native-web, which has no host commands.
vi.mock('react-native', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  codegenNativeCommands: ({ supportedCommands }: { supportedCommands: string[] }) => {
    commands.built.push(supportedCommands)
    return { setTextAndSelection: commands.setTextAndSelection }
  },
}))

vi.mock('./controlled-text-sync', () => import('./controlled-text-sync.native'))
vi.mock('@/lib/density', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useDensity: () => ({ resolved: 'regular' }),
}))

const { useControlledTextSync } = await import('./controlled-text-sync.native')

type SyncChange = NonNullable<ReturnType<typeof useControlledTextSync>['fieldProps']['onChange']>

/** Android's text field: its text changes at once, and JS hears of it by event (ReactEditText). */
class NativeField {
  text: string
  caret: number
  onChange: SyncChange = () => {}
  /** Every text JS wrote over the field's own. */
  readonly rewrites: string[] = []
  private eventCount = 0

  constructor(text: string) {
    this.text = text
    this.caret = text.length
  }

  /** Puts `text` at the caret; the returned call delivers the event. */
  key(text: string): () => void {
    return this.replace(this.caret, this.caret, text)
  }

  backspace(): () => void {
    return this.replace(this.caret - 1, this.caret, '')
  }

  /** Any edit, as an autocorrection makes one behind the caret. */
  replace(from: number, to: number, text: string): () => void {
    this.text = this.text.slice(0, from) + text + this.text.slice(to)
    this.caret = this.caret > to ? this.caret + text.length - (to - from) : from + text.length
    this.eventCount += 1
    const nativeEvent = { text: this.text, eventCount: this.eventCount }
    return () => this.onChange({ nativeEvent } as Parameters<SyncChange>[0])
  }

  setTextAndSelection(eventCount: number, text: string, start: number, end: number): void {
    if (eventCount < this.eventCount) return
    // SpannableStringBuilder.replace keeps a caret inside the text in proportion.
    if (this.caret === this.text.length) this.caret = text.length
    else this.caret = Math.floor((this.caret * text.length) / this.text.length)
    this.text = text
    this.rewrites.push(text)
    if (start !== -1 && end !== -1) this.caret = end
  }
}

// The two portals as their libraries write them: each hands its children on from a passive effect,
// @gorhom/portal (a bottom Sheet) through a reducer, @rn-primitives/portal (a Dialog, a Popover)
// through a store.
const SheetPortalContext = createContext<Dispatch<ReactNode>>(() => {})

function SheetPortalProvider({ children }: { children: ReactNode }) {
  const [portaled, dispatch] = useReducer((_: ReactNode, next: ReactNode) => next, null)
  return (
    <SheetPortalContext.Provider value={dispatch}>
      {children}
      {portaled}
    </SheetPortalContext.Provider>
  )
}

// Once its exit starts, gorhom's modal drops what it is handed (`handlePortalRender`).
const sheetLeaving = { current: false }

function SheetPortal({ children }: { children: ReactNode }) {
  const dispatch = useContext(SheetPortalContext)
  useEffect(() => {
    if (!sheetLeaving.current) dispatch(children)
  }, [dispatch, children])
  return null
}

const useDialogPortal = create<{ portaled: ReactNode }>(() => ({ portaled: null }))

function DialogPortalHost() {
  return useDialogPortal((state) => state.portaled)
}

function DialogPortal({ children }: { children: ReactNode }) {
  useEffect(() => useDialogPortal.setState({ portaled: children }), [children])
  useEffect(() => () => useDialogPortal.setState({ portaled: null }), [])
  return null
}

type FieldHost = { value: unknown; setValue: (value: string | number | null) => void }
type Host = { text: string; set: (text: string) => void }
type Layer = (props: { children: ReactNode }) => ReactNode

function Field({
  native,
  value,
  onChangeText,
}: {
  native: NativeField
  value: string
  onChangeText: (text: string) => void
}) {
  const { hostRef, fieldProps } = useControlledTextSync({
    value,
    defaultValue: undefined,
    onChange: (event) => onChangeText(event.nativeEvent.text),
  })
  useLayoutEffect(() => {
    ;(hostRef as RefObject<unknown>).current = native
    native.onChange = fieldProps.onChange!
  })
  return null
}

const inSheet: Layer = ({ children }) => (
  <SheetPortal>
    <LayerExitContext.Provider value={sheetLeaving}>{children}</LayerExitContext.Provider>
  </SheetPortal>
)
const inDialog: Layer = ({ children }) => <DialogPortal>{children}</DialogPortal>
const inPopoverOfSheet: Layer = ({ children }) => (
  <SheetPortal>
    <DialogPortal>{children}</DialogPortal>
  </SheetPortal>
)
const inNoLayer: Layer = ({ children }) => children

/** A field in `Layer` whose text is held outside it; `accept` is what the host makes of a key. */
async function mountField(
  Layer: Layer,
  {
    text = '',
    accept = (typed) => typed,
  }: { text?: string; accept?: (typed: string) => string } = {},
) {
  let native = new NativeField(text)
  let setMount: (mount: number) => void = () => {}
  const host: Host = { text, set: () => {} }
  function Consumer() {
    const [state, setState] = useState(text)
    const [mount, setMountState] = useState(0)
    useLayoutEffect(() => {
      host.text = state
      host.set = setState
      setMount = setMountState
    }, [state])
    return (
      <Layer>
        <Field
          key={mount}
          native={native}
          value={state}
          onChangeText={(typed) => setState(accept(typed))}
        />
      </Layer>
    )
  }
  render(
    <SheetPortalProvider>
      <Consumer />
      <DialogPortalHost />
    </SheetPortalProvider>,
  )
  await rest()
  const leave = () => {
    sheetLeaving.current = true
  }
  const remount = async () => {
    native = new NativeField(host.text)
    flushSync(() => setMount(1))
    await rest()
    return native
  }
  return { native, host, leave, remount }
}

/** React Native renders a key's update before the next event, as a discrete one. */
function deliver(...events: (() => void)[]) {
  flushSync(() => {
    for (const event of events) event()
  })
}

/** Keys that each land before React gets to anything it left for later. */
function typeFast(native: NativeField, text: string) {
  for (const char of text) deliver(char === '<' ? native.backspace() : native.key(char))
}

async function rest() {
  for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setTimeout(resolve, 0))
}

beforeAll(() => {
  // React's own scheduling is what these tests are about, and `act` replaces it.
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false)
  commands.setTextAndSelection.mockImplementation((host: unknown, ...args: unknown[]) => {
    if (host instanceof NativeField)
      host.setTextAndSelection(...(args as Parameters<NativeField['setTextAndSelection']>))
    if (host instanceof HTMLInputElement || host instanceof HTMLTextAreaElement)
      host.value = String(args[1])
  })
})

afterEach(() => {
  cleanup()
  sheetLeaving.current = false
})

describe('useControlledTextSync on native', () => {
  it('pushes a diverging value through the public host commands, not a deep import', () => {
    expect(commands.built).toEqual([['setTextAndSelection']])
    const host = {} as TextInput
    const { result, rerender } = renderHook(
      ({ value }: { value: string }) =>
        useControlledTextSync({ value, defaultValue: undefined, onChange: undefined }),
      { initialProps: { value: 'ab' } },
    )
    ;(result.current.hostRef as { current: TextInput | null }).current = host
    rerender({ value: 'abc' })
    expect(commands.setTextAndSelection).toHaveBeenCalledWith(host, 0, 'abc', 3, 3)
  })
})

const LAYERS: [string, Layer][] = [
  ['a bottom Sheet', inSheet],
  ['a Dialog', inDialog],
  ['a Popover opened from a Sheet', inPopoverOfSheet],
  ['no layer', inNoLayer],
]

describe.each(LAYERS)('a field in %s whose text is held outside it', (_, Layer) => {
  it('keeps every key of a fast typist, and writes nothing over them', async () => {
    const { native, host } = await mountField(Layer)
    typeFast(native, 'old port')
    await rest()
    expect([native.text, host.text]).toEqual(['old port', 'old port'])
    expect(native.rewrites).toEqual([])
  })

  it('keeps a word typed into the middle of the text, caret included', async () => {
    const { native, host } = await mountField(Layer, { text: 'the town' })
    native.caret = 4
    typeFast(native, 'old ')
    await rest()
    expect([native.text, host.text, native.caret]).toEqual(['the old town', 'the old town', 8])
    expect(native.rewrites).toEqual([])
  })

  it('keeps keys that go back over an earlier text', async () => {
    const { native, host } = await mountField(Layer)
    typeFast(native, 'ab<<ac<b')
    await rest()
    expect([native.text, host.text]).toEqual(['ab', 'ab'])
    expect(native.rewrites).toEqual([])
  })

  it('keeps keys whose texts React takes several at a time', async () => {
    const { native, host } = await mountField(Layer)
    deliver(native.key('a'), native.key('b'))
    deliver(native.key('c'), native.key('d'), native.key('e'))
    deliver(native.backspace())
    await rest()
    expect([native.text, host.text]).toEqual(['abcd', 'abcd'])
    expect(native.rewrites).toEqual([])
  })

  it('keeps a paste and a corrected word among the keys', async () => {
    const { native, host } = await mountField(Layer)
    typeFast(native, 'teh ')
    deliver(native.replace(0, 3, 'the'))
    typeFast(native, 'o')
    deliver(native.key('ld port '))
    typeFast(native, 'to')
    await rest()
    expect([native.text, host.text]).toEqual(['the old port to', 'the old port to'])
    expect(native.rewrites).toEqual([])
  })

  it.each([
    ['a text it never held', 'castle'],
    ['no text, a clear button', ''],
    ['the text of two keys ago, an undo', 'to'],
    ['the text it opened with, a discard', 't'],
  ])('takes %s from its host while keys are still under way', async (_text, written) => {
    const { native, host } = await mountField(Layer, { text: 't' })
    typeFast(native, 'own')
    flushSync(() => host.set(written))
    await rest()
    expect([native.text, host.text]).toEqual([written, written])
  })

  it('takes an earlier text its host writes in the same update as a key', async () => {
    const { native, host } = await mountField(Layer)
    typeFast(native, 'to')
    deliver(native.key('w'), () => host.set('to'))
    await rest()
    expect([native.text, host.text]).toEqual(['to', 'to'])
  })

  it('takes each of its host’s writes at rest, with the caret at the end', async () => {
    const { native, host } = await mountField(Layer)
    typeFast(native, 'town')
    await rest()
    for (const written of ['to', 'town', '', 'town']) {
      native.caret = 0
      flushSync(() => host.set(written))
      await rest()
      expect([native.text, native.caret]).toEqual([written, written.length])
    }
  })

  it('goes on from what its host wrote', async () => {
    const { native, host } = await mountField(Layer)
    typeFast(native, 'town')
    flushSync(() => host.set('to'))
    await rest()
    typeFast(native, 'wer')
    await rest()
    expect([native.text, host.text]).toEqual(['tower', 'tower'])
  })

  it.each([
    ['caps', (typed: string) => typed.slice(0, 3), '12345', '123'],
    ['filters', (typed: string) => typed.replace(/\D/g, ''), '1a2b', '12'],
    ['trims', (typed: string) => typed.trim(), '12 ', '12'],
    ['reformats', (typed: string) => typed.toUpperCase(), 'port', 'PORT'],
    ['refuses', () => '', 'x', ''],
  ])('shows what a host holds that %s the text', async (_verb, accept, typed, held) => {
    const { native, host } = await mountField(Layer, { accept })
    typeFast(native, typed)
    await rest()
    expect([native.text, host.text]).toEqual([held, held])
  })

  it('keeps the caret in place when its host refuses a key in the middle', async () => {
    const { native, host } = await mountField(Layer, {
      text: '123456',
      accept: (typed) => typed.replace(/\D/g, ''),
    })
    native.caret = 2
    typeFast(native, 'x')
    await rest()
    expect([native.text, host.text, native.caret]).toEqual(['123456', '123456', 2])
  })
})

describe('a bottom Sheet that closes mid-word', () => {
  it('keeps the keys that land while it leaves, though it hands no value on', async () => {
    const { native, host, leave } = await mountField(inSheet)
    typeFast(native, 'to')
    leave()
    typeFast(native, 'w')
    await rest()
    typeFast(native, 'n')
    await rest()
    expect([native.text, host.text]).toEqual(['town', 'town'])
  })
})

describe('fields of their own', () => {
  it('starts a remounted field from its host’s text, whatever was under way', async () => {
    const { native, host, remount } = await mountField(inSheet)
    typeFast(native, 'tow')
    const next = await remount()
    expect([next.text, host.text]).toEqual(['tow', 'tow'])
    typeFast(next, 'n')
    await rest()
    expect([next.text, host.text]).toEqual(['town', 'town'])
  })

  it('keeps the keys of two fields typed into in turn', async () => {
    const [first, second] = [await mountField(inNoLayer), await mountField(inSheet)]
    for (const char of 'port') {
      typeFast(first.native, char)
      typeFast(second.native, char)
    }
    await rest()
    expect([first.native.text, second.native.text]).toEqual(['port', 'port'])
    expect([first.host.text, second.host.text]).toEqual(['port', 'port'])
  })
})

/** `fireEvent` would run it in `act`, which leaves React nothing to do later. */
function enterText(element: HTMLElement, text: string) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value')?.set?.call(element, text)
  flushSync(() => element.dispatchEvent(new Event('input', { bubbles: true })))
}

// RN Web's fields over the native sync: it gives them no `value`, so the element's text is native's.
describe.each([
  ['a bottom Sheet', inSheet],
  ['no layer', inNoLayer],
])('the app’s fields in %s, their text held outside it', (_, Layer) => {
  async function typeInto(field: (host: FieldHost) => ReactNode, typed: string) {
    const seen: { value: unknown } = { value: undefined }
    function Consumer() {
      const [value, setValue] = useState<string | number | null>(null)
      useLayoutEffect(() => {
        seen.value = value
      })
      return <Layer>{field({ value, setValue })}</Layer>
    }
    render(
      <SheetPortalProvider>
        <Consumer />
      </SheetPortalProvider>,
    )
    await rest()
    const element = screen.getByLabelText<HTMLInputElement>('field')
    for (const char of typed) {
      enterText(element, element.value + char)
    }
    await rest()
    return { shown: element.value, held: seen.value }
  }

  const asText = (value: unknown) => (typeof value === 'string' ? value : '')

  it('Input keeps every key', async () => {
    const field = ({ value, setValue }: FieldHost) => (
      <Input aria-label="field" value={asText(value)} onChangeText={setValue} />
    )
    expect(await typeInto(field, 'town')).toEqual({ shown: 'town', held: 'town' })
  })

  it('Textarea keeps every key and line', async () => {
    const field = ({ value, setValue }: FieldHost) => (
      <Textarea aria-label="field" value={asText(value)} onChangeText={setValue} />
    )
    const typed = 'a\nb\n'
    expect(await typeInto(field, typed)).toEqual({ shown: typed, held: typed })
  })

  it.each([
    ['131072', 131072],
    ['0,5', 0.5],
    ['1.', 1],
    ['-', Number.NaN],
  ])('NumberInput keeps %s as typed', async (typed, held) => {
    const field = ({ value, setValue }: FieldHost) => (
      <NumberInput
        label="field"
        integer={false}
        value={value as number | null}
        onChange={setValue}
      />
    )
    expect(await typeInto(field, typed)).toEqual({ shown: typed, held })
  })
})

// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState, type ComponentProps, type ReactNode } from 'react'
import type { TextInput } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { commitPendingText } from '@/components/ui/pending-text'

import { TagInput } from './tag-input'

type FieldProps = ComponentProps<typeof TextInput>

const field = vi.hoisted(() => ({ props: {} as Record<string, unknown> }))
const back = vi.hoisted(() => ({ handlers: [] as (() => boolean)[] }))
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return {
    ...rn,
    BackHandler: {
      addEventListener: (_: string, handler: () => boolean) => {
        back.handlers.push(handler)
        return { remove: () => back.handlers.splice(back.handlers.indexOf(handler), 1) }
      },
    },
    Platform: {
      ...rn.Platform,
      OS: 'android',
      select: (options: Record<string, unknown>) =>
        options.android ?? options.native ?? options.default,
    },
    TextInput: (props: Record<string, unknown>) => {
      field.props = props
      return null
    },
  }
})
// Stubbed: it ships JSX the unit bundler can't load.
vi.mock('@/components/ui/tag', () => ({ Tag: ({ children }: { children: ReactNode }) => children }))

const onChange = vi.fn()

beforeEach(() => {
  onChange.mockClear()
})
afterEach(cleanup)

/** Android's events for one burst: each finds the handlers of the render before the burst. */
function burst(send: (props: FieldProps) => void) {
  const props = field.props as FieldProps
  act(() => send(props))
}

const event = <Handler,>(nativeEvent: object) =>
  ({ nativeEvent }) as unknown as Handler extends (e: infer E) => void ? E : never
const submit = (props: FieldProps, text: string) =>
  props.onSubmitEditing?.(event<NonNullable<FieldProps['onSubmitEditing']>>({ text }))
/** Android's blur names no text; the end of editing right after it does. */
const leave = (props: FieldProps, text: string) => {
  props.onBlur?.(event<NonNullable<FieldProps['onBlur']>>({ target: 1 }))
  props.onEndEditing?.(event<NonNullable<FieldProps['onEndEditing']>>({ text }))
}

describe.each([
  ['Enter', submit],
  ['leaving the field', leave],
])('TagInput on %s right after the last key', (_, commit) => {
  it('commits the tag with that key', () => {
    render(<TagInput value={['noir']} onChange={onChange} />)
    act(() => (field.props as FieldProps).onChangeText?.('tow'))
    burst((props) => {
      props.onChangeText?.('town')
      commit(props, 'town')
    })
    expect(onChange.mock.calls).toEqual([[['noir', 'town']]])
    expect(field.props.value).toBe('')
  })

  it('commits both tags of a text whose separator is not taken out yet', () => {
    render(<TagInput value={['noir']} onChange={onChange} />)
    burst((props) => {
      props.onChangeText?.('town,')
      props.onChangeText?.('town,sea')
      commit(props, 'town,sea')
    })
    expect(onChange).toHaveBeenLastCalledWith(['noir', 'town', 'sea'])
  })

  it('commits nothing while disabled, and keeps the text', () => {
    const { rerender } = render(<TagInput value={[]} onChange={onChange} />)
    act(() => (field.props as FieldProps).onChangeText?.('town'))
    rerender(<TagInput value={[]} onChange={onChange} disabled />)
    burst((props) => commit(props, 'town'))
    expect(onChange).not.toHaveBeenCalled()
    expect(field.props.value).toBe('town')
  })
})

/** The hardware Back as Android deals it: the newest listener first, true ends it there. */
const pressBack = () => {
  let taken = false
  act(() => {
    taken = back.handlers.at(-1)?.() ?? false
  })
  return taken
}
const type = (text: string) => act(() => (field.props as FieldProps).onChangeText?.(text))

describe('TagInput on the hardware Back', () => {
  it('enters a half-typed tag and takes that press alone', () => {
    render(<TagInput value={['noir']} onChange={onChange} />)
    type('tow')

    expect(pressBack()).toBe(true)
    expect(onChange.mock.calls).toEqual([[['noir', 'tow']]])
    expect(pressBack()).toBe(false)
  })

  it.each([
    ['nothing typed', ''],
    ['only blanks', '  '],
    ['a tag it already has', 'noir'],
  ])('leaves the press alone with %s', (_, text) => {
    render(<TagInput value={['noir']} onChange={onChange} />)
    type(text)

    expect(pressBack()).toBe(false)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('leaves the press alone while disabled', () => {
    const { rerender } = render(<TagInput value={[]} onChange={onChange} />)
    type('tow')
    rerender(<TagInput value={[]} onChange={onChange} disabled />)

    expect(pressBack()).toBe(false)
  })
})

/** A row under the app's root, as the layout wires it, with buttons outside the field. */
function Row({ onPress }: { onPress: (row: { title: string; tags: string[] }) => void }) {
  const [title, setTitle] = useState('Tower')
  const [tags, setTags] = useState(['noir'])
  return (
    <div onTouchStart={commitPendingText}>
      <button onClick={() => onPress({ title, tags })}>Back</button>
      <button onClick={() => onPress({ title, tags })}>Save</button>
      <button onClick={() => setTitle('Keep')}>Rename</button>
      <TagInput value={tags} onChange={setTags} />
    </div>
  )
}

// RN Web's responder system reads the first changed touch of any touch event.
const touch = (target: Element) =>
  fireEvent.touchStart(target, { changedTouches: [{ identifier: 0, target }] })

/** The touch, then the press its lift makes: the render in between is the app's too. */
const tap = (name: string) => {
  const target = screen.getByText(name)
  touch(target)
  fireEvent.click(target)
}

describe('TagInput on a touch outside it', () => {
  it('has the tag in the row before the back arrow acts', () => {
    const pressed = vi.fn()
    render(<Row onPress={pressed} />)
    type('half')

    tap('Back')

    expect(pressed.mock.calls).toEqual([[{ title: 'Tower', tags: ['noir', 'half'] }]])
  })

  it('has it beside another change when Save acts', () => {
    const pressed = vi.fn()
    render(<Row onPress={pressed} />)
    tap('Rename')
    type('half')

    tap('Save')

    expect(pressed.mock.calls).toEqual([[{ title: 'Keep', tags: ['noir', 'half'] }]])
  })

  it('changes nothing on a touch inside the field, and still enters on the next outside', () => {
    render(<TagInput value={['noir']} onChange={onChange} />)
    type('half')

    touch(screen.getByText('noir'))
    act(() => commitPendingText())
    expect(onChange).not.toHaveBeenCalled()

    act(() => commitPendingText())
    expect(onChange.mock.calls).toEqual([[['noir', 'half']]])
  })
})

describe('TagInput on Backspace', () => {
  const backspace = (props: FieldProps) =>
    props.onKeyPress?.(event<NonNullable<FieldProps['onKeyPress']>>({ key: 'Backspace' }))

  it('keeps the last tag as it takes back a letter typed right before', () => {
    render(<TagInput value={['noir', 'sea']} onChange={onChange} />)
    burst((props) => {
      props.onChangeText?.('t')
      backspace(props)
      props.onChangeText?.('')
    })
    expect(onChange).not.toHaveBeenCalled()

    burst(backspace)
    expect(onChange.mock.calls).toEqual([[['noir']]])
  })

  // Its list lacks the new tag still, so a removal from it would take two.
  it('takes no tag right after Enter has made one of the text', () => {
    render(<TagInput value={['noir']} onChange={onChange} />)
    act(() => (field.props as FieldProps).onChangeText?.('sea'))
    burst((props) => {
      submit(props, 'sea')
      backspace(props)
    })
    expect(onChange.mock.calls).toEqual([[['noir', 'sea']]])
  })
})

// A keyboard reports a key's press before its change of the text (RN's documented order) or after
// it (a composing keyboard's path in RN's Android input connection). Renders run between the two.
const press = (key: string) =>
  burst((props) => props.onKeyPress?.(event<NonNullable<FieldProps['onKeyPress']>>({ key })))
const change = (text: string) => burst((props) => props.onChangeText?.(text))

describe.each([
  [
    'press first',
    (key: string, text: string) => {
      press(key)
      change(text)
    },
  ],
  [
    'change first',
    (key: string, text: string) => {
      change(text)
      press(key)
    },
  ],
])('TagInput under a keyboard that reports the %s', (_, type) => {
  it.each([
    ['a lone letter', [['t', 't']], ['']],
    [
      'two letters',
      [
        ['t', 't'],
        ['o', 'to'],
      ],
      ['t', ''],
    ],
  ])('takes back %s and no tag, then a tag at rest', (_name, keys, taken) => {
    render(<TagInput value={['noir', 'sea']} onChange={onChange} />)
    for (const [key, text] of keys) type(key, text)
    for (const text of taken) type('Backspace', text)
    expect(onChange).not.toHaveBeenCalled()

    press('Backspace')
    expect(onChange.mock.calls).toEqual([[['noir']]])
  })
})

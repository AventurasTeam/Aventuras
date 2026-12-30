import {
  createElement,
  useImperativeHandle,
  useLayoutEffect,
  useState,
  type ReactNode,
  type Ref,
} from 'react'
import type { TextInput } from 'react-native'

import { rest } from './late-portals'

// The native text field with a device's timing: a key renders in a task of its own, and its effects
// in a later one. A test file hands `react-native` to `fakeReactNative` and points the text sync at
// its native half.

type FieldProps = Record<string, unknown> & { 'aria-label'?: string; ref?: Ref<Instance> }

/** One mounted native field: the props it was handed last, and the text it shows. */
type Instance = { props: FieldProps; text: string }

const fields = new Map<string | undefined, FieldProps>()
const mounted = new Set<Instance>()
let eventCount = 0

function FakeTextInput(props: FieldProps): ReactNode {
  const [instance] = useState<Instance>(() => ({
    props,
    text: String(props.defaultValue ?? ''),
  }))
  useImperativeHandle(props.ref, () => instance, [instance])
  useLayoutEffect(() => {
    instance.props = props
    mounted.add(instance)
    fields.set(props['aria-label'], props)
  })
  useLayoutEffect(() => () => void mounted.delete(instance), [instance])
  return null
}

// The unit project resolves react-native to RN Web, so the native branch needs its platform pinned.
export async function fakeReactNative(importOriginal: () => Promise<unknown>) {
  const rn = (await importOriginal()) as { Platform: object }
  return {
    ...rn,
    codegenNativeCommands: () => ({
      setTextAndSelection: (host: Instance, _count: number, text: string) => {
        host.text = text
      },
    }),
    TextInput: (props: FieldProps) => createElement(FakeTextInput, props),
    Platform: {
      ...rn.Platform,
      OS: 'android',
      select: (spec: Record<string, unknown>) =>
        'android' in spec ? spec.android : 'native' in spec ? spec.native : spec.default,
    },
  }
}

const event = (text: string) => {
  eventCount += 1
  return { nativeEvent: { text, eventCount }, persist: () => {} } as never
}
const field = (label: string) => fields.get(label) as React.ComponentProps<typeof TextInput>

export function typeInto(label: string, text: string): void {
  const { onChange, onChangeText } = field(label)
  onChange?.(event(text))
  onChangeText?.(text)
}

export function pressEnter(label: string, text: string): void {
  field(label).onSubmitEditing?.(event(text))
}

/**
 * The field showing `text` now, held as the user holds it: typing reaches whatever that same field
 * is handed at the time, however its place or its value has changed since.
 */
export function holdField(label: string, text: string) {
  const held = [...mounted].find((f) => f.props['aria-label'] === label && f.text === text)
  if (held === undefined) throw new Error(`no ${label} field showing "${text}"`)
  const stillThere = () => {
    if (!mounted.has(held)) throw new Error(`the ${label} field held is gone`)
  }
  return {
    type(next: string): void {
      stillThere()
      held.text = next
      const { onChange, onChangeText } = held.props as React.ComponentProps<typeof TextInput>
      onChange?.(event(next))
      onChangeText?.(next)
    },
    text(): string {
      stillThere()
      return held.text
    },
  }
}

const nextTask = () => new Promise<void>((resolve) => void setImmediate(resolve))

/** How long after its last key an Enter comes. */
export const GAPS: [string, () => Promise<void>][] = [
  ['before the key renders', async () => {}],
  ['a task after the key', nextTask],
  ['two tasks after the key', () => nextTask().then(nextTask)],
  ['at rest', rest],
]

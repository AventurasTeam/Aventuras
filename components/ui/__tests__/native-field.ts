import { createElement, useLayoutEffect, type ReactNode } from 'react'
import type { TextInput } from 'react-native'

import { rest } from './late-portals'

// The native text field with a device's timing: a key renders in a task of its own, and its effects
// in a later one. A test file hands `react-native` to `fakeReactNative` and points the text sync at
// its native half.

type FieldProps = Record<string, unknown> & { 'aria-label'?: string }

const fields = new Map<string | undefined, FieldProps>()
let eventCount = 0

function FakeTextInput(props: FieldProps): ReactNode {
  useLayoutEffect(() => {
    fields.set(props['aria-label'], props)
  })
  return null
}

// The unit project resolves react-native to RN Web, so the native branch needs its platform pinned.
export async function fakeReactNative(importOriginal: () => Promise<unknown>) {
  const rn = (await importOriginal()) as { Platform: object }
  return {
    ...rn,
    codegenNativeCommands: () => ({ setTextAndSelection: () => {} }),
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

const nextTask = () => new Promise<void>((resolve) => void setImmediate(resolve))

/** How long after its last key an Enter comes. */
export const GAPS: [string, () => Promise<void>][] = [
  ['before the key renders', async () => {}],
  ['a task after the key', nextTask],
  ['two tasks after the key', () => nextTask().then(nextTask)],
  ['at rest', rest],
]

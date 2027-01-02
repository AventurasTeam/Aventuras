// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { useLayoutEffect, useState, type ComponentProps, type ReactNode } from 'react'
import type { TextInput } from 'react-native'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { PortalHosts, rest } from './__tests__/late-portals'
import { Autocomplete } from './autocomplete'
import { Input } from './input'

// The real Autocomplete, list and field over the native text sync, with a device's timing: a key
// renders in a task of its own, and its effects in a later one.

type FieldProps = ComponentProps<typeof TextInput>
const device = vi.hoisted(() => ({
  field: null as { props: Record<string, unknown> } | null,
  eventCount: 0,
}))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'tablet' }))
vi.mock('./controlled-text-sync', () => import('./controlled-text-sync.native'))
// This project resolves react-native to RN Web, so the native branch needs its platform pinned.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return {
    ...rn,
    codegenNativeCommands: () => ({ setTextAndSelection: () => {} }),
    TextInput: function FakeTextInput(props: Record<string, unknown>) {
      useLayoutEffect(() => {
        device.field = { props }
      })
      return null
    },
    Platform: {
      ...rn.Platform,
      OS: 'android',
      select: (spec: Record<string, unknown>) =>
        'android' in spec ? spec.android : 'native' in spec ? spec.native : spec.default,
    },
  }
})
// Stubbed: each ships native code, JSX or Flow the unit bundler can't load.
vi.mock('@gorhom/bottom-sheet', () => ({
  BottomSheetSectionList: null,
  SCROLLABLE_STATUS: {},
  useBottomSheetInternal: () => ({}),
}))
vi.mock('@rn-primitives/popover', () => ({}))
vi.mock('@rn-primitives/portal', () => ({
  Portal: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('@rn-primitives/slot', () => ({ Slot: null }))
vi.mock('lucide-react-native', () => ({ Check: null, Search: null, X: null }))
vi.mock('react-native-gesture-handler', () => ({
  ScrollView: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('react-native-reanimated', () => ({ useAnimatedReaction: () => {} }))
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: null }))
vi.mock('react-native-screens', () => ({ FullWindowOverlay: null }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@/components/ui/dialog', () => ({
  Dialog: () => null,
  DialogContent: () => null,
  DialogTitle: () => null,
}))
vi.mock('@/components/ui/sheet', () => ({ Sheet: () => null, SheetContent: () => null }))

const event = (text: string) => {
  device.eventCount += 1
  return { nativeEvent: { text, eventCount: device.eventCount }, persist: () => {} } as never
}
const field = () => device.field!.props as FieldProps
function key(text: string) {
  const { onChange, onChangeText } = field()
  onChange?.(event(text))
  onChangeText?.(text)
}

const nextTask = () => new Promise<void>((resolve) => void setImmediate(resolve))
const GAPS: [string, () => Promise<void>][] = [
  ['before the key renders', async () => {}],
  ['a task after the key', nextTask],
  ['two tasks after the key', () => nextTask().then(nextTask)],
  ['at rest', rest],
]

// Without act, which would run every effect at once.
beforeAll(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false))
beforeEach(() => {
  device.field = null
})
afterEach(cleanup)

describe.each(GAPS)('Enter in a tablet’s field over its suggestions, %s', (_, gap) => {
  it.each([
    [
      'picks the entry the text matches',
      ['Magic items', 'Places'],
      ['M', 'Ma'],
      'Mag',
      'Magic items',
    ],
    [
      'picks a whole entry, not one that holds it',
      ['Dark magic', 'Magic'],
      ['Ma', 'Magi'],
      'Magic',
      'Magic',
    ],
  ])('%s', async (_case, entries, before, last, picked) => {
    const stored: string[] = []
    function Host() {
      const [category, setCategory] = useState('')
      useLayoutEffect(() => void stored.push(category), [category])
      return (
        <Autocomplete
          label="Category"
          value={category}
          onValueChange={setCategory}
          sourceList={entries}
          casingNormalization="as-typed"
        />
      )
    }
    render(
      <PortalHosts>
        <Host />
      </PortalHosts>,
    )
    await rest()
    field().onFocus?.(event(''))
    for (const text of before) {
      key(text)
      await rest()
    }

    key(last)
    await gap()
    field().onSubmitEditing?.(event(last))
    await rest()
    await rest()

    expect(stored.at(-1)).toBe(picked)
  })
})

// The first is held and answered by then, and about to run.
it('makes one run of an Enter and the one a task after it', async () => {
  const submitted: string[] = []
  function Host() {
    const [name, setName] = useState('')
    return (
      <Input
        value={name}
        onChangeText={setName}
        onSubmitEditing={() => void submitted.push(name)}
      />
    )
  }
  render(<Host />)
  await rest()

  key('Fast')
  await nextTask()
  field().onSubmitEditing?.(event('Fast'))
  await nextTask()
  field().onSubmitEditing?.(event('Fast'))
  await rest()

  expect(submitted).toEqual(['Fast'])
})

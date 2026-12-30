// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { useForm, type UseFormReturn } from 'react-hook-form'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { rest } from '@/components/ui/__tests__/late-portals'
import { holdField } from '@/components/ui/__tests__/native-field'
import { t } from '@/lib/i18n'
import { characterDraftFrom, type CharacterDraft } from '@/lib/world'

import { RelationshipsEditor } from './relationships-editor'
import { StackablesEditor } from './stackables-editor'

// The real editors, form and fields over the native text sync. A reset outside React, as a save or
// a store patch makes one, renders a task later: a key can come first.

const pressed = vi.hoisted(() => new Map<string, () => void>())

vi.mock('react-native', async (importOriginal) =>
  (await import('@/components/ui/__tests__/native-field')).fakeReactNative(importOriginal),
)
vi.mock(
  '@/components/ui/controlled-text-sync',
  () => import('@/components/ui/controlled-text-sync.native'),
)
// Stubbed: each ships native code, JSX or Flow the unit bundler can't load.
vi.mock('@/components/compounds/entity-picker', () => ({ EntityPicker: () => null }))
vi.mock('@/components/compounds/form-row', () => ({
  FormRow: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('@/components/compounds/list-row', () => ({
  ListRow: ({ label, onPress }: { label: string; onPress: () => void }) => {
    pressed.set(label, onPress)
    return null
  },
}))
vi.mock('@/components/compounds/number-input', () => ({ NumberInput: () => null }))
vi.mock('@/components/entity/entity-kind-icon', () => ({ EntityKindIcon: () => null }))
vi.mock('@/components/entity/entity-row', () => ({ ENTITY_STATUS_TONE: {} }))
vi.mock('@/components/ui/button', () => ({ Button: () => null }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@/components/ui/icon-action', () => ({
  IconAction: ({ label, onPress }: { label: string; onPress: () => void }) => {
    pressed.set(label, onPress)
    return null
  },
}))
vi.mock('@/components/ui/tag', () => ({ Tag: () => null }))
vi.mock('@/components/ui/text', () => ({ Text: () => null }))
vi.mock('lucide-react-native', () => ({
  ChevronDown: null,
  ChevronRight: null,
  Plus: null,
  Trash2: null,
}))

// Without act, which would run every effect at once.
beforeAll(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false))
beforeEach(() => pressed.clear())
afterEach(cleanup)

const entity = (id: string, name: string) =>
  ({ id, name, kind: 'character', status: 'active' }) as never
const ENTITIES = [
  entity('anya', 'Anya'),
  entity('bran', 'Brannoc'),
  entity('mira', 'Mira'),
  entity('vorne', 'Vorne'),
]

const link = (cardKey: string, otherId: string, selfToOther: string) => ({
  cardKey,
  otherId,
  selfToOther,
  otherToSelf: '',
})
const MIRA = link('rel_1', 'mira', 'ally')
const VORNE = link('rel_2', 'vorne', 'rival')
// Added on screen, so its key is not yet the stored row's.
const BRAN = link('reldraft_1', 'bran', 'foe')
const SAVED_BRAN = link('rel_3', 'bran', 'foe')

const views = (form: UseFormReturn<CharacterDraft>) =>
  Object.fromEntries(form.getValues('relationships').map((r) => [r.otherId, r.selfToOther]))

async function openBrannoc() {
  let form!: UseFormReturn<CharacterDraft>
  function Host() {
    form = useForm<CharacterDraft>({
      defaultValues: { ...characterDraftFrom(null, []), relationships: [MIRA, VORNE, BRAN] },
    })
    return (
      <RelationshipsEditor
        control={form.control}
        trigger={form.trigger}
        getValues={form.getValues}
        setValue={form.setValue}
        selfId="kael"
        entities={ENTITIES}
        blocked={false}
      />
    )
  }
  render(<Host />)
  await rest()
  pressed.get('Brannoc')!()
  await rest()
  const reset = (relationships: CharacterDraft['relationships']) =>
    form.reset({ ...form.getValues(), relationships })
  return { form, reset, field: holdField(t('world:relationships.your'), 'foe') }
}

describe.each([
  [
    'a save re-sorts the list by name',
    [SAVED_BRAN, MIRA, VORNE],
    { bran: 'foeXY', mira: 'ally', vorne: 'rival' },
  ],
  [
    'a pass adds a link that sorts first',
    [link('rel_9', 'anya', 'kin'), MIRA, VORNE, BRAN],
    { anya: 'kin', bran: 'foeXY', mira: 'ally', vorne: 'rival' },
  ],
  ['a row before it goes', [VORNE, BRAN], { bran: 'foeXY', vorne: 'rival' }],
  ['its own row goes', [MIRA, VORNE], { mira: 'ally', vorne: 'rival' }],
])('a key that comes before the render after %s', (_case, rows, expected) => {
  it('reaches its own card or none', async () => {
    const { form, reset, field } = await openBrannoc()

    reset(rows)
    field.type('foeXY')
    await rest()

    expect(views(form)).toEqual(expected)
  })
})

it('keeps typing in its card once the re-sorted list has rendered, and reads as an edit', async () => {
  const { form, reset, field } = await openBrannoc()

  reset([SAVED_BRAN, MIRA, VORNE])
  field.type('foeX')
  field.type('foeXY')
  await rest()
  field.type('foeXYZ')
  await rest()

  expect(views(form)).toEqual({ bran: 'foeXYZ', mira: 'ally', vorne: 'rival' })
  expect(field.text()).toBe('foeXYZ')
  expect(form.formState.dirtyFields.relationships?.[0]).toMatchObject({ selfToOther: true })
})

it('removes its own card at a press that comes before the render after a re-sort', async () => {
  const { form, reset } = await openBrannoc()

  reset([SAVED_BRAN, MIRA, VORNE])
  pressed.get(t('world:relationships.deleteNamed', { name: 'Brannoc' }))!()
  await rest()

  expect(views(form)).toEqual({ mira: 'ally', vorne: 'rival' })
})

describe('the stackables list, as a save drops an emptied row', () => {
  const stack = (key: string, count: number) => ({ key, count })

  async function open() {
    let form!: UseFormReturn<CharacterDraft>
    function Host() {
      form = useForm<CharacterDraft>({
        defaultValues: {
          ...characterDraftFrom(null, []),
          stackables: [stack('gold', 0), stack('herbs', 2), stack('rope', 3)],
        },
      })
      return (
        <StackablesEditor
          control={form.control}
          trigger={form.trigger}
          getValues={form.getValues}
          setValue={form.setValue}
          blocked={false}
        />
      )
    }
    render(<Host />)
    await rest()
    return {
      form,
      drop: () =>
        form.reset({ ...form.getValues(), stackables: [stack('herbs', 2), stack('rope', 3)] }),
      field: holdField(t('world:carrying.stackableKey'), 'herbs'),
    }
  }
  const keys = (form: UseFormReturn<CharacterDraft>) =>
    form.getValues('stackables').map((s) => s.key)

  it('keeps a key that comes before the render in the row it was typed in', async () => {
    const { form, drop, field } = await open()

    drop()
    field.type('herbss')
    await rest()

    expect(keys(form)).toEqual(['herbss', 'rope'])
  })

  it.each([
    ['', false],
    [' after that save', true],
  ])('takes every key typed into a name before one render%s', async (_case, saved) => {
    const { form, drop, field } = await open()

    if (saved) drop()
    field.type('herbss')
    field.type('herbsss')
    await rest()

    expect(keys(form)).toEqual(saved ? ['herbsss', 'rope'] : ['gold', 'herbsss', 'rope'])
  })

  it('leaves the field under the hand showing its own row once rendered', async () => {
    const { form, drop, field } = await open()

    drop()
    await rest()
    expect(field.text()).toBe('herbs')
    field.type('herbss')
    await rest()

    expect(keys(form)).toEqual(['herbss', 'rope'])
  })
})

// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { useForm, type UseFormReturn } from 'react-hook-form'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { rest } from '@/components/ui/__tests__/late-portals'
import { holdField } from '@/components/ui/__tests__/native-field'
import { t } from '@/lib/i18n'
import { happeningDraftFrom, type HappeningDraft } from '@/lib/plot'

import { AwarenessEditor } from './awareness-editor'
import { InvolvementsEditor } from './involvements-editor'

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
vi.mock('@/components/compounds/entry-ref-picker', () => ({ EntryRefPicker: () => null }))
vi.mock('@/components/compounds/form-row', () => ({
  FormRow: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('@/components/compounds/number-input', () => ({ NumberInput: () => null }))
vi.mock('@/components/ui/button', () => ({ Button: () => null }))
vi.mock('@/components/ui/chip', () => ({ Chip: () => null }))
vi.mock('@/components/ui/empty-state', () => ({ EmptyState: () => null }))
vi.mock('@/components/ui/icon-action', () => ({
  IconAction: ({ label, onPress }: { label: string; onPress: () => void }) => {
    pressed.set(label, onPress)
    return null
  },
}))
vi.mock('@/components/ui/text', () => ({ Text: () => null }))
vi.mock('lucide-react-native', () => ({ ExternalLink: null, Trash2: null }))

// Without act, which would run every effect at once.
beforeAll(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false))
beforeEach(() => pressed.clear())
afterEach(cleanup)

const entity = (id: string, name: string) =>
  ({ id, name, kind: 'character', status: 'active' }) as never
const ENTITIES = [entity('bran', 'Brannoc'), entity('mira', 'Mira'), entity('sage', 'Sage')]

const involvement = (id: string | null, entityId: string, role: string) => ({ id, entityId, role })
const aware = (id: string | null, characterId: string, source: string) => ({
  id,
  characterId,
  learnedAtEntryId: null,
  decayResistance: null,
  source,
})

const roles = (form: UseFormReturn<HappeningDraft>) =>
  form.getValues('involvements').map((r) => `${r.entityId}:${r.role}`)
const sources = (form: UseFormReturn<HappeningDraft>) =>
  form.getValues('awareness').map((r) => `${r.characterId}:${r.source}`)

async function open(
  over: Partial<HappeningDraft>,
  Editor: typeof InvolvementsEditor | 'awareness',
) {
  let form!: UseFormReturn<HappeningDraft>
  function Host() {
    form = useForm<HappeningDraft>({
      defaultValues: { ...happeningDraftFrom(null, { involvements: [], awareness: [] }), ...over },
    })
    const shared = {
      control: form.control,
      trigger: form.trigger,
      getValues: form.getValues,
      setValue: form.setValue,
      entities: ENTITIES,
      blocked: false,
      onOpenEntity: () => {},
    }
    return Editor === 'awareness' ? (
      <AwarenessEditor {...shared} entries={[]} />
    ) : (
      <Editor {...shared} />
    )
  }
  render(<Host />)
  await rest()
  return form
}

describe('an involvement’s role, typed before the render after', () => {
  const MIRA = involvement('h1', 'mira', 'bait')
  const NEW = involvement(null, 'bran', 'tar')

  it.each([
    [
      'a save stores the rows in another order',
      [involvement('h2', 'bran', 'tar'), MIRA],
      ['bran:target', 'mira:bait'],
    ],
    [
      'a pass adds a row ahead',
      [involvement('h9', 'sage', 'seer'), MIRA, NEW],
      ['sage:seer', 'mira:bait', 'bran:target'],
    ],
    ['the row before it goes', [NEW], ['bran:target']],
    ['its own row goes', [MIRA], ['mira:bait']],
  ])('%s reaches its own card or none', async (_case, rows, expected) => {
    const form = await open({ involvements: [MIRA, NEW] }, InvolvementsEditor)
    const field = holdField(t('plot:fields.role'), 'tar')

    form.reset({ ...form.getValues(), involvements: rows })
    field.type('target')
    await rest()

    expect(roles(form)).toEqual(expected)
  })

  it('tells two unpicked cards apart through a re-read', async () => {
    const blanks = [involvement(null, '', 'first'), involvement(null, '', 'second')]
    const form = await open({ involvements: blanks }, InvolvementsEditor)
    const field = holdField(t('plot:fields.role'), 'second')

    form.reset({ ...form.getValues(), involvements: [MIRA, ...blanks] })
    field.type('seconded')
    await rest()

    expect(roles(form)).toEqual(['mira:bait', ':first', ':seconded'])
  })
})

it('writes an awareness source into its own card after a re-sort, and removes that one', async () => {
  const mira = aware('a1', 'mira', 'saw')
  const form = await open({ awareness: [mira, aware(null, 'bran', 'tol')] }, 'awareness')
  const field = holdField(t('plot:fields.source'), 'tol')
  const rows = [aware('a2', 'bran', 'tol'), mira]

  form.reset({ ...form.getValues(), awareness: rows })
  field.type('told')
  await rest()
  expect(sources(form)).toEqual(['bran:told', 'mira:saw'])

  form.reset({ ...form.getValues(), awareness: [...form.getValues('awareness')].reverse() })
  pressed.get(t('plot:awareness.removeNamed', { name: 'Brannoc' }))!()
  await rest()
  expect(sources(form)).toEqual(['mira:saw'])
})

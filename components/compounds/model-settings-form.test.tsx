// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ProviderModelPickerProps } from '@/components/compounds/provider-model-picker'
import { APP_SETTINGS_DEFAULTS, db, runInTransaction, type ProviderInstance } from '@/lib/db'
import { hydrateAppSettings, resetAllStores } from '@/lib/stores'

import type { ModelSettingsDraft, ModelSettingsDraftField } from './model-settings-draft'
import { ModelSettingsForm, type ModelSettingsFormProps } from './model-settings-form'

const writers = vi.hoisted(() => ({
  addFavoriteModel: vi.fn(),
  removeFavoriteModel: vi.fn(),
  refreshProviderCatalog: vi.fn(),
}))
vi.mock('@/lib/actions', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...writers,
}))

// The picker's overlay list is chrome the unit project can't load; what the form hands it is what
// this file pins.
const picker = vi.hoisted(() => ({ props: undefined as ProviderModelPickerProps | undefined }))
vi.mock('@/components/compounds/provider-model-picker', () => ({
  ProviderModelPicker: (props: ProviderModelPickerProps) => {
    picker.props = props
    return null
  },
}))

// None of these loads in the unit project (Flow, JSX in node_modules), and the star needs none.
vi.mock('@/lib/keyboard', () => ({ webEnterProps: () => undefined }))
const controls = vi.hoisted(() => new Map<string, (next: unknown) => void>())
type Control = { label: string; onValueChange: (next: unknown) => void }
const Recorded = vi.hoisted(() => ({ label, onValueChange }: Control) => {
  controls.set(label, onValueChange)
  return null
})
vi.mock('@/components/ui/slider', () => ({ Slider: Recorded }))
vi.mock('@/components/ui/select', () => ({ Select: Recorded }))
vi.mock('@/components/ui/textarea', () => ({
  Textarea: (props: { accessibilityLabel: string; onChangeText: (next: unknown) => void }) => {
    controls.set(props.accessibilityLabel, props.onChangeText)
    return null
  },
}))
vi.mock('./disclosure', () => ({
  Disclosure: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))

const CTX = expect.objectContaining({ db, runInTransaction })

const PROVIDER: ProviderInstance = {
  id: 'prov-a',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: '',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: ['fav-1'],
  cachedAt: 1,
  cachedModels: [
    { id: 'fav-1', listed: true },
    { id: 'plain-1', listed: true },
  ],
}

function pickerProps(): ProviderModelPickerProps {
  if (picker.props === undefined) throw new Error('the form rendered no picker')
  return picker.props
}

const VALUE: ModelSettingsDraft = {
  model: { providerId: 'prov-a', modelId: 'plain-1' },
  settings: {},
  customJsonText: '',
}

function renderForm(props: Partial<ModelSettingsFormProps> = {}) {
  render(
    <ModelSettingsForm
      owner={{ kind: 'agent-profile' }}
      value={VALUE}
      onChange={() => {}}
      {...props}
    />,
  )
}

beforeEach(async () => {
  resetAllStores()
  controls.clear()
  picker.props = undefined
  for (const writer of Object.values(writers)) {
    writer.mockReset()
    writer.mockResolvedValue(undefined)
  }
  const seeded = await hydrateAppSettings(async () => ({
    ...APP_SETTINGS_DEFAULTS,
    providers: [PROVIDER],
  }))
  if (seeded.status !== 'ok') throw new Error(`App settings seed rejected: ${seeded.error}`)
})

afterEach(() => {
  cleanup()
})

describe('ModelSettingsForm — the picker star', () => {
  it('adds a model that is not a favourite', () => {
    renderForm()
    pickerProps().onFavoriteToggle({ providerId: 'prov-a', modelId: 'plain-1' })
    expect(writers.addFavoriteModel).toHaveBeenCalledTimes(1)
    expect(writers.addFavoriteModel).toHaveBeenCalledWith('prov-a', 'plain-1', CTX)
    expect(writers.removeFavoriteModel).not.toHaveBeenCalled()
  })

  it('removes a model that is a favourite', () => {
    renderForm()
    pickerProps().onFavoriteToggle({ providerId: 'prov-a', modelId: 'fav-1' })
    expect(writers.removeFavoriteModel).toHaveBeenCalledTimes(1)
    expect(writers.removeFavoriteModel).toHaveBeenCalledWith('prov-a', 'fav-1', CTX)
    expect(writers.addFavoriteModel).not.toHaveBeenCalled()
  })
})

describe('ModelSettingsForm — what the picker receives', () => {
  it("refreshes a section's provider through the stored-provider catalog writer", async () => {
    writers.refreshProviderCatalog.mockResolvedValue({ ok: true, count: 2 })
    renderForm()
    const refresh = pickerProps().onRefreshProvider
    if (refresh === undefined) throw new Error('the form passed the picker no onRefreshProvider')
    await refresh('prov-a')
    expect(writers.refreshProviderCatalog).toHaveBeenCalledTimes(1)
    expect(writers.refreshProviderCatalog).toHaveBeenCalledWith('prov-a', CTX)
  })

  it("hands the picker the host's placeholder", () => {
    renderForm({ placeholder: 'Pin a model…' })
    expect(pickerProps().placeholder).toBe('Pin a model…')
  })

  it('falls back to its own placeholder', () => {
    renderForm()
    expect(pickerProps().placeholder).toBe('No model selected')
  })
})

describe('ModelSettingsForm — a change', () => {
  type Changed = { by: () => void; draft: ModelSettingsDraft }
  const set = (label: string, next: unknown) => () => {
    const change = controls.get(label)
    if (change === undefined) throw new Error(`The form rendered no ${label}`)
    change(next)
  }
  const fast = { providerId: 'prov-a', modelId: 'fav-1' }
  const withSettings = (settings: ModelSettingsDraft['settings']) => ({ ...VALUE, settings })

  // Keyed by every field, so one the draft gains is a type error until the form names it here.
  const CHANGES: Record<ModelSettingsDraftField, Changed> = {
    model: { by: () => pickerProps().onChange(fast), draft: { ...VALUE, model: fast } },
    temperature: { by: set('Temperature', 0.4), draft: withSettings({ temperature: 0.4 }) },
    maxOutput: { by: set('Max output', 512), draft: withSettings({ maxOutput: 512 }) },
    reasoning: { by: set('Reasoning', 'low'), draft: withSettings({ reasoning: 'low' }) },
    timeout: { by: set('Timeout', 60), draft: withSettings({ timeout: 60 }) },
    structuredOutput: {
      by: set('Structured output', 'force-on'),
      draft: withSettings({ structuredOutput: 'force-on' }),
    },
    closeConversation: {
      by: set('Conversation', 'single'),
      draft: withSettings({ closeConversation: 'single' }),
    },
    closeTools: { by: set('Tools', 'shared'), draft: withSettings({ closeTools: 'shared' }) },
    customJson: { by: set('Custom JSON', '{}'), draft: { ...VALUE, customJsonText: '{}' } },
  }

  it.each(Object.entries(CHANGES))('to %s names it', (field, { by, draft }) => {
    const onChange = vi.fn<ModelSettingsFormProps['onChange']>()
    renderForm({ onChange })

    by()

    expect(onChange).toHaveBeenCalledExactlyOnceWith(draft, field)
  })

  it('to a model id added in the picker names the model', () => {
    const onChange = vi.fn<ModelSettingsFormProps['onChange']>()
    renderForm({ onChange })

    pickerProps().onAddCustom?.({ providerId: 'prov-a', modelId: 'mine' })

    const model = { providerId: 'prov-a', modelId: 'mine' }
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...VALUE, model }, 'model')
  })
})

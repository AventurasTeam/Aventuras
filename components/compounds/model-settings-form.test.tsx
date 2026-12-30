// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ProviderModelPickerProps } from '@/components/compounds/provider-model-picker'
import { APP_SETTINGS_DEFAULTS, db, runInTransaction, type ProviderInstance } from '@/lib/db'
import { hydrateAppSettings, resetAllStores } from '@/lib/stores'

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
vi.mock('@/components/ui/slider', () => ({ Slider: () => null }))
vi.mock('@/components/ui/select', () => ({ Select: () => null }))
vi.mock('./disclosure', () => ({ Disclosure: () => null }))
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

function renderForm(props: Partial<ModelSettingsFormProps> = {}) {
  render(
    <ModelSettingsForm
      owner={{ kind: 'agent-profile' }}
      value={{
        model: { providerId: 'prov-a', modelId: 'plain-1' },
        settings: {},
        customJsonText: '',
      }}
      onChange={() => {}}
      {...props}
    />,
  )
}

beforeEach(async () => {
  resetAllStores()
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

// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type {
  ModelRef,
  ProviderModelPickerProps,
} from '@/components/compounds/provider-model-picker'
import type { DbCtx } from '@/lib/actions'
import { APP_SETTINGS_DEFAULTS, db, runInTransaction } from '@/lib/db'
import { t } from '@/lib/i18n'
import { hydrateAppSettings, resetAllStores } from '@/lib/stores'

import { ProviderSetupForm } from './provider-setup-form'

const writes = vi.hoisted(() => ({
  quickWire: vi.fn<(ref: ModelRef, ctx: DbCtx) => Promise<void>>(),
  addCustom: vi.fn<(providerId: string, modelId: string, ctx: DbCtx) => Promise<void>>(),
}))
vi.mock('@/lib/actions', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  quickWireModel: writes.quickWire,
  addCustomModelId: writes.addCustom,
}))

// The last props the form handed the picker: the picker's overlay list is chrome the unit project
// can't load, and what the form gives it is what this file pins.
const picker = vi.hoisted(() => ({ props: undefined as ProviderModelPickerProps | undefined }))
vi.mock('@/components/compounds/provider-model-picker', () => ({
  ProviderModelPicker: (props: ProviderModelPickerProps) => {
    picker.props = props
    return null
  },
}))
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))
vi.mock('@/components/ui/button', () => ({
  Button: ({
    children,
    onPress,
    disabled,
  }: {
    children: ReactNode
    onPress?: () => void
    disabled?: boolean
  }) => (
    <button type="button" disabled={disabled} onClick={onPress}>
      {children}
    </button>
  ),
}))

const LOCAL = {
  id: 'prov_local',
  type: 'openai-compatible' as const,
  displayName: 'Local',
  apiKey: '',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
  cachedModels: [{ id: 'shared-model' }, { id: 'local-only' }],
  customModelIds: ['local-custom', 'shared-model'],
}

const CLOUD = {
  id: 'prov_cloud',
  type: 'anthropic' as const,
  displayName: 'Cloud',
  apiKey: 'sk-cloud',
  favoriteModelIds: [],
  cachedModels: [{ id: 'cloud-model', listed: true as const }],
  cachedAt: 1_760_000_000_000,
}

function pickerProps(): ProviderModelPickerProps {
  if (picker.props === undefined) throw new Error('the form rendered no picker')
  return picker.props
}

beforeEach(async () => {
  writes.quickWire.mockReset()
  writes.addCustom.mockReset()
  picker.props = undefined
  expect(
    await hydrateAppSettings(async () => ({
      ...APP_SETTINGS_DEFAULTS,
      providers: [LOCAL, CLOUD],
    })),
  ).toEqual({ status: 'ok' })
})
afterEach(() => {
  cleanup()
  resetAllStores()
})

describe('ProviderSetupForm — the interim picker', () => {
  it('lists every stored provider in stored order, cached ids then custom ids, each id once', () => {
    render(<ProviderSetupForm />)

    expect(pickerProps().providers).toEqual([
      {
        id: 'prov_local',
        name: 'Local',
        models: [{ id: 'shared-model' }, { id: 'local-only' }, { id: 'local-custom' }],
      },
      { id: 'prov_cloud', name: 'Cloud', models: [{ id: 'cloud-model' }] },
    ])
  })

  it('stores a custom id under the provider the picker names', async () => {
    writes.addCustom.mockResolvedValue(undefined)
    render(<ProviderSetupForm />)

    await act(async () => {
      pickerProps().onAddCustom({ providerId: 'prov_cloud', modelId: 'cloud-custom' })
    })

    expect(writes.addCustom).toHaveBeenCalledOnce()
    const [providerId, modelId, ctx] = writes.addCustom.mock.calls[0]
    expect([providerId, modelId]).toEqual(['prov_cloud', 'cloud-custom'])
    expect(ctx.db).toBe(db)
    expect(ctx.runInTransaction).toBe(runInTransaction)
  })

  it('wires the picked model through quickWireModel and says so', async () => {
    writes.quickWire.mockResolvedValue(undefined)
    render(<ProviderSetupForm />)
    const ref = { providerId: 'prov_cloud', modelId: 'cloud-model' }

    act(() => {
      pickerProps().onChange(ref)
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: t('settings:providers.quickWire') }))
    })

    expect(writes.quickWire).toHaveBeenCalledOnce()
    const [wired, ctx] = writes.quickWire.mock.calls[0]
    expect(wired).toEqual(ref)
    expect(ctx.db).toBe(db)
    expect(await screen.findByText(t('settings:providers.quickWired'))).toBeTruthy()
  })

  it('calls the injected writes and leaves the stored ones alone', async () => {
    const onQuickWire = vi.fn<(ref: ModelRef) => Promise<void>>().mockResolvedValue(undefined)
    const onAddCustom = vi.fn<(ref: ModelRef) => Promise<void>>().mockResolvedValue(undefined)
    render(<ProviderSetupForm onQuickWire={onQuickWire} onAddCustom={onAddCustom} />)
    const ref = { providerId: 'prov_local', modelId: 'local-only' }

    await act(async () => {
      pickerProps().onAddCustom(ref)
    })
    act(() => {
      pickerProps().onChange(ref)
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: t('settings:providers.quickWire') }))
    })

    expect(onAddCustom).toHaveBeenCalledWith(ref)
    expect(onQuickWire).toHaveBeenCalledWith(ref)
    expect(writes.addCustom).not.toHaveBeenCalled()
    expect(writes.quickWire).not.toHaveBeenCalled()
  })
})

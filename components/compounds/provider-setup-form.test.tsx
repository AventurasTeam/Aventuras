// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AppSettingsStaleStoreError, type CatalogRefreshResult, type DbCtx } from '@/lib/actions'
import { APP_SETTINGS_DEFAULTS, db, runInTransaction } from '@/lib/db'
import { t } from '@/lib/i18n'
import { hydrateAppSettings, resetAllStores } from '@/lib/stores'

import { ProviderSetupForm } from './provider-setup-form'

const refresh = vi.hoisted(() =>
  vi.fn<(providerId: string, ctx: DbCtx) => Promise<CatalogRefreshResult>>(),
)
vi.mock('@/lib/actions', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  refreshProviderCatalog: refresh,
}))

// The unit project can't load the real chrome (Spinner's react-native-svg, Text's slot, the
// picker's overlay list); the form's handler and its failed line are what this file pins.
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
vi.mock('@/components/ui/input', () => ({
  Input: ({
    value,
    onChangeText,
    placeholder,
  }: {
    value?: string
    onChangeText?: (text: string) => void
    placeholder?: string
  }) => (
    <input
      value={value}
      placeholder={placeholder}
      onChange={(event) => onChangeText?.(event.target.value)}
    />
  ),
}))
vi.mock('@/components/compounds/provider-model-picker', () => ({
  ProviderModelPicker: () => null,
}))

const SAVED = {
  id: 'prov_saved',
  type: 'openai-compatible' as const,
  displayName: 'Saved',
  apiKey: 'sk-saved',
  endpoint: 'http://saved.test/v1',
  favoriteModelIds: [],
}

const IDLE_RESULTS: [string, CatalogRefreshResult][] = [
  ['a stored list', { ok: true, count: 3 }],
  ['an empty stored list', { ok: true, count: 0 }],
  ['superseded', { ok: false, kind: 'superseded' }],
]

const FAILED_RESULTS: [string, CatalogRefreshResult][] = [
  ['an auth failure', { ok: false, kind: 'auth', status: 401 }],
  ['a timeout', { ok: false, kind: 'timeout' }],
  ['a network failure', { ok: false, kind: 'network' }],
  ['an http failure', { ok: false, kind: 'http', status: 500 }],
]

beforeEach(async () => {
  refresh.mockReset()
  expect(
    await hydrateAppSettings(async () => ({ ...APP_SETTINGS_DEFAULTS, providers: [SAVED] })),
  ).toEqual({ status: 'ok' })
})
afterEach(() => {
  cleanup()
  resetAllStores()
})

async function pressFetchModels(): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: t('settings:providers.fetchModels') }))
  })
  // The label comes back once the result is applied, whichever it is.
  await screen.findByRole('button', { name: t('settings:providers.fetchModels') })
}

describe('ProviderSetupForm — Fetch models', () => {
  it('refreshes the stored provider by its id, whatever the fields hold', async () => {
    refresh.mockResolvedValue({ ok: true, count: 2 })
    render(<ProviderSetupForm />)
    fireEvent.change(screen.getByPlaceholderText(t('settings:providers.endpointPlaceholder')), {
      target: { value: 'http://typed.test/v1' },
    })
    fireEvent.change(screen.getByPlaceholderText(t('settings:providers.apiKeyPlaceholder')), {
      target: { value: 'sk-typed' },
    })

    await pressFetchModels()

    expect(refresh).toHaveBeenCalledOnce()
    expect(refresh.mock.calls[0]).toHaveLength(2)
    const [providerId, ctx] = refresh.mock.calls[0]
    expect(providerId).toBe('prov_saved')
    expect(ctx.db).toBe(db)
    expect(ctx.runInTransaction).toBe(runInTransaction)
  })

  it.each(IDLE_RESULTS)('shows no failure after %s', async (_label, result) => {
    refresh.mockResolvedValue(result)
    render(<ProviderSetupForm />)

    await pressFetchModels()

    expect(screen.queryByText(t('settings:providers.fetchFailed'))).toBeNull()
  })

  it.each(FAILED_RESULTS)('shows the failed line after %s', async (_label, result) => {
    refresh.mockResolvedValue(result)
    render(<ProviderSetupForm />)

    await pressFetchModels()

    expect(screen.getByText(t('settings:providers.fetchFailed'))).toBeTruthy()
  })

  it('stays idle when the refresh throws a stale store: the list is on disk', async () => {
    refresh.mockRejectedValue(new AppSettingsStaleStoreError())
    render(<ProviderSetupForm />)

    await pressFetchModels()

    expect(screen.queryByText(t('settings:providers.fetchFailed'))).toBeNull()
  })

  it('shows the failed line when the refresh throws any other error', async () => {
    refresh.mockRejectedValue(new Error('disk I/O error'))
    render(<ProviderSetupForm />)

    await pressFetchModels()

    expect(screen.getByText(t('settings:providers.fetchFailed'))).toBeTruthy()
  })
})

import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor } from 'storybook/test'

import { t } from '@/lib/i18n'
import { appSettingsStore, hydrateAppSettings } from '@/lib/stores'

import type { ModelRef } from './provider-model-picker'
import { ProviderSetupForm } from './provider-setup-form'

type RawConfig = {
  providers?: unknown[]
  profiles?: unknown[]
  assignments?: Record<string, string>
  defaultProviderId?: string | null
}

const seed = (config: RawConfig) => async () => {
  await hydrateAppSettings(async () => ({
    providers: [],
    profiles: [],
    assignments: {},
    defaultProviderId: null,
    diagnostics: { enabled: false, debug_level_enabled: false },
    ...config,
  }))
}

const LOCAL = {
  id: 'prov_local',
  type: 'openai-compatible',
  displayName: 'Local llama.cpp',
  apiKey: '',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
  cachedModels: [
    { id: 'llama-3.1-8b-instruct', listed: true },
    { id: 'qwen2.5-7b-instruct', listed: true },
    { id: 'mistral-7b-instruct', listed: true },
  ],
  cachedAt: 1_760_000_000_000,
}

const ANTHROPIC = {
  id: 'prov_anthropic',
  type: 'anthropic',
  displayName: 'Anthropic',
  apiKey: 'sk-ant-test',
  favoriteModelIds: [],
  cachedModels: [
    { id: 'claude-sonnet-4-5', listed: true },
    { id: 'claude-haiku-4-5', listed: true },
  ],
  cachedAt: 1_760_000_000_000,
}

const LISTED_ID = 'qwen2.5-7b-instruct'
const TABLET = { viewport: { value: 'tablet' } }
const PHONE = { viewport: { value: 'phone390' } }

// The picker's rows for one model under one provider: a row's id ends `-provider-<provider>-<model>`.
function optionsFor(providerId: string, modelId: string): HTMLElement[] {
  const suffix = `-provider-${providerId}-${modelId}`
  return screen.queryAllByRole('option').filter((option) => option.id.endsWith(suffix))
}

async function openPicker(): Promise<void> {
  await userEvent.click(
    screen.getByRole('button', { name: t('settings:providers.modelPlaceholder') }),
  )
}

const meta: Meta<typeof ProviderSetupForm> = {
  title: 'Compounds/ProviderSetupForm',
  component: ProviderSetupForm,
  parameters: { layout: 'centered' },
  decorators: [
    (Story) => (
      <View className="w-96" style={{ minHeight: 560 }}>
        <Story />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof ProviderSetupForm>

export const Empty: Story = {
  beforeEach: seed({}),
}

// Every stored provider's models in one picker; the name, endpoint and key fields are the cards'.
export const TwoProviders: Story = {
  beforeEach: seed({ providers: [LOCAL, ANTHROPIC] }),
  play: async ({ canvas }) => {
    await expect(canvas.queryAllByRole('textbox')).toHaveLength(0)
    await openPicker()
    await waitFor(() => expect(optionsFor('prov_local', 'llama-3.1-8b-instruct')).toHaveLength(1))
    await expect(optionsFor('prov_anthropic', 'claude-sonnet-4-5')).toHaveLength(1)
  },
}

export const TwoProvidersTablet: Story = { ...TwoProviders, globals: TABLET }

// Phone binds the picker to a sheet; this play stops at the form's own controls.
export const TwoProvidersPhone: Story = {
  beforeEach: seed({ providers: [LOCAL, ANTHROPIC] }),
  globals: PHONE,
  play: async ({ canvas }) => {
    await expect(canvas.queryAllByRole('textbox')).toHaveLength(0)
    await expect(
      canvas.getByRole('button', { name: t('settings:providers.modelPlaceholder') }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: t('settings:providers.quickWire') }),
    ).toBeDisabled()
  },
}

// A listed id added as a custom id is stored in both lists; the picker shows it once.
export const ListedIdAddedAsCustomShowsOnce: Story = {
  beforeEach: seed({ providers: [LOCAL] }),
  args: {
    onAddCustom: fn(async (ref: ModelRef) => {
      await seed({ providers: [{ ...LOCAL, customModelIds: [ref.modelId] }] })()
    }),
  },
  play: async ({ args }) => {
    await openPicker()
    await userEvent.click(
      await screen.findByRole('button', { name: t('modelPicker.addCustomExpand') }),
    )
    await userEvent.type(
      await screen.findByPlaceholderText(t('modelPicker.modelIdPlaceholder')),
      LISTED_ID,
    )
    await userEvent.click(screen.getByRole('button', { name: t('modelPicker.add') }))
    await waitFor(() =>
      expect(args.onAddCustom).toHaveBeenCalledWith({
        providerId: 'prov_local',
        modelId: LISTED_ID,
      }),
    )
    await waitFor(() =>
      expect(appSettingsStore.getAppSettings().providers[0]?.customModelIds).toEqual([LISTED_ID]),
    )
    // React commits a store update before the next frame, so a frame on the list shows the re-seed.
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    await expect(optionsFor('prov_local', LISTED_ID)).toHaveLength(1)
  },
}

export const PickWiresTheProfiles: Story = {
  beforeEach: seed({ providers: [LOCAL, ANTHROPIC] }),
  args: { onQuickWire: fn(async () => {}) },
  play: async ({ args, canvas }) => {
    const quickWire = () => canvas.getByRole('button', { name: t('settings:providers.quickWire') })
    await expect(quickWire()).toBeDisabled()
    await openPicker()
    const row = await waitFor(() => {
      const [match] = optionsFor('prov_anthropic', 'claude-sonnet-4-5')
      if (match == null) throw new Error('claude-sonnet-4-5 is not listed yet')
      return match
    })
    await userEvent.click(row)
    await waitFor(() => expect(quickWire()).toBeEnabled())
    await userEvent.click(quickWire())
    await waitFor(() =>
      expect(args.onQuickWire).toHaveBeenCalledWith({
        providerId: 'prov_anthropic',
        modelId: 'claude-sonnet-4-5',
      }),
    )
    await expect(await canvas.findByText(t('settings:providers.quickWired'))).toBeInTheDocument()
  },
}

export const NarrativeModelPreselected: Story = {
  beforeEach: seed({
    providers: [LOCAL, ANTHROPIC],
    profiles: [
      {
        id: 'narrative-profile',
        kind: 'narrative',
        name: 'Narrative',
        modelRef: { providerId: 'prov_local', modelId: 'llama-3.1-8b-instruct' },
      },
    ],
    defaultProviderId: 'prov_local',
  }),
}

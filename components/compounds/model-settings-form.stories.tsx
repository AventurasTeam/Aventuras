import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { Toaster } from '@/components/ui/toast'
import type { ModelSettingsOwner } from '@/lib/ai'
import { APP_SETTINGS_DEFAULTS, type ProviderInstance } from '@/lib/db'
import { t } from '@/lib/i18n'
import { appSettingsStore, hydrateAppSettings } from '@/lib/stores'
import { toastStore } from '@/lib/toast'

import type { ModelSettingsDraft } from './model-settings-draft'
import { ModelSettingsForm } from './model-settings-form'
import type { ModelRef } from './provider-model-picker'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const PHONE = { viewport: { value: 'phone390' } }

const COMPAT: ProviderInstance = {
  id: 'prov-compat',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: '',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
  cachedAt: 1,
  cachedModels: [
    { id: 'local-a', listed: true, capabilities: { contextWindow: 65_536 } },
    { id: 'local-b', listed: true },
    { id: 'local-c', listed: true },
  ],
  contextWindowOverrides: { 'local-b': 32_768 },
}
const ANTHROPIC: ProviderInstance = {
  id: 'prov-anthropic',
  type: 'anthropic',
  displayName: 'Anthropic',
  apiKey: 'sk-ant-story',
  favoriteModelIds: [],
  cachedAt: 1,
  cachedModels: [
    { id: 'claude-opus-5-5', listed: true, capabilities: { reasoning: true } },
    { id: 'claude-sonnet-4-6', listed: true, capabilities: { reasoning: true } },
  ],
}
// A detected `reasoning: true` the user turned off.
const ANTHROPIC_REASONING_OFF: ProviderInstance = {
  ...ANTHROPIC,
  capabilityOverrides: { 'claude-sonnet-4-6': { reasoning: false } },
}
const OPENAI: ProviderInstance = {
  id: 'prov-openai',
  type: 'openai',
  displayName: 'OpenAI',
  apiKey: 'sk-story',
  favoriteModelIds: [],
  cachedAt: 1,
  cachedModels: [{ id: 'gpt-5.4', listed: true, capabilities: { reasoning: true } }],
}

async function seedProviders(providers: ProviderInstance[] = [COMPAT, ANTHROPIC, OPENAI]) {
  appSettingsStore.__reset()
  const result = await hydrateAppSettings(async () => ({ ...APP_SETTINGS_DEFAULTS, providers }))
  // A rejected seed leaves no provider, and a window or temperature play would pass on that.
  if (result.status !== 'ok') throw new Error(`App settings seed rejected: ${result.error}`)
}

const NARRATIVE_PROFILE: ModelSettingsOwner = { kind: 'narrative-profile' }
const AGENT_PROFILE: ModelSettingsOwner = { kind: 'agent-profile' }
const NARRATIVE_OVERRIDE: ModelSettingsOwner = { kind: 'override', target: 'narrative' }
const CLASSIFIER_OVERRIDE: ModelSettingsOwner = { kind: 'override', target: 'classifier' }

const ref = (providerId: string, modelId: string): ModelRef => ({ providerId, modelId })
const LOCAL_A = ref('prov-compat', 'local-a')
const LOCAL_B = ref('prov-compat', 'local-b')
const LOCAL_C = ref('prov-compat', 'local-c')
const OPUS_55 = ref('prov-anthropic', 'claude-opus-5-5')
const SONNET_46 = ref('prov-anthropic', 'claude-sonnet-4-6')
const GPT_54 = ref('prov-openai', 'gpt-5.4')

function draft(
  model: ModelRef | null,
  settings: ModelSettingsDraft['settings'] = {},
  customJsonText = '',
): ModelSettingsDraft {
  return { model, settings, customJsonText }
}

type HostProps = {
  owner: ModelSettingsOwner
  initial: ModelSettingsDraft
  onChange: (next: ModelSettingsDraft) => void
  onSetWindow?: (ref: ModelRef) => void
  wrapped?: boolean
  disabled?: boolean
  width?: number
}

function hostWrapper(fields: ReactNode): ReactNode {
  return (
    <View testID="host-wrapper" className="rounded-md border border-dashed border-border p-3">
      {fields}
    </View>
  )
}

/** A host as a profile card is one: it holds the draft and hands each edit back. */
function FormHost({
  owner,
  initial,
  onChange,
  onSetWindow,
  wrapped = false,
  disabled = false,
  width = 720,
}: HostProps) {
  const [value, setValue] = useState(initial)
  return (
    <View className="gap-4 rounded-md bg-bg-base p-4" style={{ width }}>
      <ModelSettingsForm
        owner={owner}
        value={value}
        onChange={(next) => {
          setValue(next)
          onChange(next)
        }}
        onSetWindow={onSetWindow}
        settingsWrapper={wrapped ? hostWrapper : undefined}
        disabled={disabled}
        disabledReason={disabled ? t('generationGate.inFlight') : undefined}
        testID="form"
      />
      <Toaster />
    </View>
  )
}

const meta: Meta<typeof FormHost> = {
  title: 'Compounds/ModelSettingsForm',
  component: FormHost,
  parameters: { layout: 'padded' },
  args: { owner: AGENT_PROFILE, initial: draft(LOCAL_A), onChange: fn(), onSetWindow: fn() },
  beforeEach: async () => {
    // Before mount: __reset drops listeners, and a leftover toast would satisfy a later play.
    toastStore.__reset()
    await seedProviders()
  },
}
export default meta
type Story = StoryObj<typeof FormHost>

const COPY = {
  temperature: t('modelSettings.temperature.label'),
  maxOutput: t('modelSettings.maxOutput.label'),
  timeout: t('modelSettings.timeout.label'),
  noModel: t('modelSettings.model.placeholder'),
  setWindow: t('modelSettings.window.setWindow'),
  notSent: t('modelSettings.temperature.notSent'),
  notSentWhileReasoning: t('modelSettings.temperature.notSentWhileReasoning'),
  custom: t('slider.custom'),
  writeFailed: t('modelSettings.writeFailed'),
  // Popover nests an unnamed Radix wrapper around the picker's own named dialog.
  pickerDialog: t('modelPicker.placeholder'),
  addCustom: t('modelPicker.addCustomExpand'),
  customIdPlaceholder: t('modelPicker.modelIdPlaceholder'),
  addCustomConfirm: t('modelPicker.add'),
  favoriteAdd: t('modelPicker.favoriteAdd'),
}

const selectedModel = (modelId: string) => t('modelPicker.selectedModel', { modelId })

// Storybook has no DB bridge, so every provider write fails: its toast proves the write ran.
function writeFailedToast(): HTMLElement | undefined {
  return screen.queryAllByRole('status').find((el) => el.textContent?.includes(COPY.writeFailed))
}

async function openPicker(currentModelId: string): Promise<HTMLElement> {
  const model = await fieldOf('model')
  await userEvent.click(within(model).getByRole('button', { name: selectedModel(currentModelId) }))
  return screen.findByRole('dialog', { name: COPY.pickerDialog }, WAIT)
}

function fieldOf(part: string): Promise<HTMLElement> {
  return screen.findByTestId(`form-${part}`, {}, WAIT)
}

async function sliderInput(part: string, label: string): Promise<HTMLElement> {
  return within(await fieldOf(part)).getByRole('textbox', { name: label })
}

async function sliderTrack(part: string, label: string): Promise<HTMLElement> {
  return within(await fieldOf(part)).getByRole('slider', { name: label })
}

async function typeAndBlur(part: string, label: string, text: string): Promise<HTMLElement> {
  const input = await sliderInput(part, label)
  await userEvent.clear(input)
  await userEvent.type(input, text)
  await userEvent.tab()
  return input
}

async function pickModel(currentModelId: string, nextModelId: string) {
  const dialog = await openPicker(currentModelId)
  await userEvent.click(within(dialog).getByRole('option', { name: new RegExp(nextModelId) }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), WAIT)
}

async function expectTimeoutPlaceholder(text: string) {
  const input = await sliderInput('timeout', COPY.timeout)
  expect(input).toHaveValue('')
  expect(input).toHaveAttribute('placeholder', text)
}

function placeholderFits(input: HTMLInputElement): boolean {
  const style = getComputedStyle(input)
  const context = document.createElement('canvas').getContext('2d')
  if (context == null) throw new Error('no 2d canvas context')
  context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  const room = input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
  return context.measureText(input.placeholder).width <= room
}

/** Each unset field's placeholder shows whole in the narrow input. */
async function expectPlaceholdersFit(placeholders: [part: string, label: string, text: string][]) {
  for (const [part, label, text] of placeholders) {
    const input = (await sliderInput(part, label)) as HTMLInputElement
    // RN-Web's Dimensions lag the viewport: the 80 px desktop input would fit anything.
    await waitFor(() => expect(input.getBoundingClientRect().width).toBeLessThan(80), WAIT)
    expect(input).toHaveAttribute('placeholder', text)
    expect(placeholderFits(input)).toBe(true)
  }
}

// ── Owners ────────────────────────────────────────────────────────────────

/** An unset timeout says what the call falls back to: a narrative stream has no limit. */
export const NarrativeProfile: Story = {
  args: { owner: NARRATIVE_PROFILE },
  play: async () => {
    await expectTimeoutPlaceholder('no limit')
  },
}

/** An agent call falls back to 300 s per attempt. */
export const AgentProfile: Story = {
  args: { owner: AGENT_PROFILE },
  play: async () => {
    await expectTimeoutPlaceholder('300 s')
  },
}

export const NarrativeOverride: Story = {
  args: { owner: NARRATIVE_OVERRIDE },
  play: async () => {
    await expectTimeoutPlaceholder('no limit')
  },
}

export const AgentOverride: Story = {
  args: { owner: CLASSIFIER_OVERRIDE },
  play: async () => {
    await expectTimeoutPlaceholder('300 s')
  },
}

export const AgentProfilePhone: Story = {
  globals: PHONE,
  args: { owner: AGENT_PROFILE, width: 340 },
  play: async () => {
    await expect(sliderInput('temperature', COPY.temperature)).resolves.toBeVisible()
    await expectTimeoutPlaceholder('300 s')
    await expectPlaceholdersFit([
      ['temperature', COPY.temperature, 'default'],
      ['maxOutput', COPY.maxOutput, 'default'],
      ['timeout', COPY.timeout, '300 s'],
    ])
  },
}

/** `no limit` is the widest placeholder the form passes. */
export const NarrativeProfilePhone: Story = {
  globals: PHONE,
  args: { owner: NARRATIVE_PROFILE, width: 340 },
  play: async () => {
    await expectPlaceholdersFit([['timeout', COPY.timeout, 'no limit']])
  },
}

// ── Model ─────────────────────────────────────────────────────────────────

export const RepickKeepsEverySetting: Story = {
  args: {
    initial: draft(
      LOCAL_A,
      {
        temperature: 0.7,
        maxOutput: 4096,
        timeout: 60,
        reasoning: 'high',
        structuredOutput: 'force-on',
      },
      '{"top_k": 40}',
    ),
  },
  play: async ({ args }) => {
    await pickModel('local-a', 'local-b')
    expect(args.onChange).toHaveBeenLastCalledWith(
      draft(
        LOCAL_B,
        {
          temperature: 0.7,
          maxOutput: 4096,
          timeout: 60,
          reasoning: 'high',
          structuredOutput: 'force-on',
        },
        '{"top_k": 40}',
      ),
    )
    expect(args.onChange).toHaveBeenCalledTimes(1)
    await expect(sliderInput('temperature', COPY.temperature)).resolves.toHaveValue('0.7')
    await expect(sliderInput('maxOutput', COPY.maxOutput)).resolves.toHaveValue('4096')
    await expect(sliderInput('timeout', COPY.timeout)).resolves.toHaveValue('60')
  },
}

/** The rules follow the model the form holds; the stored value stays. */
export const RepickReevaluatesTheRules: Story = {
  args: { initial: draft(LOCAL_A, { temperature: 0.7 }) },
  play: async ({ args }) => {
    await expect(sliderTrack('temperature', COPY.temperature)).resolves.toBeEnabled()
    await pickModel('local-a', 'claude-opus-5-5')
    expect(args.onChange).toHaveBeenLastCalledWith(draft(OPUS_55, { temperature: 0.7 }))
    await waitFor(() => {
      const field = within(screen.getByTestId('form-temperature'))
      expect(field.getByRole('slider', { name: COPY.temperature })).toBeDisabled()
    }, WAIT)
    expect(within(await fieldOf('temperature')).getByText(COPY.notSent)).toBeVisible()
    await expect(sliderInput('temperature', COPY.temperature)).resolves.toHaveValue('0.7')
  },
}

/** provider-model-picker.md → custom-add composer: the host selects the id, then stores it. */
export const AddCustomSelectsTheIdAndWritesIt: Story = {
  args: { initial: draft(LOCAL_A, { temperature: 0.7 }) },
  play: async ({ args }) => {
    const dialog = await openPicker('local-a')
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.addCustom }))
    await userEvent.type(within(dialog).getByPlaceholderText(COPY.customIdPlaceholder), 'my/tune')
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.addCustomConfirm }))
    expect(args.onChange).toHaveBeenLastCalledWith(
      draft(ref('prov-compat', 'my/tune'), { temperature: 0.7 }),
    )
    await waitFor(() => expect(writeFailedToast()).toBeDefined(), WAIT)
  },
}

/** A star is app-level data, written at once; the draft doesn't change. */
export const FavoriteToggleWritesAtOnce: Story = {
  args: { initial: draft(LOCAL_A) },
  play: async ({ args }) => {
    const dialog = await openPicker('local-a')
    const option = within(dialog).getByRole('option', { name: /local-b/ })
    await userEvent.click(within(option).getByRole('button', { name: COPY.favoriteAdd }))
    await waitFor(() => expect(writeFailedToast()).toBeDefined(), WAIT)
    expect(args.onChange).not.toHaveBeenCalled()
  },
}

export const NoModel: Story = {
  args: { initial: draft(null) },
  play: async () => {
    const model = await fieldOf('model')
    expect(within(model).getByRole('button', { name: COPY.noModel })).toBeVisible()
    expect(screen.queryByTestId('form-window')).not.toBeInTheDocument()
  },
}

export const ProviderGone: Story = {
  args: { initial: draft(ref('prov-gone', 'ghost')) },
  play: async () => {
    await fieldOf('model')
    expect(screen.queryByTestId('form-window')).not.toBeInTheDocument()
  },
}

// ── Window line ───────────────────────────────────────────────────────────

export const WindowDetected: Story = {
  args: { initial: draft(LOCAL_A) },
  play: async ({ args }) => {
    const line = await fieldOf('window')
    expect(line).toHaveTextContent('Context window 65,536 · detected')
    await userEvent.click(within(line).getByRole('button', { name: COPY.setWindow }))
    expect(args.onSetWindow).toHaveBeenCalledTimes(1)
    expect(args.onSetWindow).toHaveBeenCalledWith({ providerId: 'prov-compat', modelId: 'local-a' })
  },
}

export const WindowSetByYou: Story = {
  args: { initial: draft(LOCAL_B) },
  play: async ({ args }) => {
    const line = await fieldOf('window')
    expect(line).toHaveTextContent('Context window 32,768 · set by you')
    await userEvent.click(within(line).getByRole('button', { name: COPY.setWindow }))
    expect(args.onSetWindow).toHaveBeenCalledWith({ providerId: 'prov-compat', modelId: 'local-b' })
  },
}

export const WindowUnknown: Story = {
  args: { initial: draft(LOCAL_C) },
  play: async ({ args }) => {
    const line = await fieldOf('window')
    expect(line).toHaveTextContent('Context window unknown · set it in Providers')
    await userEvent.click(within(line).getByRole('button', { name: COPY.setWindow }))
    expect(args.onSetWindow).toHaveBeenCalledWith({ providerId: 'prov-compat', modelId: 'local-c' })
  },
}

/** A host that passes no `onSetWindow` gets the line without the link. */
export const WindowWithoutLink: Story = {
  args: { initial: draft(LOCAL_A), onSetWindow: undefined },
  play: async () => {
    const line = await fieldOf('window')
    expect(line).toHaveTextContent('Context window 65,536 · detected')
    expect(within(line).queryByRole('button', { name: COPY.setWindow })).not.toBeInTheDocument()
  },
}

/** touch.md → Touch-target floor on phone: the link is a 44 px target, not its text's height. */
export const WindowLinkPhone: Story = {
  globals: PHONE,
  args: { initial: draft(LOCAL_A), width: 340 },
  play: async () => {
    const line = await fieldOf('window')
    const link = within(line).getByRole('button', { name: COPY.setWindow })
    expect(link.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
  },
}

// ── Wrapper ───────────────────────────────────────────────────────────────

export const SettingsWrapper: Story = {
  args: { wrapped: true },
  play: async () => {
    const wrapper = await screen.findByTestId('host-wrapper', {}, WAIT)
    expect(screen.getByTestId('form-model')).toBeVisible()
    expect(within(wrapper).queryByTestId('form-model')).not.toBeInTheDocument()
    for (const part of ['temperature', 'maxOutput', 'window', 'timeout']) {
      expect(within(wrapper).getByTestId(`form-${part}`)).toBeVisible()
    }
  },
}

// ── Sliders ───────────────────────────────────────────────────────────────

/** Temperature has no past-range mode; max output and timeout keep a typed outlier. */
export const CompatClampsAndKeepsPastRange: Story = {
  args: { initial: draft(LOCAL_A) },
  play: async ({ args }) => {
    await expect(typeAndBlur('temperature', COPY.temperature, '3')).resolves.toHaveValue('2')
    await expect(typeAndBlur('maxOutput', COPY.maxOutput, '65536')).resolves.toHaveValue('65536')
    await expect(typeAndBlur('timeout', COPY.timeout, '600')).resolves.toHaveValue('600')
    expect(within(await fieldOf('maxOutput')).getByText(COPY.custom)).toBeVisible()
    expect(within(await fieldOf('timeout')).getByText(COPY.custom)).toBeVisible()
    expect(args.onChange).toHaveBeenLastCalledWith(
      draft(LOCAL_A, { temperature: 2, maxOutput: 65_536, timeout: 600 }),
    )
  },
}

/** Anthropic's adapter clamps above 1, so its slider stops there. */
export const AnthropicClampsToOne: Story = {
  args: { initial: draft(SONNET_46) },
  play: async ({ args }) => {
    await expect(typeAndBlur('temperature', COPY.temperature, '1.5')).resolves.toHaveValue('1')
    expect(args.onChange).toHaveBeenLastCalledWith(draft(SONNET_46, { temperature: 1 }))
  },
}

/** A stored value above the cap shows as stored, with the hint, and is never rewritten. */
export const AnthropicCapHint: Story = {
  args: { initial: draft(SONNET_46, { temperature: 1.5 }) },
  play: async ({ args }) => {
    await expect(sliderInput('temperature', COPY.temperature)).resolves.toHaveValue('1.5')
    const hint = t('modelSettings.temperature.capHint', { max: 1, value: 1.5 })
    expect(within(await fieldOf('temperature')).getByText(hint)).toBeVisible()
    expect(args.onChange).not.toHaveBeenCalled()
  },
}

/** Every Claude 5.x row refuses sampling: the control is disabled and the value kept. */
export const ClaudeFiveTakesNoTemperature: Story = {
  args: { initial: draft(OPUS_55, { temperature: 0.7 }) },
  play: async ({ args }) => {
    await expect(sliderTrack('temperature', COPY.temperature)).resolves.toBeDisabled()
    expect(within(await fieldOf('temperature')).getByText(COPY.notSent)).toBeVisible()
    await expect(sliderInput('temperature', COPY.temperature)).resolves.toHaveValue('0.7')
    expect(args.onChange).not.toHaveBeenCalled()
  },
}

/** Thinking drops temperature on every Anthropic row. */
export const SonnetReasoningHighDropsTemperature: Story = {
  args: { initial: draft(SONNET_46, { reasoning: 'high', temperature: 0.7 }) },
  play: async () => {
    await expect(sliderTrack('temperature', COPY.temperature)).resolves.toBeDisabled()
    expect(within(await fieldOf('temperature')).getByText(COPY.notSentWhileReasoning)).toBeVisible()
  },
}

/** A model flagged off gets no level on the wire, so nothing thinks and temperature goes out. */
export const ReasoningOffKeepsTemperature: Story = {
  beforeEach: async () => {
    await seedProviders([COMPAT, ANTHROPIC_REASONING_OFF, OPENAI])
  },
  args: { initial: draft(SONNET_46, { reasoning: 'high', temperature: 0.7 }) },
  play: async () => {
    await expect(sliderTrack('temperature', COPY.temperature)).resolves.toBeEnabled()
    expect(
      within(await fieldOf('temperature')).queryByText(COPY.notSentWhileReasoning),
    ).not.toBeInTheDocument()
  },
}

/** An OpenAI reasoning model reasons when unset, which drops temperature. */
export const GptReasoningByDefault: Story = {
  args: { initial: draft(GPT_54) },
  play: async () => {
    await expect(sliderTrack('temperature', COPY.temperature)).resolves.toBeDisabled()
    expect(within(await fieldOf('temperature')).getByText(COPY.notSentWhileReasoning)).toBeVisible()
  },
}

/** `none` on a row that samples there sends temperature. */
export const GptReasoningNone: Story = {
  args: { initial: draft(GPT_54, { reasoning: 'none' }) },
  play: async () => {
    await expect(sliderTrack('temperature', COPY.temperature)).resolves.toBeEnabled()
    expect(
      within(await fieldOf('temperature')).queryByText(COPY.notSentWhileReasoning),
    ).not.toBeInTheDocument()
  },
}

// ── Disabled ──────────────────────────────────────────────────────────────

export const Disabled: Story = {
  args: { disabled: true, initial: draft(LOCAL_A, { temperature: 0.7 }) },
  play: async () => {
    const model = await fieldOf('model')
    expect(within(model).getByRole('button', { name: selectedModel('local-a') })).toBeDisabled()
    await expect(sliderTrack('temperature', COPY.temperature)).resolves.toBeDisabled()
    await expect(sliderTrack('maxOutput', COPY.maxOutput)).resolves.toBeDisabled()
    await expect(sliderTrack('timeout', COPY.timeout)).resolves.toBeDisabled()
    // Navigation, not an edit: the link stays live while the form is disabled.
    const line = await fieldOf('window')
    expect(within(line).getByRole('button', { name: COPY.setWindow })).toBeEnabled()
  },
}

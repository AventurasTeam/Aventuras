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
// A detected `reasoning: true` the user turned off, on a model that samples only at level none.
const OPENAI_REASONING_OFF: ProviderInstance = {
  ...OPENAI,
  capabilityOverrides: { 'gpt-5.4': { reasoning: false } },
}
const FLAGS: ProviderInstance = {
  id: 'prov-flags',
  type: 'openai-compatible',
  displayName: 'Flags',
  apiKey: '',
  endpoint: 'http://localhost:8080/v1',
  favoriteModelIds: [],
  cachedAt: 1,
  cachedModels: [
    { id: 'thinker', listed: true, capabilities: { reasoning: true, structuredOutput: true } },
    { id: 'plain', listed: true, capabilities: { reasoning: false, structuredOutput: false } },
    { id: 'switched-off', listed: true, capabilities: { reasoning: true } },
  ],
  capabilityOverrides: { 'switched-off': { reasoning: false } },
}
const GOOGLE: ProviderInstance = {
  id: 'prov-google',
  type: 'google',
  displayName: 'Google',
  apiKey: 'story-google-key',
  favoriteModelIds: [],
  cachedAt: 1,
  cachedModels: [{ id: 'gemini-pro-latest', listed: true }],
}
// The `:thinking` id is one the app treats as always reasoning; its base id is not.
const NANO: ProviderInstance = {
  id: 'prov-nano',
  type: 'nanogpt',
  displayName: 'NanoGPT',
  apiKey: 'story-nano-key',
  favoriteModelIds: [],
  cachedAt: 1,
  cachedModels: [
    { id: 'qwen/qwen3.6-35b-a3b:thinking', listed: true, capabilities: { reasoning: true } },
    { id: 'qwen/qwen3.6-35b-a3b', listed: true, capabilities: { reasoning: true } },
  ],
}

async function seedProviders(providers: ProviderInstance[] = [COMPAT, ANTHROPIC, OPENAI]) {
  appSettingsStore.__reset()
  const result = await hydrateAppSettings(async () => ({ ...APP_SETTINGS_DEFAULTS, providers }))
  // A rejected seed leaves no provider, and a window or temperature play would pass on that.
  if (result.status !== 'ok') throw new Error(`App settings seed rejected: ${result.error}`)
}

const seedFlags = () => seedProviders([COMPAT, FLAGS, GOOGLE])
const seedNano = () => seedProviders([NANO])

const NARRATIVE_PROFILE: ModelSettingsOwner = { kind: 'narrative-profile' }
const AGENT_PROFILE: ModelSettingsOwner = { kind: 'agent-profile' }
const NARRATIVE_OVERRIDE: ModelSettingsOwner = { kind: 'override', target: 'narrative' }
const CLASSIFIER_OVERRIDE: ModelSettingsOwner = { kind: 'override', target: 'classifier' }
const LORE_MGMT_OVERRIDE: ModelSettingsOwner = { kind: 'override', target: 'lore-mgmt' }

const ref = (providerId: string, modelId: string): ModelRef => ({ providerId, modelId })
const LOCAL_A = ref('prov-compat', 'local-a')
const LOCAL_B = ref('prov-compat', 'local-b')
const LOCAL_C = ref('prov-compat', 'local-c')
const OPUS_55 = ref('prov-anthropic', 'claude-opus-5-5')
const SONNET_46 = ref('prov-anthropic', 'claude-sonnet-4-6')
const GPT_54 = ref('prov-openai', 'gpt-5.4')
const THINKER = ref('prov-flags', 'thinker')
const PLAIN = ref('prov-flags', 'plain')
const SWITCHED_OFF = ref('prov-flags', 'switched-off')
const GEMINI = ref('prov-google', 'gemini-pro-latest')
const NANO_THINKING = ref('prov-nano', 'qwen/qwen3.6-35b-a3b:thinking')
const NANO_BASE = ref('prov-nano', 'qwen/qwen3.6-35b-a3b')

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
  placeholder?: string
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
  placeholder,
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
        placeholder={placeholder}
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
  inFlight: t('generationGate.inFlight'),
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
  reasoning: t('modelSettings.reasoning.label'),
  providerDefault: t('modelSettings.reasoning.providerDefault'),
  reasoningUnavailable: t('modelSettings.reasoning.unavailable'),
  reasoningNotSent: t('modelSettings.reasoning.notSent'),
  noneMayFail: t('modelSettings.reasoning.noneMayFail'),
  inPrompt: t('modelSettings.structuredOutput.inPrompt'),
  native: t('modelSettings.structuredOutput.native'),
  sentAnyway: t('modelSettings.structuredOutput.sentAnyway'),
  chapterClose: t('modelSettings.close.label'),
  closeNote: t('modelSettings.close.agentNote'),
  conversation: t('modelSettings.close.conversation.label'),
  split: t('modelSettings.close.conversation.split'),
  single: t('modelSettings.close.conversation.single'),
  conversationHint: t('modelSettings.close.conversation.hint'),
  tools: t('modelSettings.close.tools.label'),
  separate: t('modelSettings.close.tools.separate'),
  shared: t('modelSettings.close.tools.shared'),
  toolsHint: t('modelSettings.close.tools.hint'),
  toolsUnderSingle: t('modelSettings.close.tools.underSingle'),
  advanced: t('modelSettings.customJson.label'),
  customJson: t('modelSettings.customJson.field'),
  helpNoModel: t('modelSettings.customJson.helpNoModel'),
  notObject: t('modelSettings.customJson.invalid.notObject'),
  unparseable: t('modelSettings.customJson.invalid.unparseable'),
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

// toHaveBeenLastCalledWith reads a key holding undefined as absent, so this reads the keys.
function lastSettingsKeys(onChange: HostProps['onChange']): string[] {
  const last = (onChange as ReturnType<typeof fn>).mock.lastCall?.[0] as
    | ModelSettingsDraft
    | undefined
  if (last === undefined) throw new Error('onChange was never called')
  return Object.keys(last.settings)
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

async function expectStructuredOutput(shown: boolean) {
  await fieldOf('timeout')
  if (shown) expect(screen.getByTestId('form-structuredOutput')).toBeVisible()
  else expect(screen.queryByTestId('form-structuredOutput')).not.toBeInTheDocument()
}

/** The Chapter close section: with the agent profile's note, without it, or not there at all. */
async function expectCloseSection(shown: 'noted' | 'plain' | 'absent') {
  const customJson = await fieldOf('customJson')
  if (shown === 'absent') {
    expect(screen.queryByTestId('form-closeShape')).not.toBeInTheDocument()
    expect(screen.queryByText(COPY.chapterClose)).not.toBeInTheDocument()
    return
  }
  const section = screen.getByTestId('form-closeShape')
  expect(screen.getByRole('group', { name: COPY.chapterClose })).toBe(section)
  expect(within(section).getByText(COPY.chapterClose)).toBeVisible()
  expect(within(section).getByRole('radiogroup', { name: COPY.conversation })).toBeVisible()
  expect(within(section).getByRole('radiogroup', { name: COPY.tools })).toBeVisible()
  expect(within(section).getByText(COPY.conversationHint)).toHaveTextContent(
    /needs a large context window/,
  )
  if (shown === 'noted') {
    expect(screen.getByTestId('form-closeNote')).toHaveTextContent(COPY.closeNote)
  } else {
    expect(screen.queryByTestId('form-closeNote')).not.toBeInTheDocument()
  }
  const structuredOutput = screen.getByTestId('form-structuredOutput')
  expect(
    structuredOutput.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
  expect(
    section.compareDocumentPosition(customJson) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
}

async function pickReasoning(level: string) {
  await userEvent.click(
    within(await fieldOf('reasoning')).getByRole('button', { name: COPY.reasoning }),
  )
  await userEvent.click(await screen.findByRole('option', { name: level }, WAIT))
}

async function openCustomJson(): Promise<HTMLElement> {
  const block = await fieldOf('customJson')
  await userEvent.click(within(block).getByRole('button', { name: COPY.advanced }))
  return within(block).findByRole('textbox', { name: COPY.customJson }, WAIT)
}

async function replaceCustomJson(textarea: HTMLElement, text: string) {
  await userEvent.click(textarea)
  await userEvent.keyboard('{Control>}a{/Control}')
  await userEvent.paste(text)
  await waitFor(() => expect(textarea).toHaveValue(text), WAIT)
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
    await expectStructuredOutput(false)
    await expectCloseSection('absent')
  },
}

/** An agent call falls back to 300 s per attempt. */
export const AgentProfile: Story = {
  args: { owner: AGENT_PROFILE },
  play: async () => {
    await expectTimeoutPlaceholder('300 s')
    await expectStructuredOutput(true)
    await expectCloseSection('noted')
  },
}

export const NarrativeOverride: Story = {
  args: { owner: NARRATIVE_OVERRIDE },
  play: async () => {
    await expectTimeoutPlaceholder('no limit')
    await expectStructuredOutput(false)
    await expectCloseSection('absent')
  },
}

export const NarrativeOverridePhone: Story = {
  globals: PHONE,
  args: { owner: NARRATIVE_OVERRIDE, width: 340 },
  play: () => expectCloseSection('absent'),
}

export const AgentOverride: Story = {
  args: { owner: CLASSIFIER_OVERRIDE },
  play: async () => {
    await expectTimeoutPlaceholder('300 s')
    await expectStructuredOutput(true)
    await expectCloseSection('absent')
  },
}

export const AgentOverridePhone: Story = {
  globals: PHONE,
  args: { owner: CLASSIFIER_OVERRIDE, width: 340 },
  play: () => expectCloseSection('absent'),
}

/** The one override a chapter close reads, so it needs no note about other agents. */
export const LoreMgmtOverride: Story = {
  args: { owner: LORE_MGMT_OVERRIDE },
  play: () => expectCloseSection('plain'),
}

export const LoreMgmtOverridePhone: Story = {
  globals: PHONE,
  args: { owner: LORE_MGMT_OVERRIDE, width: 340 },
  play: () => expectCloseSection('plain'),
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
    await expectCloseSection('noted')
  },
}

/** `no limit` is the widest placeholder the form passes. */
export const NarrativeProfilePhone: Story = {
  globals: PHONE,
  args: { owner: NARRATIVE_PROFILE, width: 340 },
  play: async () => {
    await expectPlaceholdersFit([['timeout', COPY.timeout, 'no limit']])
    await expectCloseSection('absent')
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
    await userEvent.click(within(line).getByRole('link', { name: COPY.setWindow }))
    expect(args.onSetWindow).toHaveBeenCalledTimes(1)
    expect(args.onSetWindow).toHaveBeenCalledWith({ providerId: 'prov-compat', modelId: 'local-a' })
  },
}

export const WindowSetByYou: Story = {
  args: { initial: draft(LOCAL_B) },
  play: async ({ args }) => {
    const line = await fieldOf('window')
    expect(line).toHaveTextContent('Context window 32,768 · set by you')
    await userEvent.click(within(line).getByRole('link', { name: COPY.setWindow }))
    expect(args.onSetWindow).toHaveBeenCalledWith({ providerId: 'prov-compat', modelId: 'local-b' })
  },
}

export const WindowUnknown: Story = {
  args: { initial: draft(LOCAL_C) },
  play: async ({ args }) => {
    const line = await fieldOf('window')
    expect(line).toHaveTextContent('Context window unknown · set it in Providers')
    await userEvent.click(within(line).getByRole('link', { name: COPY.setWindow }))
    expect(args.onSetWindow).toHaveBeenCalledWith({ providerId: 'prov-compat', modelId: 'local-c' })
  },
}

/** A host that passes no `onSetWindow` gets the line without the link. */
export const WindowWithoutLink: Story = {
  args: { initial: draft(LOCAL_A), onSetWindow: undefined },
  play: async () => {
    const line = await fieldOf('window')
    expect(line).toHaveTextContent('Context window 65,536 · detected')
    expect(within(line).queryByRole('link', { name: COPY.setWindow })).not.toBeInTheDocument()
  },
}

/** touch.md → Touch-target floor on phone: the link is a 44 px target, not its text's height. */
export const WindowLinkPhone: Story = {
  globals: PHONE,
  args: { initial: draft(LOCAL_A), width: 340 },
  play: async () => {
    const line = await fieldOf('window')
    const link = within(line).getByRole('link', { name: COPY.setWindow })
    expect(link.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
    // default-light's --fg-primary.
    expect(getComputedStyle(within(link).getByText(COPY.setWindow)).color).toBe('rgb(10, 10, 10)')
    expect(link).toHaveClass('focus-visible:ring-2', 'focus-visible:ring-focus-ring')
  },
}

// ── Wrapper ───────────────────────────────────────────────────────────────

export const SettingsWrapper: Story = {
  args: { wrapped: true },
  play: async () => {
    const wrapper = await screen.findByTestId('host-wrapper', {}, WAIT)
    expect(screen.getByTestId('form-model')).toBeVisible()
    expect(within(wrapper).queryByTestId('form-model')).not.toBeInTheDocument()
    for (const part of [
      'temperature',
      'maxOutput',
      'window',
      'reasoning',
      'timeout',
      'structuredOutput',
      'closeShape',
      'customJson',
    ]) {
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

/** Max output and timeout read a comma as a thousands separator; temperature, as a decimal point. */
export const WholeNumberFieldsReadThousandsCommas: Story = {
  args: { initial: draft(LOCAL_A) },
  play: async ({ args }) => {
    const maxOutput = await sliderInput('maxOutput', COPY.maxOutput)
    await userEvent.clear(maxOutput)
    await userEvent.type(maxOutput, '128,000')
    // Typing commits each keystroke, so the value lands before blur commits it again.
    expect(args.onChange).toHaveBeenLastCalledWith(draft(LOCAL_A, { maxOutput: 128_000 }))
    await userEvent.tab()
    expect(maxOutput).toHaveValue('128000')
    await expect(typeAndBlur('timeout', COPY.timeout, '1,000')).resolves.toHaveValue('1000')
    await expect(typeAndBlur('temperature', COPY.temperature, '0,7')).resolves.toHaveValue('0.7')
    expect(args.onChange).toHaveBeenLastCalledWith(
      draft(LOCAL_A, { temperature: 0.7, maxOutput: 128_000, timeout: 1000 }),
    )
  },
}

/** Text that doesn't parse restores the value from before typing on blur, not a parsed prefix. */
function revertsOnBlur(text: string): Story {
  return {
    args: { initial: draft(LOCAL_A, { maxOutput: 4096 }) },
    play: async ({ args }) => {
      await expect(typeAndBlur('maxOutput', COPY.maxOutput, text)).resolves.toHaveValue('4096')
      expect(args.onChange).toHaveBeenLastCalledWith(draft(LOCAL_A, { maxOutput: 4096 }))
    },
  }
}

export const UngroupedCommaRevertsOnBlur = revertsOnBlur('1,5')
export const ShortThousandsGroupRevertsOnBlur = revertsOnBlur('128,00')
export const TrailingJunkRevertsOnBlur = revertsOnBlur('12a')

/** Anthropic's adapter clamps above 1, so its slider stops there; 1 itself needs no cap hint. */
export const AnthropicClampsToOne: Story = {
  args: { initial: draft(SONNET_46) },
  play: async ({ args }) => {
    await expect(typeAndBlur('temperature', COPY.temperature, '1.5')).resolves.toHaveValue('1')
    expect(args.onChange).toHaveBeenLastCalledWith(draft(SONNET_46, { temperature: 1 }))
    const atTheCap = t('modelSettings.temperature.capHint', { max: 1, value: 1 })
    expect(within(await fieldOf('temperature')).queryByText(atTheCap)).not.toBeInTheDocument()
  },
}

/** An emptied input drops its key from the draft rather than holding undefined. */
export const ClearingASliderDropsItsField: Story = {
  args: { initial: draft(LOCAL_A, { temperature: 0.7, timeout: 60 }) },
  play: async ({ args }) => {
    await userEvent.clear(await sliderInput('temperature', COPY.temperature))
    expect(args.onChange).toHaveBeenLastCalledWith(draft(LOCAL_A, { timeout: 60 }))
    expect(lastSettingsKeys(args.onChange)).toStrictEqual(['timeout'])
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

/** A model flagged off gets no level, so the note can't tell the user to set one. */
export const GptReasoningOffSaysNotSent: Story = {
  beforeEach: async () => {
    await seedProviders([COMPAT, ANTHROPIC, OPENAI_REASONING_OFF])
  },
  args: { initial: draft(GPT_54, { temperature: 0.7 }) },
  play: async () => {
    await expect(sliderTrack('temperature', COPY.temperature)).resolves.toBeDisabled()
    const field = await fieldOf('temperature')
    expect(within(field).getByText(COPY.notSent)).toBeVisible()
    expect(within(field).queryByText(COPY.notSentWhileReasoning)).not.toBeInTheDocument()
    await expect(sliderInput('temperature', COPY.temperature)).resolves.toHaveValue('0.7')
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
    expect(
      within(await fieldOf('reasoning')).getByRole('button', { name: COPY.reasoning }),
    ).toBeDisabled()
    // A segment radio is a div: disabled shows as aria-disabled, not a native attribute.
    for (const [part, names] of [
      ['structuredOutput', [COPY.inPrompt, COPY.native]],
      ['closeConversation', [COPY.split, COPY.single]],
      ['closeTools', [COPY.separate, COPY.shared]],
    ] as const) {
      const segment = await fieldOf(part)
      for (const name of names) {
        expect(within(segment).getByRole('radio', { name })).toHaveAttribute(
          'aria-disabled',
          'true',
        )
      }
    }
    const customJson = await openCustomJson()
    expect(customJson).toHaveAttribute('readonly')
    expect(customJson.closest('[title]')).toHaveAttribute('title', COPY.inFlight)
    // Navigation, not an edit: the link stays live while the form is disabled.
    const line = await fieldOf('window')
    expect(within(line).getByRole('link', { name: COPY.setWindow })).toBeEnabled()
  },
}

// ── Structured output ─────────────────────────────────────────────────────

/** The model reports no structured-output flag: unknown is no reported lack, so no hint shows. */
export const NativeWritesForceOnAndInThePromptAuto: Story = {
  args: { initial: draft(LOCAL_A) },
  play: async ({ args }) => {
    const segment = await fieldOf('structuredOutput')
    expect(within(segment).getByRole('radio', { name: COPY.inPrompt })).toBeChecked()
    await userEvent.click(within(segment).getByRole('radio', { name: COPY.native }))
    expect(args.onChange).toHaveBeenLastCalledWith(draft(LOCAL_A, { structuredOutput: 'force-on' }))
    await waitFor(
      () => expect(within(segment).getByRole('radio', { name: COPY.native })).toBeChecked(),
      WAIT,
    )
    expect(within(segment).queryByText(COPY.sentAnyway)).not.toBeInTheDocument()
    await userEvent.click(within(segment).getByRole('radio', { name: COPY.inPrompt }))
    expect(args.onChange).toHaveBeenLastCalledWith(draft(LOCAL_A, { structuredOutput: 'auto' }))
  },
}

/** A stored `force-off` behaves as the prompt route, so it shows as one, unrewritten. */
export const StoredForceOffShowsInThePrompt: Story = {
  args: { initial: draft(LOCAL_A, { structuredOutput: 'force-off' }) },
  play: async ({ args }) => {
    const segment = await fieldOf('structuredOutput')
    expect(within(segment).getByRole('radio', { name: COPY.inPrompt })).toBeChecked()
    expect(within(segment).getByRole('radio', { name: COPY.native })).not.toBeChecked()
    expect(args.onChange).not.toHaveBeenCalled()
  },
}

/** Trust-the-user: `Native` is sent even where the model reports none. */
export const NativeOnUnsupportedModel: Story = {
  beforeEach: seedFlags,
  args: { initial: draft(PLAIN, { structuredOutput: 'force-on' }) },
  play: async () => {
    expect(within(await fieldOf('structuredOutput')).getByText(COPY.sentAnyway)).toBeVisible()
  },
}

export const NativeOnSupportedModel: Story = {
  beforeEach: seedFlags,
  args: { initial: draft(THINKER, { structuredOutput: 'force-on' }) },
  play: async () => {
    const segment = await fieldOf('structuredOutput')
    expect(within(segment).getByRole('radio', { name: COPY.native })).toBeChecked()
    expect(within(segment).queryByText(COPY.sentAnyway)).not.toBeInTheDocument()
  },
}

// ── Chapter close ─────────────────────────────────────────────────────────

type CloseSwitch = 'closeConversation' | 'closeTools'

async function closeRadio(part: CloseSwitch, name: string): Promise<HTMLElement> {
  return within(await fieldOf(part)).getByRole('radio', { name })
}

/** Exactly one radio is lit, and it is the one named `name`. */
async function expectPicked(part: CloseSwitch, name: string) {
  const segment = await fieldOf(part)
  await waitFor(
    () => expect(within(segment).getByRole('radio', { checked: true })).toHaveAccessibleName(name),
    WAIT,
  )
}

async function closeUnsetPlay(onChange: HostProps['onChange']) {
  await expectPicked('closeConversation', COPY.split)
  await expectPicked('closeTools', COPY.separate)
  expect(onChange).not.toHaveBeenCalled()
  await userEvent.click(await closeRadio('closeTools', COPY.shared))
  expect(onChange).toHaveBeenLastCalledWith(draft(LOCAL_A, { closeTools: 'shared' }))
  expect(lastSettingsKeys(onChange)).toStrictEqual(['closeTools'])
  await expectPicked('closeTools', COPY.shared)
  await expectPicked('closeConversation', COPY.split)
}

/** Unset shows what a close runs by default, and a pick writes its own key alone. */
export const CloseSwitchesUnset: Story = {
  args: { initial: draft(LOCAL_A) },
  play: ({ args }) => closeUnsetPlay(args.onChange),
}

export const CloseSwitchesUnsetPhone: Story = {
  globals: PHONE,
  args: { initial: draft(LOCAL_A), width: 340 },
  play: async ({ args }) => {
    // touch.md → Touch-target floor on phone.
    for (const part of ['closeConversation', 'closeTools'] as const) {
      for (const radio of within(await fieldOf(part)).getAllByRole('radio')) {
        await waitFor(
          () => expect(radio.getBoundingClientRect().height).toBeGreaterThanOrEqual(44),
          WAIT,
        )
      }
    }
    await closeUnsetPlay(args.onChange)
  },
}

async function singleSharesToolsPlay(onChange: HostProps['onChange']) {
  const section = await fieldOf('closeShape')
  await expectPicked('closeTools', COPY.separate)
  expect(within(section).getByText(COPY.toolsHint)).toBeVisible()

  await userEvent.click(await closeRadio('closeConversation', COPY.single))
  expect(onChange).toHaveBeenLastCalledWith(
    draft(LOCAL_A, { closeTools: 'separate', closeConversation: 'single' }),
  )
  await expectPicked('closeConversation', COPY.single)
  await expectPicked('closeTools', COPY.shared)
  for (const name of [COPY.separate, COPY.shared]) {
    expect(await closeRadio('closeTools', name)).toHaveAttribute('aria-disabled', 'true')
  }
  expect((await closeRadio('closeTools', COPY.shared)).closest('[title]')).toHaveAttribute(
    'title',
    COPY.toolsUnderSingle,
  )
  expect(within(section).getByText(COPY.toolsUnderSingle)).toBeVisible()
  expect(within(section).queryByText(COPY.toolsHint)).not.toBeInTheDocument()
  expect(await closeRadio('closeConversation', COPY.split)).not.toHaveAttribute(
    'aria-disabled',
    'true',
  )

  await userEvent.click(await closeRadio('closeConversation', COPY.split))
  expect(onChange).toHaveBeenLastCalledWith(
    draft(LOCAL_A, { closeTools: 'separate', closeConversation: 'split' }),
  )
  await expectPicked('closeTools', COPY.separate)
  expect(await closeRadio('closeTools', COPY.shared)).not.toHaveAttribute('aria-disabled', 'true')
  expect(within(section).getByText(COPY.toolsHint)).toBeVisible()
}

/** One conversation shares its tools whatever is stored; the stored value shows again on `split`. */
export const SingleShowsSharedAndKeepsTheStoredTools: Story = {
  args: { initial: draft(LOCAL_A, { closeTools: 'separate' }) },
  play: ({ args }) => singleSharesToolsPlay(args.onChange),
}

export const SingleShowsSharedAndKeepsTheStoredToolsPhone: Story = {
  globals: PHONE,
  args: { initial: draft(LOCAL_A, { closeTools: 'separate' }), width: 340 },
  play: ({ args }) => singleSharesToolsPlay(args.onChange),
}

async function disabledUnderSinglePlay(onChange: HostProps['onChange']) {
  await expectPicked('closeConversation', COPY.single)
  await expectPicked('closeTools', COPY.shared)
  for (const [part, names] of [
    ['closeConversation', [COPY.split, COPY.single]],
    ['closeTools', [COPY.separate, COPY.shared]],
  ] as const) {
    for (const name of names) {
      const radio = await closeRadio(part, name)
      expect(radio).toHaveAttribute('aria-disabled', 'true')
      expect(radio.closest('[title]')).toHaveAttribute('title', COPY.inFlight)
    }
  }
  expect(within(await fieldOf('closeShape')).getByText(COPY.toolsUnderSingle)).toBeVisible()
  expect(onChange).not.toHaveBeenCalled()
}

/** The form's own reason wins on Tools: it is what a user has to wait for. */
export const DisabledUnderSingle: Story = {
  args: {
    disabled: true,
    initial: draft(LOCAL_A, { closeConversation: 'single', closeTools: 'separate' }),
  },
  play: ({ args }) => disabledUnderSinglePlay(args.onChange),
}

export const DisabledUnderSinglePhone: Story = {
  globals: PHONE,
  args: {
    disabled: true,
    initial: draft(LOCAL_A, { closeConversation: 'single', closeTools: 'separate' }),
    width: 340,
  },
  play: ({ args }) => disabledUnderSinglePlay(args.onChange),
}

// ── Reasoning ─────────────────────────────────────────────────────────────

export const ReasoningSupported: Story = {
  beforeEach: seedFlags,
  args: { initial: draft(THINKER) },
  play: async () => {
    const field = await fieldOf('reasoning')
    expect(within(field).getByRole('button', { name: COPY.reasoning })).toBeVisible()
    expect(within(field).queryByText(COPY.reasoningUnavailable)).not.toBeInTheDocument()
    expect(within(field).queryByText('Reasoning: not supported')).not.toBeInTheDocument()
  },
}

/** A model flagged off gets no level whatever is stored, so the control hides and says so. */
export const ReasoningNotSupported: Story = {
  beforeEach: seedFlags,
  args: { initial: draft(PLAIN, { reasoning: 'high' }) },
  play: async ({ args }) => {
    const field = await fieldOf('reasoning')
    expect(within(field).getByText('Reasoning: not supported')).toBeVisible()
    expect(within(field).getByText(COPY.reasoningNotSent)).toBeVisible()
    expect(within(field).queryByRole('button', { name: COPY.reasoning })).not.toBeInTheDocument()
    expect(args.onChange).not.toHaveBeenCalled()
  },
}

/** The user's override decides: a detected `true` turned off hides it the same way. */
export const ReasoningTurnedOffByOverride: Story = {
  beforeEach: seedFlags,
  args: { initial: draft(SWITCHED_OFF, { reasoning: 'high' }) },
  play: async () => {
    const field = await fieldOf('reasoning')
    expect(within(field).getByText('Reasoning: not supported')).toBeVisible()
    expect(within(field).queryByRole('button', { name: COPY.reasoning })).not.toBeInTheDocument()
  },
}

export const ReasoningUnknown: Story = {
  args: { initial: draft(LOCAL_A) },
  play: async () => {
    const field = await fieldOf('reasoning')
    expect(within(field).getByRole('button', { name: COPY.reasoning })).toBeVisible()
    expect(within(field).getByText(COPY.reasoningUnavailable)).toBeVisible()
  },
}

export const ReasoningWithNoModel: Story = {
  args: { initial: draft(null) },
  play: async () => {
    const field = await fieldOf('reasoning')
    expect(within(field).getByRole('button', { name: COPY.reasoning })).toBeVisible()
    expect(within(field).getByText(COPY.reasoningUnavailable)).toBeVisible()
  },
}

export const ReasoningPicksALevelAndUnsets: Story = {
  beforeEach: seedFlags,
  args: { initial: draft(THINKER) },
  play: async ({ args }) => {
    await pickReasoning(t('modelSettings.reasoning.level.high'))
    expect(args.onChange).toHaveBeenLastCalledWith(draft(THINKER, { reasoning: 'high' }))
    await pickReasoning(COPY.providerDefault)
    expect(args.onChange).toHaveBeenLastCalledWith(draft(THINKER))
    expect(lastSettingsKeys(args.onChange)).toStrictEqual([])
    expect(args.onChange).toHaveBeenCalledTimes(2)
  },
}

/** Some always-reasoning ids refuse `none`, so the form warns without rewriting the value. */
export const EnforcedReasoningNoneNotes: Story = {
  beforeEach: seedNano,
  args: { initial: draft(NANO_THINKING, { reasoning: 'none' }) },
  play: async ({ args }) => {
    expect(within(await fieldOf('reasoning')).getByText(COPY.noneMayFail)).toBeVisible()
    expect(args.onChange).not.toHaveBeenCalled()
  },
}

export const EnforcedReasoningHighNoNote: Story = {
  beforeEach: seedNano,
  args: { initial: draft(NANO_THINKING, { reasoning: 'high' }) },
  play: async () => {
    const field = await fieldOf('reasoning')
    expect(within(field).getByRole('button', { name: COPY.reasoning })).toBeVisible()
    expect(within(field).queryByText(COPY.noneMayFail)).not.toBeInTheDocument()
  },
}

export const NotEnforcedReasoningNoneNoNote: Story = {
  beforeEach: seedNano,
  args: { initial: draft(NANO_BASE, { reasoning: 'none' }) },
  play: async () => {
    const field = await fieldOf('reasoning')
    expect(within(field).getByRole('button', { name: COPY.reasoning })).toBeVisible()
    expect(within(field).queryByText(COPY.noneMayFail)).not.toBeInTheDocument()
  },
}

// ── Custom JSON ───────────────────────────────────────────────────────────

export const CustomJsonReservedKeysChatCompletions: Story = {
  args: { initial: draft(LOCAL_A) },
  play: async ({ args }) => {
    const textarea = await openCustomJson()
    expect(screen.getByTestId('form-customJsonHelp')).toHaveTextContent('max_tokens')
    await replaceCustomJson(textarea, '{"max_tokens": 10}')
    const warning = await fieldOf('customJsonReserved')
    expect(warning).toHaveTextContent('max_tokens')
    await replaceCustomJson(textarea, '{"top_k": 40}')
    await waitFor(
      () => expect(screen.queryByTestId('form-customJsonReserved')).not.toBeInTheDocument(),
      WAIT,
    )
    expect(args.onChange).toHaveBeenLastCalledWith(draft(LOCAL_A, {}, '{"top_k": 40}'))
  },
}

/** Gemini's snake_case spelling of a reserved key is reserved too. */
export const CustomJsonReservedKeysGoogle: Story = {
  beforeEach: seedFlags,
  args: { initial: draft(GEMINI) },
  play: async () => {
    const textarea = await openCustomJson()
    await replaceCustomJson(textarea, '{"generationConfig": 4}')
    expect(await fieldOf('customJsonReserved')).toHaveTextContent('generationConfig')
    await replaceCustomJson(textarea, '{"generationConfig": {"topK": 40}}')
    await waitFor(
      () => expect(screen.queryByTestId('form-customJsonReserved')).not.toBeInTheDocument(),
      WAIT,
    )
    await replaceCustomJson(textarea, '{"system_instruction": "x"}')
    expect(await fieldOf('customJsonReserved')).toHaveTextContent('system_instruction')
  },
}

export const CustomJsonWithNoModel: Story = {
  args: { initial: draft(null) },
  play: async () => {
    await openCustomJson()
    const help = screen.getByTestId('form-customJsonHelp')
    expect(help).toHaveTextContent(COPY.helpNoModel)
    expect(help).not.toHaveTextContent('max_tokens')
  },
}

export const CustomJsonNotAnObject: Story = {
  args: { initial: draft(LOCAL_A, {}, '[1]') },
  play: async () => {
    const textarea = await openCustomJson()
    expect(await fieldOf('customJsonInvalid')).toHaveTextContent(COPY.notObject)
    expect(textarea).toHaveAttribute('aria-invalid', 'true')
    await replaceCustomJson(textarea, '3')
    expect(await fieldOf('customJsonInvalid')).toHaveTextContent(COPY.notObject)
    await replaceCustomJson(textarea, '{"a": null}')
    await waitFor(
      () => expect(screen.queryByTestId('form-customJsonInvalid')).not.toBeInTheDocument(),
      WAIT,
    )
    expect(textarea).toHaveAttribute('aria-invalid', 'false')
  },
}

export const CustomJsonUnparseable: Story = {
  args: { initial: draft(LOCAL_A, {}, '{') },
  play: async () => {
    const textarea = await openCustomJson()
    expect(await fieldOf('customJsonInvalid')).toHaveTextContent(COPY.unparseable)
    expect(textarea).toHaveAttribute('aria-invalid', 'true')
  },
}

/** Collapsed, the block names what it holds; emptied, the field reads as unset. */
export const CustomJsonEmptied: Story = {
  args: { initial: draft(LOCAL_A, {}, '{\n  "top_k": 40\n}') },
  play: async ({ args }) => {
    // Unnormalised: the one-line summary is the point, and the matcher folds newlines by default.
    expect(await fieldOf('customJson')).toHaveTextContent('{ "top_k": 40 }', {
      normalizeWhitespace: false,
    })
    const textarea = await openCustomJson()
    await userEvent.clear(textarea)
    expect(args.onChange).toHaveBeenLastCalledWith(draft(LOCAL_A))
  },
}

// ── Section refresh ───────────────────────────────────────────────────────

const refreshLabel = (name: string) => t('modelPicker.refreshProvider', { name })

// Two providers, so every section header renders in the open list.
const seedTwoProviders = () => seedProviders([COMPAT, ANTHROPIC])

/** provider-model-picker.md → Sections + rows: the form, not its host, passes the refresh. */
async function expectSectionRefreshes() {
  const dialog = await openPicker('local-a')
  for (const name of ['Local', 'Anthropic']) {
    expect(within(dialog).getByRole('button', { name: refreshLabel(name) })).toBeVisible()
  }
}

export const SectionRefreshOnAProfileCard: Story = {
  beforeEach: seedTwoProviders,
  args: { owner: AGENT_PROFILE },
  play: expectSectionRefreshes,
}

export const SectionRefreshOnAnOverrideRow: Story = {
  beforeEach: seedTwoProviders,
  args: { owner: CLASSIFIER_OVERRIDE },
  play: expectSectionRefreshes,
}

/** A host names an empty pick its own way: Story Settings asks to pin one. */
export const HostPlaceholder: Story = {
  args: { initial: draft(null), placeholder: t('storySettings:models.pickModel') },
  play: async () => {
    const model = await fieldOf('model')
    expect(
      within(model).getByRole('button', { name: t('storySettings:models.pickModel') }),
    ).toBeVisible()
    expect(within(model).queryByRole('button', { name: COPY.noModel })).not.toBeInTheDocument()
  },
}

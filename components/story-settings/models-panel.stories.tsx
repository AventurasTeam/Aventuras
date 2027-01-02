import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { router } from 'expo-router'
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, spyOn, userEvent, waitFor, within } from 'storybook/test'

import {
  SettingsPaneScrollContext,
  type SettingsPaneScroll,
} from '@/components/shells/settings-pane-scroll'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { Toaster } from '@/components/ui/toast'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { Tier } from '@/hooks/use-tier'
import { StorySettingsStaleStoreError, type StorySettingsSessionPatch } from '@/lib/actions'
import type { StoryOverrideTarget } from '@/lib/ai'
import {
  APP_SETTINGS_DEFAULTS,
  STORY_SETTINGS_DEFAULTS,
  type ModelProfile,
  type ProviderInstance,
  type StorySettings,
} from '@/lib/db'
import { t } from '@/lib/i18n'
import { appSettingsStore, hydrateAppSettings } from '@/lib/stores'
import { toastStore } from '@/lib/toast'
import type { DbBridge } from '@/types/db-bridge'

import { externalCell } from './external-cell'
import { ModelsPanel } from './models-panel'
import { StorySettingsSaveSessionProvider } from './save-session'
import { StorySettingsDialogs, StorySettingsSaveBar } from './save-session-chrome'

const PROVIDER: ProviderInstance = {
  id: 'prov-1',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: '',
  favoriteModelIds: [],
  cachedAt: 1,
  cachedModels: [
    { id: 'seed/narrative', listed: true },
    { id: 'seed/fast', listed: true },
  ],
}
const NARRATIVE: ModelProfile = {
  id: 'prof-narr',
  kind: 'narrative',
  name: 'Storyteller',
  modelRef: { providerId: 'prov-1', modelId: 'seed/narrative' },
}
const FAST: ModelProfile = {
  id: 'prof-fast',
  kind: 'agent',
  name: 'Fast tasks',
  modelRef: { providerId: 'prov-1', modelId: 'seed/fast' },
}

async function seedAppSettings(overrides: Record<string, unknown> = {}) {
  appSettingsStore.__reset()
  const result = await hydrateAppSettings(async () => ({
    ...APP_SETTINGS_DEFAULTS,
    providers: [PROVIDER],
    profiles: [NARRATIVE, FAST],
    assignments: { classifier: 'prof-fast' },
    defaultProviderId: 'prov-1',
    ...overrides,
  }))
  // A rejected seed would leave the store's defaults, which hold no provider: the no-provider play
  // would pass on those instead of its own seed.
  if (result.status !== 'ok') throw new Error(`App settings seed rejected: ${result.error}`)
}

function settings(models: StorySettings['models'] = {}): StorySettings {
  return { ...STORY_SETTINGS_DEFAULTS, models }
}

type HarnessProps = {
  settings: StorySettings
  disabled?: boolean
  onCommit: (patch: StorySettingsSessionPatch) => Promise<unknown>
}

// Phone width at phone390: a fixed 720 would lay the form's rows out two-column there.
const FRAME_STYLE = { maxWidth: 720, width: '100%' } as const

function Frame({
  onCommit,
  blocked = false,
  children,
}: {
  onCommit: HarnessProps['onCommit']
  blocked?: boolean
  children: ReactNode
}) {
  return (
    <View className="gap-4 rounded-md bg-bg-base p-4" style={FRAME_STYLE}>
      <TierMark />
      <StorySettingsSaveSessionProvider onCommit={onCommit} confirmFlagged={false}>
        {children}
        <StorySettingsSaveBar enabled blocked={blocked} />
        <StorySettingsDialogs />
      </StorySettingsSaveSessionProvider>
      <Toaster />
    </View>
  )
}

function Harness({ settings: storySettings, disabled = false, onCommit }: HarnessProps) {
  return (
    <Frame onCommit={onCommit} blocked={disabled}>
      <ModelsPanel
        settings={storySettings}
        disabled={disabled}
        disabledReason={disabled ? t('generationGate.inFlight') : undefined}
      />
    </Frame>
  )
}

function StatefulHarness({ settings: initial, onCommit }: HarnessProps) {
  const [cell] = useState(() => externalCell(initial))
  const current = useSyncExternalStore(cell.subscribe, cell.get)
  const commit = useCallback(
    async (patch: StorySettingsSessionPatch) => {
      await onCommit(patch)
      cell.set({ ...cell.get(), ...patch.settings })
    },
    [cell, onCommit],
  )
  return (
    <Frame onCommit={commit}>
      <ModelsPanel settings={current} />
    </Frame>
  )
}

/** The story's row, for the stories in which another screen saves it. */
const storedRow = externalCell(settings())

function RowHarness({ onCommit }: HarnessProps) {
  return (
    <Harness
      settings={useSyncExternalStore(storedRow.subscribe, storedRow.get)}
      onCommit={onCommit}
    />
  )
}

// F2 flips `disabled` from a capture listener: a click outside would dismiss the open picker
// itself, and the force-close would pass vacuously.
function DisableToggleHarness({ settings: storySettings, onCommit }: HarnessProps) {
  const [disabled, setDisabled] = useState(false)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'F2') setDisabled((prev) => !prev)
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [])
  return (
    <Frame onCommit={onCommit} blocked={disabled}>
      <ModelsPanel
        settings={storySettings}
        disabled={disabled}
        disabledReason={disabled ? t('generationGate.inFlight') : undefined}
      />
    </Frame>
  )
}

const meta: Meta<typeof Harness> = {
  title: 'Compounds/StorySettings/ModelsPanel',
  component: Harness,
  parameters: { layout: 'padded' },
  args: { settings: settings(), onCommit: fn(async () => {}) },
  beforeEach: async () => {
    // Before mount: __reset drops listeners, and a leftover toast would satisfy a later play.
    toastStore.__reset()
    await seedAppSettings()
  },
}
export default meta
type Story = StoryObj<typeof Harness>

// CI runs plays several times slower than local; every wait added here uses this.
const WAIT = { timeout: 5000 }
const PHONE = { viewport: { value: 'phone390' } }

const COPY = {
  pickModel: t('storySettings:models.pickModel'),
  addOverride: t('storySettings:models.addOverride'),
  addOverrideLabel: t('storySettings:models.addOverrideLabel'),
  narrativeField: t('storySettings:models.field.narrative'),
  classifierField: t('storySettings:models.field.classifier'),
  translationField: t('storySettings:models.field.translation'),
  narrative: t('storySettings:models.narrative'),
  classifier: t('storySettings:models.agent.classifier'),
  translation: t('storySettings:models.agent.translation'),
  providerMissing: t('storySettings:models.overrideProviderMissing'),
  noProviders: t('storySettings:models.noProviders'),
  inFlight: t('generationGate.inFlight'),
  addCustom: t('modelPicker.addCustomExpand'),
  customIdPlaceholder: t('modelPicker.modelIdPlaceholder'),
  addCustomConfirm: t('modelPicker.add'),
  // Popover nests an unnamed Radix wrapper around the picker's own named dialog.
  pickerDialog: t('modelPicker.placeholder'),
  pickerNoProviders: t('modelPicker.noProviders'),
  favoriteAdd: t('modelPicker.favoriteAdd'),
  favoriteRemove: t('modelPicker.favoriteRemove'),
  // The form owns its favourite and custom-id writes, so the toast is the form's.
  writeFailed: t('modelSettings.writeFailed'),
  discard: t('saveBar.discard'),
  temperature: t('modelSettings.temperature.label'),
  maxOutput: t('modelSettings.maxOutput.label'),
  reasoning: t('modelSettings.reasoning.label'),
  reasoningNotSupported: t('modelSettings.reasoning.notSupported'),
  advanced: t('modelSettings.customJson.label'),
  customJson: t('modelSettings.customJson.field'),
  setWindow: t('modelSettings.window.setWindow'),
  leaveTitle: t('unsavedChanges.title'),
  leaveDiscard: t('unsavedChanges.discard'),
}

const SENTINEL = t('storySettings:models.appDefault', {
  model: 'seed/narrative',
  profile: 'Storyteller',
})
const CLASSIFIER_SENTINEL = t('storySettings:models.appDefault', {
  model: 'seed/fast',
  profile: 'Fast tasks',
})

const clearLabel = (target: string) => t('storySettings:models.clearOverride', { target })
const removeLabel = (target: string) => t('storySettings:models.removeRow', { target })
const selectedModel = (modelId: string) => t('modelPicker.selectedModel', { modelId })

function rowOf(target: StoryOverrideTarget): Promise<HTMLElement> {
  return screen.findByTestId(`model-row-${target}`, {}, WAIT)
}

function fieldOf(target: StoryOverrideTarget, part: string): Promise<HTMLElement> {
  return screen.findByTestId(`model-row-${target}-form-${part}`, {}, WAIT)
}

function settingsToggle(target: StoryOverrideTarget): Promise<HTMLElement> {
  return screen.findByTestId(`model-row-${target}-settings-toggle`, {}, WAIT)
}

async function expectExpanded(target: StoryOverrideTarget, expanded: boolean) {
  const toggle = await settingsToggle(target)
  await waitFor(() => expect(toggle).toHaveAttribute('aria-expanded', String(expanded)), WAIT)
}

async function expandSettings(target: StoryOverrideTarget) {
  await expectExpanded(target, false)
  await userEvent.click(await settingsToggle(target))
  await expectExpanded(target, true)
}

// `trigger`: the picker button's name, the pinned model's once the row holds one.
async function openPicker(row: HTMLElement, trigger = COPY.pickModel): Promise<HTMLElement> {
  const button = within(row).getByRole('button', { name: trigger })
  await userEvent.click(button)
  await waitFor(() => expect(button).toHaveAttribute('aria-expanded', 'true'), WAIT)
  return screen.findByRole('dialog', { name: COPY.pickerDialog }, WAIT)
}

async function closePicker() {
  await userEvent.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), WAIT)
}

// Waits on the trigger, not the dialog: the phone Sheet's content can outlive its close.
async function pickModel(row: HTMLElement, modelId: string, trigger?: string) {
  const dialog = await openPicker(row, trigger)
  await userEvent.click(within(dialog).getByRole('option', { name: new RegExp(modelId) }))
  await waitFor(
    () =>
      expect(within(row).getByRole('button', { name: selectedModel(modelId) })).toHaveAttribute(
        'aria-expanded',
        'false',
      ),
    WAIT,
  )
}

async function addCustomModel(dialog: HTMLElement, modelId: string) {
  await userEvent.click(within(dialog).getByRole('button', { name: COPY.addCustom }))
  await userEvent.type(within(dialog).getByPlaceholderText(COPY.customIdPlaceholder), modelId)
  await userEvent.click(within(dialog).getByRole('button', { name: COPY.addCustomConfirm }))
}

async function addOverrideRow(agentLabel: string) {
  await userEvent.click(screen.getByRole('button', { name: COPY.addOverrideLabel }))
  await userEvent.click(await screen.findByRole('option', { name: new RegExp(agentLabel) }, WAIT))
}

// The save bar's summary is a status region too; the toast is the one carrying the copy.
function writeFailedToast(): HTMLElement | undefined {
  return screen.queryAllByRole('status').find((el) => el.textContent?.includes(COPY.writeFailed))
}

async function save() {
  const bar = await screen.findByTestId('save-bar', {}, WAIT)
  await userEvent.click(within(bar).getByRole('button', { name: /^Save/ }))
}

async function sliderInput(
  target: StoryOverrideTarget,
  part: string,
  label: string,
): Promise<HTMLElement> {
  return within(await fieldOf(target, part)).getByRole('textbox', { name: label })
}

async function sliderTrack(
  target: StoryOverrideTarget,
  part: string,
  label: string,
): Promise<HTMLElement> {
  return within(await fieldOf(target, part)).getByRole('slider', { name: label })
}

async function typeAndBlur(target: StoryOverrideTarget, part: string, label: string, text: string) {
  const input = await sliderInput(target, part, label)
  await userEvent.clear(input)
  await userEvent.type(input, text)
  await userEvent.tab()
}

async function openCustomJson(target: StoryOverrideTarget): Promise<HTMLElement> {
  const block = await fieldOf(target, 'customJson')
  await userEvent.click(within(block).getByRole('button', { name: COPY.advanced }))
  return within(block).findByRole('textbox', { name: COPY.customJson }, WAIT)
}

async function replaceCustomJson(textarea: HTMLElement, text: string) {
  await userEvent.click(textarea)
  await userEvent.keyboard('{Control>}a{/Control}')
  await userEvent.paste(text)
  await waitFor(() => expect(textarea).toHaveValue(text), WAIT)
}

// toHaveBeenCalledWith reads a key holding undefined as absent, so this hands back the keys too.
function committedModels(onCommit: HarnessProps['onCommit']): StorySettings['models'] {
  const patch = (onCommit as ReturnType<typeof fn>).mock.lastCall?.[0] as
    | StorySettingsSessionPatch
    | undefined
  const models = patch?.settings?.models
  if (models === undefined) throw new Error('no commit carried models')
  return models
}

// expo-router's `useRouter()` hands back its one global router; with no navigator mounted, push
// only queues, so the spy records what the row pushed.
const pushed: unknown[] = []
function recordPushes() {
  pushed.length = 0
  const push = spyOn(router, 'push').mockImplementation((href) => {
    pushed.push(href)
  })
  return () => push.mockRestore()
}

export const NarrativeSentinel: Story = {
  play: async () => {
    const row = await screen.findByTestId('model-row-narrative')
    expect(row).toHaveTextContent(SENTINEL)
    // Agent rows exist only once overridden; narrative's × only once pinned.
    expect(screen.queryByTestId('model-row-classifier')).not.toBeInTheDocument()
    expect(
      within(row).queryByRole('button', { name: clearLabel(COPY.narrative) }),
    ).not.toBeInTheDocument()
    expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument()
  },
}

export const BrokenChainSentinel: Story = {
  beforeEach: async () => {
    await seedAppSettings({ profiles: [] })
  },
  play: async () => {
    const row = await screen.findByTestId('model-row-narrative')
    expect(row).toHaveTextContent(t('storySettings:models.broken.no-profile-assigned'))
  },
}

export const PinNarrativeOverride: Story = {
  play: async ({ args }) => {
    const row = await screen.findByTestId('model-row-narrative')
    await pickModel(row, 'seed/fast')
    expect(within(row).getByRole('button', { name: selectedModel('seed/fast') })).toBeVisible()
    expect(row).not.toHaveTextContent(SENTINEL)
    const bar = await screen.findByTestId('save-bar')
    expect(bar).toHaveTextContent(COPY.narrativeField)
    await save()
    await waitFor(() =>
      expect(args.onCommit).toHaveBeenCalledWith({
        settings: { models: { narrative: { providerId: 'prov-1', modelId: 'seed/fast' } } },
      }),
    )
    expect(args.onCommit).toHaveBeenCalledTimes(1)
  },
}

// story-settings.md → An override row: a new override copies the settings its slot resolves to.
const TUNED_NARRATIVE: ModelProfile = {
  ...NARRATIVE,
  temperature: 0.9,
  maxOutput: 4096,
  // A narrative override holds no structured output, so a stored one stays behind.
  structuredOutput: 'force-on',
}
const TUNED_FAST: ModelProfile = { ...FAST, maxOutput: 1024, structuredOutput: 'force-off' }
const seedTunedProfiles = () => seedAppSettings({ profiles: [TUNED_NARRATIVE, TUNED_FAST] })
const PINNED = { providerId: 'prov-1', modelId: 'seed/fast', maxOutput: 512 }

export const PinCopiesTheNarrativeProfile: Story = {
  beforeEach: seedTunedProfiles,
  play: async ({ args }) => {
    await pickModel(await screen.findByTestId('model-row-narrative'), 'seed/fast')
    await save()
    await waitFor(() =>
      expect(args.onCommit).toHaveBeenCalledWith({
        settings: {
          models: {
            narrative: {
              providerId: 'prov-1',
              modelId: 'seed/fast',
              temperature: 0.9,
              maxOutput: 4096,
            },
          },
        },
      }),
    )
  },
}

export const AddOverrideCopiesTheAssignedProfile: Story = {
  beforeEach: seedTunedProfiles,
  play: async ({ args }) => {
    await screen.findByTestId('model-row-narrative')
    await addOverrideRow(COPY.classifier)
    await pickModel(await screen.findByTestId('model-row-classifier'), 'seed/narrative')
    await save()
    await waitFor(() =>
      expect(args.onCommit).toHaveBeenCalledWith({
        settings: {
          models: {
            classifier: {
              providerId: 'prov-1',
              modelId: 'seed/narrative',
              maxOutput: 1024,
              structuredOutput: 'force-off',
            },
          },
        },
      }),
    )
  },
}

export const RepickKeepsTheSettings: Story = {
  beforeEach: seedTunedProfiles,
  args: { settings: settings({ narrative: PINNED }) },
  play: async ({ args }) => {
    await pickModel(
      await screen.findByTestId('model-row-narrative'),
      'seed/narrative',
      selectedModel('seed/fast'),
    )
    await save()
    await waitFor(() =>
      expect(args.onCommit).toHaveBeenCalledWith({
        settings: { models: { narrative: { ...PINNED, modelId: 'seed/narrative' } } },
      }),
    )
  },
}

// The same model, re-made: only the copied settings differ from what's stored, and they still save.
export const ClearThenPickTheSameModelSavesAFreshCopy: Story = {
  beforeEach: seedTunedProfiles,
  args: { settings: settings({ narrative: PINNED }) },
  play: async ({ args }) => {
    const row = await screen.findByTestId('model-row-narrative')
    await userEvent.click(within(row).getByRole('button', { name: clearLabel(COPY.narrative) }))
    await pickModel(row, 'seed/fast')
    expect(await screen.findByTestId('save-bar')).toHaveTextContent(COPY.narrativeField)
    await save()
    await waitFor(() =>
      expect(args.onCommit).toHaveBeenCalledWith({
        settings: {
          models: {
            narrative: {
              providerId: 'prov-1',
              modelId: 'seed/fast',
              temperature: 0.9,
              maxOutput: 4096,
            },
          },
        },
      }),
    )
  },
}

// Discard brings the stored override back with its settings: re-picking its model then changes nothing.
export const DiscardRestoresTheRowWhole: Story = {
  beforeEach: seedTunedProfiles,
  args: { settings: settings({ narrative: PINNED }) },
  play: async () => {
    const row = await screen.findByTestId('model-row-narrative')
    await userEvent.click(within(row).getByRole('button', { name: clearLabel(COPY.narrative) }))
    await pickModel(row, 'seed/fast')
    const bar = await screen.findByTestId('save-bar')
    await userEvent.click(within(bar).getByRole('button', { name: COPY.discard }))
    await waitFor(() => expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument())
    await pickModel(row, 'seed/fast', selectedModel('seed/fast'))
    expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument()
  },
}

export const ClearOverrideRestoresSentinel: Story = {
  args: { settings: settings({ narrative: { providerId: 'prov-1', modelId: 'seed/fast' } }) },
  play: async ({ args }) => {
    const row = await screen.findByTestId('model-row-narrative')
    expect(row).not.toHaveTextContent(SENTINEL)
    await userEvent.click(within(row).getByRole('button', { name: clearLabel(COPY.narrative) }))
    expect(row).toHaveTextContent(SENTINEL)
    await save()
    await waitFor(() => expect(args.onCommit).toHaveBeenCalledWith({ settings: { models: {} } }))
    expect(args.onCommit).toHaveBeenCalledTimes(1)
  },
}

export const AddOverrideOffersStoryAgentsOnly: Story = {
  play: async () => {
    await screen.findByTestId('model-row-narrative')
    await userEvent.click(screen.getByRole('button', { name: COPY.addOverrideLabel }))
    const options = await screen.findAllByRole('option')
    // The story agents a pipeline reads: `wizard-assist` has no story slot, and `translation` and
    // `retrieval` stay out until one reads them.
    expect(options).toHaveLength(3)
    for (const agent of ['classifier', 'suggestion', 'lore-mgmt'] as const) {
      const label = t(`storySettings:models.agent.${agent}`)
      expect(options.some((option) => option.textContent?.includes(label))).toBe(true)
    }
    for (const agent of ['translation', 'retrieval'] as const) {
      const label = t(`storySettings:models.agent.${agent}`)
      expect(options.some((option) => option.textContent?.includes(label))).toBe(false)
    }
    const classifier = screen.getByRole('option', { name: new RegExp(COPY.classifier) })
    // Each offer shows the chain it would override.
    expect(classifier).toHaveTextContent(CLASSIFIER_SENTINEL)
    await userEvent.click(classifier)
    expect(await screen.findByTestId('model-row-classifier')).toHaveTextContent(CLASSIFIER_SENTINEL)
    await waitFor(() =>
      expect(screen.getByRole('button', { name: COPY.addOverrideLabel })).toHaveTextContent(
        COPY.addOverride,
      ),
    )
    // The same trigger, not a remount: focus stays for the next add.
    expect(screen.getByRole('button', { name: COPY.addOverrideLabel })).toHaveFocus()
    // A row with no model yet is not an override, so nothing is unsaved.
    expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument()
  },
}

export const ClearUnpickedRowReturnsAgentToOffer: Story = {
  play: async () => {
    await screen.findByTestId('model-row-narrative')
    await addOverrideRow(COPY.classifier)
    const row = await screen.findByTestId('model-row-classifier')
    await userEvent.click(within(row).getByRole('button', { name: removeLabel(COPY.classifier) }))
    await waitFor(() =>
      expect(screen.queryByTestId('model-row-classifier')).not.toBeInTheDocument(),
    )
    await userEvent.click(screen.getByRole('button', { name: COPY.addOverrideLabel }))
    expect(
      await screen.findByRole('option', { name: new RegExp(COPY.classifier) }),
    ).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument()
  },
}

export const AddClassifierOverride: Story = {
  play: async ({ args }) => {
    await screen.findByTestId('model-row-narrative')
    await addOverrideRow(COPY.classifier)
    const row = await screen.findByTestId('model-row-classifier')
    await pickModel(row, 'seed/narrative')
    const bar = await screen.findByTestId('save-bar')
    expect(bar).toHaveTextContent(COPY.classifierField)
    expect(bar).not.toHaveTextContent(COPY.narrativeField)
    await save()
    await waitFor(() =>
      expect(args.onCommit).toHaveBeenCalledWith({
        settings: {
          models: { classifier: { providerId: 'prov-1', modelId: 'seed/narrative' } },
        },
      }),
    )
    expect(args.onCommit).toHaveBeenCalledTimes(1)
  },
}

export const AddCustomModelPinsDespiteFailedWrite: Story = {
  play: async ({ args }) => {
    const row = await screen.findByTestId('model-row-narrative')
    await addCustomModel(await openPicker(row), 'my/tune')
    // Storybook has no DB bridge, so the provider write always fails here.
    await waitFor(() => expect(writeFailedToast()).toBeDefined())
    await closePicker()
    expect(within(row).getByRole('button', { name: selectedModel('my/tune') })).toBeVisible()
    await save()
    await waitFor(() =>
      expect(args.onCommit).toHaveBeenCalledWith({
        settings: { models: { narrative: { providerId: 'prov-1', modelId: 'my/tune' } } },
      }),
    )
    expect(args.onCommit).toHaveBeenCalledTimes(1)
  },
}

export const AddListedModelPinsWithoutWriting: Story = {
  play: async ({ args }) => {
    const row = await screen.findByTestId('model-row-narrative')
    await addCustomModel(await openPicker(row), 'seed/fast')
    await closePicker()
    expect(within(row).getByRole('button', { name: selectedModel('seed/fast') })).toBeVisible()
    await save()
    await waitFor(() =>
      expect(args.onCommit).toHaveBeenCalledWith({
        settings: { models: { narrative: { providerId: 'prov-1', modelId: 'seed/fast' } } },
      }),
    )
    // Checked after the save round-trip: every provider write fails here, so a
    // toast would mean the already-listed id was written again.
    expect(writeFailedToast()).toBeUndefined()
  },
}

export const FavoriteToggleLeavesTheStoryAlone: Story = {
  play: async () => {
    const row = await screen.findByTestId('model-row-narrative')
    const dialog = await openPicker(row)
    const option = within(dialog).getByRole('option', { name: /seed\/fast/ })
    await userEvent.click(within(option).getByRole('button', { name: COPY.favoriteAdd }))
    // The provider write was attempted: it always fails in Storybook.
    await waitFor(() => expect(writeFailedToast()).toBeDefined())
    // provider-model-picker.md → Row click semantics: a star toggle keeps the picker open.
    expect(screen.getByRole('dialog', { name: COPY.pickerDialog })).toBeInTheDocument()
    await closePicker()
    expect(within(row).getByRole('button', { name: COPY.pickModel })).toBeVisible()
    expect(row).toHaveTextContent(SENTINEL)
    expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument()
  },
}

// The writers aren't injectable and a module export can't be spied in the browser, so the bridge
// is the seam: the SQL of the one transaction names the writer that ran. Every write still fails.
function recordTransactions(sink: string[]) {
  const unavailable = async () => {
    throw new Error('Recording bridge: only transactions are recorded')
  }
  const previous = window.aventurasDb
  const bridge: DbBridge = {
    query: unavailable,
    exec: unavailable,
    batch: unavailable,
    transaction: async (ops) => {
      sink.push(...ops.map((op) => op.sql))
      throw new Error('Recording bridge: nothing is written')
    },
  }
  window.aventurasDb = bridge
  return () => {
    window.aventurasDb = previous
  }
}

const recordedSql: string[] = []

async function toggleFavorite(trigger: string) {
  const row = await screen.findByTestId('model-row-narrative')
  const dialog = await openPicker(row)
  // A favourite is listed twice, under Favorites and with the rest.
  const [option] = within(dialog).getAllByRole('option', { name: /seed\/fast/ })
  await userEvent.click(within(option).getByRole('button', { name: trigger }))
  // Beside the write sit the batch's guard statements, whose number isn't this story's concern.
  const writesFavorites = (sql: string) => sql.includes('favoriteModelIds')
  await waitFor(() => expect(recordedSql.some(writesFavorites)).toBe(true))
  return recordedSql.filter(writesFavorites).join('\n')
}

export const FavoriteToggleAddsAnAbsentModel: Story = {
  beforeEach: () => {
    recordedSql.length = 0
    return recordTransactions(recordedSql)
  },
  play: async () => {
    const sql = await toggleFavorite(COPY.favoriteAdd)
    expect(sql).toContain('json_insert')
    expect(sql).not.toContain('<>')
  },
}

export const FavoriteToggleRemovesAPresentModel: Story = {
  beforeEach: async () => {
    recordedSql.length = 0
    await seedAppSettings({ providers: [{ ...PROVIDER, favoriteModelIds: ['seed/fast'] }] })
    return recordTransactions(recordedSql)
  },
  play: async () => {
    const sql = await toggleFavorite(COPY.favoriteRemove)
    expect(sql).toContain('<>')
    expect(sql).not.toContain('json_insert')
  },
}

export const SaveRederivesFromRefreshedSettings: Story = {
  render: (args) => <StatefulHarness {...args} />,
  play: async ({ args }) => {
    const narrative = await screen.findByTestId('model-row-narrative')
    await addOverrideRow(COPY.classifier)
    await screen.findByTestId('model-row-classifier')
    await pickModel(narrative, 'seed/fast')
    await save()
    await waitFor(() => expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument())
    expect(args.onCommit).toHaveBeenCalledOnce()
    // The post-save reset re-derived the draft from the refreshed row: the pin
    // survives and the row that never named a model is dropped.
    await waitFor(() =>
      expect(screen.queryByTestId('model-row-classifier')).not.toBeInTheDocument(),
    )
    expect(
      within(narrative).getByRole('button', { name: selectedModel('seed/fast') }),
    ).toBeVisible()
  },
}

const FAST_REF = { providerId: 'prov-1', modelId: 'seed/fast' }
const NARRATIVE_REF = { providerId: 'prov-1', modelId: 'seed/narrative' }

// A second Story Settings screen of the story can be open under or over this one.
export const AnotherScreensOverridesShowThrough: Story = {
  render: (args) => <RowHarness {...args} />,
  beforeEach: () => storedRow.set(settings({ narrative: FAST_REF })),
  play: async () => {
    const narrative = await rowOf('narrative')
    expect(
      within(narrative).getByRole('button', { name: selectedModel('seed/fast') }),
    ).toBeVisible()

    storedRow.set(settings({ classifier: FAST_REF }))
    await waitFor(() => expect(narrative).toHaveTextContent(SENTINEL), WAIT)
    expect(
      within(await rowOf('classifier')).getByRole('button', { name: selectedModel('seed/fast') }),
    ).toBeVisible()
    expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument()

    storedRow.set(settings({ classifier: { ...FAST_REF, maxOutput: 512 } }))
    await waitFor(
      () =>
        expect(screen.getByTestId('model-row-classifier-summary')).toHaveTextContent(
          t('storySettings:models.summary.tokens', { value: 512 }),
        ),
      WAIT,
    )
    expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument()
  },
}

// `models` is stored whole, so what another screen changed must be in the write as it stands now.
export const SaveKeepsAnotherScreensOverrides: Story = {
  render: (args) => <RowHarness {...args} />,
  beforeEach: () => storedRow.set(settings({ translation: FAST_REF })),
  play: async ({ args }) => {
    await pickModel(await rowOf('narrative'), 'seed/fast')
    storedRow.set(settings({ classifier: NARRATIVE_REF }))
    await rowOf('classifier')
    expect(await screen.findByTestId('save-bar')).toHaveTextContent(COPY.narrativeField)
    expect(screen.getByTestId('save-bar')).not.toHaveTextContent(COPY.classifierField)
    expect(screen.getByTestId('save-bar')).not.toHaveTextContent(COPY.translationField)

    await save()
    await waitFor(() => expect(args.onCommit).toHaveBeenCalledTimes(1), WAIT)
    expect(args.onCommit).toHaveBeenCalledWith({
      settings: { models: { narrative: FAST_REF, classifier: NARRATIVE_REF } },
    })
  },
}

// The save resets the panel, folding the row as any save does; the row then follows the story.
export const ARowSavedOverAStaleStoreFollowsTheStoryAgain: Story = {
  render: (args) => <RowHarness {...args} />,
  args: {
    onCommit: fn(async (patch: StorySettingsSessionPatch) => {
      storedRow.set({ ...storedRow.get(), ...patch.settings })
      throw new StorySettingsStaleStoreError()
    }),
  },
  beforeEach: () => storedRow.set(settings({ narrative: { ...FAST_REF, maxOutput: 512 } })),
  play: async ({ args }) => {
    await expandSettings('narrative')
    await typeAndBlur('narrative', 'maxOutput', COPY.maxOutput, '700')
    await save()
    await waitFor(() => expect(args.onCommit).toHaveBeenCalledTimes(1), WAIT)
    await waitFor(() => expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument(), WAIT)
    await expandSettings('narrative')

    storedRow.set(settings({ narrative: { ...FAST_REF, maxOutput: 900 } }))
    const input = await sliderInput('narrative', 'maxOutput', COPY.maxOutput)
    await waitFor(() => expect(input).toHaveValue('900'), WAIT)
    expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument()
  },
}

// No Save here, so no reset: the row has to let go of the edit by itself.
export const ARowEditAnotherScreenStoresFollowsTheStoryAgain: Story = {
  render: (args) => <RowHarness {...args} />,
  beforeEach: () => storedRow.set(settings({ narrative: { ...FAST_REF, maxOutput: 512 } })),
  play: async ({ args }) => {
    await expandSettings('narrative')
    await typeAndBlur('narrative', 'maxOutput', COPY.maxOutput, '700')
    await screen.findByTestId('save-bar', {}, WAIT)

    storedRow.set(settings({ narrative: { ...FAST_REF, maxOutput: 700 } }))
    await waitFor(() => expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument(), WAIT)
    expect(args.onCommit).not.toHaveBeenCalled()

    storedRow.set(settings({ narrative: { ...FAST_REF, maxOutput: 900 } }))
    const input = await sliderInput('narrative', 'maxOutput', COPY.maxOutput)
    await waitFor(() => expect(input).toHaveValue('900'), WAIT)
    expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument()
  },
}

// Retyped with other spacing it saves the same, so the slot reads clean: kept, it would turn into an
// edit once the other screen saves, and undo that.
export const RetypedCustomJsonGivesWayToAnotherScreensSave: Story = {
  render: (args) => <RowHarness {...args} />,
  beforeEach: () =>
    storedRow.set(settings({ narrative: { ...FAST_REF, customJson: { top_k: 1 } } })),
  play: async () => {
    await expandSettings('narrative')
    const customJson = await openCustomJson('narrative')
    await replaceCustomJson(customJson, '{"top_k":1 }')
    storedRow.set(settings({ ...storedRow.get().models, classifier: FAST_REF }))
    await rowOf('classifier')
    expect(customJson).toHaveValue('{"top_k":1 }')
    expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument()

    storedRow.set(settings({ narrative: { ...FAST_REF, customJson: { top_k: 2 } } }))
    await waitFor(() => expect(customJson).toHaveValue('{\n  "top_k": 2\n}'), WAIT)
    expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument()
  },
}

export const OverrideProviderMissing: Story = {
  args: { settings: settings({ classifier: { providerId: 'gone', modelId: 'x', timeout: 45 } }) },
  play: async () => {
    const row = await rowOf('classifier')
    expect(row).toHaveTextContent(COPY.providerMissing)
    expect(row).not.toHaveTextContent(CLASSIFIER_SENTINEL)
    // The form stays under the broken picker, its summary read from what is stored.
    expect(within(row).getByTestId('model-row-classifier-summary')).toHaveTextContent(
      'temp default · max default · timeout 45 s',
    )
    // Still clearable: clearing is how the user fixes it.
    await userEvent.click(within(row).getByRole('button', { name: clearLabel(COPY.classifier) }))
    await waitFor(
      () => expect(screen.queryByTestId('model-row-classifier')).not.toBeInTheDocument(),
      WAIT,
    )
    expect(await screen.findByTestId('save-bar', {}, WAIT)).toHaveTextContent(COPY.classifierField)
  },
}

export const NoProviders: Story = {
  beforeEach: async () => {
    await seedAppSettings({ providers: [], profiles: [], assignments: {}, defaultProviderId: null })
  },
  play: async () => {
    const row = await rowOf('narrative')
    expect(screen.getByText(COPY.noProviders)).toBeInTheDocument()
    // The picker's own empty state says where to add one, so its trigger stays live.
    const dialog = await openPicker(row)
    expect(within(dialog).getByText(COPY.pickerNoProviders)).toBeVisible()
    await closePicker()
    expect(screen.getByRole('button', { name: COPY.addOverrideLabel })).toBeDisabled()
  },
}

export const Disabled: Story = {
  args: {
    disabled: true,
    settings: settings({ classifier: { providerId: 'prov-1', modelId: 'seed/narrative' } }),
  },
  play: async () => {
    const narrative = await screen.findByTestId('model-row-narrative')
    expect(within(narrative).getByRole('button', { name: COPY.pickModel })).toBeDisabled()
    const classifier = screen.getByTestId('model-row-classifier')
    expect(
      within(classifier).getByRole('button', { name: selectedModel('seed/narrative') }),
    ).toBeDisabled()
    // A disabled IconAction takes its reason as its accessible name.
    expect(within(classifier).getByRole('button', { name: COPY.inFlight })).toBeDisabled()
    expect(screen.getByRole('button', { name: COPY.addOverrideLabel })).toBeDisabled()
  },
}

// ── The override form ─────────────────────────────────────────────────────

const CLASSIFIER_PINNED = { providerId: 'prov-1', modelId: 'seed/narrative', maxOutput: 1024 }
// Nested custom JSON, and a structured-output level the narrative row hides.
const NESTED_NARRATIVE = {
  providerId: 'prov-1',
  modelId: 'seed/fast',
  temperature: 0.8,
  maxOutput: 4096,
  structuredOutput: 'force-on' as const,
  customJson: { top_k: 40, stop: ['END'], extra: { nested: { deep: [1, { two: 2 }] } } },
}
const TWO_SET = { providerId: 'prov-1', modelId: 'seed/fast', temperature: 0.7, maxOutput: 512 }
const REASONING_SET = {
  providerId: 'prov-1',
  modelId: 'seed/narrative',
  reasoning: 'high' as const,
  maxOutput: 512,
}
const TRANSLATION_PINNED = { providerId: 'prov-1', modelId: 'seed/fast' }
const LORE_MGMT_PINNED = { providerId: 'prov-1', modelId: 'seed/fast' }
const WINDOW_HREF = '/settings?tab=providers&providerId=prov-1&modelId=seed%2Ffast&edit=window'

// seed/fast's reasoning flag reads off, so its row hides the level the override still holds.
const seedReasoningOff = () =>
  seedAppSettings({
    providers: [{ ...PROVIDER, capabilityOverrides: { 'seed/fast': { reasoning: false } } }],
  })

/** Criterion 1: model-settings.md → Which fields an owner shows. */
async function fieldsFollowTheOwnerPlay(tier: Tier) {
  await waitForTier(tier, WAIT)
  await expandSettings('narrative')
  await expandSettings('classifier')
  await fieldOf('narrative', 'timeout')
  await fieldOf('classifier', 'timeout')
  expect(screen.queryByTestId('model-row-narrative-form-structuredOutput')).not.toBeInTheDocument()
  expect(screen.getByTestId('model-row-classifier-form-structuredOutput')).toBeVisible()
}

export const RowFieldsFollowTheOwner: Story = {
  args: { settings: settings({ narrative: PINNED, classifier: CLASSIFIER_PINNED }) },
  play: () => fieldsFollowTheOwnerPlay('desktop'),
}

export const RowFieldsFollowTheOwnerPhone: Story = {
  ...RowFieldsFollowTheOwner,
  globals: PHONE,
  play: () => fieldsFollowTheOwnerPlay('phone'),
}

/** model-settings.md → Which fields an owner shows: `lore-mgmt` is the slot a close reads. */
async function closeSwitchesPlay(tier: Tier) {
  await waitForTier(tier, WAIT)
  await expandSettings('lore-mgmt')
  await expandSettings('classifier')
  const section = await fieldOf('lore-mgmt', 'closeShape')
  expect(within(section).getByTestId('model-row-lore-mgmt-form-closeConversation')).toBeVisible()
  expect(within(section).getByTestId('model-row-lore-mgmt-form-closeTools')).toBeVisible()
  expect(screen.queryByTestId('model-row-lore-mgmt-form-closeNote')).not.toBeInTheDocument()
  await fieldOf('classifier', 'customJson')
  expect(screen.queryByTestId('model-row-classifier-form-closeShape')).not.toBeInTheDocument()
}

export const CloseSwitchesOnTheLoreMgmtRowAlone: Story = {
  args: { settings: settings({ 'lore-mgmt': LORE_MGMT_PINNED, classifier: CLASSIFIER_PINNED }) },
  play: () => closeSwitchesPlay('desktop'),
}

export const CloseSwitchesOnTheLoreMgmtRowAlonePhone: Story = {
  ...CloseSwitchesOnTheLoreMgmtRowAlone,
  globals: PHONE,
  play: () => closeSwitchesPlay('phone'),
}

/** Criterion 2: a stored override shows its summary and loads clean. */
async function storedCollapsedPlay(tier: Tier) {
  await waitForTier(tier, WAIT)
  const row = await rowOf('narrative')
  await expectExpanded('narrative', false)
  expect(within(row).getByTestId('model-row-narrative-summary')).toHaveTextContent(
    'temp 0.8 · max 4,096 · timeout default',
  )
  expect(screen.queryByTestId('model-row-narrative-form-temperature')).not.toBeInTheDocument()
  // Opened, nested custom JSON and a hidden field still read clean: no save bar.
  await expandSettings('narrative')
  await fieldOf('narrative', 'temperature')
  expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument()
}

export const StoredOverrideRendersCollapsed: Story = {
  args: { settings: settings({ narrative: NESTED_NARRATIVE }) },
  play: () => storedCollapsedPlay('desktop'),
}

export const StoredOverrideRendersCollapsedPhone: Story = {
  ...StoredOverrideRendersCollapsed,
  globals: PHONE,
  play: () => storedCollapsedPlay('phone'),
}

/** Another row's change saves the stored override as it was. */
export const StoredNestedOverrideSavesUnchanged: Story = {
  args: { settings: settings({ narrative: NESTED_NARRATIVE, classifier: CLASSIFIER_PINNED }) },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    await expandSettings('classifier')
    await typeAndBlur('classifier', 'maxOutput', COPY.maxOutput, '2048')
    const bar = await screen.findByTestId('save-bar', {}, WAIT)
    expect(bar).toHaveTextContent(COPY.classifierField)
    expect(bar).not.toHaveTextContent(COPY.narrativeField)
    await save()
    await waitFor(() => expect(args.onCommit).toHaveBeenCalledTimes(1), WAIT)
    const models = committedModels(args.onCommit)
    expect(models.narrative).toStrictEqual(NESTED_NARRATIVE)
    expect(models.classifier).toStrictEqual({ ...CLASSIFIER_PINNED, maxOutput: 2048 })
  },
}

/** Criterion 2: a pick where the slot had no override opens the block on the copied values. */
async function pickOpensPlay(tier: Tier) {
  await waitForTier(tier, WAIT)
  const row = await rowOf('narrative')
  expect(screen.queryByTestId('model-row-narrative-settings-toggle')).not.toBeInTheDocument()
  // No override, no fields: an edit there would have no model to save under.
  expect(screen.queryByTestId('model-row-narrative-form-temperature')).not.toBeInTheDocument()
  await pickModel(row, 'seed/fast')
  await expectExpanded('narrative', true)
  await expect(sliderInput('narrative', 'temperature', COPY.temperature)).resolves.toHaveValue(
    '0.9',
  )
  await expect(sliderInput('narrative', 'maxOutput', COPY.maxOutput)).resolves.toHaveValue('4096')
}

export const PickOpensTheCopiedSettings: Story = {
  beforeEach: seedTunedProfiles,
  play: () => pickOpensPlay('desktop'),
}

export const PickOpensTheCopiedSettingsPhone: Story = {
  ...PickOpensTheCopiedSettings,
  globals: PHONE,
  play: () => pickOpensPlay('phone'),
}

/** Criterion 2: `×` then a pick is a new override in this session, so it opens again. */
export const ClearThenPickOpensTheSettingsAgain: Story = {
  beforeEach: seedTunedProfiles,
  args: { settings: settings({ narrative: PINNED }) },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const row = await rowOf('narrative')
    await expectExpanded('narrative', false)
    await userEvent.click(within(row).getByRole('button', { name: clearLabel(COPY.narrative) }))
    await waitFor(
      () =>
        expect(screen.queryByTestId('model-row-narrative-settings-toggle')).not.toBeInTheDocument(),
      WAIT,
    )
    await pickModel(row, 'seed/fast')
    await expectExpanded('narrative', true)
  },
}

/** Criterion 2: Discard drops a created row and every open mark with it. */
export const DiscardDropsCreatedRowsAndOpenMarks: Story = {
  args: { settings: settings({ narrative: PINNED }) },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expandSettings('narrative')
    await addOverrideRow(COPY.classifier)
    await pickModel(await rowOf('classifier'), 'seed/narrative')
    await expectExpanded('classifier', true)
    const bar = await screen.findByTestId('save-bar', {}, WAIT)
    await userEvent.click(within(bar).getByRole('button', { name: COPY.discard }))
    await waitFor(
      () => expect(screen.queryByTestId('model-row-classifier')).not.toBeInTheDocument(),
      WAIT,
    )
    await expectExpanded('narrative', false)
    // The agent comes back with no override, so its row has no settings to open.
    await addOverrideRow(COPY.classifier)
    await rowOf('classifier')
    expect(screen.queryByTestId('model-row-classifier-settings-toggle')).not.toBeInTheDocument()
  },
}

/** Criterion 4: one setting marks one slot, and Save writes `models` with it. */
async function oneSettingPlay(tier: Tier, onCommit: HarnessProps['onCommit']) {
  await waitForTier(tier, WAIT)
  await expandSettings('narrative')
  await typeAndBlur('narrative', 'temperature', COPY.temperature, '0.5')
  const bar = await screen.findByTestId('save-bar', {}, WAIT)
  expect(bar).toHaveTextContent(COPY.narrativeField)
  expect(bar).not.toHaveTextContent(COPY.classifierField)
  // Collapsed, the summary shows what Save would write, not what is stored.
  await userEvent.click(await settingsToggle('narrative'))
  await expectExpanded('narrative', false)
  expect(screen.getByTestId('model-row-narrative-summary')).toHaveTextContent(
    'temp 0.5 · max 512 · timeout default',
  )
  await save()
  await waitFor(() => expect(onCommit).toHaveBeenCalledTimes(1), WAIT)
  expect(onCommit).toHaveBeenCalledWith({
    settings: {
      models: { narrative: { ...PINNED, temperature: 0.5 }, classifier: CLASSIFIER_PINNED },
    },
  })
}

export const OneSettingMarksOneSlot: Story = {
  args: { settings: settings({ narrative: PINNED, classifier: CLASSIFIER_PINNED }) },
  play: ({ args }) => oneSettingPlay('desktop', args.onCommit),
}

export const OneSettingMarksOneSlotPhone: Story = {
  ...OneSettingMarksOneSlot,
  globals: PHONE,
  play: ({ args }) => oneSettingPlay('phone', args.onCommit),
}

/** Criterion 4: the save replaces `models` whole, so an unset field leaves no key behind. */
export const UnsettingAFieldDropsItsKey: Story = {
  args: { settings: settings({ narrative: TWO_SET }) },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    await expandSettings('narrative')
    await userEvent.clear(await sliderInput('narrative', 'temperature', COPY.temperature))
    await save()
    await waitFor(() => expect(args.onCommit).toHaveBeenCalledTimes(1), WAIT)
    expect(Object.keys(committedModels(args.onCommit).narrative ?? {})).toStrictEqual([
      'providerId',
      'modelId',
      'maxOutput',
    ])
  },
}

/** Criterion 5: a re-pick keeps every setting; a level the new model hides still saves. */
async function repickHiddenReasoningPlay(tier: Tier, onCommit: HarnessProps['onCommit']) {
  await waitForTier(tier, WAIT)
  const row = await rowOf('narrative')
  await expandSettings('narrative')
  expect(
    within(await fieldOf('narrative', 'reasoning')).getByRole('button', { name: COPY.reasoning }),
  ).toBeVisible()
  await pickModel(row, 'seed/fast', selectedModel('seed/narrative'))
  await waitFor(
    () =>
      expect(
        within(screen.getByTestId('model-row-narrative-form-reasoning')).getByText(
          COPY.reasoningNotSupported,
        ),
      ).toBeVisible(),
    WAIT,
  )
  await save()
  await waitFor(() => expect(onCommit).toHaveBeenCalledTimes(1), WAIT)
  expect(onCommit).toHaveBeenCalledWith({
    settings: { models: { narrative: { ...REASONING_SET, modelId: 'seed/fast' } } },
  })
}

export const RepickKeepsAHiddenReasoningLevel: Story = {
  beforeEach: seedReasoningOff,
  args: { settings: settings({ narrative: REASONING_SET }) },
  play: ({ args }) => repickHiddenReasoningPlay('desktop', args.onCommit),
}

export const RepickKeepsAHiddenReasoningLevelPhone: Story = {
  ...RepickKeepsAHiddenReasoningLevel,
  globals: PHONE,
  play: ({ args }) => repickHiddenReasoningPlay('phone', args.onCommit),
}

/** Criterion 6: a row that doesn't parse refuses Save, naming its slot. */
async function invalidCustomJsonPlay(tier: Tier, onCommit: HarnessProps['onCommit']) {
  await waitForTier(tier, WAIT)
  await expandSettings('classifier')
  await replaceCustomJson(await openCustomJson('classifier'), '[1]')
  const bar = await screen.findByTestId('save-bar', {}, WAIT)
  const reason = t('storySettings:save.invalidOnTab', {
    tab: t('storySettings:tabs.models'),
    reason: t('storySettings:models.invalid.customJsonNotObject', { slot: COPY.classifierField }),
  })
  await within(bar).findByRole('button', { name: reason }, WAIT)
  expect(bar).toHaveTextContent(COPY.classifierField)
  expect(within(bar).getByRole('button', { name: /^Save/ })).toBeDisabled()
  expect(onCommit).not.toHaveBeenCalled()
}

export const InvalidCustomJsonRefusesTheSave: Story = {
  args: { settings: settings({ classifier: CLASSIFIER_PINNED }) },
  play: ({ args }) => invalidCustomJsonPlay('desktop', args.onCommit),
}

export const InvalidCustomJsonRefusesTheSavePhone: Story = {
  ...InvalidCustomJsonRefusesTheSave,
  globals: PHONE,
  play: ({ args }) => invalidCustomJsonPlay('phone', args.onCommit),
}

/**
 * Criterion 7: a run closes an open picker and gates the form with its reason; the settings toggle
 * stays live.
 */
async function disablingPlay(tier: Tier) {
  await waitForTier(tier, WAIT)
  const narrative = await rowOf('narrative')
  const trigger = within(narrative).getByRole('button', { name: COPY.pickModel })
  await userEvent.click(trigger)
  await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'true'), WAIT)
  await userEvent.keyboard('{F2}')
  await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'), WAIT)
  expect(trigger).toBeDisabled()
  const classifier = await rowOf('classifier')
  // A disabled IconAction takes its reason as its accessible name.
  expect(within(classifier).getByRole('button', { name: COPY.inFlight })).toBeDisabled()
  await expandSettings('classifier')
  await expect(sliderTrack('classifier', 'temperature', COPY.temperature)).resolves.toBeDisabled()
  const customJson = await openCustomJson('classifier')
  expect(customJson).toHaveAttribute('readonly')
  expect(customJson.closest('[title]')).toHaveAttribute('title', COPY.inFlight)
}

export const DisablingClosesThePickerAndGatesTheForm: Story = {
  args: { settings: settings({ classifier: CLASSIFIER_PINNED }) },
  render: (args) => <DisableToggleHarness {...args} />,
  play: () => disablingPlay('desktop'),
}

export const DisablingClosesThePickerAndGatesTheFormPhone: Story = {
  ...DisablingClosesThePickerAndGatesTheForm,
  globals: PHONE,
  play: () => disablingPlay('phone'),
}

/** Criterion 8: dirty, `Set window` asks through the session first; clean, it pushes at once. */
async function setWindowDirtyPlay(tier: Tier) {
  await waitForTier(tier, WAIT)
  await expandSettings('narrative')
  await typeAndBlur('narrative', 'temperature', COPY.temperature, '0.5')
  await screen.findByTestId('save-bar', {}, WAIT)
  await userEvent.click(
    within(await fieldOf('narrative', 'window')).getByRole('link', { name: COPY.setWindow }),
  )
  const leave = await screen.findByRole('alertdialog', undefined, WAIT)
  expect(leave).toHaveTextContent(COPY.leaveTitle)
  expect(pushed).toStrictEqual([])
  await userEvent.click(within(leave).getByRole('button', { name: COPY.leaveDiscard }))
  await waitFor(() => expect(pushed).toStrictEqual([WINDOW_HREF]), WAIT)
}

async function setWindowCleanPlay(tier: Tier) {
  await waitForTier(tier, WAIT)
  await expandSettings('narrative')
  await userEvent.click(
    within(await fieldOf('narrative', 'window')).getByRole('link', { name: COPY.setWindow }),
  )
  await waitFor(() => expect(pushed).toStrictEqual([WINDOW_HREF]), WAIT)
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
}

export const SetWindowAsksFirstWhenDirty: Story = {
  beforeEach: recordPushes,
  args: { settings: settings({ narrative: PINNED }) },
  play: () => setWindowDirtyPlay('desktop'),
}

export const SetWindowAsksFirstWhenDirtyPhone: Story = {
  ...SetWindowAsksFirstWhenDirty,
  globals: PHONE,
  play: () => setWindowDirtyPlay('phone'),
}

export const SetWindowNavigatesAtOnceWhenClean: Story = {
  beforeEach: recordPushes,
  args: { settings: settings({ narrative: PINNED }) },
  play: () => setWindowCleanPlay('desktop'),
}

export const SetWindowNavigatesAtOnceWhenCleanPhone: Story = {
  ...SetWindowNavigatesAtOnceWhenClean,
  globals: PHONE,
  play: () => setWindowCleanPlay('phone'),
}

/** Criterion 9 (R12): `+ Add override` hides translation, but a stored one keeps its row. */
async function storedTranslationPlay(tier: Tier) {
  await waitForTier(tier, WAIT)
  const row = await rowOf('translation')
  expect(within(row).getByRole('button', { name: selectedModel('seed/fast') })).toBeVisible()
  expect(within(row).getByTestId('model-row-translation-summary')).toHaveTextContent(
    'temp default · max default · timeout default',
  )
  await userEvent.click(within(row).getByRole('button', { name: clearLabel(COPY.translation) }))
  await waitFor(
    () => expect(screen.queryByTestId('model-row-translation')).not.toBeInTheDocument(),
    WAIT,
  )
  expect(await screen.findByTestId('save-bar', {}, WAIT)).toHaveTextContent(COPY.translationField)
}

export const StoredTranslationOverrideKeepsItsRow: Story = {
  args: { settings: settings({ translation: TRANSLATION_PINNED }) },
  play: () => storedTranslationPlay('desktop'),
}

export const StoredTranslationOverrideKeepsItsRowPhone: Story = {
  ...StoredTranslationOverrideKeepsItsRow,
  globals: PHONE,
  play: () => storedTranslationPlay('phone'),
}

// ── The `slot` landing ────────────────────────────────────────────────────

const scrolled: Element[] = []
const onLanded = fn()

// As the shell's pane does on web, and recorded, so a play can say what a landing scrolled to.
const RECORDING_PANE: SettingsPaneScroll = {
  scrollIntoView: (view) => {
    const node = view as unknown as Element
    scrolled.push(node)
    node.scrollIntoView({ block: 'center', behavior: 'instant' })
  },
  onUserAct: () => {},
}

const resetLandings = () => {
  onLanded.mockClear()
  scrolled.length = 0
}

const LAND_CLASSIFIER = 'Land on classifier'
const LAND_SUGGESTION = 'Land on suggestion'

type LandingHarnessProps = HarnessProps & { onLandingDone: () => void; clearsLanding?: boolean }

function LandingHarness({
  settings: storySettings,
  onCommit,
  onLandingDone,
  clearsLanding = true,
}: LandingHarnessProps) {
  const [landingSlot, setLandingSlot] = useState<StoryOverrideTarget | null>(null)
  // As the route does: a handled landing is cleared; a slow host leaves it set.
  const landingDone = useCallback(() => {
    onLandingDone()
    if (clearsLanding) setLandingSlot(null)
  }, [onLandingDone, clearsLanding])
  return (
    <Frame onCommit={onCommit}>
      <View className="flex-row flex-wrap gap-2">
        <Button variant="ghost" size="sm" onPress={() => setLandingSlot('classifier')}>
          <Text>{LAND_CLASSIFIER}</Text>
        </Button>
        <Button variant="ghost" size="sm" onPress={() => setLandingSlot('suggestion')}>
          <Text>{LAND_SUGGESTION}</Text>
        </Button>
      </View>
      <SettingsPaneScrollContext.Provider value={RECORDING_PANE}>
        <ModelsPanel
          settings={storySettings}
          landingSlot={landingSlot}
          onLandingDone={landingDone}
        />
      </SettingsPaneScrollContext.Provider>
    </Frame>
  )
}

/** Two frames: long enough for a landing that wrongly ran again to have opened the row. */
async function twoFrames() {
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
}

/** Criterion 10: the row opens, scrolls into view, and the landing is reported once. */
async function landingPlay(tier: Tier) {
  await waitForTier(tier, WAIT)
  const row = await rowOf('classifier')
  const toggle = await settingsToggle('classifier')
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  // Every row has a toggle, so the slot is in its name.
  expect(toggle).toHaveAccessibleName('Show settings for Classifier')
  await userEvent.click(screen.getByRole('button', { name: LAND_CLASSIFIER }))
  await waitFor(() => expect(onLanded).toHaveBeenCalledTimes(1), WAIT)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(toggle).toHaveAccessibleName('Hide settings for Classifier')
  expect(await fieldOf('classifier', 'temperature')).toBeVisible()
  // The pane centres what it's given, so a row taller than the pane needs a zero-height head.
  const anchor = screen.getByTestId('model-anchor-classifier')
  expect(scrolled[scrolled.length - 1]).toBe(anchor)
  expect(anchor.getBoundingClientRect().height).toBe(0)
  expect(anchor.getBoundingClientRect().top).toBe(row.getBoundingClientRect().top)
  // Consumed: closed by the user, it stays closed.
  await userEvent.click(toggle)
  await expectExpanded('classifier', false)
  await twoFrames()
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(onLanded).toHaveBeenCalledTimes(1)
}

/** Criterion 11: a slot with no row opens nothing, scrolls nowhere, and is still reported. */
async function landingWithoutRowPlay(tier: Tier) {
  await waitForTier(tier, WAIT)
  await rowOf('classifier')
  await userEvent.click(screen.getByRole('button', { name: LAND_SUGGESTION }))
  await waitFor(() => expect(onLanded).toHaveBeenCalledTimes(1), WAIT)
  expect(screen.queryByTestId('model-row-suggestion')).not.toBeInTheDocument()
  expect(await settingsToggle('classifier')).toHaveAttribute('aria-expanded', 'false')
  expect(scrolled).toHaveLength(0)
}

export const LandingOpensAndScrollsToItsRow: Story = {
  beforeEach: resetLandings,
  args: { settings: settings({ classifier: CLASSIFIER_PINNED }) },
  render: (args) => <LandingHarness {...args} onLandingDone={onLanded} />,
  play: () => landingPlay('desktop'),
}

export const LandingOpensAndScrollsToItsRowPhone: Story = {
  ...LandingOpensAndScrollsToItsRow,
  globals: PHONE,
  play: () => landingPlay('phone'),
}

export const LandingOnASlotWithNoRow: Story = {
  beforeEach: resetLandings,
  args: { settings: settings({ classifier: CLASSIFIER_PINNED }) },
  render: (args) => <LandingHarness {...args} onLandingDone={onLanded} />,
  play: () => landingWithoutRowPlay('desktop'),
}

export const LandingOnASlotWithNoRowPhone: Story = {
  ...LandingOnASlotWithNoRow,
  globals: PHONE,
  play: () => landingWithoutRowPlay('phone'),
}

/** A host slow to clear the landing: a later edit must not open the row the user closed. */
async function slowHostPlay(tier: Tier) {
  await waitForTier(tier, WAIT)
  await rowOf('classifier')
  const toggle = await settingsToggle('classifier')
  await userEvent.click(screen.getByRole('button', { name: LAND_CLASSIFIER }))
  await waitFor(() => expect(onLanded).toHaveBeenCalledTimes(1), WAIT)
  await expectExpanded('classifier', true)
  await userEvent.click(toggle)
  await expectExpanded('classifier', false)
  // Another row's edit changes the panel's rows while the landing is still set.
  await expandSettings('narrative')
  await typeAndBlur('narrative', 'maxOutput', COPY.maxOutput, '2048')
  await twoFrames()
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(onLanded).toHaveBeenCalledTimes(1)
}

export const LandingHandledOnceUnderASlowHost: Story = {
  beforeEach: resetLandings,
  args: { settings: settings({ narrative: PINNED, classifier: CLASSIFIER_PINNED }) },
  render: (args) => <LandingHarness {...args} onLandingDone={onLanded} clearsLanding={false} />,
  play: () => slowHostPlay('desktop'),
}

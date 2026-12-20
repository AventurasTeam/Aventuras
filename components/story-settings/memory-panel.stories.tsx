import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useSyncExternalStore } from 'react'
import { View } from 'react-native'
import { expect, fn, mocked, screen, spyOn, userEvent, waitFor, within } from 'storybook/test'

import { Toaster } from '@/components/ui/toast'
import type { InstalledModelInfo } from '@/hooks/use-installed-models'
import type { EngineActionResult } from '@/hooks/use-swap-resume-actions'
import {
  AppSettingsStaleStoreError,
  StorySettingsStaleStoreError,
  type DeclineEmbeddingUpgradeFn,
  type ProviderEmbeddingDimInput,
  type ProviderEmbeddingDimResult,
  type UpdateStorySettingsResult,
} from '@/lib/actions'
import {
  APP_SETTINGS_DEFAULTS,
  STORY_SETTINGS_DEFAULTS,
  storySettingsSchema,
  type StorySettings,
} from '@/lib/db'
import { __resetHttpCallKnownSecrets, logger, registerProviderSecrets } from '@/lib/diagnostics'
import { CORE_LOCAL_FILES, EmbedderInitError } from '@/lib/embedder'
import { refreshInstalledModels, SwapConfigError } from '@/lib/embedder-swap'
import { t } from '@/lib/i18n'
import {
  appSettingsStore,
  embedderSwapStore,
  embeddingStatusStore,
  generationStore,
  hydrateAppSettings,
  installedModelsStore,
  isUserEditBlocked,
  openEmbedderSwapDialog,
} from '@/lib/stores'
import { toastStore, type ToastItem } from '@/lib/toast'
import type { NativeApi } from '@/types/native'

import { externalCell } from './external-cell'
import { MemoryPanel, type MemoryPanelProps } from './memory-panel'

const STORY_ID = 'story-1'
const MINILM = 'Xenova/all-MiniLM-L6-v2'
const GEMMA = 'onnx-community/embeddinggemma-300m-ONNX'
const GEMMA_LABEL = 'EmbeddingGemma 300m (multilingual)'
const APP_DEFAULT = 'text-embedding-3-small'
const PROVIDER_MODEL = 'text-embedding-3-large'
const MINILM_LABEL = 'MiniLM-L6 (lightweight)'

// The block's copy as the user reads it: literal, so a key or wording change fails here.
const COPY = {
  unavailable: 'Current embedder unavailable.',
  nextTurn: "They embed before their branch's next turn.",
  switchLine: 'They embed once the switch finishes or is cancelled.',
  notInstalled: "The current embedding model isn't installed on this device.",
  noModel: 'No embedding model is configured for this story.',
  listingFailedLine: "Couldn't check whether this embedding model is installed.",
  reindexBroken: 'Current embedder unavailable — use Switch embedder.',
  reindexListingFailed:
    "Couldn't check the installed models. Leave this tab and come back to retry.",
  reindexChecking: 'Checking the current embedder…',
  swapPending: 'A switch is already pending for this story.',
  busy: 'An embedder operation is already running for this story.',
  initFailed:
    "The embedder couldn't start. Check its model in App Settings · Embedding models, or its provider in App Settings · Providers.",
  actionFailed: "That didn't work. Please try again.",
  filesMissing: 'The current embedding model is missing files: tokenizer.json.',
  switchTargetUnavailable:
    "The model you picked can't be used right now. Check it in App Settings · Embedding models.",
  saveStale: "Saved, but the app's copy is stale. Restart the app to see it.",
}

function buildSettings(overrides: Partial<StorySettings> = {}): StorySettings {
  return storySettingsSchema.parse({
    classifierCadence: 4,
    classifierContextEntries: 4,
    piggybackMode: 'on',
    embeddingBackend: 'local',
    embedding_model_id: MINILM,
    retrievalBudgets: STORY_SETTINGS_DEFAULTS.retrievalBudgets,
    keywordRetrieval: STORY_SETTINGS_DEFAULTS.keywordRetrieval,
    composerModesEnabled: true,
    composerWrapPov: 'third',
    suggestionsEnabled: true,
    suggestionCategories: [],
    translation: {
      enabled: false,
      targetLanguage: null,
      granularToggles: {
        narrative: false,
        entityNames: false,
        entityDescriptions: false,
        lore: false,
        threads: false,
        happenings: false,
        chapterMeta: false,
      },
    },
    models: {},
    activePackId: null,
    packVariables: {},
    ...overrides,
  })
}

const INSTALLED: InstalledModelInfo[] = [
  {
    id: MINILM,
    dirName: 'xenova--all-minilm-l6-v2',
    sizeBytes: 90_000_000,
    corruptMeta: false,
    source: 'catalog',
    installedAt: 0,
    dim: 384,
    files: ['model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json'],
    missingFiles: [],
  },
  {
    id: GEMMA,
    dirName: 'onnx-community--embeddinggemma-300m-onnx',
    sizeBytes: 300_000_000,
    corruptMeta: false,
    source: 'catalog',
    installedAt: 0,
    dim: 768,
    files: [
      'model.onnx',
      'model_quantized.onnx_data',
      'config.json',
      'tokenizer.json',
      'tokenizer_config.json',
    ],
    missingFiles: [],
  },
]

const listInstalled = async () => INSTALLED

// Held open until the play releases it, so the dialog opens before any candidate exists.
let releaseInstalled: (() => void) | null = null
const lateListInstalled = () =>
  new Promise<InstalledModelInfo[]>((resolve) => {
    releaseInstalled = () => resolve(INSTALLED)
  })

const failingListInstalled = async (): Promise<InstalledModelInfo[]> => {
  throw new Error('listing failed')
}

// Non-catalog and absent from INSTALLED, so the card's pre-flight reads model-not-installed.
const REMOVED_TARGET = 'acme/removed-embedder'

// Cancel switch is live in every state, and Later is the resume dialog's alone.
function expectCardExits(): void {
  expect(screen.getByTestId('memory-swap-pending-cancel')).not.toBeDisabled()
  expect(
    screen.queryByRole('button', { name: t('storySettings:swap.resumeLater') }),
  ).not.toBeInTheDocument()
}

const CUSTOM = 'acme/custom-embedder'
const BROKEN = 'acme/broken-embedder'
const GARBLED = 'acme/garbled-embedder'

const READY_CUSTOM: InstalledModelInfo = {
  id: CUSTOM,
  dirName: 'acme--custom-embedder',
  sizeBytes: 40_000_000,
  corruptMeta: false,
  source: 'custom-import',
  installedAt: 1_700_000_000_000,
  dim: 512,
  files: [...CORE_LOCAL_FILES],
  missingFiles: [],
}

const MISSING_FILES_INSTALL: InstalledModelInfo = {
  id: BROKEN,
  dirName: 'acme--broken-embedder',
  sizeBytes: 20_000_000,
  corruptMeta: false,
  source: 'custom-import',
  installedAt: 1_700_000_000_000,
  dim: 512,
  files: [...CORE_LOCAL_FILES],
  missingFiles: ['tokenizer.json'],
}

const GARBLED_INSTALL: InstalledModelInfo = {
  id: GARBLED,
  dirName: 'acme--garbled-embedder',
  sizeBytes: 12_000,
  corruptMeta: true,
  source: null,
  installedAt: null,
  dim: null,
  files: [],
  missingFiles: [],
}

const listWithDamaged = async (): Promise<InstalledModelInfo[]> => [
  ...INSTALLED,
  READY_CUSTOM,
  MISSING_FILES_INSTALL,
  GARBLED_INSTALL,
]

// Never lands: the inventory stays loading for the whole story.
const pendingListInstalled = () => new Promise<InstalledModelInfo[]>(() => {})

async function seedEmbeddingDefault(
  embeddingModelId: string | null,
  embeddingBackend: 'local' | 'provider' = 'provider',
  // null caches no dimension, so a pick of the model reaches the panel's ensureDimension.
  embeddingDim: number | null = 384,
) {
  const result = await hydrateAppSettings(async () => ({
    ...APP_SETTINGS_DEFAULTS,
    providers: [
      {
        id: 'prov_local',
        type: 'openai-compatible',
        displayName: 'Local',
        apiKey: '',
        endpoint: 'http://localhost:1234/v1',
        favoriteModelIds: [],
        // A cached dim reads as ready at once; without one, a story that doesn't inject
        // ensureDimension would probe this endpoint for real whenever a provider row is picked.
        cachedModels:
          embeddingModelId == null || embeddingDim == null
            ? []
            : [{ id: embeddingModelId, capabilities: { embeddingDim } }],
      },
    ],
    embeddingProviderId: 'prov_local',
    embeddingModelId,
    defaultStorySettings: {
      ...APP_SETTINGS_DEFAULTS.defaultStorySettings,
      embeddingBackend,
    },
  }))
  if (result.status !== 'ok') throw new Error(`App settings seed rejected: ${result.error}`)
}

function resetStores() {
  embedderSwapStore.__reset()
  embeddingStatusStore.__reset()
  appSettingsStore.__reset()
  generationStore.__reset()
  installedModelsStore.__reset()
  toastStore.__reset()
}

function switchEmbedderButton(): HTMLElement {
  return screen.getByRole('button', { name: t('storySettings:memory.switchEmbedder') })
}

async function reindexWhenEnabled(): Promise<HTMLElement> {
  await waitFor(() => expect(screen.getByTestId('reindex-now')).not.toBeDisabled())
  return screen.getByTestId('reindex-now')
}

// RN-Web drops accessibilityHint, so a disabled Button's reason reaches the page as its tooltip.
function expectDisabledWithReason(control: HTMLElement, reason: string): void {
  expect(control).toBeDisabled()
  expect(control.closest('[title]')).toHaveAttribute('title', reason)
}

function Harness(props: MemoryPanelProps) {
  const disabled = generationStore.useGeneration((state) => isUserEditBlocked(state.txState))
  return (
    <>
      <MemoryPanel
        {...props}
        disabled={disabled}
        disabledReason={disabled ? t('generationGate.inFlight') : undefined}
      />
      <Toaster />
    </>
  )
}

// Stands in for the settings shell, which keeps every tab mounted and hides the inactive ones.
const tabShown = externalCell(true)
const HIDDEN = { display: 'none' } as const

function TabHarness(props: MemoryPanelProps) {
  const active = useSyncExternalStore(tabShown.subscribe, tabShown.get)
  return (
    <View style={active ? undefined : HIDDEN}>
      <Harness {...props} active={active} />
    </View>
  )
}

// One reference for the whole story: a new listInstalled identity reruns the hook's mount scan.
let currentListing: () => Promise<InstalledModelInfo[]> = listInstalled
const switchableListInstalled = fn(() => currentListing())

// MemoryPanel reads module-global Zustand stores; each story resets and re-seeds them so a
// prior story's picks never leak forward.
const meta: Meta<typeof Harness> = {
  title: 'Compounds/StorySettings/MemoryPanel',
  component: Harness,
  parameters: { layout: 'centered' },
  // Storybook runs on web with no desktop bridge, where the derived key is null.
  args: { platformKey: 'linux', active: true },
  decorators: [
    (Story) => (
      <View className="w-[520px] gap-4 rounded-md bg-bg-base p-6">
        <Story />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof MemoryPanel>

export const Clean: Story = {
  // Truncation is provider-only, so a dim stored on a local story still shows no row.
  args: { storyId: STORY_ID, settings: buildSettings({ effectiveDim: 512 }), listInstalled },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
  },
  play: async () => {
    expect(await screen.findByTestId('memory-panel')).toBeInTheDocument()
    await reindexWhenEnabled()
    expect(screen.queryByTestId('embedder-status')).not.toBeInTheDocument()
    // The live region waits mounted and empty: one mounted with its banner announces nothing.
    expect(within(screen.getByTestId('memory-panel')).getByRole('status')).toBeEmptyDOMElement()
    expect(screen.queryByText('0 rows pending re-embed.')).not.toBeInTheDocument()
    expect(screen.queryByText(/^Current model:/)).not.toBeInTheDocument()
    expect(screen.getByText('local')).toBeInTheDocument()
    expect(getComputedStyle(screen.getByText('local')).fontFamily).toMatch(/mono/i)
    expect(screen.getByText(MINILM_LABEL)).toBeInTheDocument()
    expect(screen.getByText(MINILM)).toBeInTheDocument()
    expect(screen.getByText('Execution provider')).toBeInTheDocument()
    expect(screen.getByText('cpu (catalog default)')).toBeInTheDocument()
    expect(screen.queryByText('Effective dim')).not.toBeInTheDocument()
    expect(switchEmbedderButton()).not.toBeDisabled()
  },
}

export const ProviderRemovedAtZeroRows: Story = {
  args: {
    storyId: STORY_ID,
    settings: buildSettings({
      embeddingBackend: 'provider',
      embedding_provider_id: 'prov_gone',
      embedding_model_id: MINILM,
    }),
    listInstalled,
  },
  beforeEach: async () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
    // Landed before mount, with MiniLM installed locally: only the backend keeps its EP line off.
    await refreshInstalledModels(listInstalled)
  },
  play: async () => {
    const banner = await screen.findByTestId('embedder-status')
    expect(within(banner).getByText(COPY.unavailable)).toBeInTheDocument()
    expect(within(banner).getByText('The embedding provider was removed.')).toBeInTheDocument()
    expect(screen.getByText('Removed provider')).toBeInTheDocument()
    expect(screen.getByText(MINILM)).toBeInTheDocument()
    expect(screen.queryByText('Execution provider')).not.toBeInTheDocument()
    expectDisabledWithReason(screen.getByTestId('reindex-now'), COPY.reindexBroken)
    expect(switchEmbedderButton()).not.toBeDisabled()
  },
}

export const StaleWithReason: Story = {
  args: {
    storyId: STORY_ID,
    settings: buildSettings({ embeddingBackend: 'provider', embedding_provider_id: undefined }),
    listInstalled,
  },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 12)
  },
  play: async () => {
    const banner = await screen.findByTestId('embedder-status')
    // A catalog id on the provider backend is labelled raw, not with the local display name.
    expect(
      within(banner).getByText('12 rows pending re-embed under Xenova/all-MiniLM-L6-v2.'),
    ).toBeInTheDocument()
    expect(within(banner).getByText("The embedding provider isn't configured.")).toBeInTheDocument()
    expect(screen.getByText('No provider configured')).toBeInTheDocument()
    expect(screen.getByText('provider')).toBeInTheDocument()
    expectDisabledWithReason(screen.getByTestId('reindex-now'), COPY.reindexBroken)
  },
}

export const ReasonModelNotInstalled: Story = {
  args: {
    storyId: STORY_ID,
    settings: buildSettings({ embedding_model_id: 'not-a-catalog-model' }),
    listInstalled,
  },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 7)
  },
  play: async () => {
    const banner = await screen.findByTestId('embedder-status')
    expect(await within(banner).findByText(COPY.notInstalled)).toBeInTheDocument()
    expect(
      within(banner).getByText('7 rows pending re-embed under not-a-catalog-model.'),
    ).toBeInTheDocument()
    expectDisabledWithReason(screen.getByTestId('reindex-now'), COPY.reindexBroken)
    expect(switchEmbedderButton()).not.toBeDisabled()
    expect(screen.queryByText('Execution provider')).not.toBeInTheDocument()
  },
}

export const StaleOnAHealthyEmbedder: Story = {
  args: { storyId: STORY_ID, settings: buildSettings(), listInstalled },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 12)
  },
  play: async () => {
    const banner = await screen.findByTestId('embedder-status')
    expect(within(screen.getByTestId('memory-panel')).getByRole('status')).toContainElement(banner)
    expect(
      within(banner).getByText('12 rows pending re-embed under MiniLM-L6 (lightweight).'),
    ).toBeInTheDocument()
    expect(await within(banner).findByText(COPY.nextTurn)).toBeInTheDocument()
    expect(await reindexWhenEnabled()).not.toBeDisabled()
    expect(switchEmbedderButton()).not.toBeDisabled()
  },
}

export const HeldListingThenReleased: Story = {
  args: { storyId: STORY_ID, settings: buildSettings(), listInstalled: lateListInstalled },
  beforeEach: () => {
    resetStores()
    releaseInstalled = null
    embeddingStatusStore.setStatus(STORY_ID, 12)
  },
  play: async () => {
    const banner = await screen.findByTestId('embedder-status')
    expect(banner).toHaveTextContent(/^12 rows pending re-embed under MiniLM-L6 \(lightweight\)\.$/)
    expect(screen.queryByText(COPY.notInstalled)).not.toBeInTheDocument()
    expectDisabledWithReason(screen.getByTestId('reindex-now'), COPY.reindexChecking)

    await waitFor(() => expect(releaseInstalled).not.toBeNull())
    releaseInstalled?.()

    expect(await within(banner).findByText(COPY.nextTurn)).toBeInTheDocument()
    expect(await reindexWhenEnabled()).not.toBeDisabled()
  },
}

export const ListingFailedWithStaleRows: Story = {
  args: { storyId: STORY_ID, settings: buildSettings(), listInstalled: failingListInstalled },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 12)
  },
  play: async () => {
    await waitFor(() =>
      expectDisabledWithReason(screen.getByTestId('reindex-now'), COPY.reindexListingFailed),
    )
    const banner = screen.getByTestId('embedder-status')
    expect(
      within(banner).getByText('12 rows pending re-embed under MiniLM-L6 (lightweight).'),
    ).toBeInTheDocument()
    expect(within(banner).getByText(COPY.listingFailedLine)).toBeInTheDocument()
    expect(screen.queryByText(COPY.notInstalled)).not.toBeInTheDocument()
    expect(switchEmbedderButton()).not.toBeDisabled()
  },
}

export const ListingFailedAtZeroRows: Story = {
  // Health is loading, not broken, so the re-index reason is the only signal.
  args: { storyId: STORY_ID, settings: buildSettings(), listInstalled: failingListInstalled },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
  },
  play: async () => {
    await waitFor(() =>
      expectDisabledWithReason(screen.getByTestId('reindex-now'), COPY.reindexListingFailed),
    )
    expect(screen.queryByTestId('embedder-status')).not.toBeInTheDocument()
    expect(screen.queryByText(COPY.listingFailedLine)).not.toBeInTheDocument()
    expect(switchEmbedderButton()).not.toBeDisabled()
  },
}

export const BlankModelIdReadsNoModelAtOnce: Story = {
  // The listing never lands: a blank id needs none to read as unconfigured.
  args: {
    storyId: STORY_ID,
    settings: buildSettings({ embedding_model_id: '' }),
    listInstalled: pendingListInstalled,
  },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
  },
  play: async () => {
    const banner = await screen.findByTestId('embedder-status')
    expect(within(banner).getByText(COPY.unavailable)).toBeInTheDocument()
    expect(within(banner).getByText(COPY.noModel)).toBeInTheDocument()
    expect(screen.getByText('No model configured')).toBeInTheDocument()
    expectDisabledWithReason(screen.getByTestId('reindex-now'), COPY.reindexBroken)
    expect(switchEmbedderButton()).not.toBeDisabled()
  },
}

export const UnknownPlatformHidesTheExecutionProvider: Story = {
  args: { storyId: STORY_ID, settings: buildSettings(), listInstalled, platformKey: null },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
  },
  play: async () => {
    await reindexWhenEnabled()
    expect(screen.getByText(MINILM_LABEL)).toBeInTheDocument()
    expect(screen.queryByText('Execution provider')).not.toBeInTheDocument()
    expect(screen.queryByText('cpu (catalog default)')).not.toBeInTheDocument()
  },
}

export const DefaultPlatformKeyReadsTheDesktopBridge: Story = {
  args: { storyId: STORY_ID, settings: buildSettings(), listInstalled, platformKey: undefined },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
    const previous = window.native
    window.native = { platform: 'linux' } as NativeApi
    return () => {
      window.native = previous
    }
  },
  play: async () => {
    await reindexWhenEnabled()
    expect(screen.getByText('cpu (catalog default)')).toBeInTheDocument()
  },
}

export const ReasonFilesMissing: Story = {
  args: {
    storyId: STORY_ID,
    settings: buildSettings({ embedding_model_id: BROKEN }),
    listInstalled: listWithDamaged,
  },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 2)
  },
  play: async () => {
    const banner = await screen.findByTestId('embedder-status')
    expect(await within(banner).findByText(COPY.filesMissing)).toBeInTheDocument()
    expect(
      within(banner).getByText('2 rows pending re-embed under acme/broken-embedder.'),
    ).toBeInTheDocument()
    // An installed non-catalog model without runtime.json runs CPU.
    expect(screen.getByText('cpu (default)')).toBeInTheDocument()
    expectDisabledWithReason(screen.getByTestId('reindex-now'), COPY.reindexBroken)
  },
}

export const ReasonDamagedInstall: Story = {
  args: {
    storyId: STORY_ID,
    settings: buildSettings({ embedding_model_id: GARBLED }),
    listInstalled: listWithDamaged,
  },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
  },
  play: async () => {
    const banner = await screen.findByTestId('embedder-status')
    expect(
      await within(banner).findByText("The current embedding model's install is damaged."),
    ).toBeInTheDocument()
    expect(within(banner).getByText(COPY.unavailable)).toBeInTheDocument()
  },
}

export const ReasonHiddenWhileInventoryLoads: Story = {
  // A listing that hasn't landed is not an empty one: no false "not installed".
  args: {
    storyId: STORY_ID,
    settings: buildSettings({ embedding_model_id: 'not-a-catalog-model' }),
    listInstalled: pendingListInstalled,
  },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 4)
  },
  play: async () => {
    const banner = await screen.findByTestId('embedder-status')
    expect(banner).toHaveTextContent(/^4 rows pending re-embed under not-a-catalog-model\.$/)
    for (const line of [COPY.notInstalled, COPY.noModel, COPY.nextTurn]) {
      expect(screen.queryByText(line)).not.toBeInTheDocument()
    }
    expectDisabledWithReason(screen.getByTestId('reindex-now'), COPY.reindexChecking)
  },
}

export const CandidatesListReadyInstallsOnly: Story = {
  args: { storyId: STORY_ID, settings: buildSettings(), listInstalled: listWithDamaged },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
    openEmbedderSwapDialog(STORY_ID)
  },
  play: async () => {
    const custom = await screen.findByTestId(`swap-candidate-local:${CUSTOM}`)
    // A non-catalog install has no display name; the id labels it.
    expect(within(custom).getByText(CUSTOM)).toBeInTheDocument()
    expect(screen.getByTestId(`swap-candidate-local:${GEMMA}`)).toBeInTheDocument()
    expect(screen.queryByTestId(`swap-candidate-local:${BROKEN}`)).not.toBeInTheDocument()
    expect(screen.queryByTestId(`swap-candidate-local:${GARBLED}`)).not.toBeInTheDocument()
  },
}

export const CandidatesReadTheModelLabel: Story = {
  // GEMMA is installed locally and is the provider default: one id, two labels.
  args: { storyId: STORY_ID, settings: buildSettings(), listInstalled },
  beforeEach: async () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
    await seedEmbeddingDefault(GEMMA)
    openEmbedderSwapDialog(STORY_ID)
  },
  play: async () => {
    const localRow = await screen.findByTestId(`swap-candidate-local:${GEMMA}`)
    expect(within(localRow).getByText(GEMMA_LABEL)).toBeInTheDocument()

    const providerRow = screen.getByTestId(`swap-candidate-provider:prov_local:${GEMMA}`)
    expect(within(providerRow).getByText(GEMMA)).toBeInTheDocument()
    expect(within(providerRow).getByText('Local')).toBeInTheDocument()
    expect(within(providerRow).queryByText(GEMMA_LABEL)).not.toBeInTheDocument()
  },
}

export const ReindexConfirmGate: Story = {
  args: {
    storyId: STORY_ID,
    settings: buildSettings(),
    listInstalled,
  },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
  },
  play: async () => {
    await userEvent.click(await reindexWhenEnabled())

    // Pressing the button must open the gate rather than start embedding.
    const dialog = await screen.findByTestId('reindex-confirm')
    // No DB bridge in Storybook, so the count resolves null — the copy falls back
    // to the countless variant instead of claiming the story has zero entries.
    expect(
      within(dialog).getByText(
        t('storySettings:reindexConfirm.bodyUnknownCount', { model: MINILM_LABEL }),
      ),
    ).toBeInTheDocument()
    expect(
      within(dialog).queryByText(
        t('storySettings:reindexConfirm.bodyUnknownCount', { model: MINILM }),
      ),
    ).not.toBeInTheDocument()

    await userEvent.click(within(dialog).getByRole('button', { name: t('cancel') }))
    await waitFor(() => expect(screen.queryByTestId('reindex-confirm')).not.toBeInTheDocument())
  },
}

export const ConfirmLeftOpenDisablesWhenBroken: Story = {
  args: { storyId: STORY_ID, settings: buildSettings(), listInstalled },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
  },
  play: async () => {
    await userEvent.click(await reindexWhenEnabled())
    const dialog = await screen.findByTestId('reindex-confirm')
    expect(within(dialog).getByTestId('reindex-confirm-start')).not.toBeDisabled()

    // A store refresh, not a new listInstalled arg, whose change would rerun the mount scan.
    await refreshInstalledModels(async () => INSTALLED.filter((model) => model.id !== MINILM))

    await waitFor(() =>
      expectDisabledWithReason(
        within(dialog).getByTestId('reindex-confirm-start'),
        COPY.reindexBroken,
      ),
    )
    expect(within(dialog).getByRole('button', { name: t('cancel') })).not.toBeDisabled()
  },
}

export const HardGateDisablesAnOpenReindexConfirmation: Story = {
  args: {
    storyId: STORY_ID,
    settings: buildSettings(),
    listInstalled,
  },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
  },
  play: async () => {
    await userEvent.click(await reindexWhenEnabled())
    const dialog = await screen.findByTestId('reindex-confirm')

    generationStore.startRun({
      runId: 'run-hard-gate',
      kind: 'per-turn',
      gateBehavior: 'hard-gate',
      interruptible: null,
      beforeTurn: false,
      actionId: 'action-hard-gate',
      storyId: STORY_ID,
      branchId: 'branch-1',
      abortController: new AbortController(),
      currentPhase: 'narrative',
      intermediates: {},
      terminal: Promise.resolve(),
      resolveTerminal: () => {},
    })

    await waitFor(() => expect(within(dialog).getByTestId('reindex-confirm-start')).toBeDisabled())
    const cancel = within(dialog).getByRole('button', { name: t('cancel') })
    expect(cancel).not.toBeDisabled()
    expect(within(dialog).getByTestId('reindex-confirm-start').parentElement).toHaveAttribute(
      'title',
      t('generationGate.inFlight'),
    )

    await userEvent.click(cancel)
    await waitFor(() => expect(screen.queryByTestId('reindex-confirm')).not.toBeInTheDocument())
    expect(screen.getByTestId('reindex-now')).toBeDisabled()
    expect(
      screen.getByRole('button', { name: t('storySettings:memory.switchEmbedder') }),
    ).toBeDisabled()
  },
}

export const HardGateDisablesOpenSwapActions: Story = {
  args: {
    storyId: STORY_ID,
    settings: buildSettings(),
    listInstalled,
  },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
    openEmbedderSwapDialog(STORY_ID)
  },
  play: async () => {
    await userEvent.click(await screen.findByTestId(`swap-candidate-local:${GEMMA}`))
    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.next') }))
    await screen.findByTestId('swap-reindex')

    generationStore.startRun({
      runId: 'run-hard-gate',
      kind: 'chapter-close',
      gateBehavior: 'hard-gate',
      interruptible: null,
      beforeTurn: false,
      actionId: 'action-hard-gate',
      storyId: STORY_ID,
      branchId: 'branch-1',
      abortController: new AbortController(),
      currentPhase: 'chapter-metadata',
      intermediates: {},
      terminal: Promise.resolve(),
      resolveTerminal: () => {},
    })

    await waitFor(() => expect(screen.getByTestId('swap-reindex')).toBeDisabled())
    expect(screen.getByTestId('swap-relabel')).toBeDisabled()
    expect(screen.getByRole('button', { name: t('storySettings:swap.keep') })).not.toBeDisabled()
    expect(screen.getByRole('button', { name: t('storySettings:swap.cancel') })).not.toBeDisabled()
  },
}

export const HardGateDisablesResumeButKeepsCancel: Story = {
  args: {
    storyId: STORY_ID,
    settings: buildSettings({ embedding_swap_target: GEMMA }),
    listInstalled,
  },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 5)
    generationStore.startRun({
      runId: 'run-hard-gate',
      kind: 'per-turn',
      gateBehavior: 'hard-gate',
      interruptible: null,
      beforeTurn: false,
      actionId: 'action-hard-gate',
      storyId: STORY_ID,
      branchId: 'branch-1',
      abortController: new AbortController(),
      currentPhase: 'narrative',
      intermediates: {},
      terminal: Promise.resolve(),
      resolveTerminal: () => {},
    })
  },
  play: async () => {
    expect(await screen.findByTestId('memory-swap-pending-resume')).toBeDisabled()
    expect(screen.getByTestId('memory-swap-pending-cancel')).not.toBeDisabled()
  },
}

export const SwapInProgress: Story = {
  args: {
    storyId: STORY_ID,
    settings: buildSettings({ embedding_swap_target: GEMMA }),
    listInstalled,
  },
  beforeEach: () => {
    resetStores()
    embedderSwapStore.beginProgress(STORY_ID, 'reindex')
    embedderSwapStore.setProgress({ storyId: STORY_ID, done: 4, total: 10 })
  },
  play: async () => {
    expect(
      await screen.findByText(t('storySettings:memory.reindexing', { done: 4, total: 10 })),
    ).toBeInTheDocument()
    const cancel = screen.getByTestId('memory-cancel-swap')
    // No resume prompt while a loop is live for this story, even though the
    // swap-target marker is set.
    expect(screen.queryByTestId('memory-swap-pending-resume')).not.toBeInTheDocument()
    // Live progress outranks the stored marker in both buttons' reasons.
    expectDisabledWithReason(
      screen.getByRole('button', { name: t('storySettings:memory.switchEmbedder'), hidden: true }),
      COPY.busy,
    )
    expectDisabledWithReason(screen.getByTestId('reindex-now'), COPY.busy)
    await userEvent.click(cancel)
    await waitFor(() => expect(embedderSwapStore.isCancelRequested(STORY_ID)).toBe(true))
  },
}

export const RelabelInProgress: Story = {
  args: { storyId: STORY_ID, settings: buildSettings(), listInstalled },
  beforeEach: () => {
    resetStores()
    embedderSwapStore.beginProgress(STORY_ID, 'relabel')
  },
  play: async () => {
    expect(await screen.findByText(t('storySettings:memory.relabelling'))).toBeInTheDocument()
    expect(
      screen.queryByText(t('storySettings:memory.reindexing', { done: 0, total: 0 })),
    ).not.toBeInTheDocument()
    await userEvent.click(screen.getByTestId('memory-cancel-swap'))
    await waitFor(() => expect(embedderSwapStore.isCancelRequested(STORY_ID)).toBe(true))
  },
}

export const SwapInProgressBeforeRehydrate: Story = {
  // Live progress for this story, but `settings` still reflects the
  // pre-swap row — stores only rehydrate at swap end, so a fresh swap's
  // marker is never store-visible mid-run. Guards against gating solely on
  // settings.embedding_swap_target.
  args: {
    storyId: STORY_ID,
    settings: buildSettings(),
    listInstalled,
  },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 4)
    embedderSwapStore.beginProgress(STORY_ID, 'reindex')
    embedderSwapStore.setProgress({ storyId: STORY_ID, done: 2, total: 10 })
  },
  play: async () => {
    expect(
      await screen.findByText(t('storySettings:memory.reindexing', { done: 2, total: 10 })),
    ).toBeInTheDocument()
    const banner = screen.getByTestId('embedder-status')
    expect(
      within(banner).getByText('4 rows pending re-embed under MiniLM-L6 (lightweight).'),
    ).toBeInTheDocument()
    expect(await within(banner).findByText(COPY.switchLine)).toBeInTheDocument()
    expectDisabledWithReason(switchEmbedderButton(), COPY.busy)
    expectDisabledWithReason(screen.getByTestId('reindex-now'), COPY.busy)
  },
}

export const SwapPendingMarker: Story = {
  args: {
    storyId: STORY_ID,
    settings: buildSettings({ embedding_swap_target: GEMMA }),
    listInstalled,
  },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 4)
  },
  play: async () => {
    const banner = await screen.findByTestId('embedder-status')
    expect(
      within(banner).getByText('4 rows pending re-embed under MiniLM-L6 (lightweight).'),
    ).toBeInTheDocument()
    expect(await within(banner).findByText(COPY.switchLine)).toBeInTheDocument()
    expectDisabledWithReason(switchEmbedderButton(), COPY.swapPending)
    expectDisabledWithReason(screen.getByTestId('reindex-now'), COPY.swapPending)
    expect(screen.queryByText(COPY.swapPending)).not.toBeInTheDocument()
    // Inline, not modal: the app-level SwapResumeHost owns the dialog, so this
    // surface stays reachable when Story Settings is opened by a cold reload.
    // It surfaces the raw swap_target marker value, not a catalog-resolved label.
    expect(await screen.findByTestId('memory-swap-pending')).toBeInTheDocument()
    expect(screen.getByTestId('memory-swap-pending-resume')).toBeInTheDocument()
    expect(screen.getByTestId('memory-swap-pending-cancel')).toBeInTheDocument()
    expect(
      screen.getByText(t('storySettings:memory.swapPendingBody', { model: GEMMA })),
    ).toBeInTheDocument()
  },
}

export const ProviderEffectiveDimTruncated: Story = {
  args: {
    storyId: STORY_ID,
    settings: buildSettings({
      embeddingBackend: 'provider',
      embedding_provider_id: 'prov_local',
      embedding_model_id: PROVIDER_MODEL,
      effectiveDim: 512,
    }),
    listInstalled,
  },
  beforeEach: async () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
    await seedEmbeddingDefault(PROVIDER_MODEL, 'provider', 1536)
  },
  play: async () => {
    expect(
      await screen.findByText('512 dim (truncated from 1536 dim, Matryoshka)'),
    ).toBeInTheDocument()
    expect(screen.getByText('Effective dim')).toBeInTheDocument()
    expect(screen.getByText('Matryoshka truncation, locked at story creation.')).toBeInTheDocument()
    expect(screen.getByText('Local')).toBeInTheDocument()
    expect(screen.getByText(PROVIDER_MODEL)).toBeInTheDocument()
    expect(screen.queryByTestId('embedder-status')).not.toBeInTheDocument()
  },
}

export const SwapPendingChecking: Story = {
  args: {
    storyId: STORY_ID,
    settings: buildSettings({ embedding_swap_target: GEMMA }),
    listInstalled: pendingListInstalled,
  },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
  },
  play: async () => {
    expect(await screen.findByText(t('storySettings:swap.preflight.checking'))).toBeInTheDocument()
    expect(screen.getByTestId('memory-swap-pending-resume')).toBeDisabled()
    expectCardExits()
  },
}

export const SwapPendingTargetNotInstalled: Story = {
  args: {
    storyId: STORY_ID,
    settings: buildSettings({ embedding_swap_target: REMOVED_TARGET }),
    listInstalled,
  },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
    embedderSwapStore.setLastError(STORY_ID, 'provider down')
  },
  play: async () => {
    expect(
      await screen.findByText(t('storySettings:swap.preflight.reason.model-not-installed')),
    ).toBeInTheDocument()
    expect(screen.getByTestId('memory-swap-pending-resume')).toBeDisabled()
    expect(
      screen.queryByText(t('storySettings:swap.preflight.lastError', { message: 'provider down' })),
    ).not.toBeInTheDocument()
    expectCardExits()
  },
}

export const SwapPendingLastError: Story = {
  args: {
    storyId: STORY_ID,
    settings: buildSettings({ embedding_swap_target: GEMMA }),
    listInstalled,
  },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
    embedderSwapStore.setLastError(STORY_ID, 'provider down')
  },
  play: async () => {
    expect(
      await screen.findByText(
        t('storySettings:swap.preflight.lastError', { message: 'provider down' }),
      ),
    ).toBeInTheDocument()
    expect(screen.getByTestId('memory-swap-pending-resume')).not.toBeDisabled()
    expectCardExits()
  },
}

export const SharedModelIdOffersBothSources: Story = {
  // The app's provider embedding model id set to an id that is ALSO installed
  // locally. These are two different embedders that happen to share a name, so
  // both are offered and told apart by their source label; collapsing them to
  // one row made the provider copy unreachable.
  args: { storyId: STORY_ID, settings: buildSettings(), listInstalled },
  beforeEach: async () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
    await seedEmbeddingDefault(MINILM)
    openEmbedderSwapDialog(STORY_ID)
  },
  play: async () => {
    const localRow = await screen.findByTestId(`swap-candidate-local:${MINILM}`)
    const providerRow = screen.getByTestId(`swap-candidate-provider:prov_local:${MINILM}`)

    // Same model id, two rows, distinguished by where each is served from.
    expect(within(localRow).getByText(t('storySettings:swap.sourceLocal'))).toBeInTheDocument()
    expect(within(providerRow).getByText('Local')).toBeInTheDocument()

    // The story runs on the local copy, so only that row is the current one —
    // the provider copy stays selectable.
    expect(within(localRow).getByText(t('storySettings:swap.current'))).toBeInTheDocument()
    expect(providerRow).not.toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByTestId(`swap-candidate-local:${GEMMA}`)).toBeInTheDocument()
  },
}

export const TargetPickerVisible: Story = {
  args: { storyId: STORY_ID, settings: buildSettings(), listInstalled },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
    openEmbedderSwapDialog(STORY_ID)
  },
  play: async () => {
    const minilmRow = await screen.findByTestId(`swap-candidate-local:${MINILM}`)
    expect(within(minilmRow).getByText(t('storySettings:swap.current'))).toBeInTheDocument()

    const gemmaRow = screen.getByTestId(`swap-candidate-local:${GEMMA}`)
    await userEvent.click(gemmaRow)
    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.next') }))
    await waitFor(() => expect(screen.getByTestId('swap-reindex')).toBeInTheDocument())
  },
}

export const PreseatedDialogOpensOnOptions: Story = {
  args: { storyId: STORY_ID, settings: buildSettings(), listInstalled },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
    openEmbedderSwapDialog(STORY_ID, GEMMA)
  },
  play: async () => {
    const dialog = await screen.findByRole('alertdialog')
    await waitFor(() =>
      expect(dialog).toHaveTextContent(
        t('storySettings:swap.optionsTitle', { model: GEMMA_LABEL }),
      ),
    )
    expect(screen.getByTestId('swap-keep')).toBeInTheDocument()
  },
}

export const PreseatWaitsForLateCandidates: Story = {
  args: { storyId: STORY_ID, settings: buildSettings(), listInstalled: lateListInstalled },
  beforeEach: () => {
    resetStores()
    releaseInstalled = null
    embeddingStatusStore.setStatus(STORY_ID, 0)
    openEmbedderSwapDialog(STORY_ID, GEMMA)
  },
  play: async () => {
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent(t('storySettings:swap.title'))
    expect(screen.queryByTestId(`swap-candidate-local:${GEMMA}`)).not.toBeInTheDocument()

    await waitFor(() => expect(releaseInstalled).not.toBeNull())
    releaseInstalled?.()

    await waitFor(() => expect(screen.getByTestId('swap-keep')).toBeInTheDocument())
    expect(screen.getByRole('alertdialog')).toHaveTextContent(
      t('storySettings:swap.optionsTitle', { model: GEMMA_LABEL }),
    )
  },
}

export const PreseatBackSurvivesCandidateRefresh: Story = {
  args: { storyId: STORY_ID, settings: buildSettings(), listInstalled },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
    openEmbedderSwapDialog(STORY_ID, GEMMA)
  },
  play: async () => {
    await screen.findByTestId('swap-keep')
    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.back') }))
    expect(await screen.findByTestId(`swap-candidate-local:${GEMMA}`)).toHaveAttribute(
      'aria-checked',
      'true',
    )

    // A fresh candidates array re-runs the pre-seat effect; only its latch stops a re-seat.
    await seedEmbeddingDefault(APP_DEFAULT)
    // The act-wrapped click drains any pending re-seat before the DOM is read.
    const providerRow = await screen.findByTestId(
      `swap-candidate-provider:prov_local:${APP_DEFAULT}`,
    )
    await userEvent.click(providerRow)
    expect(providerRow).toHaveAttribute('aria-checked', 'true')
    expect(screen.queryByTestId('swap-keep')).not.toBeInTheDocument()
  },
}

export const PreseatPrefersTheAppDefaultsOwnCopy: Story = {
  // MiniLM is installed locally and is also the provider default; with the story on Gemma
  // both copies are eligible, and only the app default's backend tells them apart.
  args: {
    storyId: STORY_ID,
    settings: buildSettings({ embedding_model_id: GEMMA }),
    listInstalled,
  },
  beforeEach: async () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
    await seedEmbeddingDefault(MINILM)
    openEmbedderSwapDialog(STORY_ID, MINILM)
  },
  play: async () => {
    await screen.findByTestId('swap-keep')
    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.back') }))
    expect(
      await screen.findByTestId(`swap-candidate-provider:prov_local:${MINILM}`),
    ).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByTestId(`swap-candidate-local:${MINILM}`)).toHaveAttribute(
      'aria-checked',
      'false',
    )
  },
}

export const PreseatPrefersALocalDefaultOverTheProviderCopy: Story = {
  // The provider row exists before the installed list lands; seating on it then would
  // latch the wrong copy of a local default.
  args: {
    storyId: STORY_ID,
    settings: buildSettings({ embedding_model_id: GEMMA }),
    listInstalled,
  },
  beforeEach: async () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
    await seedEmbeddingDefault(MINILM, 'local')
    openEmbedderSwapDialog(STORY_ID, MINILM)
  },
  play: async () => {
    await screen.findByTestId('swap-keep')
    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.back') }))
    expect(await screen.findByTestId(`swap-candidate-local:${MINILM}`)).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByTestId(`swap-candidate-provider:prov_local:${MINILM}`)).toHaveAttribute(
      'aria-checked',
      'false',
    )
  },
}

/** Switch embedder stays enabled on a failed listing; its pick list says why no local row shows. */
export const SwitchPickerSaysTheListingFailed: Story = {
  args: { storyId: STORY_ID, settings: buildSettings(), listInstalled: failingListInstalled },
  beforeEach: async () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
    await seedEmbeddingDefault(MINILM, 'local')
  },
  play: async () => {
    await waitFor(() =>
      expectDisabledWithReason(screen.getByTestId('reindex-now'), COPY.reindexListingFailed),
    )
    await userEvent.click(switchEmbedderButton())
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText(t('storySettings:swap.localModelsFailed'))).toBeInTheDocument()
    expect(within(dialog).queryByTestId(`swap-candidate-local:${MINILM}`)).toBeNull()
    expect(
      within(dialog).getByTestId(`swap-candidate-provider:prov_local:${MINILM}`),
    ).toBeInTheDocument()
  },
}

/** While the listing loads the pick list says so, and the local rows replace the line on landing. */
export const SwitchPickerWaitsForTheListing: Story = {
  args: { storyId: STORY_ID, settings: buildSettings(), listInstalled: lateListInstalled },
  beforeEach: () => {
    resetStores()
    releaseInstalled = null
    embeddingStatusStore.setStatus(STORY_ID, 0)
    openEmbedderSwapDialog(STORY_ID)
  },
  play: async () => {
    const dialog = await screen.findByRole('alertdialog')
    expect(
      await within(dialog).findByText(t('storySettings:swap.localModelsLoading')),
    ).toBeInTheDocument()

    await waitFor(() => expect(releaseInstalled).not.toBeNull())
    releaseInstalled?.()

    expect(await within(dialog).findByTestId(`swap-candidate-local:${GEMMA}`)).toBeInTheDocument()
    expect(within(dialog).queryByTestId('swap-local-models')).toBeNull()
  },
}

export const PreseatNeverSeatsTheProviderCopyOfALocalDefault: Story = {
  // The listing fails, so the local default's own row never lands; the provider copy shares
  // its id and label, and seating on it would re-index the story off-device.
  args: {
    storyId: STORY_ID,
    settings: buildSettings({ embedding_model_id: GEMMA }),
    listInstalled: failingListInstalled,
  },
  beforeEach: async () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
    await seedEmbeddingDefault(MINILM, 'local')
    openEmbedderSwapDialog(STORY_ID, MINILM)
  },
  play: async () => {
    // A seat always selects a row and leaves the pick stage; neither happened.
    const providerRow = await screen.findByTestId(`swap-candidate-provider:prov_local:${MINILM}`)
    expect(providerRow).toHaveAttribute('aria-checked', 'false')
    expect(screen.queryByTestId('swap-reindex')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: t('storySettings:swap.next') })).toBeDisabled()
  },
}

const PROVIDER_ROW = `swap-candidate-provider:prov_local:${PROVIDER_MODEL}`
const PROBE_OK: ProviderEmbeddingDimResult = { ok: true, dim: 1536, ms: 4 }
const PROBE_FAILURE = 'Embedding endpoint answered 500'
const PROBE_CALL_FAILED: ProviderEmbeddingDimResult = {
  ok: false,
  kind: 'call',
  message: PROBE_FAILURE,
}

// Per model id: a call takes the model's next scripted answer, and with none left waits for
// releaseProbe, which answers the oldest waiting call.
const probeScript = new Map<string, ProviderEmbeddingDimResult[]>()
const heldProbes: ((result: ProviderEmbeddingDimResult) => void)[] = []
const scriptedEnsure = fn(
  (input: ProviderEmbeddingDimInput): Promise<ProviderEmbeddingDimResult> => {
    const next = probeScript.get(input.modelId)?.shift()
    if (next !== undefined) return Promise.resolve(next)
    return new Promise((resolve) => {
      heldProbes.push(resolve)
    })
  },
)

function scriptProbes(
  answers: Readonly<Record<string, readonly ProviderEmbeddingDimResult[]>> = {},
): void {
  probeScript.clear()
  heldProbes.length = 0
  for (const [modelId, results] of Object.entries(answers)) probeScript.set(modelId, [...results])
}

function releaseProbe(result: ProviderEmbeddingDimResult): void {
  const answer = heldProbes.shift()
  if (answer === undefined) throw new Error('no probe is waiting')
  answer(result)
}

// The story sits on local MiniLM, so the app default's provider copy is a switch target, here
// with no cached dimension.
function gateStory(
  answers: Readonly<Record<string, readonly ProviderEmbeddingDimResult[]>> = {},
  ensureDimension: MemoryPanelProps['ensureDimension'] = scriptedEnsure,
): Pick<Story, 'args' | 'beforeEach'> {
  return {
    args: { storyId: STORY_ID, settings: buildSettings(), listInstalled, ensureDimension },
    beforeEach: async () => {
      resetStores()
      embeddingStatusStore.setStatus(STORY_ID, 0)
      scriptProbes(answers)
      await seedEmbeddingDefault(PROVIDER_MODEL, 'provider', null)
      openEmbedderSwapDialog(STORY_ID)
    },
  }
}

async function openProviderOptions(row = PROVIDER_ROW): Promise<void> {
  await userEvent.click(await screen.findByTestId(row))
  await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.next') }))
  await screen.findByTestId('swap-keep')
}

function expectCommitsDisabled(): void {
  expect(screen.getByTestId('swap-reindex')).toBeDisabled()
  expect(screen.getByTestId('swap-relabel')).toBeDisabled()
  expect(screen.getByTestId('swap-keep')).not.toBeDisabled()
}

export const SwapGateHeldProbeShowsProbing: Story = {
  ...gateStory(),
  play: async ({ args }) => {
    await openProviderOptions()
    expect(
      within(screen.getByRole('alertdialog')).getByText(t('storySettings:swap.probing')),
    ).toBeInTheDocument()
    expectCommitsDisabled()

    // A second pick of a target still probing starts nothing.
    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.back') }))
    await openProviderOptions()
    expect(args.ensureDimension).toHaveBeenCalledTimes(1)
    expect(args.ensureDimension).toHaveBeenCalledWith({
      providerId: 'prov_local',
      modelId: 'text-embedding-3-large',
    })
    expectCommitsDisabled()
  },
}

export const SwapGateFailedProbeRerunsOnRepick: Story = {
  ...gateStory({ [PROVIDER_MODEL]: [PROBE_CALL_FAILED, PROBE_OK] }),
  play: async ({ args }) => {
    await openProviderOptions()
    expect(
      await within(screen.getByRole('alertdialog')).findByText(PROBE_FAILURE),
    ).toBeInTheDocument()
    expectCommitsDisabled()

    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.back') }))
    await openProviderOptions()
    await waitFor(() => expect(screen.getByTestId('swap-reindex')).not.toBeDisabled())
    expect(screen.getByTestId('swap-relabel')).not.toBeDisabled()
    expect(screen.queryByText(PROBE_FAILURE)).not.toBeInTheDocument()
    expect(args.ensureDimension).toHaveBeenCalledTimes(2)
  },
}

export const SwapGateLateResultForAnotherTargetChangesNothing: Story = {
  // The panel offers the app default as its one provider candidate, so target B arrives by moving
  // the default; B's probe answers at once, A's waits for the play.
  ...gateStory({ [APP_DEFAULT]: [PROBE_OK] }),
  play: async ({ args }) => {
    await openProviderOptions()
    expect(screen.getByText(t('storySettings:swap.probing'))).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.back') }))

    await seedEmbeddingDefault(APP_DEFAULT, 'provider', null)
    await openProviderOptions(`swap-candidate-provider:prov_local:${APP_DEFAULT}`)
    await waitFor(() => expect(screen.getByTestId('swap-reindex')).not.toBeDisabled())

    releaseProbe(PROBE_CALL_FAILED)
    // The panel's settle was attached first, so it has run once this resolves.
    await scriptedEnsure.mock.results[0]?.value
    // An act-wrapped press drains any render that settle queued before the reads below.
    await userEvent.click(screen.getByText(t('storySettings:swap.optionsBody')))
    expect(screen.getByTestId('swap-reindex')).not.toBeDisabled()
    expect(screen.getByTestId('swap-relabel')).not.toBeDisabled()
    expect(screen.queryByText(PROBE_FAILURE)).not.toBeInTheDocument()
    expect(args.ensureDimension).toHaveBeenCalledTimes(2)
  },
}

const APP_DEFAULT_ROW = `swap-candidate-provider:prov_local:${APP_DEFAULT}`

// The app default moves to another model and back, so the target leaves the candidates and returns.
async function moveTheDefaultAwayAndBack(): Promise<void> {
  await seedEmbeddingDefault(APP_DEFAULT, 'provider', null)
  await screen.findByTestId(APP_DEFAULT_ROW)
  await seedEmbeddingDefault(PROVIDER_MODEL, 'provider', null)
}

export const SwapGateReturningTargetProbesAfreshAndDropsTheOldAnswer: Story = {
  ...gateStory(),
  play: async ({ args }) => {
    await openProviderOptions()
    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.back') }))
    await moveTheDefaultAwayAndBack()
    await openProviderOptions()
    expect(args.ensureDimension).toHaveBeenCalledTimes(2)

    // The first request was made before the target left, so its answer changes nothing.
    releaseProbe(PROBE_OK)
    await scriptedEnsure.mock.results[0]?.value
    await userEvent.click(screen.getByText(t('storySettings:swap.optionsBody')))
    expect(screen.getByText(t('storySettings:swap.probing'))).toBeInTheDocument()
    expectCommitsDisabled()

    releaseProbe(PROBE_OK)
    await waitFor(() => expect(screen.getByTestId('swap-reindex')).not.toBeDisabled())
  },
}

export const SwapGateReturningTargetDropsItsEarlierReady: Story = {
  ...gateStory({ [PROVIDER_MODEL]: [PROBE_OK] }),
  play: async ({ args }) => {
    await openProviderOptions()
    await waitFor(() => expect(screen.getByTestId('swap-reindex')).not.toBeDisabled())

    // The options pane stays on the target, so it shows again on return with no pick between.
    await moveTheDefaultAwayAndBack()
    await screen.findByTestId('swap-keep')
    expectCommitsDisabled()

    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.back') }))
    await openProviderOptions()
    expect(args.ensureDimension).toHaveBeenCalledTimes(2)
  },
}

export const SwapGateFailureSettledWhileClosedRerunsOnReopen: Story = {
  ...gateStory(),
  play: async ({ args }) => {
    await openProviderOptions()
    expect(screen.getByText(t('storySettings:swap.probing'))).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.cancel') }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())

    probeScript.set(PROVIDER_MODEL, [PROBE_OK])
    releaseProbe(PROBE_CALL_FAILED)
    await scriptedEnsure.mock.results[0]?.value

    await waitFor(() => expect(switchEmbedderButton()).not.toBeDisabled())
    await userEvent.click(switchEmbedderButton())
    await openProviderOptions()
    // A settle dropped while closed would leave the target probing, so no re-pick could rerun it.
    await waitFor(() => expect(screen.getByTestId('swap-reindex')).not.toBeDisabled())
    expect(screen.queryByText(t('storySettings:swap.probing'))).not.toBeInTheDocument()
    expect(args.ensureDimension).toHaveBeenCalledTimes(2)
  },
}

// The first call caches the dimension as a real probe does; later calls wait for releaseProbe.
const cachingEnsure = fn(
  async (input: ProviderEmbeddingDimInput): Promise<ProviderEmbeddingDimResult> => {
    if (cachingEnsure.mock.calls.length > 1) return scriptedEnsure(input)
    await seedEmbeddingDefault(input.modelId, 'provider', 1536)
    return PROBE_OK
  },
)

export const SwapGateWipedCacheReprobesOnRepick: Story = {
  ...gateStory({}, cachingEnsure),
  play: async ({ args }) => {
    await openProviderOptions()
    await waitFor(() => expect(screen.getByTestId('swap-reindex')).not.toBeDisabled())
    expect(args.ensureDimension).toHaveBeenCalledTimes(1)

    // An endpoint change or Clear model cache in App Settings drops the cached dimension.
    await seedEmbeddingDefault(PROVIDER_MODEL, 'provider', null)
    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.back') }))
    await openProviderOptions()
    expect(
      within(screen.getByRole('alertdialog')).getByText(t('storySettings:swap.probing')),
    ).toBeInTheDocument()
    expectCommitsDisabled()
    expect(args.ensureDimension).toHaveBeenCalledTimes(2)
  },
}

export const SwapGateCachedDimensionNeedsNoProbe: Story = {
  args: {
    storyId: STORY_ID,
    settings: buildSettings(),
    listInstalled,
    ensureDimension: scriptedEnsure,
  },
  beforeEach: async () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
    scriptProbes()
    await seedEmbeddingDefault(PROVIDER_MODEL, 'provider', 1536)
    openEmbedderSwapDialog(STORY_ID)
  },
  play: async ({ args }) => {
    await openProviderOptions()
    // No waitFor: a cached dimension is ready in the pick's own render.
    expect(screen.getByTestId('swap-reindex')).not.toBeDisabled()
    expect(screen.queryByText(t('storySettings:swap.probing'))).not.toBeInTheDocument()
    expect(args.ensureDimension).not.toHaveBeenCalled()
  },
}

// The probe's dimension landed and only the store's re-read failed.
const staleEnsure = fn(async (): Promise<ProviderEmbeddingDimResult> => {
  throw new AppSettingsStaleStoreError()
})

export const SwapGateStaleStoreIsNotAFailure: Story = {
  ...gateStory({}, staleEnsure),
  play: async () => {
    await openProviderOptions()
    await waitFor(() => expect(screen.getByTestId('swap-reindex')).not.toBeDisabled())
    expect(await screen.findByText(t('settings:save.stale'))).toBeInTheDocument()
    expect(
      currentToasts().find((item) => item.message === t('settings:save.stale'))?.severity,
    ).toBe('warning')
    expect(
      screen.queryByText(t('settings:embedderDefault.testFailed.init')),
    ).not.toBeInTheDocument()
  },
}

/** Only the probe's dimension record can throw past a stale store: a failed save, not an embedder. */
export const SwapGateThrowingProbeReadsAsASaveFailure: Story = {
  ...gateStory(
    {},
    fn(async (): Promise<ProviderEmbeddingDimResult> => {
      throw new Error('database is locked')
    }),
  ),
  play: async () => {
    await openProviderOptions()
    const dialog = screen.getByRole('alertdialog')
    expect(
      await within(dialog).findByText(t('settings:embedderDefault.testFailed.save')),
    ).toBeInTheDocument()
    expect(within(dialog).getByText('database is locked')).toBeInTheDocument()
    expect(
      within(dialog).queryByText(t('settings:embedderDefault.testFailed.init')),
    ).not.toBeInTheDocument()
    expectCommitsDisabled()
  },
}

const keyedThrowGate = gateStory(
  {},
  fn(async (): Promise<ProviderEmbeddingDimResult> => {
    throw new Error('Incorrect API key sk-swap-gate-key')
  }),
)

/** A thrown probe can carry the provider's key: its log redacts it. */
export const SwapGateThrowingProbeLogsItsErrorRedacted: Story = {
  ...keyedThrowGate,
  beforeEach: [
    ...[keyedThrowGate.beforeEach ?? []].flat(),
    () => {
      registerProviderSecrets({ apiKey: 'sk-swap-gate-key' })
      return () => __resetHttpCallKnownSecrets()
    },
  ],
  play: async () => {
    const warn = spyOn(logger, 'warn')
    warn.mockClear()
    await openProviderOptions()
    expect(
      await within(screen.getByRole('alertdialog')).findByText(
        t('settings:embedderDefault.testFailed.save'),
      ),
    ).toBeInTheDocument()
    expect(warn).toHaveBeenCalledWith('embedder.swap_target_dim_probe_failed', {
      storyId: STORY_ID,
      modelId: PROVIDER_MODEL,
      error: 'Incorrect API key ***',
    })
  },
}

const PROBE_INIT_FAILED: ProviderEmbeddingDimResult = {
  ok: false,
  kind: 'init',
  message: 'Provider prov_local is not configured',
}

const PROBE_PROVIDER_REMOVED: ProviderEmbeddingDimResult = {
  ok: false,
  kind: 'provider-removed',
  message: 'The provider was removed while probing',
}

// 'stale': the re-check's dimension landed and only the store's re-read failed.
type RecheckAnswer = ProviderEmbeddingDimResult | 'stale'

function recheckSeam(answer: RecheckAnswer): MemoryPanelProps['ensureDimension'] {
  return answer === 'stale' ? staleEnsure : scriptedEnsure
}

function scriptRecheck(answer: RecheckAnswer): void {
  scriptProbes(answer === 'stale' ? {} : { [PROVIDER_MODEL]: [answer] })
}

async function expectStaleWarning(): Promise<void> {
  expect(await screen.findByText(COPY.saveStale)).toBeInTheDocument()
  expect(currentToasts().find((item) => item.message === COPY.saveStale)?.severity).toBe('warning')
  expect(screen.queryByText(COPY.actionFailed)).not.toBeInTheDocument()
}

// The cached dimension reads ready at pick time, so ensureDimension answers the commit's re-check.
function commitRecheckStory(answer: RecheckAnswer): Pick<Story, 'args' | 'beforeEach'> {
  return {
    args: {
      storyId: STORY_ID,
      settings: buildSettings(),
      listInstalled,
      ensureDimension: recheckSeam(answer),
      startSwap: fn(async (): Promise<EngineActionResult> => 'completed'),
      relabel: fn(async (): Promise<EngineActionResult> => undefined),
    },
    beforeEach: async () => {
      resetStores()
      embeddingStatusStore.setStatus(STORY_ID, 0)
      scriptRecheck(answer)
      await seedEmbeddingDefault(PROVIDER_MODEL, 'provider', 1536)
      openEmbedderSwapDialog(STORY_ID)
    },
  }
}

async function commitProviderTarget(action: 'swap-reindex' | 'swap-relabel'): Promise<void> {
  await openProviderOptions()
  // Enabled in the pick's own render: the gate read the cached dimension, no probe.
  expect(screen.getByTestId(action)).not.toBeDisabled()
  await userEvent.click(screen.getByTestId(action))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
}

const LARGE_TARGET = {
  modelId: 'text-embedding-3-large',
  backend: 'provider',
  providerId: 'prov_local',
} as const

export const SwitchStaleRecheckWarnsAndSwitches: Story = {
  ...commitRecheckStory('stale'),
  play: async ({ args }) => {
    await commitProviderTarget('swap-reindex')
    await expectStaleWarning()
    expect(args.ensureDimension).toHaveBeenCalledTimes(1)
    expect(args.startSwap).toHaveBeenCalledWith(STORY_ID, LARGE_TARGET)
  },
}

export const RelabelStaleRecheckWarnsAndDoesNotRun: Story = {
  ...commitRecheckStory('stale'),
  play: async ({ args }) => {
    await commitProviderTarget('swap-relabel')
    await expectStaleWarning()
    expect(args.ensureDimension).toHaveBeenCalledTimes(1)
    expect(args.relabel).not.toHaveBeenCalled()
  },
}

export const SwitchInitRecheckFailureNamesTheEmbedder: Story = {
  ...commitRecheckStory(PROBE_INIT_FAILED),
  play: async ({ args }) => {
    await commitProviderTarget('swap-reindex')
    expect(await screen.findByText(COPY.initFailed)).toBeInTheDocument()
    expect(screen.queryByText(COPY.actionFailed)).not.toBeInTheDocument()
    expect(args.ensureDimension).toHaveBeenCalledWith({
      providerId: 'prov_local',
      modelId: 'text-embedding-3-large',
    })
    expect(args.startSwap).not.toHaveBeenCalled()
  },
}

export const SwitchCallRecheckFailureToastsActionFailed: Story = {
  ...commitRecheckStory(PROBE_CALL_FAILED),
  play: async ({ args }) => {
    await commitProviderTarget('swap-reindex')
    expect(await screen.findByText(COPY.actionFailed)).toBeInTheDocument()
    expect(screen.queryByText(COPY.initFailed)).not.toBeInTheDocument()
    expect(args.startSwap).not.toHaveBeenCalled()
  },
}

export const RelabelInitRecheckFailureNamesTheEmbedder: Story = {
  ...commitRecheckStory(PROBE_INIT_FAILED),
  play: async ({ args }) => {
    await commitProviderTarget('swap-relabel')
    expect(await screen.findByText(COPY.initFailed)).toBeInTheDocument()
    expect(screen.queryByText(COPY.actionFailed)).not.toBeInTheDocument()
    expect(args.ensureDimension).toHaveBeenCalledWith({
      providerId: 'prov_local',
      modelId: 'text-embedding-3-large',
    })
    expect(args.relabel).not.toHaveBeenCalled()
  },
}

export const RelabelCallRecheckFailureToastsActionFailed: Story = {
  ...commitRecheckStory(PROBE_CALL_FAILED),
  play: async ({ args }) => {
    await commitProviderTarget('swap-relabel')
    expect(await screen.findByText(COPY.actionFailed)).toBeInTheDocument()
    expect(screen.queryByText(COPY.initFailed)).not.toBeInTheDocument()
    expect(args.relabel).not.toHaveBeenCalled()
  },
}

export const SwitchProviderRemovedRecheckNamesTheTarget: Story = {
  ...commitRecheckStory(PROBE_PROVIDER_REMOVED),
  play: async ({ args }) => {
    await commitProviderTarget('swap-reindex')
    expect(await screen.findByText(COPY.switchTargetUnavailable)).toBeInTheDocument()
    expect(screen.queryByText(COPY.actionFailed)).not.toBeInTheDocument()
    expect(args.startSwap).not.toHaveBeenCalled()
  },
}

export const RelabelProviderRemovedRecheckNamesTheTarget: Story = {
  ...commitRecheckStory(PROBE_PROVIDER_REMOVED),
  play: async ({ args }) => {
    await commitProviderTarget('swap-relabel')
    expect(await screen.findByText(COPY.switchTargetUnavailable)).toBeInTheDocument()
    expect(screen.queryByText(COPY.actionFailed)).not.toBeInTheDocument()
    expect(args.relabel).not.toHaveBeenCalled()
  },
}

function reindexNowProbeStory(answer: RecheckAnswer): Pick<Story, 'args' | 'beforeEach'> {
  return {
    args: {
      storyId: STORY_ID,
      settings: buildSettings({
        embeddingBackend: 'provider',
        embedding_provider_id: 'prov_local',
        embedding_model_id: PROVIDER_MODEL,
      }),
      listInstalled,
      ensureDimension: recheckSeam(answer),
      reindexNow: fn(async (): Promise<EngineActionResult> => 'completed'),
    },
    beforeEach: async () => {
      resetStores()
      embeddingStatusStore.setStatus(STORY_ID, 0)
      scriptRecheck(answer)
      await seedEmbeddingDefault(PROVIDER_MODEL, 'provider', null)
    },
  }
}

export const ReindexNowStaleRecheckWarnsAndRuns: Story = {
  ...reindexNowProbeStory('stale'),
  play: async ({ args }) => {
    await confirmReindex()
    await expectStaleWarning()
    expect(args.ensureDimension).toHaveBeenCalledTimes(1)
    expect(args.reindexNow).toHaveBeenCalledWith(STORY_ID)
  },
}

export const ReindexNowInitProbeFailureNamesTheEmbedder: Story = {
  ...reindexNowProbeStory(PROBE_INIT_FAILED),
  play: async ({ args }) => {
    await confirmReindex()
    expect(await screen.findByText(COPY.initFailed)).toBeInTheDocument()
    expect(screen.queryByText(COPY.actionFailed)).not.toBeInTheDocument()
    expect(args.ensureDimension).toHaveBeenCalledWith({
      providerId: 'prov_local',
      modelId: 'text-embedding-3-large',
    })
    expect(args.reindexNow).not.toHaveBeenCalled()
  },
}

export const ReindexNowCallProbeFailureToastsActionFailed: Story = {
  ...reindexNowProbeStory(PROBE_CALL_FAILED),
  play: async ({ args }) => {
    await confirmReindex()
    expect(await screen.findByText(COPY.actionFailed)).toBeInTheDocument()
    expect(screen.queryByText(COPY.initFailed)).not.toBeInTheDocument()
    expect(args.reindexNow).not.toHaveBeenCalled()
  },
}

export const ReindexNowProviderRemovedProbeNamesTheReason: Story = {
  ...reindexNowProbeStory(PROBE_PROVIDER_REMOVED),
  play: async ({ args }) => {
    await confirmReindex()
    expect(
      await screen.findByText(t('storySettings:memory.reason.providerUnconfigured')),
    ).toBeInTheDocument()
    expect(screen.queryByText(COPY.actionFailed)).not.toBeInTheDocument()
    expect(args.reindexNow).not.toHaveBeenCalled()
  },
}

const declineOk = () =>
  fn(async (): Promise<UpdateStorySettingsResult> => ({ status: 'ok', settings: buildSettings() }))

function keepStory(
  declineUpgrade: DeclineEmbeddingUpgradeFn,
  appDefault: string | null,
  settings: StorySettings = buildSettings(),
): Pick<Story, 'args' | 'beforeEach'> {
  return {
    args: { storyId: STORY_ID, settings, listInstalled, declineUpgrade },
    beforeEach: async () => {
      resetStores()
      embeddingStatusStore.setStatus(STORY_ID, 0)
      await seedEmbeddingDefault(appDefault)
    },
  }
}

function declineSpy(declineUpgrade: DeclineEmbeddingUpgradeFn | undefined) {
  if (declineUpgrade == null) throw new Error('Keep stories inject declineUpgrade')
  return mocked(declineUpgrade)
}

// subscribe hands the listener the current queue synchronously.
function currentToasts(): readonly ToastItem[] {
  let items: readonly ToastItem[] = []
  toastStore.subscribe((next) => {
    items = next
  })()
  return items
}

// GEMMA is neither the story's model nor the app default, so the recorded value tells them apart.
async function keepAfterPickingGemma() {
  await userEvent.click(
    await screen.findByRole('button', { name: t('storySettings:memory.switchEmbedder') }),
  )
  await userEvent.click(await screen.findByTestId(`swap-candidate-local:${GEMMA}`))
  await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.next') }))
  await userEvent.click(await screen.findByTestId('swap-keep'))
  await waitFor(() => expect(screen.queryByTestId('swap-keep')).not.toBeInTheDocument())
}

export const KeepDeclinesTheAppDefault: Story = {
  ...keepStory(declineOk(), APP_DEFAULT),
  play: async ({ args }) => {
    await keepAfterPickingGemma()
    const decline = declineSpy(args.declineUpgrade)
    expect(decline).toHaveBeenCalledTimes(1)
    expect(decline).toHaveBeenCalledWith(STORY_ID, APP_DEFAULT)
    // The panel's `.then` was attached first, so it has run once this settles.
    await decline.mock.results[0]?.value
    expect(currentToasts()).toEqual([])
  },
}

const keepWritesNothing: Story['play'] = async ({ args }) => {
  // The dialog closing proves Keep ran; with no default there is nothing to decline.
  await keepAfterPickingGemma()
  expect(args.declineUpgrade).not.toHaveBeenCalled()
}

export const KeepWithNoAppDefaultWritesNothing: Story = {
  ...keepStory(declineOk(), null),
  play: keepWritesNothing,
}

export const KeepWithBlankAppDefaultWritesNothing: Story = {
  ...keepStory(declineOk(), '   '),
  play: keepWritesNothing,
}

export const KeepWithTheAppDefaultAlreadyDeclinedWritesNothing: Story = {
  ...keepStory(
    declineOk(),
    APP_DEFAULT,
    buildSettings({ embedding_upgrade_declined: APP_DEFAULT }),
  ),
  play: keepWritesNothing,
}

export const KeepRejectedShowsToast: Story = {
  ...keepStory(
    fn(
      async (): Promise<UpdateStorySettingsResult> => ({
        status: 'rejected',
        reason: 'generation in flight',
      }),
    ),
    APP_DEFAULT,
  ),
  play: async ({ args }) => {
    await keepAfterPickingGemma()
    expect(args.declineUpgrade).toHaveBeenCalledWith(STORY_ID, APP_DEFAULT)
    expect(await screen.findByText(t('storySettings:upgrade.keepFailed'))).toBeInTheDocument()
  },
}

export const KeepFailureReportsEngineError: Story = {
  ...keepStory(
    fn(async (): Promise<UpdateStorySettingsResult> => {
      throw new Error('database unavailable')
    }),
    APP_DEFAULT,
  ),
  play: async () => {
    await keepAfterPickingGemma()
    expect(await screen.findByText(t('storySettings:memory.actionFailed'))).toBeInTheDocument()
  },
}

export const KeepStaleStoreIsNotAFailure: Story = {
  // The decline landed and only the store re-read failed.
  ...keepStory(
    fn(async (): Promise<UpdateStorySettingsResult> => {
      throw new StorySettingsStaleStoreError()
    }),
    APP_DEFAULT,
  ),
  play: async () => {
    await keepAfterPickingGemma()
    const stale = t('storySettings:save.stale')
    expect(await screen.findByText(stale)).toBeInTheDocument()
    // C2: a landed write warns, never errors.
    expect(currentToasts().find((item) => item.message === stale)?.severity).toBe('warning')
    expect(screen.queryByText(t('storySettings:memory.actionFailed'))).not.toBeInTheDocument()
  },
}

function engineFailureStory(error: Error): Pick<Story, 'args' | 'beforeEach'> {
  return {
    args: {
      storyId: STORY_ID,
      settings: buildSettings(),
      listInstalled,
      reindexNow: fn(async (): Promise<EngineActionResult> => {
        throw error
      }),
    },
    beforeEach: () => {
      resetStores()
      embeddingStatusStore.setStatus(STORY_ID, 0)
    },
  }
}

async function confirmReindex(): Promise<void> {
  await userEvent.click(await reindexWhenEnabled())
  const dialog = await screen.findByTestId('reindex-confirm')
  await userEvent.click(within(dialog).getByTestId('reindex-confirm-start'))
}

// A turn that starts between the click and the call holds the story: the engine refuses.
const MID_TURN_REJECTION: EngineActionResult = {
  status: 'rejected',
  reason: 'generation in flight',
}

async function expectGenerationGateToast(): Promise<void> {
  const copy = t('generationGate.inFlight')
  expect(await screen.findByText(copy)).toBeInTheDocument()
  expect(currentToasts().find((item) => item.message === copy)?.severity).toBe('info')
  expect(screen.queryByText(COPY.actionFailed)).not.toBeInTheDocument()
}

export const ReindexRefusedMidTurnSaysWhy: Story = {
  args: {
    storyId: STORY_ID,
    settings: buildSettings(),
    listInstalled,
    reindexNow: fn(async (): Promise<EngineActionResult> => MID_TURN_REJECTION),
  },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
  },
  play: async ({ args }) => {
    await confirmReindex()
    await expectGenerationGateToast()
    expect(args.reindexNow).toHaveBeenCalledWith(STORY_ID)
  },
}

export const SwitchRefusedMidTurnSaysWhy: Story = {
  ...commitRecheckStory(PROBE_OK),
  args: {
    ...commitRecheckStory(PROBE_OK).args,
    startSwap: fn(async (): Promise<EngineActionResult> => MID_TURN_REJECTION),
  },
  play: async ({ args }) => {
    await commitProviderTarget('swap-reindex')
    await expectGenerationGateToast()
    expect(args.startSwap).toHaveBeenCalledWith(STORY_ID, LARGE_TARGET)
  },
}

export const RelabelRefusedMidTurnSaysWhy: Story = {
  ...commitRecheckStory(PROBE_OK),
  args: {
    ...commitRecheckStory(PROBE_OK).args,
    relabel: fn(async (): Promise<EngineActionResult> => MID_TURN_REJECTION),
  },
  play: async ({ args }) => {
    await commitProviderTarget('swap-relabel')
    await expectGenerationGateToast()
    expect(args.relabel).toHaveBeenCalledWith(STORY_ID, LARGE_TARGET)
  },
}

export const ReindexConfigErrorToastsItsReason: Story = {
  ...engineFailureStory(
    new SwapConfigError(STORY_ID, { ok: false, reason: 'model-not-installed', modelId: MINILM }),
  ),
  play: async ({ args }) => {
    await confirmReindex()
    expect(await screen.findByText(COPY.notInstalled)).toBeInTheDocument()
    expect(args.reindexNow).toHaveBeenCalledWith(STORY_ID)
    expect(screen.queryByText(COPY.actionFailed)).not.toBeInTheDocument()
  },
}

export const ReindexInitErrorToastsCouldNotStart: Story = {
  ...engineFailureStory(new EmbedderInitError('boom')),
  play: async ({ args }) => {
    await confirmReindex()
    expect(await screen.findByText(COPY.initFailed)).toBeInTheDocument()
    expect(args.reindexNow).toHaveBeenCalledWith(STORY_ID)
    expect(screen.queryByText(COPY.actionFailed)).not.toBeInTheDocument()
  },
}

export const ReindexPlainErrorToastsActionFailed: Story = {
  ...engineFailureStory(new Error('boom')),
  play: async ({ args }) => {
    await confirmReindex()
    expect(await screen.findByText(COPY.actionFailed)).toBeInTheDocument()
    expect(args.reindexNow).toHaveBeenCalledWith(STORY_ID)
    expect(screen.queryByText(COPY.initFailed)).not.toBeInTheDocument()
    expect(screen.queryByText(COPY.notInstalled)).not.toBeInTheDocument()
  },
}

const listMiniLmMissingTokenizer = async (): Promise<InstalledModelInfo[]> =>
  INSTALLED.map((model) =>
    model.id === MINILM && !model.corruptMeta
      ? { ...model, missingFiles: ['tokenizer.json'] }
      : model,
  )

// The engine's live check reads the disk; the listing the banner reads changes only by a rescan.
export const RefusedReindexRescansTheListing: Story = {
  args: {
    storyId: STORY_ID,
    settings: buildSettings(),
    listInstalled: switchableListInstalled,
    reindexNow: fn(async (): Promise<EngineActionResult> => {
      throw new SwapConfigError(STORY_ID, {
        ok: false,
        reason: 'model-files-missing',
        modelId: MINILM,
        corruptMeta: false,
        missingFiles: ['tokenizer.json'],
      })
    }),
  },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
    currentListing = listInstalled
  },
  play: async ({ args }) => {
    await userEvent.click(await reindexWhenEnabled())
    const dialog = await screen.findByTestId('reindex-confirm')
    expect(switchableListInstalled).toHaveBeenCalledTimes(1)

    currentListing = listMiniLmMissingTokenizer
    await userEvent.click(within(dialog).getByTestId('reindex-confirm-start'))

    await waitFor(() =>
      expect(currentToasts().map((item) => item.message)).toEqual([COPY.filesMissing]),
    )
    expect(args.reindexNow).toHaveBeenCalledWith(STORY_ID)
    expect(switchableListInstalled).toHaveBeenCalledTimes(2)
    const banner = await screen.findByTestId('embedder-status')
    expect(within(banner).getByText(COPY.unavailable)).toBeInTheDocument()
    expect(within(banner).getByText(COPY.filesMissing)).toBeInTheDocument()
    expectDisabledWithReason(screen.getByTestId('reindex-now'), COPY.reindexBroken)
  },
}

export const RefusedSwitchStartToastsTheTargetLine: Story = {
  args: {
    storyId: STORY_ID,
    settings: buildSettings(),
    listInstalled: switchableListInstalled,
    startSwap: fn(async (): Promise<EngineActionResult> => {
      throw new SwapConfigError(STORY_ID, {
        ok: false,
        reason: 'model-not-installed',
        modelId: GEMMA,
      })
    }),
  },
  beforeEach: () => {
    resetStores()
    embeddingStatusStore.setStatus(STORY_ID, 0)
    currentListing = listInstalled
  },
  play: async ({ args }) => {
    await reindexWhenEnabled()
    await userEvent.click(switchEmbedderButton())
    await userEvent.click(await screen.findByTestId(`swap-candidate-local:${GEMMA}`))
    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.next') }))
    expect(switchableListInstalled).toHaveBeenCalledTimes(1)

    currentListing = async () => INSTALLED.filter((model) => model.id !== GEMMA)
    await userEvent.click(await screen.findByTestId('swap-reindex'))

    expect(await screen.findByText(COPY.switchTargetUnavailable)).toBeInTheDocument()
    expect(screen.queryByText(COPY.notInstalled)).not.toBeInTheDocument()
    expect(args.startSwap).toHaveBeenCalledWith(STORY_ID, { modelId: GEMMA, backend: 'local' })
    expect(switchableListInstalled).toHaveBeenCalledTimes(2)
  },
}

function tabStory(
  listing: () => Promise<InstalledModelInfo[]>,
  shownAtMount: boolean,
  staleRows = 0,
): Pick<Story, 'args' | 'beforeEach' | 'render'> {
  return {
    args: { storyId: STORY_ID, settings: buildSettings(), listInstalled: switchableListInstalled },
    render: (args) => <TabHarness {...args} />,
    beforeEach: () => {
      resetStores()
      embeddingStatusStore.setStatus(STORY_ID, staleRows)
      currentListing = listing
      releaseInstalled = null
      tabShown.set(shownAtMount)
    },
  }
}

async function hideTab(): Promise<void> {
  tabShown.set(false)
  await waitFor(() => expect(screen.getByTestId('memory-panel')).not.toBeVisible())
}

async function showTab(): Promise<void> {
  tabShown.set(true)
  await waitFor(() => expect(screen.getByTestId('memory-panel')).toBeVisible())
}

export const ReselectingTheTabRescans: Story = {
  ...tabStory(listInstalled, true),
  play: async () => {
    await reindexWhenEnabled()
    // The mount scan only: being shown at mount is no reselect.
    expect(switchableListInstalled).toHaveBeenCalledTimes(1)

    await hideTab()
    expect(switchableListInstalled).toHaveBeenCalledTimes(1)

    await showTab()
    await waitFor(() => expect(switchableListInstalled).toHaveBeenCalledTimes(2))
  },
}

export const FirstShowAfterAHiddenMountRescans: Story = {
  ...tabStory(listInstalled, false),
  play: async () => {
    await reindexWhenEnabled()
    expect(screen.getByTestId('memory-panel')).not.toBeVisible()
    expect(switchableListInstalled).toHaveBeenCalledTimes(1)

    await showTab()
    await waitFor(() => expect(switchableListInstalled).toHaveBeenCalledTimes(2))
  },
}

export const RetryAfterAFailedListingReadsAsChecking: Story = {
  ...tabStory(failingListInstalled, true, 12),
  play: async () => {
    await waitFor(() =>
      expectDisabledWithReason(screen.getByTestId('reindex-now'), COPY.reindexListingFailed),
    )
    expect(
      within(screen.getByTestId('embedder-status')).getByText(COPY.listingFailedLine),
    ).toBeInTheDocument()

    currentListing = lateListInstalled
    await hideTab()
    await showTab()

    await waitFor(() =>
      expectDisabledWithReason(screen.getByTestId('reindex-now'), COPY.reindexChecking),
    )
    expect(screen.getByTestId('embedder-status')).toHaveTextContent(
      /^12 rows pending re-embed under MiniLM-L6 \(lightweight\)\.$/,
    )

    await waitFor(() => expect(releaseInstalled).not.toBeNull())
    releaseInstalled?.()

    expect(await reindexWhenEnabled()).not.toBeDisabled()
    expect(await screen.findByText(COPY.nextTurn)).toBeInTheDocument()
  },
}

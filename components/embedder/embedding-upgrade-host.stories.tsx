import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { expect, fn, mocked, screen, userEvent, waitFor } from 'storybook/test'

import { Text } from '@/components/ui/text'
import { Toaster } from '@/components/ui/toast'
import { StorySettingsStaleStoreError, type UpdateStorySettingsResult } from '@/lib/actions'
import { APP_SETTINGS_DEFAULTS, STORY_SETTINGS_DEFAULTS, storyDefinitionSchema } from '@/lib/db'
import {
  getCatalogEntry,
  sanitizeModelDirName,
  type InstalledModelInfo,
  type ReadyInstalledModel,
} from '@/lib/embedder'
import { t } from '@/lib/i18n'
import {
  appSettingsStore,
  currentStoryStore,
  embedderSwapStore,
  hydrateAppSettings,
  installedModelsStore,
  recoveryReportStore,
  type OpenStory,
} from '@/lib/stores'
import { toastStore, type ToastItem } from '@/lib/toast'

import { EmbeddingUpgradeHost, type EmbeddingUpgradeHostProps } from './embedding-upgrade-host'

const STORY_ID = 'story-1'
const STORY_MODEL = 'Xenova/all-MiniLM-L6-v2'
const APP_DEFAULT = 'onnx-community/embeddinggemma-300m-ONNX'

const STORY: OpenStory = {
  storyId: STORY_ID,
  branchId: 'branch-1',
  definition: storyDefinitionSchema.parse({
    mode: 'adventure',
    narration: 'first',
    genre: { label: 'Fantasy', promptBody: 'high fantasy' },
    tone: { label: 'Wry', promptBody: 'wry' },
    setting: 'A keep on a hill.',
    calendarSystemId: 'gregorian',
    worldTimeOrigin: { year: 0 },
  }),
  settings: { ...STORY_SETTINGS_DEFAULTS, embedding_model_id: STORY_MODEL },
}

function readyCurated(id: string): ReadyInstalledModel {
  const entry = getCatalogEntry(id)
  if (entry == null) throw new Error(`${id} is not in the bundled catalog`)
  return {
    id,
    dirName: sanitizeModelDirName(id),
    sizeBytes: entry.size_bytes,
    corruptMeta: false,
    source: 'catalog',
    installedAt: 1_700_000_000_000,
    dim: entry.dim,
    files: Object.keys(entry.files),
    missingFiles: [],
  }
}

const READY_APP_DEFAULT = readyCurated(APP_DEFAULT)
const READY_STORY_MODEL = readyCurated(STORY_MODEL)
const DAMAGED_APP_DEFAULT: InstalledModelInfo = {
  ...READY_APP_DEFAULT,
  missingFiles: ['tokenizer.json'],
}

const listing =
  (...models: InstalledModelInfo[]) =>
  (): Promise<InstalledModelInfo[]> =>
    Promise.resolve(models)

// Every scan the host starts waits for the play to settle it, in the order the host asked, so a
// play can assert while an open's inventory is still loading.
function heldScans() {
  let asked: ((outcome: InstalledModelInfo[] | Error) => void)[] = []
  let settled = 0
  return {
    listInstalled: (): Promise<InstalledModelInfo[]> =>
      new Promise((resolve, reject) => {
        asked.push((outcome) => (outcome instanceof Error ? reject(outcome) : resolve(outcome)))
      }),
    settleNext: async (outcome: InstalledModelInfo[] | Error) => {
      await waitFor(() => expect(asked.length).toBeGreaterThan(settled))
      const settle = asked[settled]
      settled += 1
      settle(outcome)
    },
    reset: () => {
      asked = []
      settled = 0
    },
  }
}

const EMBEDDING_PROVIDER = {
  id: 'prov-embed',
  type: 'openai-compatible' as const,
  displayName: 'Local llama.cpp',
  apiKey: 'sk-test',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
}
const PROVIDER_DEFAULT = 'text-embedding-3-small'

async function seedAppDefault(embeddingModelId: string) {
  const result = await hydrateAppSettings(async () => ({
    ...APP_SETTINGS_DEFAULTS,
    embeddingModelId,
  }))
  if (result.status !== 'ok') throw new Error(`App settings seed rejected: ${result.error}`)
}

async function seedProviderDefault() {
  const result = await hydrateAppSettings(async () => ({
    ...APP_SETTINGS_DEFAULTS,
    providers: [EMBEDDING_PROVIDER],
    embeddingProviderId: EMBEDDING_PROVIDER.id,
    embeddingModelId: PROVIDER_DEFAULT,
    defaultStorySettings: {
      ...APP_SETTINGS_DEFAULTS.defaultStorySettings,
      embeddingBackend: 'provider',
    },
  }))
  if (result.status !== 'ok') throw new Error(`App settings seed rejected: ${result.error}`)
}

function resetStores() {
  currentStoryStore.__reset()
  appSettingsStore.__reset()
  embedderSwapStore.__reset()
  recoveryReportStore.__reset()
  installedModelsStore.__reset()
  toastStore.__reset()
}

// Renders what the host reads, so a play can wait for a store change to commit before
// asserting the prompt did NOT appear. Sound only while the host latches during render: a
// latch in an effect settles a pass later, after such a negative assertion has passed.
function StoreProbe() {
  const appDefault = appSettingsStore.useAppSettings((s) => s.embeddingModelId)
  const openSeq = currentStoryStore.useOpenSeq()
  const inventory = installedModelsStore.useInstalledModels((s) => s.status)
  const installedCount = installedModelsStore.useInstalledModels((s) =>
    s.status === 'ready' ? String(s.models.length) : '',
  )
  return (
    <>
      <Text testID="probe-app-default">{appDefault ?? ''}</Text>
      <Text testID="probe-open-seq">{String(openSeq)}</Text>
      <Text testID="probe-inventory">{inventory}</Text>
      <Text testID="probe-installed-count">{installedCount}</Text>
    </>
  )
}

function Harness(props: EmbeddingUpgradeHostProps) {
  return (
    <>
      <EmbeddingUpgradeHost {...props} />
      <StoreProbe />
      <Toaster />
    </>
  )
}

const meta: Meta<typeof Harness> = {
  title: 'Compounds/Embedder/EmbeddingUpgradeHost',
  component: Harness,
  parameters: { layout: 'centered' },
}

export default meta
type Story = StoryObj<typeof meta>

type DeclineUpgradeFn = NonNullable<EmbeddingUpgradeHostProps['declineUpgrade']>

const OK: UpdateStorySettingsResult = { status: 'ok', settings: STORY.settings }

const declineResolving = (result: UpdateStorySettingsResult) =>
  fn<DeclineUpgradeFn>(async () => result)

const declineThrowing = (error: Error) =>
  fn<DeclineUpgradeFn>(async () => {
    throw error
  })

// The story's model differs from a ready app default, so the gate opens once the inventory loads.
function openedOnOlderModel(
  declineUpgrade: DeclineUpgradeFn = declineResolving(OK),
): Pick<Story, 'args' | 'beforeEach'> {
  return {
    args: { declineUpgrade, navigate: fn(), listInstalled: listing(READY_APP_DEFAULT) },
    beforeEach: async () => {
      resetStores()
      await seedAppDefault(APP_DEFAULT)
      currentStoryStore.open(STORY)
    },
  }
}

function declineSpy(declineUpgrade: DeclineUpgradeFn | undefined) {
  if (declineUpgrade == null) throw new Error('Host stories inject declineUpgrade')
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

const isDeferred = () => embedderSwapStore.getState().upgradeDeferred.has(STORY_ID)

async function press(action: 'upgrade' | 'keep' | 'later') {
  await userEvent.click(
    await screen.findByRole('button', { name: t(`storySettings:upgrade.${action}`) }),
  )
}

async function expectPromptClosed() {
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
}

async function waitForInventory(status: 'loading' | 'ready' | 'error') {
  await waitFor(() => expect(screen.getByTestId('probe-inventory')).toHaveTextContent(status))
}

export const ShowsOnOpen: Story = {
  ...openedOnOlderModel(),
  play: async () => {
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent(STORY_MODEL)
    expect(dialog).toHaveTextContent(APP_DEFAULT)
  },
}

export const KeepDeclinesTheAppDefault: Story = {
  ...openedOnOlderModel(),
  play: async ({ args }) => {
    await press('keep')
    const decline = declineSpy(args.declineUpgrade)
    expect(decline).toHaveBeenCalledTimes(1)
    expect(decline).toHaveBeenCalledWith(STORY_ID, APP_DEFAULT)
    // The seam leaves the store's settings untouched, so the gate is still open here.
    await expectPromptClosed()
    // The host's `.then` was attached first, so it has run once this settles.
    await decline.mock.results[0]?.value
    expect(currentToasts()).toEqual([])
    expect(isDeferred()).toBe(false)
  },
}

export const KeepRejectedDefers: Story = {
  ...openedOnOlderModel(declineResolving({ status: 'rejected', reason: 'generation in flight' })),
  play: async () => {
    await press('keep')
    expect(await screen.findByText(t('storySettings:upgrade.keepFailed'))).toBeInTheDocument()
    expect(screen.queryByText(t('storySettings:upgrade.keepError'))).not.toBeInTheDocument()
    expect(screen.queryByText(t('storySettings:save.stale'))).not.toBeInTheDocument()
    expect(isDeferred()).toBe(true)
    await expectPromptClosed()
  },
}

export const KeepStaleStoreIsNotAFailure: Story = {
  // The decline landed and only the store re-read failed.
  ...openedOnOlderModel(declineThrowing(new StorySettingsStaleStoreError())),
  play: async () => {
    await press('keep')
    const stale = t('storySettings:save.stale')
    expect(await screen.findByText(stale)).toBeInTheDocument()
    // C2: a landed write warns, never errors.
    expect(currentToasts().find((item) => item.message === stale)?.severity).toBe('warning')
    expect(screen.queryByText(t('storySettings:upgrade.keepFailed'))).not.toBeInTheDocument()
    expect(screen.queryByText(t('storySettings:upgrade.keepError'))).not.toBeInTheDocument()
    expect(isDeferred()).toBe(false)
    await expectPromptClosed()
  },
}

export const KeepThrownDefers: Story = {
  ...openedOnOlderModel(declineThrowing(new Error('database unavailable'))),
  play: async () => {
    await press('keep')
    // Not a generation-in-flight rejection, so the copy must not blame one.
    expect(await screen.findByText(t('storySettings:upgrade.keepError'))).toBeInTheDocument()
    expect(screen.queryByText(t('storySettings:upgrade.keepFailed'))).not.toBeInTheDocument()
    expect(screen.queryByText(t('storySettings:save.stale'))).not.toBeInTheDocument()
    expect(isDeferred()).toBe(true)
    await expectPromptClosed()
  },
}

export const LaterDefersForTheSession: Story = {
  ...openedOnOlderModel(),
  play: async ({ args }) => {
    await press('later')
    await expectPromptClosed()
    expect(isDeferred()).toBe(true)
    expect(args.declineUpgrade).not.toHaveBeenCalled()
    expect(args.navigate).not.toHaveBeenCalled()

    currentStoryStore.open(STORY)
    await waitFor(() => expect(screen.getByTestId('probe-open-seq')).toHaveTextContent('2'))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  },
}

export const DefaultChangedMidOpenWaitsForNextOpen: Story = {
  args: {
    declineUpgrade: declineResolving(OK),
    navigate: fn(),
    listInstalled: listing(READY_STORY_MODEL, READY_APP_DEFAULT),
  },
  beforeEach: async () => {
    resetStores()
    await seedAppDefault(STORY_MODEL)
    currentStoryStore.open(STORY)
  },
  play: async () => {
    expect(await screen.findByTestId('probe-app-default')).toHaveTextContent(STORY_MODEL)
    await waitForInventory('ready')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

    await seedAppDefault(APP_DEFAULT)
    await waitFor(() =>
      expect(screen.getByTestId('probe-app-default')).toHaveTextContent(APP_DEFAULT),
    )
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

    currentStoryStore.open(STORY)
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(APP_DEFAULT)
  },
}

export const UpgradeOpensTheSwapDialog: Story = {
  ...openedOnOlderModel(),
  play: async ({ args }) => {
    await press('upgrade')
    expect(args.navigate).toHaveBeenCalledTimes(1)
    expect(args.navigate).toHaveBeenCalledWith(`/story-settings/${STORY_ID}?tab=memory`)
    expect(embedderSwapStore.getState().dialog).toEqual({
      storyId: STORY_ID,
      preselectModelId: APP_DEFAULT,
    })
    // Not deferred and nothing written, so only the latch's dismissal closes it.
    await expectPromptClosed()
    expect(args.declineUpgrade).not.toHaveBeenCalled()
    expect(isDeferred()).toBe(false)
  },
}

const HELD = heldScans()

// The open lands while the inventory loads: the latch waits for it rather than latching
// "no prompt" for the whole open.
export const OpenedWhileTheInventoryLoads: Story = {
  args: { declineUpgrade: declineResolving(OK), navigate: fn(), listInstalled: HELD.listInstalled },
  beforeEach: async () => {
    resetStores()
    HELD.reset()
    await seedAppDefault(APP_DEFAULT)
    currentStoryStore.open(STORY)
  },
  play: async () => {
    await waitFor(() => expect(screen.getByTestId('probe-open-seq')).toHaveTextContent('1'))
    await waitForInventory('loading')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

    await HELD.settleNext([READY_APP_DEFAULT])
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(APP_DEFAULT)
  },
}

const HELD_UNDER_RECOVERY = heldScans()

// Recovery at the open drops the prompt for that open: acknowledging it while the inventory is
// still loading must not reopen the gate once the models land.
export const RecoveryAtTheOpenDropsThePromptWhileTheInventoryLoads: Story = {
  args: {
    declineUpgrade: declineResolving(OK),
    navigate: fn(),
    listInstalled: HELD_UNDER_RECOVERY.listInstalled,
  },
  beforeEach: async () => {
    resetStores()
    HELD_UNDER_RECOVERY.reset()
    await seedAppDefault(APP_DEFAULT)
    recoveryReportStore.publish({
      reversed: [{ runId: 'r1', kind: 'per-turn', actionId: 'a1', storyId: STORY_ID, deltas: 1 }],
      failures: [],
      heldStoryIds: [],
    })
    currentStoryStore.open(STORY)
  },
  play: async () => {
    await waitFor(() => expect(screen.getByTestId('probe-open-seq')).toHaveTextContent('1'))
    await waitForInventory('loading')

    recoveryReportStore.claim()
    recoveryReportStore.acknowledge()
    await HELD_UNDER_RECOVERY.settleNext([READY_APP_DEFAULT])
    await waitForInventory('ready')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

    currentStoryStore.open(STORY)
    await HELD_UNDER_RECOVERY.settleNext([READY_APP_DEFAULT])
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(APP_DEFAULT)
  },
}

export const DamagedDefaultNeverPrompts: Story = {
  ...openedOnOlderModel(),
  args: {
    declineUpgrade: declineResolving(OK),
    navigate: fn(),
    listInstalled: listing(DAMAGED_APP_DEFAULT),
  },
  play: async () => {
    await waitForInventory('ready')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  },
}

export const ListingFailureNeverPrompts: Story = {
  ...openedOnOlderModel(),
  args: {
    declineUpgrade: declineResolving(OK),
    navigate: fn(),
    listInstalled: () => Promise.reject(new Error('Embedder bridge unavailable')),
  },
  play: async () => {
    await waitForInventory('error')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  },
}

const FAILS_THEN_LISTS = heldScans()

// A failed scan drops only its own open's prompt: the next open scans afresh.
export const ListingFailureRetriesOnTheNextOpen: Story = {
  args: {
    declineUpgrade: declineResolving(OK),
    navigate: fn(),
    listInstalled: FAILS_THEN_LISTS.listInstalled,
  },
  beforeEach: async () => {
    resetStores()
    FAILS_THEN_LISTS.reset()
    await seedAppDefault(APP_DEFAULT)
    currentStoryStore.open(STORY)
  },
  play: async () => {
    await FAILS_THEN_LISTS.settleNext(new Error('Embedder bridge unavailable'))
    await waitForInventory('error')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

    currentStoryStore.open(STORY)
    await FAILS_THEN_LISTS.settleNext([READY_APP_DEFAULT])
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(APP_DEFAULT)
  },
}

const DEFAULT_REMOVED_LATER = heldScans()

// The default's folder went outside the app between opens: the second open reads its own scan.
export const DefaultRemovedBetweenOpensNeverPrompts: Story = {
  args: {
    declineUpgrade: declineResolving(OK),
    navigate: fn(),
    listInstalled: DEFAULT_REMOVED_LATER.listInstalled,
  },
  beforeEach: async () => {
    resetStores()
    DEFAULT_REMOVED_LATER.reset()
    await seedAppDefault(APP_DEFAULT)
    currentStoryStore.open(STORY)
  },
  play: async () => {
    await DEFAULT_REMOVED_LATER.settleNext([READY_APP_DEFAULT])
    await press('upgrade')
    await expectPromptClosed()

    currentStoryStore.open(STORY)
    await waitFor(() => expect(screen.getByTestId('probe-open-seq')).toHaveTextContent('2'))
    // Its scan still held, the open must not read the first open's listing, default included.
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    await DEFAULT_REMOVED_LATER.settleNext([])
    await waitFor(() =>
      expect(screen.getByTestId('probe-installed-count')).toHaveTextContent(/^0$/),
    )
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  },
}

// The gate's provider arm never reads the inventory, so a scan that never settles holds nothing.
export const ProviderDefaultNeverWaitsOnTheInventory: Story = {
  args: {
    declineUpgrade: declineResolving(OK),
    navigate: fn(),
    listInstalled: () => new Promise<InstalledModelInfo[]>(() => {}),
  },
  beforeEach: async () => {
    resetStores()
    await seedProviderDefault()
    currentStoryStore.open(STORY)
  },
  play: async () => {
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(PROVIDER_DEFAULT)
    expect(screen.getByTestId('probe-inventory')).toHaveTextContent('loading')
  },
}

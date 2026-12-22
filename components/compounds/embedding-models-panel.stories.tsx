import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fn, mocked, screen, spyOn, userEvent, waitFor, within } from 'storybook/test'

import { Text } from '@/components/ui/text'
import {
  APP_SETTINGS_DEFAULTS,
  STORY_SETTINGS_DEFAULTS,
  type StoryEmbeddingStatusRow,
} from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  CORE_LOCAL_FILES,
  EMBEDDER_CATALOG,
  EmbedderInitError,
  sanitizeModelDirName,
  type CatalogModelEntry,
  type EmbedderTestResult,
  type ExecutionProviderName,
  type InstalledModelInfo,
  type ReadyInstalledModel,
} from '@/lib/embedder'
import {
  refreshInstalledModels,
  type LocalModelUser,
  type RemoveLocalModelResult,
} from '@/lib/embedder-swap'
import { relativeTimeLabel, t } from '@/lib/i18n'
import {
  appSettingsStore,
  hydrateAppSettings,
  installedModelRunsStore,
  installedModelsStore,
} from '@/lib/stores'
import { toastStore, type ToastItem } from '@/lib/toast'

import type { ImportBundle } from './embedder-download-dialog-machine'
import { EmbeddingModelsPanel } from './embedding-models-panel'
import { RemoveLocalModelRowMenu } from './remove-local-model-dialog'

const [LIGHTWEIGHT, MULTILINGUAL] = EMBEDDER_CATALOG.models

// Over a week old and fixed, so the row shows a date a play can recompute exactly.
const TESTED_AT = Date.UTC(2026, 0, 15, 9, 30)

type ManifestInstalledModel = Extract<InstalledModelInfo, { corruptMeta: false }>

function curated(
  entry: CatalogModelEntry,
  over: Partial<ManifestInstalledModel> = {},
): ManifestInstalledModel {
  return {
    id: entry.id,
    dirName: sanitizeModelDirName(entry.id),
    sizeBytes: entry.size_bytes,
    corruptMeta: false,
    source: 'catalog',
    installedAt: TESTED_AT,
    dim: entry.dim,
    files: Object.keys(entry.files),
    missingFiles: [],
    ...over,
  }
}

const CUSTOM: ReadyInstalledModel = {
  id: 'acme/tiny-embed',
  dirName: 'acme--tiny-embed',
  sizeBytes: 48_000_000,
  corruptMeta: false,
  source: 'custom-import',
  installedAt: TESTED_AT,
  dim: 256,
  files: [...CORE_LOCAL_FILES],
  missingFiles: [],
}

const HF: ReadyInstalledModel = {
  ...CUSTOM,
  id: 'BAAI/bge-small-en-v1.5',
  dirName: 'baai--bge-small-en-v1.5',
  source: 'hf-id',
  dim: 384,
}

// LIGHTWEIGHT's own folder with a manifest that won't parse: listed by its derived, lowercased id.
const CORRUPT: InstalledModelInfo = {
  id: 'xenova/all-minilm-l6-v2',
  dirName: 'xenova--all-minilm-l6-v2',
  sizeBytes: 23_000_000,
  corruptMeta: true,
  source: null,
  installedAt: null,
  dim: null,
  files: [],
  missingFiles: [],
}

const listing = (...models: InstalledModelInfo[]) =>
  fn((): Promise<InstalledModelInfo[]> => Promise.resolve(models))

// No story drives the dialog through: never-settling methods satisfy the type without a bridge.
const stubDriver = () => ({
  fetchModelCard: () => new Promise<never>(() => {}),
  resolveHfModel: () => new Promise<never>(() => {}),
  downloadFile: () => new Promise<never>(() => {}),
  computeSha256: () => new Promise<never>(() => {}),
  cancelDownload: () => Promise.resolve(),
  stageImport: () => new Promise<never>(() => {}),
  cancelStage: () => Promise.resolve(),
  writeRuntimeEp: () => new Promise<never>(() => {}),
  smokeTestEmbed: () => new Promise<never>(() => {}),
  persistInstall: () => new Promise<never>(() => {}),
  deletePartial: () => new Promise<never>(() => {}),
})

const getName = (entry: CatalogModelEntry) =>
  t('settings:embedding.getA11y', { model: entry.displayName })
const testName = (label: string) => t('settings:embedding.testA11y', { model: label })

const rowTestId = (id: string) => `embedding-model-row-${id}`
const rowOf = (id: string) => screen.findByTestId(rowTestId(id))

async function expand(id: string): Promise<HTMLElement> {
  const row = await rowOf(id)
  await userEvent.click(within(row).getByText(id))
  return row
}

function triggerOf(row: HTMLElement, id: string): HTMLElement | null {
  return within(row).getByText(id).closest('button')
}

const noStoryStatus = (): Promise<StoryEmbeddingStatusRow[]> => Promise.resolve([])

const meta: Meta<typeof EmbeddingModelsPanel> = {
  title: 'Compounds/EmbeddingModelsPanel',
  component: EmbeddingModelsPanel,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
  args: { listStoryStatus: noStoryStatus },
  beforeEach: () => {
    installedModelsStore.__reset()
    installedModelRunsStore.__reset()
    appSettingsStore.__reset()
  },
  decorators: [
    (Story) => (
      <View style={{ width: 560 }}>
        <Story />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof EmbeddingModelsPanel>

export const MissingFilesRow: Story = {
  args: {
    listInstalled: listing(curated(LIGHTWEIGHT, { missingFiles: ['tokenizer.json'] })),
    createDriver: stubDriver,
  },
  play: async () => {
    const row = await rowOf(LIGHTWEIGHT.id)
    expect(
      within(row).getByText(
        `⚠ ${t('settings:embedding.missingFiles', { files: 'tokenizer.json' })}`,
      ),
    ).toBeInTheDocument()
    await expand(LIGHTWEIGHT.id)
    expect(
      await within(row).findByRole('button', { name: testName(LIGHTWEIGHT.displayName) }),
    ).toHaveAttribute('aria-disabled', 'true')
  },
}

export const DamagedInstallRow: Story = {
  args: { listInstalled: listing(CORRUPT), createDriver: stubDriver },
  play: async () => {
    const row = await rowOf(CORRUPT.id)
    expect(within(row).getByText(`⚠ ${t('settings:embedding.damagedInstall')}`)).toBeInTheDocument()
    await expand(CORRUPT.id)
    expect(await within(row).findByRole('button', { name: testName(CORRUPT.id) })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    // The damaged folder is LIGHTWEIGHT's, matched by folder name: no Get into an occupied folder.
    const picker = await openCuratedPicker()
    expect(within(picker).getByRole('button', { name: getName(MULTILINGUAL) })).toBeInTheDocument()
    expect(
      within(picker).queryByRole('button', { name: getName(LIGHTWEIGHT) }),
    ).not.toBeInTheDocument()
  },
}

export const NonCatalogRows: Story = {
  args: { listInstalled: listing(CUSTOM, HF), createDriver: stubDriver },
  play: async () => {
    const custom = await rowOf(CUSTOM.id)
    const hf = await rowOf(HF.id)
    expect(within(custom).getByText(t('settings:embedding.tagCustom'))).toBeInTheDocument()
    expect(within(custom).queryByText(t('settings:embedding.tagHf'))).not.toBeInTheDocument()
    expect(within(hf).getByText(t('settings:embedding.tagHf'))).toBeInTheDocument()
    expect(within(hf).queryByText(t('settings:embedding.tagCustom'))).not.toBeInTheDocument()
  },
}

export const UntestedRow: Story = {
  args: { listInstalled: listing(curated(LIGHTWEIGHT)), createDriver: stubDriver },
  play: async () => {
    const row = await rowOf(LIGHTWEIGHT.id)
    expect(
      within(row).getByRole('img', { name: t('settings:embedding.statusNever') }),
    ).toHaveTextContent('—')
    // The default row menu: the Remove handle, on a healthy row too.
    expect(
      within(row).getByRole('button', {
        name: t('settings:embedding.rowMenuA11y', { model: LIGHTWEIGHT.displayName }),
      }),
    ).toBeInTheDocument()
    await expand(LIGHTWEIGHT.id)
    expect(await within(row).findByText(t('settings:embedding.neverTested'))).toBeInTheDocument()
  },
}

export const TestedRows: Story = {
  args: {
    listInstalled: listing(curated(LIGHTWEIGHT, { lastTest: { at: TESTED_AT, ok: true } }), {
      ...CUSTOM,
      lastTest: { at: TESTED_AT, ok: false, message: 'ONNX runtime init failed' },
    }),
    createDriver: stubDriver,
  },
  play: async () => {
    const passed = await rowOf(LIGHTWEIGHT.id)
    const failed = await rowOf(CUSTOM.id)
    expect(
      within(passed).getByRole('img', { name: t('settings:embedding.statusPassed') }),
    ).toHaveTextContent('✓')
    expect(
      within(failed).getByRole('img', { name: t('settings:embedding.statusFailed') }),
    ).toHaveTextContent('⚠')

    await expand(LIGHTWEIGHT.id)
    expect(
      await within(passed).findByText(
        t('settings:embedding.lastTested', { time: relativeTimeLabel(TESTED_AT, Date.now()) }),
      ),
    ).toBeInTheDocument()
    expect(within(passed).getByText(t('settings:embedding.statusPassed'))).toBeInTheDocument()

    await expand(CUSTOM.id)
    expect(await within(failed).findByText('ONNX runtime init failed')).toBeInTheDocument()
    expect(within(failed).getByText(t('settings:embedding.statusFailed'))).toBeInTheDocument()
  },
}

// The Memory card picks the default; the app default's row carries no control for it.
export const DefaultRowHasNoSetDefault: Story = {
  args: { listInstalled: listing(curated(LIGHTWEIGHT)), createDriver: stubDriver },
  beforeEach: async () => {
    const result = await hydrateAppSettings(async () => ({
      ...APP_SETTINGS_DEFAULTS,
      embeddingModelId: LIGHTWEIGHT.id,
      defaultStorySettings: {
        ...APP_SETTINGS_DEFAULTS.defaultStorySettings,
        embeddingBackend: 'local',
      },
    }))
    if (result.status !== 'ok') throw new Error(`App settings seed rejected: ${result.error}`)
  },
  play: async () => {
    const row = await expand(LIGHTWEIGHT.id)
    // Positive control: the expanded content is on screen.
    expect(
      await within(row).findByRole('button', { name: testName(LIGHTWEIGHT.displayName) }),
    ).toBeInTheDocument()
    expect(within(row).queryByRole('button', { name: /default/i })).not.toBeInTheDocument()
    expect(within(row).queryByText(/set as default/i)).not.toBeInTheDocument()
    expect(within(row).queryByText('Default')).not.toBeInTheDocument()
  },
}

export const RowMenuSlot: Story = {
  args: {
    listInstalled: listing(curated(LIGHTWEIGHT), CUSTOM),
    createDriver: stubDriver,
    renderRowMenu: (model) => <Text testID={`row-menu-${model.id}`}>⋯</Text>,
  },
  play: async () => {
    for (const id of [LIGHTWEIGHT.id, CUSTOM.id]) {
      const row = await rowOf(id)
      expect(within(row).getByTestId(`row-menu-${id}`)).toBeInTheDocument()
    }
  },
}

/** A row that leaves the listing and returns (remove, then reinstall) comes back collapsed. */
export const ReturningRowStartsCollapsed: Story = {
  args: { listInstalled: listing(curated(LIGHTWEIGHT), CUSTOM), createDriver: stubDriver },
  play: async () => {
    const row = await expand(LIGHTWEIGHT.id)
    await waitFor(() =>
      expect(triggerOf(row, LIGHTWEIGHT.id)).toHaveAttribute('aria-expanded', 'true'),
    )
    // CUSTOM stays listed throughout, so the accordion itself never unmounts.
    await refreshInstalledModels(listing(CUSTOM))
    await waitFor(() => expect(screen.queryByTestId(rowTestId(LIGHTWEIGHT.id))).toBeNull())
    await refreshInstalledModels(listing(curated(LIGHTWEIGHT), CUSTOM))
    const back = await rowOf(LIGHTWEIGHT.id)
    expect(triggerOf(back, LIGHTWEIGHT.id)).toHaveAttribute('aria-expanded', 'false')
    expect(
      within(back).queryByRole('button', { name: testName(LIGHTWEIGHT.displayName) }),
    ).not.toBeInTheDocument()
  },
}

/** A failed listing unmounts the rows but prunes nothing: the expanded row comes back expanded. */
export const RowStaysExpandedAcrossFailedListing: Story = {
  args: { listInstalled: listing(curated(LIGHTWEIGHT), CUSTOM), createDriver: stubDriver },
  play: async ({ args }) => {
    const { listInstalled } = args
    if (listInstalled == null) throw new Error('The story injects listInstalled')
    const row = await expand(LIGHTWEIGHT.id)
    await waitFor(() =>
      expect(triggerOf(row, LIGHTWEIGHT.id)).toHaveAttribute('aria-expanded', 'true'),
    )

    await refreshInstalledModels(() => Promise.reject(new Error('disk read failed')))
    expect(
      await screen.findByText(t('settings:embedding.listFailed', { error: 'disk read failed' })),
    ).toBeInTheDocument()
    expect(screen.queryByTestId(rowTestId(LIGHTWEIGHT.id))).not.toBeInTheDocument()

    await refreshInstalledModels(listInstalled)
    const back = await rowOf(LIGHTWEIGHT.id)
    expect(triggerOf(back, LIGHTWEIGHT.id)).toHaveAttribute('aria-expanded', 'true')
    expect(
      within(back).getByRole('button', { name: testName(LIGHTWEIGHT.displayName) }),
    ).toBeInTheDocument()
  },
}

export const TestSuccess: Story = {
  args: {
    listInstalled: listing(curated(LIGHTWEIGHT)),
    createDriver: stubDriver,
    runTest: fn<(model: InstalledModelInfo) => Promise<EmbedderTestResult>>(async () => ({
      ok: true,
      dim: LIGHTWEIGHT.dim,
      ms: 42,
    })),
  },
  play: async ({ args }) => {
    const { listInstalled, runTest } = args
    if (listInstalled == null || runTest == null) throw new Error('The story injects both seams')
    const row = await expand(LIGHTWEIGHT.id)
    const listed = mocked(listInstalled).mock.calls.length
    // Held back, so the row is checked before the fresh listing lands and again after it.
    let release: () => void = () => {}
    const recorded = new Promise<InstalledModelInfo[]>((resolve) => {
      release = () => resolve([curated(LIGHTWEIGHT, { lastTest: { at: TESTED_AT, ok: true } })])
    })
    mocked(listInstalled).mockImplementation(() => recorded)

    await userEvent.click(
      await within(row).findByRole('button', { name: testName(LIGHTWEIGHT.displayName) }),
    )

    expect(
      await within(row).findByText(
        t('settings:embedding.testOk', { dim: LIGHTWEIGHT.dim, ms: 42 }),
      ),
    ).toBeInTheDocument()
    expect(runTest).toHaveBeenCalledWith(expect.objectContaining({ id: LIGHTWEIGHT.id }))
    await waitFor(() => expect(mocked(listInstalled).mock.calls.length).toBe(listed + 1))
    release()
    // The recorded outcome reaches the row through that listing, which must not unmount it.
    expect(
      await within(row).findByText(
        t('settings:embedding.lastTested', { time: relativeTimeLabel(TESTED_AT, Date.now()) }),
      ),
    ).toBeInTheDocument()
    expect(
      within(row).getByText(t('settings:embedding.testOk', { dim: LIGHTWEIGHT.dim, ms: 42 })),
    ).toBeInTheDocument()
  },
}

export const TestFailure: Story = {
  args: {
    listInstalled: listing(curated(LIGHTWEIGHT)),
    createDriver: stubDriver,
    runTest: fn<(model: InstalledModelInfo) => Promise<EmbedderTestResult>>(async () => ({
      ok: false,
      kind: 'init',
      message: 'ONNX runtime init failed',
    })),
  },
  play: async () => {
    const row = await expand(LIGHTWEIGHT.id)
    await userEvent.click(
      await within(row).findByRole('button', { name: testName(LIGHTWEIGHT.displayName) }),
    )
    expect(await within(row).findByText('ONNX runtime init failed')).toBeInTheDocument()
    expect(within(row).getByText(t('settings:embedding.testFailed.init'))).toBeInTheDocument()
  },
}

const DIALOG_WAIT = { timeout: 5000 }

const REMOVE_WAIT = { timeout: 5000 }

const REMOVE_ROW = curated(LIGHTWEIGHT)
const removeRowInstalled = () => Promise.resolve([REMOVE_ROW])
const REMOVE_USERS: LocalModelUser[] = [
  { storyId: 's1', title: 'The Long Night' },
  { storyId: 's2', title: 'Ash and Ember' },
]
const neverSettles = () => new Promise<never>(() => {})
const removeNeverCalled = fn<(modelId: string) => Promise<RemoveLocalModelResult>>()

// Located the way the app names them; the copy assertions below are literal.
const ROW_MENU = t('settings:embedding.rowMenuA11y', { model: LIGHTWEIGHT.displayName })
const REMOVE_ITEM = t('settings:embedding.remove.menuItem')
const REMOVE_TITLE = t('settings:embedding.remove.title')
const REMOVE_CONFIRM = t('settings:embedding.remove.confirm')
const REMOVE_CANCEL = t('settings:embedding.remove.cancel')

function rowMenuWith(
  remove: (modelId: string) => Promise<RemoveLocalModelResult>,
  users: LocalModelUser[] = REMOVE_USERS,
) {
  function renderRowMenu(model: InstalledModelInfo) {
    return (
      <RemoveLocalModelRowMenu
        model={model}
        remove={remove}
        listUsers={() => Promise.resolve(users)}
      />
    )
  }
  return renderRowMenu
}

async function openRemoveDialog() {
  await userEvent.click(await screen.findByRole('button', { name: ROW_MENU }, REMOVE_WAIT))
  await userEvent.click(await screen.findByRole('menuitem', { name: REMOVE_ITEM }, REMOVE_WAIT))
  return screen.findByRole('alertdialog', { name: REMOVE_TITLE }, REMOVE_WAIT)
}

async function pressRemove(dialog: HTMLElement) {
  const confirm = within(dialog).getByRole('button', { name: REMOVE_CONFIRM })
  await userEvent.click(confirm)
  return confirm
}

// subscribe hands the listener the current queue synchronously.
function currentToasts(): readonly ToastItem[] {
  let items: readonly ToastItem[] = []
  toastStore.subscribe((next) => {
    items = next
  })()
  return items
}

/** `⋯ → Remove…` on a row the stories use: the warn-and-confirm names both. */
export const RemoveListsTwoStories: Story = {
  args: {
    listInstalled: removeRowInstalled,
    createDriver: stubDriver,
    renderRowMenu: rowMenuWith(neverSettles),
  },
  play: async () => {
    const dialog = await openRemoveDialog()
    await waitFor(
      () =>
        expect(dialog).toHaveAccessibleDescription(
          expect.stringContaining(
            'Stories "The Long Night", "Ash and Ember" use this embedding model.',
          ),
        ),
      REMOVE_WAIT,
    )
  },
}

/** A refused remove shows its line with the dialog still open. */
export const RemoveRefusedKeepsDialogOpen: Story = {
  args: {
    listInstalled: removeRowInstalled,
    createDriver: stubDriver,
    renderRowMenu: rowMenuWith(
      async () => ({
        status: 'refused',
        refusal: {
          kind: 'stories',
          stories: [{ storyId: 's1', title: 'The Long Night', activity: 'generating' }],
        },
      }),
      [REMOVE_USERS[0]],
    ),
  },
  play: async () => {
    const dialog = await openRemoveDialog()
    await pressRemove(dialog)
    await waitFor(
      () =>
        expect(within(dialog).getByRole('status')).toHaveTextContent(
          'MiniLM-L6 (lightweight) is in use: "The Long Night" is generating. Remove it when that finishes.',
        ),
      REMOVE_WAIT,
    )
    await expect(dialog).toBeInTheDocument()
  },
}

/** While the remove runs, the dialog can't be dismissed. */
export const RemovePendingCantBeDismissed: Story = {
  args: {
    listInstalled: removeRowInstalled,
    createDriver: stubDriver,
    renderRowMenu: rowMenuWith(neverSettles, []),
  },
  play: async () => {
    const dialog = await openRemoveDialog()
    const confirm = await pressRemove(dialog)
    await waitFor(() => expect(confirm).toHaveAttribute('aria-busy', 'true'), REMOVE_WAIT)
    expect(within(dialog).getByRole('button', { name: REMOVE_CANCEL })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    await userEvent.keyboard('{Escape}')
    await expect(dialog).toBeInTheDocument()
    // The pressed button went disabled under focus: focus stays in the dialog.
    await waitFor(
      () => expect(dialog).toContainElement(document.activeElement as HTMLElement),
      REMOVE_WAIT,
    )
  },
}

/** A remove that lands closes the dialog. */
export const RemoveSucceededCloses: Story = {
  args: {
    listInstalled: removeRowInstalled,
    createDriver: stubDriver,
    renderRowMenu: rowMenuWith(async () => ({ status: 'removed' }), []),
  },
  play: async () => {
    const dialog = await openRemoveDialog()
    await pressRemove(dialog)
    await waitFor(
      () => expect(screen.queryByRole('alertdialog', { name: REMOVE_TITLE })).toBeNull(),
      REMOVE_WAIT,
    )
    expect(dialog).not.toBeInTheDocument()
  },
}

/** A failed users read opens nothing: the warn-and-confirm can't be skipped. */
export const RemoveReadFailureOpensNothing: Story = {
  args: {
    listInstalled: removeRowInstalled,
    createDriver: stubDriver,
    renderRowMenu: (model) => (
      <RemoveLocalModelRowMenu
        model={model}
        remove={removeNeverCalled}
        listUsers={() => Promise.reject(new Error('db locked'))}
      />
    ),
  },
  play: async () => {
    toastStore.__reset()
    await userEvent.click(await screen.findByRole('button', { name: ROW_MENU }, REMOVE_WAIT))
    await userEvent.click(await screen.findByRole('menuitem', { name: REMOVE_ITEM }, REMOVE_WAIT))
    await waitFor(
      () =>
        expect(currentToasts().map((item) => item.message)).toEqual([
          "Couldn't check which stories use this model. Try again.",
        ]),
      REMOVE_WAIT,
    )
    // An absence can only be shown by letting a wrongly opened dialog mount first.
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(removeNeverCalled).not.toHaveBeenCalled()
  },
}

type SetModelEp = (
  modelId: string,
  ep: ExecutionProviderName,
  source: 'catalog' | 'user',
) => Promise<void>

const EP_LABEL = t('embedder:executionProvider.label')
const epName = (ep: ExecutionProviderName) => t(`embedder:executionProvider.option.${ep}` as const)
const epTestId = (id: string) => `embedding-model-ep-${id}`
const noopSetModelEp = () => fn<SetModelEp>(async () => {})

async function epPicker(id: string): Promise<HTMLElement> {
  const row = await expand(id)
  return within(row).findByTestId(epTestId(id))
}

function epTrigger(picker: HTMLElement): HTMLElement {
  return within(picker).getByRole('button', { name: EP_LABEL })
}

/** Android's runtime offers two providers: the row shows the picker with each. */
export const EpPickerShown: Story = {
  args: {
    listInstalled: listing(curated(LIGHTWEIGHT)),
    createDriver: stubDriver,
    platformKey: 'android',
    setModelEp: noopSetModelEp(),
  },
  play: async () => {
    const picker = await epPicker(LIGHTWEIGHT.id)
    expect(epTrigger(picker)).toHaveTextContent(epName('cpu'))
    expect(within(picker).getByText(t('embedder:executionProvider.warning'))).toBeInTheDocument()
    await userEvent.click(epTrigger(picker))
    for (const ep of ['cpu', 'nnapi'] as const) {
      expect(await screen.findByRole('option', { name: epName(ep) })).toBeInTheDocument()
    }
    for (const ep of ['xnnpack', 'coreml'] as const) {
      expect(screen.queryByRole('option', { name: epName(ep) })).not.toBeInTheDocument()
    }
    await userEvent.keyboard('{Escape}')
  },
}

/** Linux's runtime offers one provider, so there is nothing to pick. */
export const EpPickerHiddenWithOneProvider: Story = {
  args: {
    listInstalled: listing(curated(LIGHTWEIGHT)),
    createDriver: stubDriver,
    platformKey: 'linux',
    setModelEp: noopSetModelEp(),
  },
  play: async () => {
    const row = await expand(LIGHTWEIGHT.id)
    // Positive control: the expanded content is on screen.
    expect(
      await within(row).findByRole('button', { name: testName(LIGHTWEIGHT.displayName) }),
    ).toBeInTheDocument()
    expect(within(row).queryByTestId(epTestId(LIGHTWEIGHT.id))).not.toBeInTheDocument()
    expect(within(row).queryByText(EP_LABEL)).not.toBeInTheDocument()
  },
}

/** A platform the catalog has no key for shows no picker. */
export const EpPickerHiddenOnAnUnknownPlatform: Story = {
  args: {
    listInstalled: listing(curated(LIGHTWEIGHT)),
    createDriver: stubDriver,
    platformKey: null,
    setModelEp: noopSetModelEp(),
  },
  play: async () => {
    const row = await expand(LIGHTWEIGHT.id)
    expect(
      await within(row).findByRole('button', { name: testName(LIGHTWEIGHT.displayName) }),
    ).toBeInTheDocument()
    expect(within(row).queryByTestId(epTestId(LIGHTWEIGHT.id))).not.toBeInTheDocument()
  },
}

/** A damaged install, missing files or a corrupt manifest, can't take a new provider. */
export const EpPickerDisabledOnADamagedInstall: Story = {
  args: {
    listInstalled: listing(curated(MULTILINGUAL, { missingFiles: ['tokenizer.json'] }), CORRUPT),
    createDriver: stubDriver,
    platformKey: 'android',
    setModelEp: noopSetModelEp(),
  },
  play: async () => {
    for (const id of [MULTILINGUAL.id, CORRUPT.id]) {
      const picker = await epPicker(id)
      expect(epTrigger(picker)).toHaveAttribute('aria-disabled', 'true')
    }
  },
}

/** The stored `runtime.json` wins. */
export const EpPickerStartsFromRuntimeEp: Story = {
  args: {
    listInstalled: listing(curated(LIGHTWEIGHT, { runtimeEp: { ep: 'nnapi', source: 'user' } })),
    createDriver: stubDriver,
    platformKey: 'android',
    setModelEp: noopSetModelEp(),
  },
  play: async () => {
    const picker = await epPicker(LIGHTWEIGHT.id)
    expect(epTrigger(picker)).toHaveTextContent(epName('nnapi'))
    expect(epTrigger(picker)).not.toHaveAttribute('aria-disabled', 'true')
  },
}

/**
 * No `runtime.json`: starts from catalog `default_ep.android` (CPU for both entries here); the
 * catalog tier is pinned in `lib/embedder/execution-providers.test.ts`.
 */
export const EpPickerStartsFromTheCatalogDefault: Story = {
  args: {
    listInstalled: listing(curated(MULTILINGUAL)),
    createDriver: stubDriver,
    platformKey: 'android',
    setModelEp: noopSetModelEp(),
  },
  play: async () => {
    const picker = await epPicker(MULTILINGUAL.id)
    expect(epTrigger(picker)).toHaveTextContent(epName('cpu'))
  },
}

/** A non-catalog model with no `runtime.json` starts from CPU. */
export const EpPickerStartsFromCpu: Story = {
  args: {
    listInstalled: listing(CUSTOM),
    createDriver: stubDriver,
    platformKey: 'android',
    setModelEp: noopSetModelEp(),
  },
  play: async () => {
    const picker = await epPicker(CUSTOM.id)
    expect(epTrigger(picker)).toHaveTextContent(epName('cpu'))
  },
}

/** A `runtime.json` from another device names a provider Android lacks: shows the fallback. */
export const EpPickerFallsBackFromAForeignProvider: Story = {
  args: {
    listInstalled: listing(curated(LIGHTWEIGHT, { runtimeEp: { ep: 'coreml', source: 'user' } })),
    createDriver: stubDriver,
    platformKey: 'android',
    setModelEp: noopSetModelEp(),
  },
  play: async () => {
    const picker = await epPicker(LIGHTWEIGHT.id)
    expect(epTrigger(picker)).toHaveTextContent(epName('cpu'))
    expect(epTrigger(picker)).not.toHaveTextContent(epName('coreml'))
    expect(epTrigger(picker)).not.toHaveTextContent('coreml')
  },
}

/** A change refused under the removal mark shows the error, logs it, and reverts the select. */
export const EpChangeRefused: Story = {
  beforeEach: () => {
    const warn = spyOn(logger, 'warn').mockImplementation(() => {})
    return () => warn.mockRestore()
  },
  args: {
    listInstalled: listing(curated(LIGHTWEIGHT)),
    createDriver: stubDriver,
    platformKey: 'android',
    setModelEp: fn<SetModelEp>(async () => {
      throw new EmbedderInitError(
        `Can't use ${LIGHTWEIGHT.id}: a remove of this model is under way.`,
      )
    }),
  },
  play: async ({ args }) => {
    const picker = await epPicker(LIGHTWEIGHT.id)
    await userEvent.click(epTrigger(picker))
    await userEvent.click(await screen.findByRole('option', { name: epName('nnapi') }))
    expect(
      await within(picker).findByText(t('embedder:executionProvider.changeFailed')),
    ).toBeInTheDocument()
    expect(
      within(picker).getByText(`Can't use ${LIGHTWEIGHT.id}: a remove of this model is under way.`),
    ).toBeInTheDocument()
    expect(epTrigger(picker)).toHaveTextContent(epName('cpu'))
    expect(epTrigger(picker)).not.toHaveAttribute('aria-disabled', 'true')
    expect(args.setModelEp).toHaveBeenCalledWith(LIGHTWEIGHT.id, 'nnapi', 'user')
    expect(logger.warn).toHaveBeenCalledWith('embedder.ep_change_failed', {
      modelId: LIGHTWEIGHT.id,
      ep: 'nnapi',
      error: `Can't use ${LIGHTWEIGHT.id}: a remove of this model is under way.`,
    })
  },
}

/** Back to the catalog default: tested, written as `source: 'catalog'`, then listing refreshes. */
export const EpChangeToTheCatalogDefault: Story = {
  args: {
    listInstalled: listing(curated(LIGHTWEIGHT, { runtimeEp: { ep: 'nnapi', source: 'user' } })),
    createDriver: stubDriver,
    platformKey: 'android',
    setModelEp: fn<SetModelEp>(),
    runTest: fn<(model: InstalledModelInfo) => Promise<EmbedderTestResult>>(async () => ({
      ok: true,
      dim: LIGHTWEIGHT.dim,
      ms: 1,
    })),
  },
  play: async ({ args }) => {
    const { listInstalled, setModelEp } = args
    if (listInstalled == null || setModelEp == null) throw new Error('The story injects both seams')
    let finish: () => void = () => {}
    mocked(setModelEp).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
    )
    const picker = await epPicker(LIGHTWEIGHT.id)
    expect(epTrigger(picker)).toHaveTextContent(epName('nnapi'))
    const listed = mocked(listInstalled).mock.calls.length
    let land: (models: InstalledModelInfo[]) => void = () => {}
    mocked(listInstalled).mockImplementation(
      () =>
        new Promise<InstalledModelInfo[]>((resolve) => {
          land = resolve
        }),
    )

    await userEvent.click(epTrigger(picker))
    await userEvent.click(await screen.findByRole('option', { name: epName('cpu') }))

    // The pick shows while it is tested, and nothing else can be picked meanwhile.
    await waitFor(() => expect(epTrigger(picker)).toHaveAttribute('aria-disabled', 'true'))
    expect(epTrigger(picker)).toHaveTextContent(epName('cpu'))
    expect(setModelEp).toHaveBeenCalledWith(LIGHTWEIGHT.id, 'cpu', 'catalog')

    // Saved, with the refresh held: the row shows the pick over the old listing's NNAPI.
    finish()
    await waitFor(() => expect(mocked(listInstalled).mock.calls.length).toBe(listed + 1))
    await waitFor(() => expect(epTrigger(picker)).not.toHaveAttribute('aria-disabled', 'true'))
    expect(epTrigger(picker)).toHaveTextContent(epName('cpu'))

    land([curated(LIGHTWEIGHT, { runtimeEp: { ep: 'cpu', source: 'catalog' } })])
    await waitFor(() => expect(epTrigger(picker)).toHaveTextContent(epName('cpu')))

    // A later listing naming another provider is followed.
    mocked(listInstalled).mockImplementation(async () => [
      curated(LIGHTWEIGHT, { runtimeEp: { ep: 'nnapi', source: 'user' } }),
    ])
    await userEvent.click(
      await within(await rowOf(LIGHTWEIGHT.id)).findByRole('button', {
        name: testName(LIGHTWEIGHT.displayName),
      }),
    )
    await waitFor(() => expect(epTrigger(picker)).toHaveTextContent(epName('nnapi')))
  },
}

/** Neither a collapse nor a mid-test refresh lifts the guard: the picker stays disabled. */
export const EpChangeStaysGuardedWhileTheRowIsCollapsed: Story = {
  args: {
    listInstalled: listing(curated(LIGHTWEIGHT)),
    createDriver: stubDriver,
    platformKey: 'android',
    setModelEp: fn<SetModelEp>(),
    runTest: fn<(model: InstalledModelInfo) => Promise<EmbedderTestResult>>(async () => ({
      ok: true,
      dim: LIGHTWEIGHT.dim,
      ms: 1,
    })),
  },
  play: async ({ args }) => {
    const { listInstalled, setModelEp } = args
    if (listInstalled == null || setModelEp == null) throw new Error('The story injects both seams')
    let finish: () => void = () => {}
    mocked(setModelEp).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
    )
    const picker = await epPicker(LIGHTWEIGHT.id)
    await userEvent.click(epTrigger(picker))
    await userEvent.click(await screen.findByRole('option', { name: epName('nnapi') }))
    await waitFor(() => expect(epTrigger(picker)).toHaveAttribute('aria-disabled', 'true'))

    // Collapse (the picker unmounts); `epPicker` expands the row again.
    await userEvent.click(within(await rowOf(LIGHTWEIGHT.id)).getByText(LIGHTWEIGHT.id))
    await waitFor(() =>
      expect(screen.queryByTestId(epTestId(LIGHTWEIGHT.id))).not.toBeInTheDocument(),
    )
    const back = await epPicker(LIGHTWEIGHT.id)
    expect(epTrigger(back)).toHaveAttribute('aria-disabled', 'true')
    expect(epTrigger(back)).toHaveTextContent(epName('nnapi'))
    // The remount didn't start the change over.
    expect(setModelEp).toHaveBeenCalledTimes(1)

    // A refresh mid-change (Test is held off) lands a new listing, marked by its last test.
    mocked(listInstalled).mockImplementation(async () => [
      curated(LIGHTWEIGHT, { lastTest: { at: TESTED_AT, ok: true } }),
    ])
    const row = await rowOf(LIGHTWEIGHT.id)
    expect(
      within(row).getByRole('button', { name: testName(LIGHTWEIGHT.displayName) }),
    ).toHaveAttribute('aria-disabled', 'true')
    await refreshInstalledModels(listInstalled)
    expect(
      await within(row).findByText(
        t('settings:embedding.lastTested', { time: relativeTimeLabel(TESTED_AT, Date.now()) }),
      ),
    ).toBeInTheDocument()
    expect(epTrigger(back)).toHaveAttribute('aria-disabled', 'true')
    expect(epTrigger(back)).toHaveTextContent(epName('nnapi'))

    finish()
    await waitFor(() => expect(epTrigger(back)).not.toHaveAttribute('aria-disabled', 'true'))
  },
}

const REFUSAL = `Can't use ${LIGHTWEIGHT.id}: a remove of this model is under way.`

/**
 * A failed listing unmounts the rows mid-change: once it recovers, the picker is still guarded
 * and shows the pick, and the change's refusal still lands under it.
 */
export const EpChangeSurvivesAFailedListing: Story = {
  beforeEach: () => {
    const warn = spyOn(logger, 'warn').mockImplementation(() => {})
    return () => warn.mockRestore()
  },
  args: {
    listInstalled: listing(curated(LIGHTWEIGHT)),
    createDriver: stubDriver,
    platformKey: 'android',
    setModelEp: fn<SetModelEp>(),
  },
  play: async ({ args }) => {
    const { listInstalled, setModelEp } = args
    if (listInstalled == null || setModelEp == null) throw new Error('The story injects both seams')
    let refuse: (error: Error) => void = () => {}
    mocked(setModelEp).mockImplementation(
      () =>
        new Promise<void>((_resolve, reject) => {
          refuse = reject
        }),
    )
    const picker = await epPicker(LIGHTWEIGHT.id)
    await userEvent.click(epTrigger(picker))
    await userEvent.click(await screen.findByRole('option', { name: epName('nnapi') }))
    await waitFor(() => expect(epTrigger(picker)).toHaveAttribute('aria-disabled', 'true'))

    await refreshInstalledModels(() => Promise.reject(new Error('disk read failed')))
    expect(
      await screen.findByText(t('settings:embedding.listFailed', { error: 'disk read failed' })),
    ).toBeInTheDocument()
    expect(screen.queryByTestId(rowTestId(LIGHTWEIGHT.id))).not.toBeInTheDocument()

    await refreshInstalledModels(listInstalled)
    const back = await epPicker(LIGHTWEIGHT.id)
    expect(epTrigger(back)).toHaveAttribute('aria-disabled', 'true')
    expect(epTrigger(back)).toHaveTextContent(epName('nnapi'))

    refuse(new EmbedderInitError(REFUSAL))
    expect(await within(back).findByText(REFUSAL)).toBeInTheDocument()
    expect(within(back).getByText(t('embedder:executionProvider.changeFailed'))).toBeInTheDocument()
    expect(epTrigger(back)).toHaveTextContent(epName('cpu'))
    expect(epTrigger(back)).not.toHaveAttribute('aria-disabled', 'true')
    expect(setModelEp).toHaveBeenCalledTimes(1)
  },
}

/** A refused change's error goes with its model: a reinstall in the same folder shows none. */
export const EpChangeErrorLeavesWithItsModel: Story = {
  beforeEach: () => {
    const warn = spyOn(logger, 'warn').mockImplementation(() => {})
    return () => warn.mockRestore()
  },
  args: {
    listInstalled: listing(curated(LIGHTWEIGHT)),
    createDriver: stubDriver,
    platformKey: 'android',
    setModelEp: fn<SetModelEp>(async () => {
      throw new EmbedderInitError(REFUSAL)
    }),
  },
  play: async ({ args }) => {
    const { listInstalled } = args
    if (listInstalled == null) throw new Error('The story injects the lister')
    const picker = await epPicker(LIGHTWEIGHT.id)
    await userEvent.click(epTrigger(picker))
    await userEvent.click(await screen.findByRole('option', { name: epName('nnapi') }))
    expect(await within(picker).findByText(REFUSAL)).toBeInTheDocument()

    await refreshInstalledModels(() => Promise.resolve([]))
    expect(await screen.findByText(t('settings:embedding.noneInstalled'))).toBeInTheDocument()
    await refreshInstalledModels(listInstalled)

    const back = await epPicker(LIGHTWEIGHT.id)
    // Positive control: the remounted picker is on screen and settled.
    expect(epTrigger(back)).toHaveTextContent(epName('cpu'))
    expect(within(back).queryByText(REFUSAL)).not.toBeInTheDocument()
  },
}

/** A change that settles after its model left the listing leaves nothing for a reinstall. */
export const EpChangeSettlingAfterItsModelLeftKeepsNothing: Story = {
  beforeEach: () => {
    const warn = spyOn(logger, 'warn').mockImplementation(() => {})
    return () => warn.mockRestore()
  },
  args: {
    listInstalled: listing(curated(LIGHTWEIGHT)),
    createDriver: stubDriver,
    platformKey: 'android',
    setModelEp: fn<SetModelEp>(),
  },
  play: async ({ args }) => {
    const { listInstalled, setModelEp } = args
    if (listInstalled == null || setModelEp == null) throw new Error('The story injects both seams')
    let refuse: (error: Error) => void = () => {}
    mocked(setModelEp).mockImplementation(
      () =>
        new Promise<void>((_resolve, reject) => {
          refuse = reject
        }),
    )
    const picker = await epPicker(LIGHTWEIGHT.id)
    await userEvent.click(epTrigger(picker))
    await userEvent.click(await screen.findByRole('option', { name: epName('nnapi') }))
    await waitFor(() => expect(epTrigger(picker)).toHaveAttribute('aria-disabled', 'true'))

    await refreshInstalledModels(() => Promise.resolve([]))
    expect(await screen.findByText(t('settings:embedding.noneInstalled'))).toBeInTheDocument()
    refuse(new EmbedderInitError(REFUSAL))
    await waitFor(() => expect(logger.warn).toHaveBeenCalled())
    await refreshInstalledModels(listInstalled)

    const back = await epPicker(LIGHTWEIGHT.id)
    expect(epTrigger(back)).toHaveTextContent(epName('cpu'))
    expect(epTrigger(back)).not.toHaveAttribute('aria-disabled', 'true')
    expect(within(back).queryByText(REFUSAL)).not.toBeInTheDocument()
  },
}

/**
 * A scan begun before the write lands in the render that saves the pick: its listing still reads
 * the old provider, so the pick holds until the scan begun after the write lands.
 */
export const EpSavedPickOutlivesAPreWriteListing: Story = {
  args: {
    listInstalled: listing(curated(LIGHTWEIGHT)),
    createDriver: stubDriver,
    platformKey: 'android',
    setModelEp: fn<SetModelEp>(),
  },
  play: async ({ args }) => {
    const { listInstalled, setModelEp } = args
    if (listInstalled == null || setModelEp == null) throw new Error('The story injects both seams')
    let finish: () => void = () => {}
    mocked(setModelEp).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
    )
    const picker = await epPicker(LIGHTWEIGHT.id)
    await userEvent.click(epTrigger(picker))
    await userEvent.click(await screen.findByRole('option', { name: epName('nnapi') }))
    await waitFor(() => expect(epTrigger(picker)).toHaveAttribute('aria-disabled', 'true'))
    let landPreWrite: (models: InstalledModelInfo[]) => void = () => {}
    const preWriteScan = refreshInstalledModels(
      () =>
        new Promise<InstalledModelInfo[]>((resolve) => {
          landPreWrite = resolve
        }),
    )
    const listed = mocked(listInstalled).mock.calls.length
    let landPostWrite: (models: InstalledModelInfo[]) => void = () => {}
    mocked(listInstalled).mockImplementation(
      () =>
        new Promise<InstalledModelInfo[]>((resolve) => {
          landPostWrite = resolve
        }),
    )

    // One step: the save and the old listing (marked by its last test) reach one render.
    finish()
    landPreWrite([curated(LIGHTWEIGHT, { lastTest: { at: TESTED_AT, ok: true } })])
    await preWriteScan
    await waitFor(() => expect(mocked(listInstalled).mock.calls.length).toBe(listed + 1))
    const row = await rowOf(LIGHTWEIGHT.id)
    expect(
      await within(row).findByText(
        t('settings:embedding.lastTested', { time: relativeTimeLabel(TESTED_AT, Date.now()) }),
      ),
    ).toBeInTheDocument()
    expect(epTrigger(picker)).not.toHaveAttribute('aria-disabled', 'true')
    expect(epTrigger(picker)).toHaveTextContent(epName('nnapi'))

    // The scan begun after the write lands: the pick gives way to the listing.
    landPostWrite([curated(LIGHTWEIGHT, { runtimeEp: { ep: 'cpu', source: 'user' } })])
    await waitFor(() => expect(epTrigger(picker)).toHaveTextContent(epName('cpu')))
  },
}

/**
 * `Test embedder` and a provider change exclude each other on a row: a test run during a change
 * could pass on the old provider beside the new pick. Each comes back once the other settles.
 */
export const EpChangeAndTestExcludeEachOther: Story = {
  beforeEach: () => {
    const warn = spyOn(logger, 'warn').mockImplementation(() => {})
    return () => warn.mockRestore()
  },
  args: {
    listInstalled: listing(curated(LIGHTWEIGHT)),
    createDriver: stubDriver,
    platformKey: 'android',
    setModelEp: fn<SetModelEp>(),
    runTest: fn<(model: InstalledModelInfo) => Promise<EmbedderTestResult>>(),
  },
  play: async ({ args }) => {
    const { setModelEp, runTest } = args
    if (setModelEp == null || runTest == null) throw new Error('The story injects both seams')
    let settle = { resolve: () => {}, reject: (_error: Error) => {} }
    mocked(setModelEp).mockImplementation(
      () =>
        new Promise<void>((resolve, reject) => {
          settle = { resolve, reject }
        }),
    )
    let finishTest: (result: EmbedderTestResult) => void = () => {}
    mocked(runTest).mockImplementation(
      () =>
        new Promise((resolve) => {
          finishTest = resolve
        }),
    )
    const picker = await epPicker(LIGHTWEIGHT.id)
    const row = await rowOf(LIGHTWEIGHT.id)
    const testButton = () =>
      within(row).getByRole('button', { name: testName(LIGHTWEIGHT.displayName) })
    const pick = async (ep: ExecutionProviderName) => {
      await userEvent.click(epTrigger(picker))
      await userEvent.click(await screen.findByRole('option', { name: epName(ep) }))
      await waitFor(() => expect(epTrigger(picker)).toHaveAttribute('aria-disabled', 'true'))
    }

    // A change under test holds Test off until it is saved...
    await pick('nnapi')
    expect(testButton()).toHaveAttribute('aria-disabled', 'true')
    settle.resolve()
    await waitFor(() => expect(epTrigger(picker)).not.toHaveAttribute('aria-disabled', 'true'))
    expect(testButton()).not.toHaveAttribute('aria-disabled', 'true')

    // ...or refused. The saved change's refresh lists no runtime.json, so the row is back on CPU.
    await waitFor(() => expect(epTrigger(picker)).toHaveTextContent(epName('cpu')))
    await pick('nnapi')
    expect(testButton()).toHaveAttribute('aria-disabled', 'true')
    settle.reject(new EmbedderInitError(REFUSAL))
    expect(await within(picker).findByText(REFUSAL)).toBeInTheDocument()
    expect(testButton()).not.toHaveAttribute('aria-disabled', 'true')
    expect(epTrigger(picker)).not.toHaveAttribute('aria-disabled', 'true')

    // A running Test holds the picker off until it finishes.
    await userEvent.click(testButton())
    await waitFor(() => expect(epTrigger(picker)).toHaveAttribute('aria-disabled', 'true'))
    finishTest({ ok: true, dim: LIGHTWEIGHT.dim, ms: 1 })
    await waitFor(() => expect(epTrigger(picker)).not.toHaveAttribute('aria-disabled', 'true'))
    expect(testButton()).not.toHaveAttribute('aria-disabled', 'true')
  },
}

/**
 * A failed listing unmounts a row mid-Test: once it recovers, Test and the picker stay held off
 * until the original Test settles, and its result lands on the remounted row.
 */
export const TestSurvivesAFailedListing: Story = {
  args: {
    listInstalled: listing(curated(LIGHTWEIGHT)),
    createDriver: stubDriver,
    platformKey: 'android',
    setModelEp: noopSetModelEp(),
    runTest: fn<(model: InstalledModelInfo) => Promise<EmbedderTestResult>>(),
  },
  play: async ({ args }) => {
    const { listInstalled, runTest } = args
    if (listInstalled == null || runTest == null) throw new Error('The story injects both seams')
    let finishTest: (result: EmbedderTestResult) => void = () => {}
    mocked(runTest).mockImplementation(
      () =>
        new Promise((resolve) => {
          finishTest = resolve
        }),
    )
    const testButtonIn = (row: HTMLElement) =>
      within(row).getByRole('button', { name: testName(LIGHTWEIGHT.displayName) })
    await epPicker(LIGHTWEIGHT.id)
    await userEvent.click(testButtonIn(await rowOf(LIGHTWEIGHT.id)))
    await waitFor(async () =>
      expect(testButtonIn(await rowOf(LIGHTWEIGHT.id))).toHaveAttribute('aria-disabled', 'true'),
    )

    await refreshInstalledModels(() => Promise.reject(new Error('disk read failed')))
    expect(
      await screen.findByText(t('settings:embedding.listFailed', { error: 'disk read failed' })),
    ).toBeInTheDocument()
    expect(screen.queryByTestId(rowTestId(LIGHTWEIGHT.id))).not.toBeInTheDocument()

    await refreshInstalledModels(listInstalled)
    const picker = await epPicker(LIGHTWEIGHT.id)
    const row = await rowOf(LIGHTWEIGHT.id)
    expect(testButtonIn(row)).toHaveAttribute('aria-disabled', 'true')
    expect(epTrigger(picker)).toHaveAttribute('aria-disabled', 'true')

    finishTest({ ok: true, dim: LIGHTWEIGHT.dim, ms: 42 })
    expect(
      await within(row).findByText(
        t('settings:embedding.testOk', { dim: LIGHTWEIGHT.dim, ms: 42 }),
      ),
    ).toBeInTheDocument()
    expect(testButtonIn(row)).not.toHaveAttribute('aria-disabled', 'true')
    expect(epTrigger(picker)).not.toHaveAttribute('aria-disabled', 'true')
    expect(runTest).toHaveBeenCalledTimes(1)
  },
}

/** A Test that settles after its model left the listing leaves nothing for a reinstall. */
export const TestSettlingAfterItsModelLeftKeepsNothing: Story = {
  args: {
    listInstalled: listing(curated(LIGHTWEIGHT)),
    createDriver: stubDriver,
    platformKey: 'android',
    setModelEp: noopSetModelEp(),
    runTest: fn<(model: InstalledModelInfo) => Promise<EmbedderTestResult>>(),
  },
  play: async ({ args }) => {
    const { listInstalled, runTest } = args
    if (listInstalled == null || runTest == null) throw new Error('The story injects both seams')
    let finishTest: (result: EmbedderTestResult) => void = () => {}
    mocked(runTest).mockImplementation(
      () =>
        new Promise((resolve) => {
          finishTest = resolve
        }),
    )
    const testButtonIn = (row: HTMLElement) =>
      within(row).getByRole('button', { name: testName(LIGHTWEIGHT.displayName) })
    await epPicker(LIGHTWEIGHT.id)
    await userEvent.click(testButtonIn(await rowOf(LIGHTWEIGHT.id)))

    await refreshInstalledModels(() => Promise.resolve([]))
    expect(await screen.findByText(t('settings:embedding.noneInstalled'))).toBeInTheDocument()
    finishTest({ ok: true, dim: LIGHTWEIGHT.dim, ms: 42 })
    await waitFor(() => expect(mocked(listInstalled).mock.calls.length).toBeGreaterThan(1))
    await refreshInstalledModels(listInstalled)

    const picker = await epPicker(LIGHTWEIGHT.id)
    const row = await rowOf(LIGHTWEIGHT.id)
    // Positive control: the remounted row is on screen and settled.
    expect(epTrigger(picker)).not.toHaveAttribute('aria-disabled', 'true')
    expect(testButtonIn(row)).not.toHaveAttribute('aria-disabled', 'true')
    expect(
      within(row).queryByText(t('settings:embedding.testOk', { dim: LIGHTWEIGHT.dim, ms: 42 })),
    ).not.toBeInTheDocument()
  },
}

const ADD_WAIT = { timeout: 5000 }

type AddKey = 'addCurated' | 'addHfId' | 'addImport'

const addTrigger = () => screen.findByTestId('embedding-add-model', undefined, ADD_WAIT)

const addItem = (key: AddKey) =>
  screen.findByRole('menuitem', { name: t(`settings:embedding.${key}` as const) }, ADD_WAIT)

async function openAddMenu(): Promise<void> {
  const trigger = await addTrigger()
  await waitFor(() => expect(trigger).not.toHaveAttribute('aria-disabled', 'true'), ADD_WAIT)
  await userEvent.click(trigger)
}

async function openCuratedPicker(): Promise<HTMLElement> {
  await openAddMenu()
  await userEvent.click(await addItem('addCurated'))
  return screen.findByRole('dialog', { name: t('settings:embedding.curatedTitle') }, ADD_WAIT)
}

const pendingListing = () => new Promise<InstalledModelInfo[]>(() => {})

const PICKED: ImportBundle = {
  handle: 'pick-1',
  files: [
    { name: 'model_quantized.onnx', sizeBytes: 23_000_000 },
    { name: 'config.json', sizeBytes: 650 },
    { name: 'tokenizer.json', sizeBytes: 711_000 },
    { name: 'tokenizer_config.json', sizeBytes: 366 },
  ],
}

/** `+ Add model` offers the three install paths. */
export const AddModelOffersThreePaths: Story = {
  args: { listInstalled: listing(), createDriver: stubDriver },
  play: async () => {
    expect(await screen.findByText(t('settings:embedding.noneInstalled'))).toBeInTheDocument()
    await openAddMenu()
    for (const key of ['addCurated', 'addHfId', 'addImport'] as const) {
      expect(await addItem(key)).toBeInTheDocument()
    }
  },
}

/** The curated path lists only uninstalled entries, and its `Get` opens the curated dialog. */
export const CuratedPickerOpensCuratedDialog: Story = {
  args: { listInstalled: listing(curated(LIGHTWEIGHT)), createDriver: stubDriver },
  play: async () => {
    const picker = await openCuratedPicker()
    expect(within(picker).getByText(MULTILINGUAL.displayName)).toBeInTheDocument()
    expect(within(picker).queryByText(LIGHTWEIGHT.displayName)).not.toBeInTheDocument()

    await userEvent.click(within(picker).getByRole('button', { name: getName(MULTILINGUAL) }))

    expect(
      await screen.findByRole(
        'dialog',
        { name: t('embedder:title.install', { model: MULTILINGUAL.displayName }) },
        DIALOG_WAIT,
      ),
    ).toBeInTheDocument()
    await waitFor(
      () =>
        expect(
          screen.queryByRole('dialog', { name: t('settings:embedding.curatedTitle') }),
        ).toBeNull(),
      DIALOG_WAIT,
    )
  },
}

/** Nothing starts while a refresh may change the listing: the menu and `Get` wait for it. */
export const AddModelWaitsForPendingRefresh: Story = {
  args: { listInstalled: listing(), createDriver: stubDriver },
  play: async () => {
    const picker = await openCuratedPicker()
    const get = within(picker).getByRole('button', { name: getName(LIGHTWEIGHT) })
    expect(get).not.toHaveAttribute('aria-disabled', 'true')

    let land: () => void = () => {}
    const refreshed = refreshInstalledModels(
      () =>
        new Promise<InstalledModelInfo[]>((resolve) => {
          land = () => resolve([])
        }),
    )
    await waitFor(() => expect(get).toHaveAttribute('aria-disabled', 'true'), ADD_WAIT)
    expect(await addTrigger()).toHaveAttribute('aria-disabled', 'true')

    land()
    await refreshed
    await waitFor(() => expect(get).not.toHaveAttribute('aria-disabled', 'true'), ADD_WAIT)
  },
}

/** No install starts from a listing that hasn't loaded. */
export const AddModelDisabledWhileLoading: Story = {
  args: { listInstalled: pendingListing, createDriver: stubDriver },
  play: async () => {
    expect(await screen.findByText(t('settings:embedding.listLoading'))).toBeInTheDocument()
    expect(await addTrigger()).toHaveAttribute('aria-disabled', 'true')
  },
}

/** A failed refresh leaves no listing to check collisions against, so the menu waits. */
export const AddModelDisabledAfterFailedRefresh: Story = {
  args: { listInstalled: listing(), createDriver: stubDriver },
  play: async () => {
    const trigger = await addTrigger()
    await waitFor(() => expect(trigger).not.toHaveAttribute('aria-disabled', 'true'), ADD_WAIT)

    await refreshInstalledModels(() => Promise.reject(new Error('disk read failed')))

    expect(
      await screen.findByText(t('settings:embedding.listFailed', { error: 'disk read failed' })),
    ).toBeInTheDocument()
    expect(trigger).toHaveAttribute('aria-disabled', 'true')
  },
}

export const HfIdOpensInput: Story = {
  args: { listInstalled: listing(), createDriver: stubDriver },
  play: async () => {
    await openAddMenu()
    await userEvent.click(await addItem('addHfId'))
    expect(
      await screen.findByTestId('embedder-hf-input', undefined, DIALOG_WAIT),
    ).toBeInTheDocument()
  },
}

export const ImportOpensThePick: Story = {
  args: {
    listInstalled: listing(),
    createDriver: stubDriver,
    pickImportFiles: fn<() => Promise<ImportBundle | null>>(async () => PICKED),
  },
  play: async ({ args }) => {
    await openAddMenu()
    await userEvent.click(await addItem('addImport'))
    expect(
      await screen.findByTestId('embedder-import-model-id', undefined, DIALOG_WAIT),
    ).toBeInTheDocument()
    expect(args.pickImportFiles).toHaveBeenCalledTimes(1)
  },
}

export const ImportPickCancelledOpensNothing: Story = {
  args: {
    listInstalled: listing(),
    createDriver: stubDriver,
    pickImportFiles: fn<() => Promise<ImportBundle | null>>(async () => null),
  },
  play: async ({ args }) => {
    await openAddMenu()
    await userEvent.click(await addItem('addImport'))
    await waitFor(() => expect(args.pickImportFiles).toHaveBeenCalledTimes(1), ADD_WAIT)
    // An absence can only be shown by letting a wrongly opened dialog mount first.
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(screen.queryByTestId('embedder-import-model-id')).toBeNull()
  },
}

export const ImportPickFailedShowsError: Story = {
  args: {
    listInstalled: listing(),
    createDriver: stubDriver,
    pickImportFiles: fn<() => Promise<ImportBundle | null>>(async () => {
      throw new Error('dialog unavailable')
    }),
  },
  play: async () => {
    await openAddMenu()
    await userEvent.click(await addItem('addImport'))
    expect(
      await screen.findByText(
        t('settings:embedding.pickFailed', { error: 'dialog unavailable' }),
        undefined,
        ADD_WAIT,
      ),
    ).toBeInTheDocument()
  },
}

/** A refresh that fails after a ready listing leaves an open download dialog where it was. */
export const DownloadDialogSurvivesFailedRefresh: Story = {
  args: {
    listInstalled: listing(curated(MULTILINGUAL)),
    createDriver: stubDriver,
    runTest: fn<(model: InstalledModelInfo) => Promise<EmbedderTestResult>>(),
  },
  play: async ({ args }) => {
    const { listInstalled, runTest } = args
    if (listInstalled == null || runTest == null) throw new Error('The story injects both seams')
    let finishTest: (result: EmbedderTestResult) => void = () => {}
    mocked(runTest).mockImplementation(
      () =>
        new Promise((resolve) => {
          finishTest = resolve
        }),
    )
    const row = await expand(MULTILINGUAL.id)
    // The installed model's Test is still running when the other model's dialog opens.
    await userEvent.click(
      await within(row).findByRole('button', { name: testName(MULTILINGUAL.displayName) }),
    )
    const picker = await openCuratedPicker()
    await userEvent.click(within(picker).getByRole('button', { name: getName(LIGHTWEIGHT) }))
    const dialog = await screen.findByRole(
      'dialog',
      { name: t('embedder:title.install', { model: LIGHTWEIGHT.displayName }) },
      DIALOG_WAIT,
    )

    mocked(listInstalled).mockRejectedValue(new Error('disk read failed'))
    finishTest({ ok: true, dim: MULTILINGUAL.dim, ms: 42 })

    // Positive control: the Test's refresh has failed and landed.
    expect(
      await screen.findByText(
        t('settings:embedding.listFailed', { error: 'disk read failed' }),
        undefined,
        DIALOG_WAIT,
      ),
    ).toBeInTheDocument()
    expect(dialog).toBeInTheDocument()
  },
}

const STATUS_ROWS: StoryEmbeddingStatusRow[] = [
  {
    storyId: 's-ash',
    title: 'Ash and Ember',
    status: 'active',
    staleTotal: 12,
    settings: { ...STORY_SETTINGS_DEFAULTS },
  },
  {
    storyId: 's-night',
    title: 'The Long Night',
    status: 'archived',
    staleTotal: 0,
    settings: { ...STORY_SETTINGS_DEFAULTS, embedding_model_id: 'acme/removed-embed' },
  },
]

/** The aggregate under the installed models: a stale story and a broken one at zero. */
export const StatusAggregateRows: Story = {
  args: {
    listInstalled: listing(curated(LIGHTWEIGHT)),
    createDriver: stubDriver,
    listStoryStatus: () => Promise.resolve(STATUS_ROWS),
  },
  play: async () => {
    const ash = await screen.findByTestId('embedding-status-row-s-ash', undefined, DIALOG_WAIT)
    expect(
      within(ash).getByText('12 rows pending re-embed under MiniLM-L6 (lightweight).'),
    ).toBeInTheDocument()
    expect(within(ash).getByText("They embed before their branch's next turn.")).toBeInTheDocument()
    const night = await screen.findByTestId('embedding-status-row-s-night', undefined, DIALOG_WAIT)
    expect(within(night).getByText('Current embedder unavailable.')).toBeInTheDocument()
    expect(
      within(night).getByText("The current embedding model isn't installed on this device."),
    ).toBeInTheDocument()
  },
}

export const StatusAggregateEmpty: Story = {
  args: { listInstalled: listing(curated(LIGHTWEIGHT)), createDriver: stubDriver },
  play: async () => {
    expect(
      await screen.findByText('No stories have pending re-embeds.', undefined, DIALOG_WAIT),
    ).toBeInTheDocument()
  },
}

/** A failed listing: the stale story reads the listing-failed reason, never "not installed". */
export const StatusAggregateListingFailed: Story = {
  args: {
    listInstalled: () => Promise.reject(new Error('disk read failed')),
    createDriver: stubDriver,
    listStoryStatus: () => Promise.resolve(STATUS_ROWS),
  },
  play: async () => {
    const ash = await screen.findByTestId('embedding-status-row-s-ash', undefined, DIALOG_WAIT)
    expect(
      await within(ash).findByText("Couldn't check whether this embedding model is installed."),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("The current embedding model isn't installed on this device."),
    ).toBeNull()
  },
}

/** The read of the stories' status failed: the section says so rather than sitting blank. */
export const StatusAggregateReadFailed: Story = {
  args: {
    listInstalled: listing(curated(LIGHTWEIGHT)),
    createDriver: stubDriver,
    listStoryStatus: () => Promise.reject(new Error('db offline')),
  },
  play: async () => {
    expect(
      await screen.findByText("Couldn't read stories' embedding status.", undefined, DIALOG_WAIT),
    ).toBeInTheDocument()
    expect(screen.queryByText('No stories have pending re-embeds.')).toBeNull()
  },
}

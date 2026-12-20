// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AppSettingsStaleStoreError, type DbCtx } from '@/lib/actions'
import {
  APP_SETTINGS_DEFAULTS,
  STORY_SETTINGS_DEFAULTS,
  storyDefinitionSchema,
  type StoryEmbeddingStatusRow,
} from '@/lib/db'
import {
  __resetRemovalMarksForTest,
  EMBEDDER_CATALOG,
  executionProvidersFor,
  sanitizeModelDirName,
  tryMarkLocalModelForRemoval,
  type CatalogModelEntry,
  type EmbedderTestResult,
  type ExecutionProviderName,
  type InstalledModelInfo,
} from '@/lib/embedder'
import { refreshInstalledModels, setDrainKickSink } from '@/lib/embedder-swap'
import { relativeTimeLabel, t } from '@/lib/i18n'
import {
  currentStoryStore,
  hydrateAppSettings,
  installedModelsStore,
  resetAllStores,
} from '@/lib/stores'
import { toast } from '@/lib/toast'

import type {
  DialogDriver,
  DialogInit,
  DialogResolution,
  ImportBundle,
} from './embedder-download-dialog-machine'
import { EmbeddingModelsPanel, type EmbeddingModelsPanelProps } from './embedding-models-panel'

type EmbedderDefaultsInput = {
  backend: 'local' | 'provider'
  modelId: string | null
  providerId: string | null
}

const setDefaults = vi.hoisted(() =>
  vi.fn<(input: EmbedderDefaultsInput, ctx: DbCtx) => Promise<void>>(async () => {}),
)
vi.mock('@/lib/actions', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  setEmbedderDefaults: setDefaults,
}))

const releasePick = vi.hoisted(() => vi.fn<(handle: string) => Promise<void>>(async () => {}))
// Every shipped catalog default is CPU: a test sets a non-CPU Android default for one entry.
const androidDefault = vi.hoisted(() => ({
  current: null as { modelId: string; ep: ExecutionProviderName } | null,
}))
vi.mock('@/lib/embedder', async (importOriginal) => {
  const actual = await importOriginal<
    Record<string, unknown> & { getCatalogEntry: (id: string) => CatalogModelEntry | undefined }
  >()
  return {
    ...actual,
    releaseImportPick: releasePick,
    getCatalogEntry: (id: string): CatalogModelEntry | undefined => {
      const entry = actual.getCatalogEntry(id)
      const over = androidDefault.current
      if (entry === undefined || over?.modelId !== entry.id) return entry
      return { ...entry, default_ep: { ...entry.default_ep, android: over.ep } }
    },
  }
})

vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))
vi.mock('@/components/ui/button', () => ({
  Button: ({
    children,
    onPress,
    disabled,
    accessibilityLabel,
  }: {
    children: ReactNode
    onPress?: () => void
    disabled?: boolean
    accessibilityLabel?: string
  }) => (
    <button type="button" aria-label={accessibilityLabel} disabled={disabled} onClick={onPress}>
      {children}
    </button>
  ),
}))
vi.mock('@/components/ui/tag', () => ({
  Tag: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))
vi.mock('@/components/ui/accordion', () => {
  const Pass = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return {
    Accordion: Pass,
    AccordionItem: Pass,
    AccordionTrigger: Pass,
    AccordionContent: Pass,
  }
})
vi.mock('./remove-local-model-dialog', () => ({ RemoveLocalModelRowMenu: () => null }))
type EpSelectProps = {
  testID?: string
  value: ExecutionProviderName
  options: readonly ExecutionProviderName[]
  disabled?: boolean
  error?: string | null
  onChange: (ep: ExecutionProviderName) => void
}
// One button per option, each disabled with the select; the value and any error as text.
vi.mock('./execution-provider-select', () => ({
  ExecutionProviderSelect: ({
    testID,
    value,
    options,
    disabled,
    error,
    onChange,
  }: EpSelectProps) => (
    <div data-testid={testID} data-value={value}>
      {options.map((ep) => (
        <button
          key={ep}
          type="button"
          aria-label={`ep ${ep}`}
          disabled={disabled}
          onClick={() => onChange(ep)}
        >
          {ep}
        </button>
      ))}
      {error != null ? <span>{error}</span> : null}
    </div>
  ),
}))

type MenuOption = { key: string; label: string; onPress?: () => void }
// The menu's options as plain buttons, each disabled with the menu.
vi.mock('./importer-menu', () => ({
  ImporterMenu: ({ options, disabled }: { options: readonly MenuOption[]; disabled?: boolean }) => (
    <div>
      {options.map((option) => (
        <button key={option.key} type="button" disabled={disabled} onClick={option.onPress}>
          {option.label}
        </button>
      ))}
    </div>
  ),
}))

type PickerProps = {
  open: boolean
  entries: readonly CatalogModelEntry[]
  getDisabled: boolean
  onGet: (entry: CatalogModelEntry) => void
}
vi.mock('./curated-model-picker', () => ({
  CuratedModelPicker: ({ open, entries, getDisabled, onGet }: PickerProps) =>
    open ? (
      <div>
        {entries.map((entry) => (
          <button
            key={entry.id}
            type="button"
            aria-label={`get ${entry.id}`}
            disabled={getDisabled}
            onClick={() => onGet(entry)}
          >
            get
          </button>
        ))}
      </div>
    ) : null,
}))

type FakeDialogProps = {
  open: boolean
  init: DialogInit
  onResolve: (result: DialogResolution) => void
  onCommitted?: (modelId: string) => void
  onOpenChange: (open: boolean) => void
  findCollision?: (id: string) => { kind: string } | null
  executionProviders?: readonly ExecutionProviderName[]
}
// The props of the dialog's latest render.
const dialogProps = vi.hoisted(() => ({ current: null as FakeDialogProps | null }))
// Resolves the ways the real dialog does. It shows the init it mounted with: an instance reused
// for a later open would keep showing the earlier one.
vi.mock('./embedder-download-dialog', async () => {
  const { useState } = await import('react')
  const META = { displayName: 'x', source: 'x', revision: 'r', sizeBytes: 1, fileCount: 4 }
  function FakeDownloadDialog(props: FakeDialogProps) {
    const { open, init, onResolve, onCommitted, onOpenChange, findCollision } = props
    dialogProps.current = props
    const [mountedWith] = useState(init)
    if (!open) return null
    const modelId =
      mountedWith.kind === 'catalog'
        ? mountedWith.entry.id
        : mountedWith.kind === 'hf-id'
          ? 'acme/hf-embed'
          : 'acme/imported'
    const end = (result: DialogResolution) => {
      onResolve(result)
      onOpenChange(false)
    }
    return (
      <div data-testid={`download-dialog-${mountedWith.kind}`} data-model={modelId}>
        <span data-testid="collision-probe">
          {findCollision?.('xenova/all-minilm-l6-v2')?.kind ?? 'none'}
        </span>
        <button
          type="button"
          onClick={() => {
            onCommitted?.(modelId)
            onResolve({ kind: 'installed', modelId, meta: META })
          }}
        >
          complete-install
        </button>
        <button type="button" onClick={() => end({ kind: 'cancelled' })}>
          cancel-install
        </button>
        <button
          type="button"
          onClick={() =>
            end({
              kind: 'error',
              reason: { kind: 'persist-failed', message: 'disk full', filesRemoved: true },
            })
          }
        >
          fail-install
        </button>
        <button
          type="button"
          onClick={() => end({ kind: 'use-curated', catalogId: 'Xenova/all-MiniLM-L6-v2' })}
        >
          use-curated
        </button>
      </div>
    )
  }
  return { EmbedderDownloadDialog: FakeDownloadDialog }
})

const surfaceNavigate = vi.hoisted(() => vi.fn<(path: string) => void>())
vi.mock('@/hooks/use-surface-navigate', () => ({ useSurfaceNavigate: () => surfaceNavigate }))

// App Settings' route focus, driven by the tests; focused until a test blurs it.
const routeFocus = vi.hoisted(() => {
  let focused = true
  const listeners = new Set<() => void>()
  return {
    read: () => focused,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    set: (next: boolean) => {
      focused = next
      for (const listener of listeners) listener()
    },
  }
})
vi.mock('@/hooks/use-is-route-focused', async () => {
  const { useSyncExternalStore } = await import('react')
  return {
    useIsRouteFocused: () =>
      useSyncExternalStore(routeFocus.subscribe, routeFocus.read, routeFocus.read),
  }
})

const [LIGHTWEIGHT, MULTILINGUAL] = EMBEDDER_CATALOG.models

const never = () => new Promise<never>(() => {})
const STUB_DRIVER: DialogDriver = {
  fetchModelCard: never,
  resolveHfModel: never,
  downloadFile: never,
  computeSha256: never,
  cancelDownload: () => Promise.resolve(),
  stageImport: never,
  cancelStage: () => Promise.resolve(),
  writeRuntimeEp: never,
  smokeTestEmbed: never,
  persistInstall: never,
  deletePartial: never,
}

const PICKED: ImportBundle = {
  handle: 'pick-1',
  files: [
    { name: 'model_quantized.onnx', sizeBytes: 23_000_000 },
    { name: 'config.json', sizeBytes: 650 },
    { name: 'tokenizer.json', sizeBytes: 711_000 },
    { name: 'tokenizer_config.json', sizeBytes: 366 },
  ],
}

const DEFINITION = storyDefinitionSchema.parse({
  mode: 'adventure',
  narration: 'first',
  genre: { label: 'Fantasy', promptBody: 'high fantasy' },
  tone: { label: 'Wry', promptBody: 'wry' },
  setting: 'A keep on a hill.',
  calendarSystemId: 'gregorian',
  worldTimeOrigin: { year: 0 },
})

// LIGHTWEIGHT's folder with a manifest that won't parse, listed by its derived, lowercased id.
const CORRUPT_LIGHTWEIGHT: InstalledModelInfo = {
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

const noneInstalled = vi.fn(async (): Promise<InstalledModelInfo[]> => [])
const pickFiles = vi.fn(async (): Promise<ImportBundle | null> => PICKED)
const noStoryStatus = vi.fn(async (): Promise<StoryEmbeddingStatusRow[]> => [])
const kicks: string[] = []

async function seed(over: {
  embeddingModelId: string | null
  embeddingBackend: 'local' | 'provider'
}) {
  const result = await hydrateAppSettings(async () => ({
    ...APP_SETTINGS_DEFAULTS,
    embeddingModelId: over.embeddingModelId,
    defaultStorySettings: {
      ...APP_SETTINGS_DEFAULTS.defaultStorySettings,
      embeddingBackend: over.embeddingBackend,
    },
  }))
  if (result.status !== 'ok') throw new Error(`App settings seed rejected: ${result.error}`)
}

function openStory(storyId: string): void {
  currentStoryStore.set({
    storyId,
    branchId: `${storyId}-main`,
    definition: DEFINITION,
    settings: STORY_SETTINGS_DEFAULTS,
  })
}

function panel(props: Partial<EmbeddingModelsPanelProps> = {}) {
  return (
    <EmbeddingModelsPanel
      listInstalled={noneInstalled}
      createDriver={() => STUB_DRIVER}
      pickImportFiles={pickFiles}
      listStoryStatus={noStoryStatus}
      {...props}
    />
  )
}

function renderPanel(props: Partial<EmbeddingModelsPanelProps> = {}) {
  return render(panel(props))
}

/** A lister whose scan lands, or fails, when the test says. */
function heldLister() {
  let settle: { land: (models: InstalledModelInfo[]) => void; fail: (error: Error) => void } = {
    land: () => {},
    fail: () => {},
  }
  const listInstalled = vi.fn(
    () =>
      new Promise<InstalledModelInfo[]>((resolve, reject) => {
        settle = { land: resolve, fail: reject }
      }),
  )
  return {
    listInstalled,
    land: (models: InstalledModelInfo[]) =>
      act(async () => {
        settle.land(models)
        await Promise.resolve()
      }),
  }
}

function testedRow(entry: CatalogModelEntry, at: number): InstalledModelInfo {
  return {
    id: entry.id,
    dirName: sanitizeModelDirName(entry.id),
    sizeBytes: entry.size_bytes,
    corruptMeta: false,
    source: 'catalog',
    installedAt: at,
    dim: entry.dim,
    files: Object.keys(entry.files),
    missingFiles: [],
    lastTest: { at, ok: true },
  }
}

type AddKey = 'addCurated' | 'addHfId' | 'addImport'
const ADD_KEYS = ['addCurated', 'addHfId', 'addImport'] as const

const addOption = (key: AddKey) =>
  screen.getByRole<HTMLButtonElement>('button', { name: t(`settings:embedding.${key}` as const) })

async function whenAddReady(key: AddKey = 'addHfId'): Promise<HTMLButtonElement> {
  await waitFor(() => expect(addOption(key).disabled).toBe(false))
  return addOption(key)
}

type InstallPath = 'catalog' | 'hf-id' | 'import'

/** Opens a path's dialog from `+ Add model`; the curated path takes LIGHTWEIGHT's `Get`. */
async function openDialogVia(path: InstallPath): Promise<HTMLElement> {
  if (path === 'catalog') {
    fireEvent.click(await whenAddReady('addCurated'))
    fireEvent.click(screen.getByRole('button', { name: `get ${LIGHTWEIGHT.id}` }))
  } else {
    fireEvent.click(await whenAddReady(path === 'hf-id' ? 'addHfId' : 'addImport'))
  }
  return screen.findByTestId(`download-dialog-${path}`)
}

async function installVia(path: InstallPath): Promise<void> {
  const dialog = await openDialogVia(path)
  fireEvent.click(within(dialog).getByRole('button', { name: 'complete-install' }))
}

const testButton = (entry: CatalogModelEntry) =>
  screen.findByRole<HTMLButtonElement>('button', {
    name: t('settings:embedding.testA11y', { model: entry.displayName }),
  })

beforeEach(() => {
  resetAllStores()
  __resetRemovalMarksForTest()
  setDefaults.mockClear()
  releasePick.mockClear()
  noneInstalled.mockClear()
  pickFiles.mockClear()
  noStoryStatus.mockClear()
  surfaceNavigate.mockClear()
  routeFocus.set(true)
  androidDefault.current = null
  dialogProps.current = null
  kicks.length = 0
  setDrainKickSink((storyId) => {
    kicks.push(storyId)
  })
})

afterEach(() => {
  cleanup()
  setDrainKickSink(null)
})

describe('EmbeddingModelsPanel — adoption after an install', () => {
  it('adopts a curated install into an empty local default and refreshes the inventory', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    renderPanel()
    await whenAddReady()
    const listedBefore = noneInstalled.mock.calls.length

    await installVia('catalog')

    expect(setDefaults).toHaveBeenCalledTimes(1)
    expect(setDefaults).toHaveBeenCalledWith(
      { backend: 'local', modelId: LIGHTWEIGHT.id, providerId: null },
      expect.anything(),
    )
    await waitFor(() => expect(noneInstalled.mock.calls.length).toBe(listedBefore + 1))
  })

  it('adopts an HF-id install under the id its dialog resolved', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    renderPanel()

    await installVia('hf-id')

    expect(setDefaults).toHaveBeenCalledWith(
      { backend: 'local', modelId: 'acme/hf-embed', providerId: null },
      expect.anything(),
    )
  })

  it('writes nothing under a provider backend', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'provider' })
    renderPanel()

    await installVia('catalog')

    expect(setDefaults).not.toHaveBeenCalled()
  })

  it('writes nothing over a local default already set', async () => {
    await seed({ embeddingModelId: MULTILINGUAL.id, embeddingBackend: 'local' })
    renderPanel()

    await installVia('catalog')

    expect(setDefaults).not.toHaveBeenCalled()
  })

  it('adopts and kicks for a commit that lands after App Settings closed', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    openStory('story-open')
    const { unmount } = renderPanel()
    await openDialogVia('catalog')
    const onCommitted = dialogProps.current?.onCommitted
    if (onCommitted === undefined) throw new Error('The panel must hand the dialog onCommitted')

    unmount()
    onCommitted(LIGHTWEIGHT.id)

    expect(setDefaults).toHaveBeenCalledWith(
      { backend: 'local', modelId: LIGHTWEIGHT.id, providerId: null },
      expect.anything(),
    )
    expect(kicks).toEqual(['story-open'])
  })

  it('reads the default live when the commit lands, not as it was when the dialog opened', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    const { unmount } = renderPanel()
    await openDialogVia('catalog')
    const onCommitted = dialogProps.current?.onCommitted
    if (onCommitted === undefined) throw new Error('The panel must hand the dialog onCommitted')
    unmount()
    await seed({ embeddingModelId: MULTILINGUAL.id, embeddingBackend: 'local' })

    onCommitted(LIGHTWEIGHT.id)

    expect(setDefaults).not.toHaveBeenCalled()
  })

  it.each([
    ['fails', new Error('SQLITE_BUSY'), 'error', 'settings:save.failed'],
    [
      'lands with a stale store',
      new AppSettingsStaleStoreError(),
      'warning',
      'settings:save.stale',
    ],
  ] as const)('toasts an adoption that %s', async (_case, thrown, level, key) => {
    const shown = vi.spyOn(toast, level).mockReturnValue('')
    setDefaults.mockRejectedValueOnce(thrown)
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    renderPanel()

    await installVia('catalog')

    await waitFor(() => expect(shown).toHaveBeenCalledWith(t(key)))
    shown.mockRestore()
  })
})

describe('EmbeddingModelsPanel — the drain kick', () => {
  it.each(['catalog', 'hf-id', 'import'] as const)(
    'an install on the %s path kicks the open story once and refreshes',
    async (path) => {
      await seed({ embeddingModelId: null, embeddingBackend: 'local' })
      openStory('story-open')
      renderPanel()
      const dialog = await openDialogVia(path)
      const listedBefore = noneInstalled.mock.calls.length

      fireEvent.click(within(dialog).getByRole('button', { name: 'complete-install' }))

      await waitFor(() => expect(noneInstalled.mock.calls.length).toBe(listedBefore + 1))
      expect(kicks).toEqual(['story-open'])
      expect(screen.queryByTestId(`download-dialog-${path}`)).toBeNull()
    },
  )

  it('a successful Test embedder kicks the open story once and refreshes', async () => {
    await seed({ embeddingModelId: LIGHTWEIGHT.id, embeddingBackend: 'local' })
    openStory('story-open')
    const listInstalled = vi.fn(
      async (): Promise<InstalledModelInfo[]> => [testedRow(LIGHTWEIGHT, Date.now())],
    )
    const runTest = vi.fn(
      async (): Promise<EmbedderTestResult> => ({ ok: true, dim: LIGHTWEIGHT.dim, ms: 1 }),
    )
    renderPanel({ listInstalled, runTest })
    const test = await testButton(LIGHTWEIGHT)
    const listedBefore = listInstalled.mock.calls.length

    fireEvent.click(test)

    await waitFor(() => expect(listInstalled.mock.calls.length).toBe(listedBefore + 1))
    expect(kicks).toEqual(['story-open'])
  })

  it('a failed Test embedder kicks nothing', async () => {
    await seed({ embeddingModelId: LIGHTWEIGHT.id, embeddingBackend: 'local' })
    openStory('story-open')
    const listInstalled = vi.fn(
      async (): Promise<InstalledModelInfo[]> => [testedRow(LIGHTWEIGHT, Date.now())],
    )
    const runTest = vi.fn(
      async (): Promise<EmbedderTestResult> => ({
        ok: false,
        kind: 'call',
        message: 'embed failed',
      }),
    )
    renderPanel({ listInstalled, runTest })
    const test = await testButton(LIGHTWEIGHT)
    const listedBefore = listInstalled.mock.calls.length

    fireEvent.click(test)

    // Positive control: the failed test settled and refreshed the listing.
    await waitFor(() => expect(listInstalled.mock.calls.length).toBe(listedBefore + 1))
    expect(kicks).toEqual([])
  })

  it('a Test embedder refused under the removal mark kicks nothing', async () => {
    await seed({ embeddingModelId: LIGHTWEIGHT.id, embeddingBackend: 'local' })
    openStory('story-open')
    const listInstalled = vi.fn(
      async (): Promise<InstalledModelInfo[]> => [testedRow(LIGHTWEIGHT, Date.now())],
    )
    // The default runTest: testInstalledModel takes the model's hold, which the mark refuses.
    renderPanel({ listInstalled })
    const test = await testButton(LIGHTWEIGHT)
    const mark = tryMarkLocalModelForRemoval(LIGHTWEIGHT.id)
    if (!mark.ok) throw new Error(`The mark should be free, got ${mark.reason}`)
    const listedBefore = listInstalled.mock.calls.length

    fireEvent.click(test)

    // Positive control: the refused test settled and refreshed the listing.
    await waitFor(() => expect(listInstalled.mock.calls.length).toBe(listedBefore + 1))
    expect(kicks).toEqual([])
  })

  it('a cancelled dialog kicks nothing, adopts nothing and refreshes nothing', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    openStory('story-open')
    renderPanel()
    const dialog = await openDialogVia('hf-id')
    const listedBefore = noneInstalled.mock.calls.length

    fireEvent.click(within(dialog).getByRole('button', { name: 'cancel-install' }))

    await waitFor(() => expect(screen.queryByTestId('download-dialog-hf-id')).toBeNull())
    expect(noneInstalled.mock.calls.length).toBe(listedBefore)
    expect(kicks).toEqual([])
    expect(setDefaults).not.toHaveBeenCalled()
  })

  it('a failed dialog kicks nothing and adopts nothing, but refreshes', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    openStory('story-open')
    renderPanel()
    const dialog = await openDialogVia('hf-id')
    const listedBefore = noneInstalled.mock.calls.length

    fireEvent.click(within(dialog).getByRole('button', { name: 'fail-install' }))

    await waitFor(() => expect(screen.queryByTestId('download-dialog-hf-id')).toBeNull())
    // A failed commit may have landed before its error reached the panel: the listing must show it.
    await waitFor(() => expect(noneInstalled.mock.calls.length).toBe(listedBefore + 1))
    expect(kicks).toEqual([])
    expect(setDefaults).not.toHaveBeenCalled()
  })

  it('kicks nothing with no story open', async () => {
    await seed({ embeddingModelId: LIGHTWEIGHT.id, embeddingBackend: 'local' })
    const listInstalled = vi.fn(
      async (): Promise<InstalledModelInfo[]> => [testedRow(LIGHTWEIGHT, Date.now())],
    )
    const runTest = vi.fn(
      async (): Promise<EmbedderTestResult> => ({ ok: true, dim: LIGHTWEIGHT.dim, ms: 1 }),
    )
    renderPanel({ listInstalled, runTest })
    const test = await testButton(LIGHTWEIGHT)
    const listedBefore = listInstalled.mock.calls.length

    fireEvent.click(test)
    await waitFor(() => expect(listInstalled.mock.calls.length).toBe(listedBefore + 1))
    await installVia('hf-id')
    await waitFor(() => expect(listInstalled.mock.calls.length).toBe(listedBefore + 2))

    expect(kicks).toEqual([])
  })
})

describe('EmbeddingModelsPanel — + Add model', () => {
  it('offers only the catalog entries not installed', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    const listInstalled = vi.fn(
      async (): Promise<InstalledModelInfo[]> => [testedRow(LIGHTWEIGHT, Date.now())],
    )
    renderPanel({ listInstalled })

    fireEvent.click(await whenAddReady('addCurated'))

    expect(screen.getByRole('button', { name: `get ${MULTILINGUAL.id}` })).toBeTruthy()
    expect(screen.queryByRole('button', { name: `get ${LIGHTWEIGHT.id}` })).toBeNull()
  })

  it("doesn't offer an entry whose folder holds a damaged install", async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    renderPanel({ listInstalled: vi.fn(async () => [CORRUPT_LIGHTWEIGHT]) })

    fireEvent.click(await whenAddReady('addCurated'))

    expect(screen.getByRole('button', { name: `get ${MULTILINGUAL.id}` })).toBeTruthy()
    expect(screen.queryByRole('button', { name: `get ${LIGHTWEIGHT.id}` })).toBeNull()
  })

  it('hands the dialog a collision check over the installed listing', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    renderPanel({
      listInstalled: vi.fn(async () => [testedRow(LIGHTWEIGHT, Date.now())]),
    })

    const dialog = await openDialogVia('hf-id')

    expect(within(dialog).getByTestId('collision-probe').textContent).toBe('installed')
  })

  it('with nothing installed, the collision check still finds the catalog entry', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    renderPanel()

    const dialog = await openDialogVia('hf-id')

    expect(within(dialog).getByTestId('collision-probe').textContent).toBe('catalog')
  })

  it('keeps the collision check on the last ready listing after a refresh fails', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    const listInstalled = vi.fn(
      async (): Promise<InstalledModelInfo[]> => [testedRow(LIGHTWEIGHT, Date.now())],
    )
    renderPanel({ listInstalled })
    const dialog = await openDialogVia('hf-id')

    await act(() => refreshInstalledModels(() => Promise.reject(new Error('disk read failed'))))

    // Positive control: the failed refresh has landed.
    expect(
      await screen.findByText(t('settings:embedding.listFailed', { error: 'disk read failed' })),
    ).toBeTruthy()
    expect(within(dialog).getByTestId('collision-probe').textContent).toBe('installed')
  })

  it('hands every open its own driver', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    const drivers: DialogDriver[] = []
    const createDriver = vi.fn(() => {
      const driver = { ...STUB_DRIVER }
      drivers.push(driver)
      return driver
    })
    renderPanel({ createDriver })
    const first = await openDialogVia('hf-id')
    fireEvent.click(within(first).getByRole('button', { name: 'cancel-install' }))
    await waitFor(() => expect(screen.queryByTestId('download-dialog-hf-id')).toBeNull())

    await openDialogVia('hf-id')

    expect(createDriver).toHaveBeenCalledTimes(2)
    expect(drivers[0]).not.toBe(drivers[1])
  })

  it('use-curated opens a fresh dialog on the curated entry', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    renderPanel()
    const hf = await openDialogVia('hf-id')

    fireEvent.click(within(hf).getByRole('button', { name: 'use-curated' }))

    const curated = await screen.findByTestId('download-dialog-catalog')
    expect(curated.getAttribute('data-model')).toBe(LIGHTWEIGHT.id)
    expect(screen.queryByTestId('download-dialog-hf-id')).toBeNull()
  })

  it('use-curated opens nothing for an entry already installed', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    renderPanel({
      listInstalled: vi.fn(async () => [testedRow(LIGHTWEIGHT, Date.now())]),
    })
    const hf = await openDialogVia('hf-id')

    fireEvent.click(within(hf).getByRole('button', { name: 'use-curated' }))

    await waitFor(() => expect(screen.queryByTestId('download-dialog-hf-id')).toBeNull())
    expect(screen.queryByTestId('download-dialog-catalog')).toBeNull()
  })

  describe('use-curated while an installed-models refresh is pending', () => {
    async function requestCuratedDuringRefresh() {
      await seed({ embeddingModelId: null, embeddingBackend: 'local' })
      const { rerender } = renderPanel()
      const hf = await openDialogVia('hf-id')
      let land: (models: InstalledModelInfo[]) => void = () => {}
      let fail: (error: Error) => void = () => {}
      let refreshed: Promise<void> = Promise.resolve()
      act(() => {
        refreshed = refreshInstalledModels(
          () =>
            new Promise<InstalledModelInfo[]>((resolve, reject) => {
              land = resolve
              fail = reject
            }),
        )
      })

      fireEvent.click(within(hf).getByRole('button', { name: 'use-curated' }))

      await waitFor(() => expect(screen.queryByTestId('download-dialog-hf-id')).toBeNull())
      expect(screen.queryByTestId('download-dialog-catalog')).toBeNull()
      return {
        rerender,
        land: (models: InstalledModelInfo[]) =>
          act(async () => {
            land(models)
            await refreshed
          }),
        fail: (message: string) =>
          act(async () => {
            fail(new Error(message))
            await refreshed
          }),
      }
    }

    it('opens the curated dialog once the refresh lands', async () => {
      const refresh = await requestCuratedDuringRefresh()

      await refresh.land([])

      const curated = await screen.findByTestId('download-dialog-catalog')
      expect(curated.getAttribute('data-model')).toBe(LIGHTWEIGHT.id)
    })

    it('opens nothing when the landed listing has the entry installed', async () => {
      const refresh = await requestCuratedDuringRefresh()

      await refresh.land([testedRow(LIGHTWEIGHT, Date.now())])

      // Positive control: the landed listing shows the install.
      expect(await testButton(LIGHTWEIGHT)).toBeTruthy()
      expect(screen.queryByTestId('download-dialog-catalog')).toBeNull()
    })

    it('says the download did not start when the refresh fails, until a listing lands', async () => {
      const refresh = await requestCuratedDuringRefresh()

      await refresh.fail('disk read failed')

      expect(await screen.findByText(t('settings:embedding.curatedNotStarted'))).toBeTruthy()
      expect(screen.queryByTestId('download-dialog-catalog')).toBeNull()

      fireEvent.click(screen.getByRole('button', { name: t('settings:embedding.listRetry') }))
      await whenAddReady()

      expect(screen.queryByText(t('settings:embedding.curatedNotStarted'))).toBeNull()
      expect(screen.queryByTestId('download-dialog-catalog')).toBeNull()
    })

    it('waits for a refresh begun after a failed listing, then opens', async () => {
      await seed({ embeddingModelId: null, embeddingBackend: 'local' })
      renderPanel()
      const hf = await openDialogVia('hf-id')
      await act(() => refreshInstalledModels(() => Promise.reject(new Error('disk read failed'))))
      expect(
        await screen.findByText(t('settings:embedding.listFailed', { error: 'disk read failed' })),
      ).toBeTruthy()
      let land: (models: InstalledModelInfo[]) => void = () => {}
      let refreshed: Promise<void> = Promise.resolve()
      act(() => {
        refreshed = refreshInstalledModels(
          () =>
            new Promise<InstalledModelInfo[]>((resolve) => {
              land = resolve
            }),
        )
      })

      fireEvent.click(within(hf).getByRole('button', { name: 'use-curated' }))

      await waitFor(() => expect(screen.queryByTestId('download-dialog-hf-id')).toBeNull())
      expect(screen.queryByText(t('settings:embedding.curatedNotStarted'))).toBeNull()
      expect(screen.queryByTestId('download-dialog-catalog')).toBeNull()

      await act(async () => {
        land([])
        await refreshed
      })

      const curated = await screen.findByTestId('download-dialog-catalog')
      expect(curated.getAttribute('data-model')).toBe(LIGHTWEIGHT.id)
    })

    it('waits while App Settings is covered, then opens on its return', async () => {
      const refresh = await requestCuratedDuringRefresh()
      act(() => routeFocus.set(false))

      await refresh.land([])

      // Positive control: the listing has landed.
      await whenAddReady()
      expect(screen.queryByTestId('download-dialog-catalog')).toBeNull()

      act(() => routeFocus.set(true))

      const curated = await screen.findByTestId('download-dialog-catalog')
      expect(curated.getAttribute('data-model')).toBe(LIGHTWEIGHT.id)
    })

    // The panel's own mount effect begins that refresh after the render that read the listing ready.
    it('waits for a refresh begun in the commit that returns focus', async () => {
      const refresh = await requestCuratedDuringRefresh()
      act(() => routeFocus.set(false))
      await refresh.land([])
      await whenAddReady()
      const rescan = heldLister()

      act(() => {
        routeFocus.set(true)
        refresh.rerender(panel({ listInstalled: rescan.listInstalled }))
      })

      // Positive control: the refresh began in that commit.
      expect(rescan.listInstalled).toHaveBeenCalledTimes(1)
      expect(screen.queryByTestId('download-dialog-catalog')).toBeNull()

      await rescan.land([])

      const curated = await screen.findByTestId('download-dialog-catalog')
      expect(curated.getAttribute('data-model')).toBe(LIGHTWEIGHT.id)
    })

    it('waits for a refresh begun in the commit of the request, past a failed listing', async () => {
      await seed({ embeddingModelId: null, embeddingBackend: 'local' })
      const { rerender } = renderPanel()
      const hf = await openDialogVia('hf-id')
      await act(() => refreshInstalledModels(() => Promise.reject(new Error('disk read failed'))))
      expect(
        await screen.findByText(t('settings:embedding.listFailed', { error: 'disk read failed' })),
      ).toBeTruthy()
      const rescan = heldLister()

      act(() => {
        fireEvent.click(within(hf).getByRole('button', { name: 'use-curated' }))
        rerender(panel({ listInstalled: rescan.listInstalled }))
      })

      // Positive control: the refresh began in that commit.
      expect(rescan.listInstalled).toHaveBeenCalledTimes(1)
      expect(screen.queryByText(t('settings:embedding.curatedNotStarted'))).toBeNull()

      await rescan.land([])

      const curated = await screen.findByTestId('download-dialog-catalog')
      expect(curated.getAttribute('data-model')).toBe(LIGHTWEIGHT.id)
    })
  })

  it.each(['complete-install', 'cancel-install'])(
    'releases the import pick once when its dialog ends with %s',
    async (button) => {
      await seed({ embeddingModelId: null, embeddingBackend: 'local' })
      renderPanel()
      const dialog = await openDialogVia('import')
      expect(pickFiles).toHaveBeenCalledTimes(1)
      expect(releasePick).not.toHaveBeenCalled()

      fireEvent.click(within(dialog).getByRole('button', { name: button }))

      await waitFor(() => expect(releasePick).toHaveBeenCalledWith('pick-1'))
      expect(releasePick).toHaveBeenCalledTimes(1)
    },
  )

  it("releases an open import dialog's pick when the panel unmounts", async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    const { unmount } = renderPanel()
    await openDialogVia('import')
    expect(releasePick).not.toHaveBeenCalled()

    unmount()

    await waitFor(() => expect(releasePick).toHaveBeenCalledWith('pick-1'))
    expect(releasePick).toHaveBeenCalledTimes(1)
  })

  it('opens nothing for a cancelled pick', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    pickFiles.mockResolvedValueOnce(null)
    renderPanel()

    fireEvent.click(await whenAddReady('addImport'))

    // Positive control: the pick settled (the menu re-enables once it has).
    await waitFor(() => expect(pickFiles).toHaveBeenCalledTimes(1))
    await whenAddReady('addImport')
    expect(screen.queryByTestId('download-dialog-import')).toBeNull()
  })

  it('shows a failed pick under the menu', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    pickFiles.mockRejectedValueOnce(new Error('dialog unavailable'))
    renderPanel()

    fireEvent.click(await whenAddReady('addImport'))

    expect(
      await screen.findByText(t('settings:embedding.pickFailed', { error: 'dialog unavailable' })),
    ).toBeTruthy()
    expect(screen.queryByTestId('download-dialog-import')).toBeNull()
  })

  it('starts nothing while an installed-models refresh is pending', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    renderPanel()
    fireEvent.click(await whenAddReady('addCurated'))
    const get = screen.getByRole<HTMLButtonElement>('button', { name: `get ${LIGHTWEIGHT.id}` })
    expect(get.disabled).toBe(false)

    let land: (models: InstalledModelInfo[]) => void = () => {}
    let refreshed: Promise<void> = Promise.resolve()
    act(() => {
      refreshed = refreshInstalledModels(
        () =>
          new Promise<InstalledModelInfo[]>((resolve) => {
            land = resolve
          }),
      )
    })

    expect(get.disabled).toBe(true)
    for (const key of ADD_KEYS) expect(addOption(key).disabled).toBe(true)

    await act(async () => {
      land([])
      await refreshed
    })

    expect(get.disabled).toBe(false)
    for (const key of ADD_KEYS) expect(addOption(key).disabled).toBe(false)
  })

  it("disables an open picker's Get once a refresh fails", async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    renderPanel()
    fireEvent.click(await whenAddReady('addCurated'))
    const get = screen.getByRole<HTMLButtonElement>('button', { name: `get ${LIGHTWEIGHT.id}` })
    expect(get.disabled).toBe(false)

    await act(() => refreshInstalledModels(() => Promise.reject(new Error('disk read failed'))))

    // Positive control: the failed refresh has landed.
    expect(
      await screen.findByText(t('settings:embedding.listFailed', { error: 'disk read failed' })),
    ).toBeTruthy()
    expect(get.disabled).toBe(true)
  })

  it('offers an entry again once its removal mark clears, though the listing is unchanged', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    const at = Date.UTC(2026, 5, 1)
    renderPanel({
      listInstalled: vi.fn(async () => [testedRow(LIGHTWEIGHT, at), testedRow(MULTILINGUAL, at)]),
    })
    fireEvent.click(await whenAddReady('addCurated'))
    expect(screen.queryByRole('button', { name: `get ${LIGHTWEIGHT.id}` })).toBeNull()
    const mark = tryMarkLocalModelForRemoval(LIGHTWEIGHT.id)
    if (!mark.ok) throw new Error(`The mark should be free, got ${mark.reason}`)

    // A refresh lands while the remove holds the mark; the remove's own refresh lands the same.
    await act(() => refreshInstalledModels(async () => [testedRow(MULTILINGUAL, at)]))
    expect(screen.queryByTestId(`embedding-model-row-${LIGHTWEIGHT.id}`)).toBeNull()
    expect(screen.queryByRole('button', { name: `get ${LIGHTWEIGHT.id}` })).toBeNull()
    mark.release()
    await act(() => refreshInstalledModels(async () => [testedRow(MULTILINGUAL, at)]))

    expect(screen.getByRole('button', { name: `get ${LIGHTWEIGHT.id}` })).toBeTruthy()
    expect(screen.queryByRole('button', { name: `get ${MULTILINGUAL.id}` })).toBeNull()
  })

  it("hands the dialog the panel's platform's providers", async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    renderPanel({ platformKey: 'android' })

    await openDialogVia('hf-id')

    expect(dialogProps.current?.executionProviders).toEqual(executionProvidersFor('android'))
  })

  it("keeps the dialog's collision check one function, answering from the newest listing", async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    renderPanel()
    await openDialogVia('hf-id')
    const findCollision = dialogProps.current?.findCollision
    if (findCollision === undefined) throw new Error('The panel hands the dialog a collision check')
    expect(findCollision('acme/tiny-embed')).toBeNull()

    await act(() => refreshInstalledModels(async () => [hfRow('acme/tiny-embed')]))

    // Positive control: the new listing has landed.
    expect(await screen.findByTestId('embedding-model-row-acme/tiny-embed')).toBeTruthy()
    expect(dialogProps.current?.findCollision).toBe(findCollision)
    expect(findCollision('acme/tiny-embed')).toEqual({ kind: 'installed' })
  })

  it('keeps an open download dialog mounted when a refresh fails', async () => {
    await seed({ embeddingModelId: MULTILINGUAL.id, embeddingBackend: 'local' })
    const listInstalled = vi.fn(
      async (): Promise<InstalledModelInfo[]> => [testedRow(MULTILINGUAL, Date.now())],
    )
    let finishTest: (result: EmbedderTestResult) => void = () => {}
    const runTest = vi.fn(
      () =>
        new Promise<EmbedderTestResult>((resolve) => {
          finishTest = resolve
        }),
    )
    renderPanel({ listInstalled, runTest })

    // The installed model's Test is still running when Get opens the other model's dialog.
    fireEvent.click(await testButton(MULTILINGUAL))
    await openDialogVia('catalog')

    listInstalled.mockRejectedValue(new Error('disk read failed'))
    finishTest({ ok: true, dim: MULTILINGUAL.dim, ms: 1 })

    // Positive control: the Test's refresh has failed and landed.
    expect(
      await screen.findByText(t('settings:embedding.listFailed', { error: 'disk read failed' })),
    ).toBeTruthy()
    expect(screen.getByTestId('download-dialog-catalog')).toBeTruthy()
  })

  it('starts nothing from a failed listing until a refresh lands', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    const listInstalled = vi.fn(async (): Promise<InstalledModelInfo[]> => [])
    renderPanel({ listInstalled })

    // LIGHTWEIGHT installs, but the refresh after it fails: the last ready listing still lacks it.
    const dialog = await openDialogVia('catalog')
    listInstalled.mockRejectedValue(new Error('disk read failed'))
    fireEvent.click(within(dialog).getByRole('button', { name: 'complete-install' }))
    expect(
      await screen.findByText(t('settings:embedding.listFailed', { error: 'disk read failed' })),
    ).toBeTruthy()

    for (const key of ADD_KEYS) expect(addOption(key).disabled).toBe(true)

    listInstalled.mockResolvedValue([testedRow(LIGHTWEIGHT, Date.now())])
    fireEvent.click(screen.getByRole('button', { name: t('settings:embedding.listRetry') }))
    fireEvent.click(await whenAddReady('addCurated'))

    expect(screen.queryByRole('button', { name: `get ${LIGHTWEIGHT.id}` })).toBeNull()
    expect(screen.getByRole('button', { name: `get ${MULTILINGUAL.id}` })).toBeTruthy()
  })
})

const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS

const lastTestedLabel = (at: number, nowMs: number) =>
  t('settings:embedding.lastTested', { time: relativeTimeLabel(at, nowMs) })

describe('EmbeddingModelsPanel — last tested labels', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('reads every row against a clock taken when the listing changes', async () => {
    const mountedAt = Date.UTC(2026, 5, 1, 12, 0)
    const testedAt = mountedAt - 2 * HOUR_MS
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(mountedAt)
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    const listInstalled = vi.fn(
      async (): Promise<InstalledModelInfo[]> => [
        testedRow(LIGHTWEIGHT, testedAt),
        testedRow(MULTILINGUAL, testedAt),
      ],
    )
    const runTest = vi.fn(
      async (): Promise<EmbedderTestResult> => ({ ok: true, dim: MULTILINGUAL.dim, ms: 1 }),
    )
    renderPanel({ listInstalled, runTest })
    const untouched = await screen.findByTestId(`embedding-model-row-${LIGHTWEIGHT.id}`)
    expect(within(untouched).getByText(lastTestedLabel(testedAt, mountedAt))).toBeTruthy()

    // The other row's Test lands days later; its refresh must re-clock the row left alone too.
    const refreshedAt = mountedAt + 3 * DAY_MS
    vi.setSystemTime(refreshedAt)
    listInstalled.mockImplementation(async () => [
      testedRow(LIGHTWEIGHT, testedAt),
      testedRow(MULTILINGUAL, refreshedAt),
    ])
    fireEvent.click(
      screen.getByRole('button', {
        name: t('settings:embedding.testA11y', { model: MULTILINGUAL.displayName }),
      }),
    )

    // Positive control: the tested row's fresh outcome shows the refreshed listing has landed.
    const tested = screen.getByTestId(`embedding-model-row-${MULTILINGUAL.id}`)
    expect(await within(tested).findByText(lastTestedLabel(refreshedAt, refreshedAt))).toBeTruthy()
    expect(within(untouched).getByText(lastTestedLabel(testedAt, refreshedAt))).toBeTruthy()
  })
})

const AT = Date.UTC(2026, 5, 1, 12, 0)

const ASH_ROW: StoryEmbeddingStatusRow = {
  storyId: 's-ash',
  title: 'Ash and Ember',
  status: 'active',
  staleTotal: 3,
  settings: { ...STORY_SETTINGS_DEFAULTS },
}

function hfRow(id: string): InstalledModelInfo {
  return {
    id,
    dirName: sanitizeModelDirName(id),
    sizeBytes: 90_000_000,
    corruptMeta: false,
    source: 'hf-id',
    installedAt: AT,
    dim: 384,
    files: ['model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json'],
    missingFiles: [],
  }
}

describe('EmbeddingModelsPanel — the cross-story aggregate', () => {
  it("Open story settings navigates to that story's Memory tab", async () => {
    await seed({ embeddingModelId: LIGHTWEIGHT.id, embeddingBackend: 'local' })
    renderPanel({
      listInstalled: vi.fn(async () => [testedRow(LIGHTWEIGHT, AT)]),
      listStoryStatus: vi.fn(async () => [ASH_ROW]),
    })

    fireEvent.click(
      await screen.findByRole('button', {
        name: t('settings:embedding.status.openStorySettingsA11y', { title: 'Ash and Ember' }),
      }),
    )

    expect(surfaceNavigate).toHaveBeenCalledWith('/story-settings/s-ash?tab=memory')
  })

  it('re-reads when an install changes the installed listing', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    const listInstalled = vi.fn(async (): Promise<InstalledModelInfo[]> => [])
    const listStatus = vi.fn(async (): Promise<StoryEmbeddingStatusRow[]> => [])
    renderPanel({ listInstalled, listStoryStatus: listStatus })
    await whenAddReady()
    const readsBefore = listStatus.mock.calls.length

    listInstalled.mockResolvedValue([hfRow('acme/hf-embed')])
    await installVia('hf-id')

    await waitFor(() => expect(listStatus.mock.calls.length).toBe(readsBefore + 1))
  })

  it('re-reads when an EP change or a removal replaces the listing', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    const row = testedRow(LIGHTWEIGHT, AT)
    const listStatus = vi.fn(async (): Promise<StoryEmbeddingStatusRow[]> => [])
    renderPanel({ listInstalled: vi.fn(async () => [row]), listStoryStatus: listStatus })
    await whenAddReady()
    const readsBefore = listStatus.mock.calls.length

    await act(async () => {
      await refreshInstalledModels(async () => [
        { ...row, runtimeEp: { ep: 'xnnpack', source: 'user' } },
      ])
    })
    expect(listStatus.mock.calls.length).toBe(readsBefore + 1)

    await act(async () => {
      await refreshInstalledModels(async () => [])
    })
    expect(listStatus.mock.calls.length).toBe(readsBefore + 2)
  })

  it("doesn't re-read for a refresh that lands the same listing", async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    const listStatus = vi.fn(async (): Promise<StoryEmbeddingStatusRow[]> => [])
    renderPanel({
      listInstalled: vi.fn(async () => [testedRow(LIGHTWEIGHT, AT)]),
      listStoryStatus: listStatus,
    })
    await whenAddReady()
    const readsBefore = listStatus.mock.calls.length

    await act(async () => {
      await refreshInstalledModels(async () => [testedRow(LIGHTWEIGHT, AT)])
    })

    expect(listStatus.mock.calls.length).toBe(readsBefore)
  })

  it('re-reads when App Settings regains focus, not when it loses it', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    const listStatus = vi.fn(async (): Promise<StoryEmbeddingStatusRow[]> => [])
    renderPanel({ listStoryStatus: listStatus })
    await whenAddReady()
    const readsBefore = listStatus.mock.calls.length

    act(() => routeFocus.set(false))
    expect(listStatus.mock.calls.length).toBe(readsBefore)

    act(() => routeFocus.set(true))
    expect(listStatus.mock.calls.length).toBe(readsBefore + 1)
  })

  it('keeps the rows it has when a later read fails', async () => {
    await seed({ embeddingModelId: LIGHTWEIGHT.id, embeddingBackend: 'local' })
    const listStatus = vi
      .fn<() => Promise<StoryEmbeddingStatusRow[]>>()
      .mockResolvedValueOnce([ASH_ROW])
      .mockRejectedValue(new Error('db offline'))
    renderPanel({
      listInstalled: vi.fn(async () => [testedRow(LIGHTWEIGHT, AT)]),
      listStoryStatus: listStatus,
    })
    expect(await screen.findByText('Ash and Ember')).toBeTruthy()
    await whenAddReady()
    const readsBefore = listStatus.mock.calls.length

    act(() => routeFocus.set(false))
    act(() => routeFocus.set(true))
    await waitFor(() => expect(listStatus.mock.calls.length).toBe(readsBefore + 1))
    await act(async () => {})

    expect(screen.getByText('Ash and Ember')).toBeTruthy()
    expect(screen.getByText(t('settings:embedding.status.readFailed'))).toBeTruthy()
  })

  it('says the read failed when the first read does, and clears it once a read lands', async () => {
    await seed({ embeddingModelId: LIGHTWEIGHT.id, embeddingBackend: 'local' })
    const listStatus = vi
      .fn<() => Promise<StoryEmbeddingStatusRow[]>>()
      .mockRejectedValue(new Error('db offline'))
    renderPanel({
      listInstalled: vi.fn(async () => [testedRow(LIGHTWEIGHT, AT)]),
      listStoryStatus: listStatus,
    })

    expect(await screen.findByText(t('settings:embedding.status.readFailed'))).toBeTruthy()
    expect(screen.queryByText(t('settings:embedding.status.empty'))).toBeNull()

    await whenAddReady()
    listStatus.mockResolvedValue([ASH_ROW])
    act(() => routeFocus.set(false))
    act(() => routeFocus.set(true))

    expect(await screen.findByText('Ash and Ember')).toBeTruthy()
    expect(screen.queryByText(t('settings:embedding.status.readFailed'))).toBeNull()
  })

  it('hides the empty state when a read fails after an empty one', async () => {
    await seed({ embeddingModelId: LIGHTWEIGHT.id, embeddingBackend: 'local' })
    const listStatus = vi.fn<() => Promise<StoryEmbeddingStatusRow[]>>().mockResolvedValue([])
    renderPanel({
      listInstalled: vi.fn(async () => [testedRow(LIGHTWEIGHT, AT)]),
      listStoryStatus: listStatus,
    })
    expect(await screen.findByText(t('settings:embedding.status.empty'))).toBeTruthy()
    await whenAddReady()
    listStatus.mockRejectedValue(new Error('db offline'))

    act(() => routeFocus.set(false))
    act(() => routeFocus.set(true))

    expect(await screen.findByText(t('settings:embedding.status.readFailed'))).toBeTruthy()
    expect(screen.queryByText(t('settings:embedding.status.empty'))).toBeNull()
  })

  it("doesn't let a superseded read's failure mark the newer rows failed", async () => {
    await seed({ embeddingModelId: LIGHTWEIGHT.id, embeddingBackend: 'local' })
    const failures: ((error: Error) => void)[] = []
    const listStatus = vi
      .fn<() => Promise<StoryEmbeddingStatusRow[]>>()
      .mockImplementationOnce(() => new Promise<never>((_resolve, reject) => failures.push(reject)))
      .mockResolvedValue([ASH_ROW])
    renderPanel({
      listInstalled: vi.fn(async () => [testedRow(LIGHTWEIGHT, AT)]),
      listStoryStatus: listStatus,
    })

    expect(await screen.findByText('Ash and Ember')).toBeTruthy()
    await act(async () => failures[0](new Error('late failure')))

    expect(screen.queryByText(t('settings:embedding.status.readFailed'))).toBeNull()
  })

  it("doesn't let a superseded read's rows replace the newer rows", async () => {
    await seed({ embeddingModelId: LIGHTWEIGHT.id, embeddingBackend: 'local' })
    const settles: ((rows: StoryEmbeddingStatusRow[]) => void)[] = []
    const listStatus = vi
      .fn<() => Promise<StoryEmbeddingStatusRow[]>>()
      .mockImplementationOnce(() => new Promise((resolve) => settles.push(resolve)))
      .mockResolvedValue([ASH_ROW])
    renderPanel({
      listInstalled: vi.fn(async () => [testedRow(LIGHTWEIGHT, AT)]),
      listStoryStatus: listStatus,
    })

    expect(await screen.findByText('Ash and Ember')).toBeTruthy()
    await act(async () => settles[0]([{ ...ASH_ROW, storyId: 's-old', title: 'Old Read' }]))

    expect(screen.getByText('Ash and Ember')).toBeTruthy()
    expect(screen.queryByText('Old Read')).toBeNull()
  })

  it('lists a story whose settings cannot be read, at zero stale rows, with that reason', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    renderPanel({
      listStoryStatus: vi.fn(async () => [
        {
          storyId: 's-odd',
          title: 'Odd at Zero',
          status: 'active' as const,
          staleTotal: 0,
          settings: null,
        },
      ]),
    })

    const odd = await screen.findByTestId('embedding-status-row-s-odd')
    expect(within(odd).getByText(t('settings:embedding.status.unavailable'))).toBeTruthy()
    expect(within(odd).getByText("Its embedding settings can't be read.")).toBeTruthy()
    expect(screen.queryByText(t('settings:embedding.status.empty'))).toBeNull()
  })

  it('gives a local story a reason, not "not installed", once the listing has failed', async () => {
    await seed({ embeddingModelId: LIGHTWEIGHT.id, embeddingBackend: 'local' })
    renderPanel({
      listInstalled: vi.fn(async (): Promise<InstalledModelInfo[]> => {
        throw new Error('scan failed')
      }),
      listStoryStatus: vi.fn(async () => [ASH_ROW]),
    })

    expect(await screen.findByText('Ash and Ember')).toBeTruthy()
    expect(
      screen.getByText("Couldn't check whether this embedding model is installed."),
    ).toBeTruthy()
    expect(screen.queryByText(t('storySettings:memory.reason.modelNotInstalled'))).toBeNull()
  })

  it('reads a retry in flight as waiting, not as a failed listing', async () => {
    await seed({ embeddingModelId: LIGHTWEIGHT.id, embeddingBackend: 'local' })
    const failedLine = "Couldn't check whether this embedding model is installed."
    const listInstalled = vi.fn(async (): Promise<InstalledModelInfo[]> => {
      throw new Error('scan failed')
    })
    renderPanel({ listInstalled, listStoryStatus: vi.fn(async () => [ASH_ROW]) })
    expect(await screen.findByText(failedLine)).toBeTruthy()

    let failRetry: (error: Error) => void = () => {}
    listInstalled.mockImplementation(
      () =>
        new Promise<InstalledModelInfo[]>((_resolve, reject) => {
          failRetry = reject
        }),
    )
    fireEvent.click(screen.getByRole('button', { name: t('settings:embedding.listRetry') }))

    await waitFor(() => {
      const { newest, landed } = installedModelsStore.getRefreshes()
      expect(newest).not.toBe(landed)
    })
    expect(screen.queryByText(failedLine)).toBeNull()
    expect(screen.getByText('Ash and Ember')).toBeTruthy()

    failRetry(new Error('scan failed again'))
    expect(await screen.findByText(failedLine)).toBeTruthy()
  })
})

const epOption = (ep: ExecutionProviderName) =>
  screen.getByRole<HTMLButtonElement>('button', { name: `ep ${ep}` })

const epSelect = (entry: CatalogModelEntry) => screen.findByTestId(`embedding-model-ep-${entry.id}`)

describe("EmbeddingModelsPanel — a row's provider select and Test", () => {
  const listLightweight = () => vi.fn(async () => [testedRow(LIGHTWEIGHT, AT)])

  it("starts from a curated entry's catalog default for the platform", async () => {
    await seed({ embeddingModelId: LIGHTWEIGHT.id, embeddingBackend: 'local' })
    androidDefault.current = { modelId: LIGHTWEIGHT.id, ep: 'nnapi' }

    renderPanel({ listInstalled: listLightweight(), platformKey: 'android' })

    expect((await epSelect(LIGHTWEIGHT)).getAttribute('data-value')).toBe('nnapi')
  })

  // App Settings closed and reopened: the change's smoke test still runs in the runtime.
  it('keeps a provider change guarded across a remount, and shows its refusal there', async () => {
    await seed({ embeddingModelId: LIGHTWEIGHT.id, embeddingBackend: 'local' })
    const refusal = `Can't use ${LIGHTWEIGHT.id}: a remove of this model is under way.`
    let refuse: (error: Error) => void = () => {}
    const setModelEp = vi.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          refuse = reject
        }),
    )
    const props = { listInstalled: listLightweight(), setModelEp, platformKey: 'android' as const }
    const first = renderPanel(props)
    await epSelect(LIGHTWEIGHT)
    fireEvent.click(epOption('nnapi'))
    await waitFor(() => expect(epOption('nnapi').disabled).toBe(true))

    first.unmount()
    renderPanel(props)

    const select = await epSelect(LIGHTWEIGHT)
    expect(select.getAttribute('data-value')).toBe('nnapi')
    expect(epOption('cpu').disabled).toBe(true)
    expect((await testButton(LIGHTWEIGHT)).disabled).toBe(true)

    await act(async () => {
      refuse(new Error(refusal))
    })

    expect(await within(select).findByText(refusal)).toBeTruthy()
    expect(select.getAttribute('data-value')).toBe('cpu')
    expect(epOption('cpu').disabled).toBe(false)
    expect((await testButton(LIGHTWEIGHT)).disabled).toBe(false)
    expect(setModelEp).toHaveBeenCalledTimes(1)
  })

  it('drops at a remount a saved pick whose listing landed while the panel was gone', async () => {
    await seed({ embeddingModelId: LIGHTWEIGHT.id, embeddingBackend: 'local' })
    let save: () => void = () => {}
    const setModelEp = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          save = resolve
        }),
    )
    const first = renderPanel({
      listInstalled: listLightweight(),
      setModelEp,
      platformKey: 'android',
    })
    await epSelect(LIGHTWEIGHT)
    fireEvent.click(epOption('nnapi'))
    await waitFor(() => expect(epOption('nnapi').disabled).toBe(true))
    first.unmount()

    // Saved with App Settings closed: the change's refresh lands a listing still reading CPU.
    await act(async () => {
      save()
    })
    await waitFor(() => {
      const { newest, landed } = installedModelsStore.getRefreshes()
      expect(landed).toBe(newest)
    })
    const rescan = heldLister()
    renderPanel({ listInstalled: rescan.listInstalled, setModelEp, platformKey: 'android' })

    // Positive control: the remount's own scan is still out.
    expect(rescan.listInstalled).toHaveBeenCalledTimes(1)
    expect((await epSelect(LIGHTWEIGHT)).getAttribute('data-value')).toBe('cpu')
  })

  it('keeps a running Test guarded across a remount, and shows its result there', async () => {
    await seed({ embeddingModelId: LIGHTWEIGHT.id, embeddingBackend: 'local' })
    let finishTest: (result: EmbedderTestResult) => void = () => {}
    const runTest = vi.fn(
      () =>
        new Promise<EmbedderTestResult>((resolve) => {
          finishTest = resolve
        }),
    )
    const props = { listInstalled: listLightweight(), runTest, platformKey: 'android' as const }
    const first = renderPanel(props)
    fireEvent.click(await testButton(LIGHTWEIGHT))
    await waitFor(async () => expect((await testButton(LIGHTWEIGHT)).disabled).toBe(true))

    first.unmount()
    renderPanel(props)

    expect((await testButton(LIGHTWEIGHT)).disabled).toBe(true)
    await epSelect(LIGHTWEIGHT)
    expect(epOption('nnapi').disabled).toBe(true)

    await act(async () => {
      finishTest({ ok: true, dim: LIGHTWEIGHT.dim, ms: 42 })
    })

    expect(
      await screen.findByText(t('settings:embedding.testOk', { dim: LIGHTWEIGHT.dim, ms: 42 })),
    ).toBeTruthy()
    expect((await testButton(LIGHTWEIGHT)).disabled).toBe(false)
    expect(epOption('nnapi').disabled).toBe(false)
    expect(runTest).toHaveBeenCalledTimes(1)
  })
})

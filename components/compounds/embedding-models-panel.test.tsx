// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DbCtx } from '@/lib/actions'
import { APP_SETTINGS_DEFAULTS } from '@/lib/db'
import {
  EMBEDDER_CATALOG,
  sanitizeModelDirName,
  type CatalogModelEntry,
  type EmbedderTestResult,
  type InstalledModelInfo,
} from '@/lib/embedder'
import { relativeTimeLabel, t } from '@/lib/i18n'
import { hydrateAppSettings, resetAllStores } from '@/lib/stores'

import type { DialogDriver, DialogInit, DialogResolution } from './embedder-download-dialog-machine'
import { EmbeddingModelsPanel } from './embedding-models-panel'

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
// `@rn-primitives` can't load in the unit project; the picker's states are pinned by the panel's
// stories.
vi.mock('./execution-provider-select', () => ({ ExecutionProviderSelect: () => null }))
// Resolves the way the real dialog does once its driver has persisted the install.
vi.mock('./embedder-download-dialog', () => ({
  EmbedderDownloadDialog: ({
    open,
    init,
    onResolve,
  }: {
    open: boolean
    init: DialogInit
    onResolve: (result: DialogResolution) => void
  }) =>
    open ? (
      <button
        type="button"
        onClick={() =>
          onResolve({
            kind: 'installed',
            modelId: init.kind === 'catalog' ? init.entry.id : 'acme/unknown-model',
            meta: { displayName: 'x', source: 'x', revision: 'r', sizeBytes: 1, fileCount: 4 },
          })
        }
      >
        complete-install
      </button>
    ) : null,
}))

const [LIGHTWEIGHT, MULTILINGUAL] = EMBEDDER_CATALOG.models

const STUB_DRIVER: DialogDriver = {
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
}

const noneInstalled = vi.fn(async (): Promise<InstalledModelInfo[]> => [])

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

async function completeGet(entry: CatalogModelEntry): Promise<number> {
  render(<EmbeddingModelsPanel listInstalled={noneInstalled} createDriver={() => STUB_DRIVER} />)
  const get = await screen.findByRole('button', {
    name: t('settings:embedding.getA11y', { model: entry.displayName }),
  })
  const listedBefore = noneInstalled.mock.calls.length
  fireEvent.click(get)
  fireEvent.click(await screen.findByRole('button', { name: 'complete-install' }))
  return listedBefore
}

beforeEach(() => {
  resetAllStores()
  setDefaults.mockClear()
  noneInstalled.mockClear()
})

afterEach(cleanup)

describe('EmbeddingModelsPanel — adoption after a curated Get', () => {
  it('adopts the install into an empty local default and refreshes the inventory', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })

    const listedBefore = await completeGet(LIGHTWEIGHT)

    expect(setDefaults).toHaveBeenCalledTimes(1)
    expect(setDefaults).toHaveBeenCalledWith(
      { backend: 'local', modelId: LIGHTWEIGHT.id, providerId: null },
      expect.anything(),
    )
    await waitFor(() => expect(noneInstalled.mock.calls.length).toBe(listedBefore + 1))
  })

  it('writes nothing under a provider backend', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'provider' })

    await completeGet(LIGHTWEIGHT)

    expect(setDefaults).not.toHaveBeenCalled()
  })

  it('writes nothing over a local default already set', async () => {
    await seed({ embeddingModelId: MULTILINGUAL.id, embeddingBackend: 'local' })

    await completeGet(LIGHTWEIGHT)

    expect(setDefaults).not.toHaveBeenCalled()
  })
})

const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS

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
    render(
      <EmbeddingModelsPanel
        listInstalled={listInstalled}
        runTest={runTest}
        createDriver={() => STUB_DRIVER}
      />,
    )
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

describe('EmbeddingModelsPanel — a refresh that fails after a ready listing', () => {
  it("keeps a Get row's open download dialog mounted", async () => {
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
    render(
      <EmbeddingModelsPanel
        listInstalled={listInstalled}
        runTest={runTest}
        createDriver={() => STUB_DRIVER}
      />,
    )

    // The installed model's Test is still running when Get opens the other model's dialog.
    fireEvent.click(
      await screen.findByRole('button', {
        name: t('settings:embedding.testA11y', { model: MULTILINGUAL.displayName }),
      }),
    )
    fireEvent.click(
      screen.getByRole('button', {
        name: t('settings:embedding.getA11y', { model: LIGHTWEIGHT.displayName }),
      }),
    )
    expect(screen.getByRole('button', { name: 'complete-install' })).toBeTruthy()

    listInstalled.mockRejectedValue(new Error('disk read failed'))
    finishTest({ ok: true, dim: MULTILINGUAL.dim, ms: 1 })

    // Positive control: the Test's refresh has failed and landed.
    expect(
      await screen.findByText(t('settings:embedding.listFailed', { error: 'disk read failed' })),
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: 'complete-install' })).toBeTruthy()
  })

  it('starts no Get from the stale listing until a refresh lands', async () => {
    await seed({ embeddingModelId: null, embeddingBackend: 'local' })
    const listInstalled = vi.fn(async (): Promise<InstalledModelInfo[]> => [])
    render(<EmbeddingModelsPanel listInstalled={listInstalled} createDriver={() => STUB_DRIVER} />)
    const getButton = (entry: CatalogModelEntry) =>
      screen.getByRole<HTMLButtonElement>('button', {
        name: t('settings:embedding.getA11y', { model: entry.displayName }),
      })

    // LIGHTWEIGHT installs, but the refresh after it fails: the last ready listing still lacks it.
    fireEvent.click(
      await screen.findByRole('button', {
        name: t('settings:embedding.getA11y', { model: LIGHTWEIGHT.displayName }),
      }),
    )
    listInstalled.mockRejectedValue(new Error('disk read failed'))
    fireEvent.click(screen.getByRole('button', { name: 'complete-install' }))
    expect(
      await screen.findByText(t('settings:embedding.listFailed', { error: 'disk read failed' })),
    ).toBeTruthy()

    expect(getButton(LIGHTWEIGHT).disabled).toBe(true)
    expect(getButton(MULTILINGUAL).disabled).toBe(true)

    listInstalled.mockResolvedValue([testedRow(LIGHTWEIGHT, Date.now())])
    fireEvent.click(screen.getByRole('button', { name: t('settings:embedding.listRetry') }))
    await waitFor(() =>
      expect(
        screen.queryByRole('button', {
          name: t('settings:embedding.getA11y', { model: LIGHTWEIGHT.displayName }),
        }),
      ).toBeNull(),
    )
    expect(getButton(MULTILINGUAL).disabled).toBe(false)
  })
})

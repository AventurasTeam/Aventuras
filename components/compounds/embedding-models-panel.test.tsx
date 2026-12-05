// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DbCtx } from '@/lib/actions'
import { APP_SETTINGS_DEFAULTS } from '@/lib/db'
import { EMBEDDER_CATALOG, type CatalogModelEntry, type InstalledModelInfo } from '@/lib/embedder'
import { t } from '@/lib/i18n'
import { hydrateAppSettings, resetAllStores } from '@/lib/stores'

import type { DialogDriver, DialogResolution } from './embedder-download-dialog-machine'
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
// Resolves the way the real dialog does once its driver has persisted the install.
vi.mock('./embedder-download-dialog', () => ({
  EmbedderDownloadDialog: ({
    open,
    onResolve,
  }: {
    open: boolean
    onResolve: (result: DialogResolution) => void
  }) =>
    open ? (
      <button
        type="button"
        onClick={() =>
          onResolve({
            kind: 'installed',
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

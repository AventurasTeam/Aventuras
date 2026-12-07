// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { buildDownloadPlan, getCatalogEntry, toDialogCatalogEntry } from '@/lib/embedder'
import { t } from '@/lib/i18n'

import { EmbedderDownloadDialog } from './embedder-download-dialog'
import type { DialogDriver, DialogInit, DialogResolution } from './embedder-download-dialog-machine'

// The real primitives pull native chrome the unit project can't load; the container's effects are under test.
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}))
vi.mock('@/components/ui/button', () => ({
  Button: ({
    children,
    onPress,
    disabled,
  }: {
    children?: ReactNode
    onPress?: () => void
    disabled?: boolean
  }) => (
    <button type="button" disabled={disabled} onClick={onPress}>
      {children}
    </button>
  ),
}))
vi.mock('@/components/ui/dialog', () => {
  const Pass = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return {
    Dialog: ({ open, children }: { open: boolean; children?: ReactNode }) =>
      open ? <div>{children}</div> : null,
    DialogContent: Pass,
    DialogFooter: Pass,
    DialogHeader: Pass,
    DialogTitle: ({ children }: { children?: ReactNode }) => <h2>{children}</h2>,
  }
})
vi.mock('@/components/ui/input', () => ({ Input: () => <input /> }))
vi.mock('@/components/ui/spinner', () => ({ Spinner: () => null }))
vi.mock('@/lib/keyboard', () => ({ webEnterProps: () => undefined }))
vi.mock('@/lib/themes', () => ({ useTheme: () => ({ theme: { id: 'test' } }) }))
vi.mock('./model-card-document', () => ({ default: () => null }))

const minilm = getCatalogEntry('Xenova/all-MiniLM-L6-v2')
if (!minilm) throw new Error('fixture missing: Xenova/all-MiniLM-L6-v2')

const PLAN = buildDownloadPlan(minilm)
const INIT: DialogInit = { kind: 'catalog', entry: toDialogCatalogEntry(minilm) }
const LICENSE_TEXT = 'Apache License\nVersion 2.0, January 2004'

const pinnedHash = (fileName: string): string =>
  PLAN.find((row) => row.fileName === fileName)?.expectedSha256 ?? ''

const makeDriver = (overrides: Partial<DialogDriver> = {}): DialogDriver => ({
  fetchModelCard: vi.fn<DialogDriver['fetchModelCard']>(async () => ({
    meta: {
      displayName: minilm.displayName,
      source: `https://huggingface.co/${minilm.id}`,
      revision: minilm.huggingfaceRevision,
      sizeBytes: minilm.size_bytes,
      fileCount: PLAN.length,
    },
    licenseText: LICENSE_TEXT,
    licenseName: 'Apache License 2.0',
    licenseKind: 'license',
  })),
  resolveHfModel: vi.fn<DialogDriver['resolveHfModel']>(() => new Promise(() => {})),
  downloadFile: vi.fn<DialogDriver['downloadFile']>(async () => {}),
  computeSha256: vi.fn<DialogDriver['computeSha256']>(async ({ fileName }) => pinnedHash(fileName)),
  cancelDownload: vi.fn<DialogDriver['cancelDownload']>(async () => {}),
  stageImport: vi.fn<DialogDriver['stageImport']>(() => new Promise(() => {})),
  cancelStage: vi.fn<DialogDriver['cancelStage']>(async () => {}),
  writeRuntimeEp: vi.fn<DialogDriver['writeRuntimeEp']>(async () => {}),
  smokeTestEmbed: vi.fn<DialogDriver['smokeTestEmbed']>(async () => ({ dim: minilm.dim })),
  persistInstall: vi.fn<DialogDriver['persistInstall']>(async () => {}),
  deletePartial: vi.fn<DialogDriver['deletePartial']>(async () => {}),
  ...overrides,
})

const renderDialog = (driver: DialogDriver, init: DialogInit = INIT) => {
  const onResolve = vi.fn<(result: DialogResolution) => void>()
  render(
    <EmbedderDownloadDialog
      open
      onOpenChange={() => {}}
      init={init}
      driver={driver}
      onResolve={onResolve}
    />,
  )
  return onResolve
}

const acceptLicense = async (): Promise<void> => {
  fireEvent.click(await screen.findByRole('button', { name: t('embedder:action.accept') }))
}

afterEach(() => {
  cleanup()
})

describe('EmbedderDownloadDialog — catalog install', () => {
  it('downloads the plan rows, checks each hash, smoke-tests and commits the catalog install', async () => {
    const driver = makeDriver()
    const onResolve = renderDialog(driver)

    await acceptLicense()

    await waitFor(() =>
      expect(onResolve).toHaveBeenCalledWith({
        kind: 'installed',
        modelId: minilm.id,
        meta: expect.objectContaining({ displayName: minilm.displayName }),
      }),
    )
    expect(vi.mocked(driver.downloadFile).mock.calls.map(([args]) => args.row)).toEqual(PLAN)
    expect(
      vi.mocked(driver.downloadFile).mock.calls.every(([args]) => args.modelId === minilm.id),
    ).toBe(true)
    expect(vi.mocked(driver.computeSha256).mock.calls.map(([args]) => args)).toEqual(
      PLAN.map((row) => ({ modelId: minilm.id, fileName: row.fileName })),
    )
    expect(driver.smokeTestEmbed).toHaveBeenCalledWith({ modelId: minilm.id })
    expect(driver.writeRuntimeEp).not.toHaveBeenCalled()
    expect(driver.persistInstall).toHaveBeenCalledWith({
      modelId: minilm.id,
      licenseText: LICENSE_TEXT,
      attestation: {
        source: 'catalog',
        timestamp: expect.any(Number),
        sourceUrl: `https://huggingface.co/${minilm.id}`,
        revision: minilm.huggingfaceRevision,
      },
      manifest: { source: 'catalog', dim: minilm.dim, files: Object.keys(minilm.files) },
    })
    expect(driver.deletePartial).not.toHaveBeenCalled()
  })

  it('fails a file whose hash differs from the catalog pin and deletes the partial install', async () => {
    const driver = makeDriver({
      computeSha256: vi.fn<DialogDriver['computeSha256']>(async ({ fileName }) =>
        fileName === 'config.json' ? 'f'.repeat(64) : pinnedHash(fileName),
      ),
    })
    renderDialog(driver)

    await acceptLicense()

    expect(await screen.findByText(t('embedder:failedTitle.hashMismatch'))).toBeTruthy()
    expect(driver.deletePartial).toHaveBeenCalledWith(minilm.id)
    expect(driver.smokeTestEmbed).not.toHaveBeenCalled()
    expect(driver.persistInstall).not.toHaveBeenCalled()
  })

  it("fails a smoke test whose dimension isn't the catalog's and deletes the partial install", async () => {
    const driver = makeDriver({
      smokeTestEmbed: vi.fn<DialogDriver['smokeTestEmbed']>(async () => ({ dim: 768 })),
    })
    renderDialog(driver)

    await acceptLicense()

    expect(await screen.findByText(t('embedder:failedTitle.smokeTestFailed'))).toBeTruthy()
    expect(driver.deletePartial).toHaveBeenCalledWith(minilm.id)
    expect(driver.persistInstall).not.toHaveBeenCalled()
  })

  // A transfer and a cancel the test settles by hand, so each await in the cancel path is observable.
  const heldTransfer = () => {
    const held = {
      failTransfer: (_error: Error): void => {},
      finishCancel: (): void => {},
    }
    const driver = makeDriver({
      downloadFile: vi.fn<DialogDriver['downloadFile']>(
        () =>
          new Promise<void>((_resolve, reject) => {
            held.failTransfer = reject
          }),
      ),
      cancelDownload: vi.fn<DialogDriver['cancelDownload']>(
        () =>
          new Promise<void>((resolve) => {
            held.finishCancel = resolve
          }),
      ),
    })
    return { driver, held }
  }

  const pressCancel = async (): Promise<void> => {
    fireEvent.click(
      await screen.findByRole('button', { name: t('embedder:action.cancelDownload') }),
    )
  }

  const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20))

  it('cancels the transfer and deletes the partial install only once the transfer settles', async () => {
    const { driver, held } = heldTransfer()
    const onResolve = renderDialog(driver)

    await acceptLicense()
    await waitFor(() => expect(driver.downloadFile).toHaveBeenCalled())
    await pressCancel()

    expect(driver.cancelDownload).toHaveBeenCalledWith(minilm.id)
    expect(onResolve).toHaveBeenCalledWith({ kind: 'cancelled' })
    held.finishCancel()
    await flush()
    expect(driver.deletePartial).not.toHaveBeenCalled()

    held.failTransfer(new Error('Download cancelled'))
    await waitFor(() => expect(driver.deletePartial).toHaveBeenCalledWith(minilm.id))
  })

  it('deletes the partial install only once the cancel itself finishes', async () => {
    const { driver, held } = heldTransfer()
    renderDialog(driver)

    await acceptLicense()
    await waitFor(() => expect(driver.downloadFile).toHaveBeenCalled())
    await pressCancel()

    held.failTransfer(new Error('Download cancelled'))
    await flush()
    expect(driver.deletePartial).not.toHaveBeenCalled()

    held.finishCancel()
    await waitFor(() => expect(driver.deletePartial).toHaveBeenCalledWith(minilm.id))
  })
})

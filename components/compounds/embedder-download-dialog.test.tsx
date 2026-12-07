// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'

import { logger } from '@/lib/diagnostics'
import {
  __resetModelCleanupsForTest,
  __resetRemovalMarksForTest,
  awaitModelCleanup,
  buildDownloadPlan,
  EMBEDDER_CATALOG,
  EmbedderDownloadError,
  runModelCleanup,
  toDialogCatalogEntry,
  tryMarkLocalModelForRemoval,
  type DownloadPlanRow,
  type ExecutionProviderName,
  type InstallCollision,
  type ResolvedHfModel,
} from '@/lib/embedder'
import { t } from '@/lib/i18n'

import { EmbedderDownloadDialog } from './embedder-download-dialog'
import type {
  DialogAction,
  DialogDriver,
  DialogInit,
  DialogResolution,
  DialogState,
  InstallOptions,
  ModelMeta,
} from './embedder-download-dialog-machine'

// The options ep-picker's Continue confirms, standing in for the form that edits them.
const pickedOptions = vi.hoisted(() => ({ current: null as InstallOptions | null }))

vi.mock('./embedder-download-dialog-machine', async (importOriginal) => {
  const actual = await importOriginal<{
    reducer: (state: DialogState, action: DialogAction) => DialogState
  }>()
  return {
    ...actual,
    reducer: (state: DialogState, action: DialogAction): DialogState => {
      const next = actual.reducer(state, action)
      const picked = pickedOptions.current
      if (picked === null || next.kind !== 'ep-picker') return next
      return { ...next, hf: { ...next.hf, options: picked } }
    },
  }
})

vi.mock('@/components/ui/dialog', () => {
  const Pass = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return {
    Dialog: ({ open, children }: { open: boolean; children?: ReactNode }) =>
      open ? <div>{children}</div> : null,
    DialogContent: Pass,
    DialogFooter: Pass,
    DialogHeader: Pass,
    DialogTitle: Pass,
  }
})
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}))
vi.mock('@/components/ui/button', () => ({
  Button: ({
    children,
    onPress,
    disabled,
    testID,
  }: {
    children?: ReactNode
    onPress?: () => void
    disabled?: boolean
    testID?: string
  }) => (
    <button type="button" data-testid={testID} disabled={disabled} onClick={onPress}>
      {children}
    </button>
  ),
}))
vi.mock('@/components/ui/input', () => ({
  Input: ({
    value,
    onChangeText,
    testID,
    'aria-label': label,
  }: {
    value?: string
    onChangeText?: (text: string) => void
    testID?: string
    'aria-label'?: string
  }) => (
    <input
      aria-label={label}
      data-testid={testID}
      value={value ?? ''}
      onChange={(e) => onChangeText?.(e.target.value)}
    />
  ),
}))
vi.mock('@/components/ui/select', () => ({
  Select: ({
    options,
    value,
    onValueChange,
    label,
    disabled,
  }: {
    options: { value: string; label: string }[]
    value?: string
    onValueChange: (value: string) => void
    label?: string
    disabled?: boolean
  }) => (
    <select
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => onValueChange(e.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}))
vi.mock('@/components/ui/spinner', () => ({ Spinner: () => null }))
vi.mock('@/components/ui/accordion', () => {
  const Pass = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return {
    Accordion: Pass,
    AccordionItem: Pass,
    AccordionTrigger: Pass,
    AccordionContent: Pass,
  }
})
vi.mock('@/lib/keyboard', () => ({ webEnterProps: () => undefined }))
vi.mock('@/lib/themes', () => ({ useTheme: () => ({ theme: { id: 'light' } }) }))
vi.mock('./model-card-document', () => ({ default: () => null }))

const MODEL_ID = 'Acme/Tiny-Embed'
const REVISION = '0123456789abcdef0123456789abcdef01234567'
const SOURCE_URL = `https://huggingface.co/${MODEL_ID}`
const FP32_SHA = 'a'.repeat(64)
const QUANTIZED_SHA = 'e'.repeat(64)

// What a sound transfer hashes to: the graph's LFS hash, the small files' own bytes.
const STREAMED: Record<string, string> = {
  'model.onnx': FP32_SHA,
  'config.json': 'b'.repeat(64),
  'tokenizer.json': 'c'.repeat(64),
  'tokenizer_config.json': 'd'.repeat(64),
}

function row(
  repoPath: string,
  fileName: string,
  expectedSha256: string | null,
  sizeBytes: number,
): DownloadPlanRow {
  return {
    url: `${SOURCE_URL}/resolve/${REVISION}/${repoPath}`,
    fileName,
    repoPath,
    expectedSha256,
    sizeBytes,
  }
}

const FP32 = row('onnx/model.onnx', 'model.onnx', FP32_SHA, 90_000_000)
const QUANTIZED = row('onnx/model_quantized.onnx', 'model.onnx', QUANTIZED_SHA, 23_000_000)

// The resolver's order puts onnx/model.onnx before onnx/model_quantized.onnx: fp32 is the default.
const MODEL: ResolvedHfModel = {
  id: MODEL_ID,
  revision: REVISION,
  sourceUrl: SOURCE_URL,
  coreFiles: [
    row('config.json', 'config.json', null, 700),
    row('tokenizer.json', 'tokenizer.json', null, 700_000),
    row('tokenizer_config.json', 'tokenizer_config.json', null, 400),
  ],
  graphs: [
    { repoPath: FP32.repoPath, sizeBytes: 90_000_000, sidecars: [], graph: FP32 },
    { repoPath: QUANTIZED.repoPath, sizeBytes: 23_000_000, sidecars: [], graph: QUANTIZED },
  ],
}
const CORE_BYTES = 700 + 700_000 + 400

const CARD = {
  meta: {
    displayName: MODEL_ID,
    source: SOURCE_URL,
    revision: REVISION,
    sizeBytes: 90_000_000 + CORE_BYTES,
    fileCount: 4,
  } satisfies ModelMeta,
  licenseText: 'Apache License, Version 2.0',
  licenseName: 'apache-2.0',
  licenseKind: 'license' as const,
}

const HF_INIT: DialogInit = { kind: 'hf-id', input: 'acme/tiny-embed' }
const CURATED = EMBEDDER_CATALOG.models[0]
const CURATED_INIT: DialogInit = { kind: 'catalog', entry: toDialogCatalogEntry(CURATED) }
const HF_FILES = ['model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json']

type FakeDriver = { [K in keyof DialogDriver]: Mock<DialogDriver[K]> }

function baseDriver(): DialogDriver {
  const downloaded = new Map<string, DownloadPlanRow>()
  return {
    fetchModelCard: async () => CARD,
    resolveHfModel: async () => ({ ok: true, model: MODEL }),
    downloadFile: async ({ row: planned }) => {
      downloaded.set(planned.fileName, planned)
    },
    computeSha256: async ({ fileName }) =>
      downloaded.get(fileName)?.expectedSha256 ?? STREAMED[fileName] ?? 'f'.repeat(64),
    cancelDownload: async () => {},
    stageImport: async () => [],
    cancelStage: async () => {},
    writeRuntimeEp: async () => {},
    smokeTestEmbed: async () => ({ dim: 384 }),
    persistInstall: async () => {},
    deletePartial: async () => {},
  }
}

/** A driver whose every call lands in `log`, in order, before its implementation runs. */
function fakeDriver(over: Partial<DialogDriver> = {}): { driver: FakeDriver; log: string[] } {
  const log: string[] = []
  const impl: DialogDriver = { ...baseDriver(), ...over }
  const driver: FakeDriver = {
    fetchModelCard: vi.fn<DialogDriver['fetchModelCard']>((source) => {
      log.push('fetchModelCard')
      return impl.fetchModelCard(source)
    }),
    resolveHfModel: vi.fn<DialogDriver['resolveHfModel']>((input) => {
      log.push('resolveHfModel')
      return impl.resolveHfModel(input)
    }),
    downloadFile: vi.fn<DialogDriver['downloadFile']>((args) => {
      log.push(`downloadFile:${args.row.fileName}`)
      return impl.downloadFile(args)
    }),
    computeSha256: vi.fn<DialogDriver['computeSha256']>((args) => {
      log.push(`computeSha256:${args.fileName}`)
      return impl.computeSha256(args)
    }),
    cancelDownload: vi.fn<DialogDriver['cancelDownload']>((modelId) => {
      log.push('cancelDownload')
      return impl.cancelDownload(modelId)
    }),
    stageImport: vi.fn<DialogDriver['stageImport']>((args) => {
      log.push('stageImport')
      return impl.stageImport(args)
    }),
    cancelStage: vi.fn<DialogDriver['cancelStage']>((modelId) => {
      log.push('cancelStage')
      return impl.cancelStage(modelId)
    }),
    writeRuntimeEp: vi.fn<DialogDriver['writeRuntimeEp']>((args) => {
      log.push(`writeRuntimeEp:${args.ep}`)
      return impl.writeRuntimeEp(args)
    }),
    smokeTestEmbed: vi.fn<DialogDriver['smokeTestEmbed']>((args) => {
      log.push('smokeTestEmbed')
      return impl.smokeTestEmbed(args)
    }),
    persistInstall: vi.fn<DialogDriver['persistInstall']>((args) => {
      log.push('persistInstall')
      return impl.persistInstall(args)
    }),
    deletePartial: vi.fn<DialogDriver['deletePartial']>((modelId) => {
      log.push('deletePartial')
      return impl.deletePartial(modelId)
    }),
  }
  return { driver, log }
}

type RenderOptions = {
  init: DialogInit
  driver: DialogDriver
  findCollision?: (id: string) => InstallCollision | null
  executionProviders?: readonly ExecutionProviderName[]
}

function renderDialog(options: RenderOptions) {
  const onResolve = vi.fn<(result: DialogResolution) => void>()
  const view = render(
    <EmbedderDownloadDialog
      open
      onOpenChange={() => {}}
      onResolve={onResolve}
      findCollision={() => null}
      executionProviders={['cpu']}
      {...options}
    />,
  )
  return { ...view, onResolve }
}

function deferred<T = void>(): {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason: unknown) => void
} {
  let resolve: (value: T) => void = () => {}
  let reject: (reason: unknown) => void = () => {}
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function acceptLicense(): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: t('embedder:action.accept') }))
}

async function confirmOptions(): Promise<void> {
  fireEvent.click(await screen.findByTestId('embedder-options-submit'))
}

const REMOVAL_REFUSAL = (id: string) => `Can't use ${id}: a remove of this model is under way.`

// Bounded, so a cleanup that never settles (a deadlock) fails its own test, not every later one.
const CLEANUP_SETTLE_MS = 2000

afterEach(async () => {
  cleanup()
  __resetRemovalMarksForTest()
  pickedOptions.current = null
  const settled = await Promise.race([
    Promise.all([awaitModelCleanup(MODEL_ID), awaitModelCleanup(CURATED.id)]).then(() => true),
    new Promise<false>((resolve) => setTimeout(() => resolve(false), CLEANUP_SETTLE_MS)),
  ])
  __resetModelCleanupsForTest()
  if (!settled) throw new Error('A model cleanup never settled')
})

describe('EmbedderDownloadDialog — an HF-id install', () => {
  it('runs from resolving to done and commits the install as hf-id at the resolved SHA', async () => {
    const { driver, log } = fakeDriver()
    const { onResolve } = renderDialog({ init: HF_INIT, driver })

    await acceptLicense()
    await confirmOptions()

    await waitFor(() =>
      expect(onResolve).toHaveBeenCalledWith({
        kind: 'installed',
        modelId: MODEL_ID,
        meta: expect.anything(),
      }),
    )
    expect(driver.resolveHfModel).toHaveBeenCalledWith('acme/tiny-embed')
    expect(driver.fetchModelCard).toHaveBeenCalledWith({
      kind: 'hf-id',
      id: MODEL_ID,
      revision: REVISION,
      sourceUrl: SOURCE_URL,
      sizeBytes: 90_000_000 + CORE_BYTES,
      fileCount: 4,
    })
    expect(driver.downloadFile.mock.calls.map(([args]) => args.row.repoPath)).toEqual([
      'onnx/model.onnx',
      'config.json',
      'tokenizer.json',
      'tokenizer_config.json',
    ])
    expect(driver.writeRuntimeEp).toHaveBeenCalledWith({ modelId: MODEL_ID, ep: 'cpu' })
    expect(log.indexOf('writeRuntimeEp:cpu')).toBeLessThan(log.indexOf('smokeTestEmbed'))
    expect(log.indexOf('smokeTestEmbed')).toBeLessThan(log.indexOf('persistInstall'))

    const persisted = driver.persistInstall.mock.calls[0]?.[0]
    expect(persisted?.modelId).toBe(MODEL_ID)
    expect(persisted?.licenseText).toBe(CARD.licenseText)
    expect(persisted?.attestation).toEqual({
      source: 'hf-id',
      timestamp: expect.any(Number),
      licenseName: 'apache-2.0',
      licenseKind: 'license',
      sourceUrl: SOURCE_URL,
      revision: REVISION,
      files: STREAMED,
    })
    // Strict: an empty prefix is left out of meta.json, not written as an empty string.
    expect(persisted?.manifest).toStrictEqual({ source: 'hf-id', dim: 384, files: HF_FILES })
  })

  it('refuses a file whose published hash differs, cleans up and commits nothing', async () => {
    const { driver, log } = fakeDriver({
      computeSha256: async ({ fileName }) =>
        fileName === 'model.onnx' ? '0'.repeat(64) : (STREAMED[fileName] ?? ''),
    })
    renderDialog({ init: HF_INIT, driver })

    await acceptLicense()
    await confirmOptions()

    expect(await screen.findByText(t('embedder:failedTitle.hashMismatch'))).toBeTruthy()
    await waitFor(() => expect(log.at(-1)).toBe('deletePartial'))
    expect(log.indexOf('computeSha256:model.onnx')).toBeLessThan(log.lastIndexOf('deletePartial'))
    expect(driver.persistInstall).not.toHaveBeenCalled()
    expect(driver.smokeTestEmbed).not.toHaveBeenCalled()
  })

  it('clears a leftover partial before the first download, and never on a retry', async () => {
    let configAttempts = 0
    const { driver, log } = fakeDriver({
      downloadFile: async ({ row: planned }) => {
        if (planned.fileName === 'config.json' && configAttempts++ === 0) {
          throw new EmbedderDownloadError('network', 'connection reset')
        }
      },
    })
    const { onResolve } = renderDialog({ init: HF_INIT, driver })

    await acceptLicense()
    await confirmOptions()
    fireEvent.click(await screen.findByRole('button', { name: t('embedder:action.retry') }))
    await waitFor(() =>
      expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({ kind: 'installed' })),
    )

    expect(log.filter((entry) => entry === 'deletePartial')).toHaveLength(1)
    expect(log.indexOf('deletePartial')).toBeLessThan(log.indexOf('downloadFile:model.onnx'))
    expect(log.filter((entry) => entry === 'downloadFile:config.json')).toHaveLength(2)
  })

  it('fails under the removal mark before any clear or download, as an embedder error', async () => {
    const mark = tryMarkLocalModelForRemoval(MODEL_ID)
    if (!mark.ok) throw new Error('The mark must take')
    const { driver, log } = fakeDriver()
    renderDialog({ init: HF_INIT, driver })

    await acceptLicense()
    await confirmOptions()

    expect(await screen.findByText(t('embedder:failedTitle.embedderError'))).toBeTruthy()
    expect(screen.getByText(REMOVAL_REFUSAL(MODEL_ID))).toBeTruthy()
    expect(screen.queryByRole('button', { name: t('embedder:action.retry') })).toBeNull()
    expect(
      log.filter(
        (entry) =>
          entry === 'deletePartial' || entry === 'stageImport' || entry.startsWith('downloadFile'),
      ),
    ).toEqual([])
  })

  it('stops at an installed collision before fetching the card', async () => {
    const { driver } = fakeDriver()
    renderDialog({
      init: HF_INIT,
      driver,
      findCollision: (id) => (id === MODEL_ID ? { kind: 'installed' } : null),
    })

    expect(await screen.findByText(t('embedder:failedTitle.collisionInstalled'))).toBeTruthy()
    expect(driver.fetchModelCard).not.toHaveBeenCalled()
  })

  it('refuses a catalog id through the default collision check', async () => {
    const { driver } = fakeDriver({
      resolveHfModel: async () => ({ ok: true, model: { ...MODEL, id: CURATED.id } }),
    })
    renderDialog({ init: HF_INIT, driver, findCollision: undefined })

    expect(await screen.findByText(t('embedder:failedTitle.collisionCatalog'))).toBeTruthy()
    expect(driver.fetchModelCard).not.toHaveBeenCalled()
  })

  it('reads a sidecar name main would refuse as a missing file', async () => {
    const { driver } = fakeDriver({
      resolveHfModel: async () => ({
        ok: false,
        failure: { kind: 'invalid-file-name', fileName: 'model weights.onnx_data' },
      }),
    })
    renderDialog({ init: HF_INIT, driver })

    expect(
      await screen.findByText(
        t('embedder:failure.validationMissing', { files: 'model weights.onnx_data' }),
      ),
    ).toBeTruthy()
    expect(driver.fetchModelCard).not.toHaveBeenCalled()
  })

  it('reports an unreachable Hub as a retryable resolve failure that returns to the input', async () => {
    const { driver } = fakeDriver({
      resolveHfModel: async () => {
        throw new TypeError('fetch failed')
      },
    })
    renderDialog({ init: HF_INIT, driver })

    expect(await screen.findByText(t('embedder:failedTitle.resolveFailed'))).toBeTruthy()
    expect(screen.getByText('fetch failed')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: t('embedder:action.retry') }))
    expect(await screen.findByText(t('embedder:title.hfInput'))).toBeTruthy()
  })

  it('cancels the transfer and cleans up after it settles when unmounted mid-download', async () => {
    const transfer = deferred()
    const { driver, log } = fakeDriver({ downloadFile: () => transfer.promise })
    const { unmount } = renderDialog({ init: HF_INIT, driver })

    await acceptLicense()
    await confirmOptions()
    await waitFor(() => expect(driver.downloadFile).toHaveBeenCalled())

    unmount()
    await waitFor(() => expect(driver.cancelDownload).toHaveBeenCalledWith(MODEL_ID))
    await flush()
    // Only the leftover clear so far: the cleanup waits for the transfer to settle.
    expect(driver.deletePartial).toHaveBeenCalledTimes(1)

    transfer.reject(new Error('Download cancelled'))
    await waitFor(() => expect(driver.deletePartial).toHaveBeenCalledTimes(2))
    expect(log.slice(-3)).toEqual(['downloadFile:model.onnx', 'cancelDownload', 'deletePartial'])
  })

  it('downloads and commits under the options ep-picker confirms, prefixes verbatim', async () => {
    pickedOptions.current = {
      ep: 'xnnpack',
      documentPrefix: 'passage: ',
      queryPrefix: ' query:  ',
      graphRepoPath: QUANTIZED.repoPath,
    }
    const { driver, log } = fakeDriver({ smokeTestEmbed: async () => ({ dim: 768 }) })
    const { onResolve } = renderDialog({
      init: HF_INIT,
      driver,
      executionProviders: ['cpu', 'xnnpack'],
    })

    await acceptLicense()
    await confirmOptions()

    await waitFor(() =>
      expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({ kind: 'installed' })),
    )
    expect(driver.downloadFile.mock.calls.map(([args]) => args.row.repoPath)).toEqual([
      'onnx/model_quantized.onnx',
      'config.json',
      'tokenizer.json',
      'tokenizer_config.json',
    ])
    expect(driver.writeRuntimeEp).toHaveBeenCalledWith({ modelId: MODEL_ID, ep: 'xnnpack' })
    expect(log.indexOf('writeRuntimeEp:xnnpack')).toBeLessThan(log.indexOf('smokeTestEmbed'))
    const persisted = driver.persistInstall.mock.calls[0]?.[0]
    expect(persisted?.attestation).toEqual({
      source: 'hf-id',
      timestamp: expect.any(Number),
      licenseName: 'apache-2.0',
      licenseKind: 'license',
      sourceUrl: SOURCE_URL,
      revision: REVISION,
      files: { ...STREAMED, 'model.onnx': QUANTIZED_SHA },
    })
    expect(persisted?.manifest).toStrictEqual({
      source: 'hf-id',
      dim: 768,
      files: HF_FILES,
      documentPrefix: 'passage: ',
      queryPrefix: ' query:  ',
    })
  })
})

describe('EmbedderDownloadDialog — a curated install', () => {
  it('installs on the same flow with the catalog attestation and no runtime.json', async () => {
    const { driver } = fakeDriver({ smokeTestEmbed: async () => ({ dim: CURATED.dim }) })
    const { onResolve } = renderDialog({ init: CURATED_INIT, driver })

    await acceptLicense()

    await waitFor(() =>
      expect(onResolve).toHaveBeenCalledWith({
        kind: 'installed',
        modelId: CURATED.id,
        meta: expect.anything(),
      }),
    )
    expect(driver.downloadFile.mock.calls.map(([args]) => args.row)).toEqual(
      buildDownloadPlan(CURATED),
    )
    expect(driver.writeRuntimeEp).not.toHaveBeenCalled()
    expect(driver.deletePartial).not.toHaveBeenCalled()
    expect(driver.persistInstall).toHaveBeenCalledWith({
      modelId: CURATED.id,
      licenseText: CARD.licenseText,
      attestation: {
        source: 'catalog',
        timestamp: expect.any(Number),
        sourceUrl: `https://huggingface.co/${CURATED.id}`,
        revision: CURATED.huggingfaceRevision,
      },
      manifest: { source: 'catalog', dim: CURATED.dim, files: Object.keys(CURATED.files) },
    })
  })

  it('fails a model whose dimension disagrees with the catalog, logs it and cleans up', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const { driver } = fakeDriver({ smokeTestEmbed: async () => ({ dim: CURATED.dim + 1 }) })
    renderDialog({ init: CURATED_INIT, driver })

    await acceptLicense()

    expect(await screen.findByText(t('embedder:failedTitle.smokeTestFailed'))).toBeTruthy()
    await waitFor(() => expect(driver.deletePartial).toHaveBeenCalledWith(CURATED.id))
    expect(driver.persistInstall).not.toHaveBeenCalled()
    expect(error).toHaveBeenCalledWith(
      'embedder.smoke_test_failed',
      expect.objectContaining({ modelId: CURATED.id, ep: 'cpu' }),
    )
    error.mockRestore()
  })

  it('fails under the removal mark before any download, as an embedder error', async () => {
    const mark = tryMarkLocalModelForRemoval(CURATED.id)
    if (!mark.ok) throw new Error('The mark must take')
    const { driver } = fakeDriver()
    renderDialog({ init: CURATED_INIT, driver })

    await acceptLicense()

    expect(await screen.findByText(t('embedder:failedTitle.embedderError'))).toBeTruthy()
    expect(screen.getByText(REMOVAL_REFUSAL(CURATED.id))).toBeTruthy()
    expect(driver.downloadFile).not.toHaveBeenCalled()
    expect(driver.deletePartial).not.toHaveBeenCalled()
  })

  it("starts no download while an earlier dialog's cleanup of the model is pending", async () => {
    const transfer = deferred()
    const firstCleanup = deferred()
    const first = fakeDriver({
      downloadFile: () => transfer.promise,
      cancelDownload: async () => {
        transfer.reject(new Error('Download cancelled'))
      },
      deletePartial: () => firstCleanup.promise,
    })
    const firstView = renderDialog({ init: CURATED_INIT, driver: first.driver })
    await acceptLicense()
    await waitFor(() => expect(first.driver.downloadFile).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: t('embedder:action.cancelDownload') }))
    await waitFor(() => expect(first.driver.deletePartial).toHaveBeenCalledWith(CURATED.id))
    firstView.unmount()

    const second = fakeDriver({ smokeTestEmbed: async () => ({ dim: CURATED.dim }) })
    renderDialog({ init: CURATED_INIT, driver: second.driver })
    await acceptLicense()
    await flush()
    expect(second.driver.downloadFile).not.toHaveBeenCalled()

    firstCleanup.resolve()
    await waitFor(() => expect(second.driver.downloadFile).toHaveBeenCalled())
  })

  it.each(['cancel', 'unmount'] as const)(
    'starts no download before a run abandoned (%s) mid smoke test has cleaned up',
    async (how) => {
      const order: string[] = []
      const smoke = deferred<{ dim: number }>()
      const first = fakeDriver({
        smokeTestEmbed: () => smoke.promise,
        deletePartial: async () => {
          order.push('first:deletePartial')
        },
      })
      const firstView = renderDialog({ init: CURATED_INIT, driver: first.driver })
      await acceptLicense()
      await waitFor(() => expect(first.driver.smokeTestEmbed).toHaveBeenCalled())
      if (how === 'cancel') {
        fireEvent.click(screen.getByRole('button', { name: t('embedder:action.cancel') }))
      }
      firstView.unmount()

      const second = fakeDriver({
        smokeTestEmbed: async () => ({ dim: CURATED.dim }),
        downloadFile: async ({ row: planned }) => {
          order.push(`second:downloadFile:${planned.fileName}`)
        },
      })
      renderDialog({ init: CURATED_INIT, driver: second.driver })
      await acceptLicense()
      await flush()
      expect(second.driver.downloadFile).not.toHaveBeenCalled()

      smoke.resolve({ dim: CURATED.dim })
      await waitFor(() => expect(second.driver.downloadFile).toHaveBeenCalled())
      expect(order[0]).toBe('first:deletePartial')
      expect(first.driver.persistInstall).not.toHaveBeenCalled()
    },
  )

  it('cleans up a run abandoned while it waits on an earlier cleanup, after it, without deadlock', async () => {
    const order: string[] = []
    const earlier = deferred()
    void runModelCleanup(CURATED.id, async () => {
      await earlier.promise
      order.push('earlier:settled')
    })
    try {
      const { driver } = fakeDriver({
        deletePartial: async () => {
          order.push('dialog:deletePartial')
        },
      })
      renderDialog({ init: CURATED_INIT, driver })
      await acceptLicense()
      await flush()
      expect(driver.downloadFile).not.toHaveBeenCalled()

      fireEvent.click(screen.getByRole('button', { name: t('embedder:action.cancelDownload') }))
      await flush()
      expect(driver.deletePartial).not.toHaveBeenCalled()

      earlier.resolve()
      await waitFor(() => expect(driver.deletePartial).toHaveBeenCalledWith(CURATED.id))
      expect(order).toEqual(['earlier:settled', 'dialog:deletePartial'])
      await awaitModelCleanup(CURATED.id)
      expect(driver.downloadFile).not.toHaveBeenCalled()
      expect(driver.cancelDownload).not.toHaveBeenCalled()
    } finally {
      earlier.resolve()
    }
  })

  it("deletes for a run abandoned while waiting only after an earlier abandoned run's cleanup", async () => {
    const order: string[] = []
    const smoke = deferred<{ dim: number }>()
    const first = fakeDriver({
      smokeTestEmbed: () => smoke.promise,
      deletePartial: async () => {
        order.push('first:deletePartial')
      },
    })
    const firstView = renderDialog({ init: CURATED_INIT, driver: first.driver })
    await acceptLicense()
    await waitFor(() => expect(first.driver.smokeTestEmbed).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: t('embedder:action.cancel') }))
    firstView.unmount()

    const second = fakeDriver({
      deletePartial: async () => {
        order.push('second:deletePartial')
      },
    })
    renderDialog({ init: CURATED_INIT, driver: second.driver })
    await acceptLicense()
    await flush()
    fireEvent.click(screen.getByRole('button', { name: t('embedder:action.cancelDownload') }))
    await flush()
    expect(second.driver.deletePartial).not.toHaveBeenCalled()

    smoke.resolve({ dim: CURATED.dim })
    await waitFor(() => expect(second.driver.deletePartial).toHaveBeenCalledWith(CURATED.id))
    expect(order).toEqual(['first:deletePartial', 'second:deletePartial'])
    expect(second.driver.downloadFile).not.toHaveBeenCalled()
  })
})

describe('EmbedderDownloadDialog — a curated install checks every file and cancels cleanly', () => {
  const PLAN = buildDownloadPlan(CURATED)
  const pinnedHash = (fileName: string): string =>
    PLAN.find((planned) => planned.fileName === fileName)?.expectedSha256 ?? ''

  it('hashes every plan row under the catalog id before the smoke test and the commit', async () => {
    const { driver, log } = fakeDriver({ smokeTestEmbed: async () => ({ dim: CURATED.dim }) })
    const { onResolve } = renderDialog({ init: CURATED_INIT, driver })

    await acceptLicense()

    await waitFor(() =>
      expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({ kind: 'installed' })),
    )
    expect(driver.downloadFile.mock.calls.every(([args]) => args.modelId === CURATED.id)).toBe(true)
    expect(driver.computeSha256.mock.calls.map(([args]) => args)).toEqual(
      PLAN.map((planned) => ({ modelId: CURATED.id, fileName: planned.fileName })),
    )
    expect(driver.smokeTestEmbed).toHaveBeenCalledWith({ modelId: CURATED.id })
    expect(log.indexOf(`computeSha256:${PLAN.at(-1)?.fileName}`)).toBeLessThan(
      log.indexOf('smokeTestEmbed'),
    )
  })

  it('fails a file whose streamed hash differs from the catalog pin and deletes the partial', async () => {
    const { driver } = fakeDriver({
      computeSha256: async ({ fileName }) =>
        fileName === 'config.json' ? 'f'.repeat(64) : pinnedHash(fileName),
    })
    renderDialog({ init: CURATED_INIT, driver })

    await acceptLicense()

    expect(await screen.findByText(t('embedder:failedTitle.hashMismatch'))).toBeTruthy()
    expect(driver.deletePartial).toHaveBeenCalledWith(CURATED.id)
    expect(driver.smokeTestEmbed).not.toHaveBeenCalled()
    expect(driver.persistInstall).not.toHaveBeenCalled()
  })

  // A transfer and a cancel the test settles by hand, so each await in the cancel path is observable.
  function heldTransfer() {
    const transfer = deferred()
    const cancel = deferred()
    const { driver } = fakeDriver({
      downloadFile: () => transfer.promise,
      cancelDownload: () => cancel.promise,
    })
    return { driver, transfer, cancel }
  }

  async function pressCancelDownload(): Promise<void> {
    fireEvent.click(
      await screen.findByRole('button', { name: t('embedder:action.cancelDownload') }),
    )
  }

  it('deletes the partial only once the cancelled transfer settles', async () => {
    const { driver, transfer, cancel } = heldTransfer()
    const { onResolve } = renderDialog({ init: CURATED_INIT, driver })

    await acceptLicense()
    await waitFor(() => expect(driver.downloadFile).toHaveBeenCalled())
    await pressCancelDownload()

    expect(driver.cancelDownload).toHaveBeenCalledWith(CURATED.id)
    expect(onResolve).toHaveBeenCalledWith({ kind: 'cancelled' })
    cancel.resolve()
    await flush()
    expect(driver.deletePartial).not.toHaveBeenCalled()

    transfer.reject(new Error('Download cancelled'))
    await waitFor(() => expect(driver.deletePartial).toHaveBeenCalledWith(CURATED.id))
  })

  it('deletes the partial only once the cancel itself finishes', async () => {
    const { driver, transfer, cancel } = heldTransfer()
    renderDialog({ init: CURATED_INIT, driver })

    await acceptLicense()
    await waitFor(() => expect(driver.downloadFile).toHaveBeenCalled())
    await pressCancelDownload()

    transfer.reject(new Error('Download cancelled'))
    await flush()
    expect(driver.deletePartial).not.toHaveBeenCalled()

    cancel.resolve()
    await waitFor(() => expect(driver.deletePartial).toHaveBeenCalledWith(CURATED.id))
  })
})

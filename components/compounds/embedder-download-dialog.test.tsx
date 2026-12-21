// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { StrictMode, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'

import { logger } from '@/lib/diagnostics'
import {
  __resetModelCleanupsForTest,
  __resetRemovalMarksForTest,
  awaitModelCleanup,
  buildDownloadPlan,
  EMBEDDER_CATALOG,
  EmbedderDownloadError,
  HashMismatchError,
  HfStatusError,
  runModelCleanup,
  toDialogCatalogEntry,
  tryMarkLocalModelForRemoval,
  type DownloadPlanRow,
  type ExecutionProviderName,
  type InstallCollision,
  type ResolvedHfModel,
} from '@/lib/embedder'
import { t } from '@/lib/i18n'
import type { EmbedderDeletePartialOutcome } from '@/types/embedder-bridge'

import { EmbedderDownloadDialog } from './embedder-download-dialog'
import type {
  DialogDriver,
  DialogInit,
  DialogResolution,
  ImportBundle,
  ModelMeta,
  StagedImportFile,
} from './embedder-download-dialog-machine'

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
    deletePartial: async () => 'deleted',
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
  onOpenChange?: (open: boolean) => void
  onCommitted?: (modelId: string) => void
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

const IMPORT_ID = 'my-org/my-finetune'

const REMOVAL_REFUSAL = (id: string) => `Can't use ${id}: a remove of this model is under way.`

// Bounded, so a cleanup that never settles (a deadlock) fails its own test, not every later one.
const CLEANUP_SETTLE_MS = 2000

afterEach(async () => {
  cleanup()
  vi.restoreAllMocks()
  __resetRemovalMarksForTest()
  const settled = await Promise.race([
    Promise.all([
      awaitModelCleanup(MODEL_ID),
      awaitModelCleanup(CURATED.id),
      awaitModelCleanup(IMPORT_ID),
    ]).then(() => true),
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
    expect(screen.getByText(t('embedder:failure.hashMismatchHintHf'))).toBeTruthy()
    expect(screen.queryByText(t('embedder:failure.hashMismatchHint'))).toBeNull()
    expect(driver.persistInstall).not.toHaveBeenCalled()
    expect(driver.smokeTestEmbed).not.toHaveBeenCalled()
  })

  it('stops at the first file whose streamed hash differs, downloads no more and offers no Retry', async () => {
    const { driver, log } = fakeDriver({
      downloadFile: async ({ row: planned }) => {
        if (planned.fileName === 'model.onnx') {
          throw new HashMismatchError(planned.fileName, '0'.repeat(64))
        }
      },
    })
    renderDialog({ init: HF_INIT, driver })

    await acceptLicense()
    await confirmOptions()

    expect(await screen.findByText(t('embedder:failedTitle.hashMismatch'))).toBeTruthy()
    await waitFor(() =>
      expect(log.lastIndexOf('deletePartial')).toBeGreaterThan(
        log.indexOf('downloadFile:model.onnx'),
      ),
    )
    expect(driver.downloadFile.mock.calls.map(([args]) => args.row.fileName)).toEqual([
      'model.onnx',
    ])
    expect(driver.computeSha256).not.toHaveBeenCalled()
    expect(driver.persistInstall).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: t('embedder:action.retry') })).toBeNull()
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

  it.each<[string, () => Promise<EmbedderDeletePartialOutcome>]>([
    [
      'throws',
      async () => {
        throw new Error('EBUSY: resource busy or locked')
      },
    ],
    ['finds the folder claimed', async () => 'claimed'],
    ['finds the folder busy', async () => 'busy'],
    ['finds an installed folder', async () => 'kept-installed'],
  ])(
    'fails before any download when the leftover clear %s, and clears again on Retry',
    async (_label, firstDelete) => {
      let deletes = 0
      const { driver, log } = fakeDriver({
        deletePartial: async () => (deletes++ === 0 ? firstDelete() : 'deleted'),
      })
      const { onResolve } = renderDialog({ init: HF_INIT, driver })

      await acceptLicense()
      await confirmOptions()

      expect(await screen.findByText(t('embedder:failedTitle.downloadFailed'))).toBeTruthy()
      expect(screen.getByText(t('embedder:failure.downloadHint.leftover-kept'))).toBeTruthy()
      expect(screen.queryByText(t('embedder:failure.downloadHint.disk'))).toBeNull()
      expect(driver.downloadFile).not.toHaveBeenCalled()
      const deletesBeforeRetry = driver.deletePartial.mock.calls.length

      fireEvent.click(screen.getByRole('button', { name: t('embedder:action.retry') }))
      await waitFor(() =>
        expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({ kind: 'installed' })),
      )
      expect(driver.deletePartial).toHaveBeenCalledTimes(deletesBeforeRetry + 1)
      expect(log[log.indexOf('downloadFile:model.onnx') - 1]).toBe('deletePartial')
    },
  )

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

  it("blames a rejected download request on the model's listing, not the bundled catalog", async () => {
    const { driver } = fakeDriver({
      downloadFile: async () => {
        throw new EmbedderDownloadError('invalid-request', 'Refusing a write outside the folder')
      },
    })
    renderDialog({ init: HF_INIT, driver })

    await acceptLicense()
    await confirmOptions()

    expect(await screen.findByText(t('embedder:failure.downloadHintInvalidRequestHf'))).toBeTruthy()
    expect(screen.queryByText(t('embedder:failure.downloadHint.invalid-request'))).toBeNull()
  })

  it('reports a refused listing as terminal, with its status and Close only', async () => {
    const { driver } = fakeDriver({
      resolveHfModel: async () => ({
        ok: false,
        failure: { kind: 'refused', message: 'HTTP 403 Forbidden' },
      }),
    })
    const { onResolve } = renderDialog({ init: HF_INIT, driver })

    expect(await screen.findByText(t('embedder:hf.refused'))).toBeTruthy()
    expect(screen.getByText('HTTP 403 Forbidden')).toBeTruthy()
    expect(screen.queryByRole('button', { name: t('embedder:action.retry') })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: t('embedder:action.close') }))
    expect(onResolve).toHaveBeenCalledWith({
      kind: 'error',
      reason: { kind: 'resolve-failed', cause: 'refused', message: 'HTTP 403 Forbidden' },
    })
  })

  it.each([
    [429, 'Too Many Requests', 'embedder:hf.rateLimited', true],
    [403, 'Forbidden', 'embedder:hf.refused', false],
    [451, 'Unavailable For Legal Reasons', 'embedder:hf.refused', false],
  ] as const)(
    'reads a card fetch answered %i as the listing would, not as unreachable',
    async (status, statusText, lead, retryable) => {
      const detail = `Model-card metadata fetch failed: ${status} ${statusText}`
      const { driver } = fakeDriver({
        fetchModelCard: async () => {
          throw new HfStatusError(status, detail)
        },
      })
      renderDialog({ init: HF_INIT, driver })

      expect(await screen.findByText(t(lead))).toBeTruthy()
      expect(screen.getByText(detail)).toBeTruthy()
      expect(screen.queryByText(t('embedder:hf.unreachable'))).toBeNull()
      expect(screen.queryByRole('button', { name: t('embedder:action.retry') }) !== null).toBe(
        retryable,
      )
    },
  )

  it('reads a card fetch with any other status as unreachable', async () => {
    const { driver } = fakeDriver({
      fetchModelCard: async () => {
        throw new HfStatusError(500, 'Model-card metadata fetch failed: 500 Server Error')
      },
    })
    renderDialog({ init: HF_INIT, driver })

    expect(await screen.findByText(t('embedder:hf.unreachable'))).toBeTruthy()
  })

  it('reports a rate-limited listing as retryable, with its status', async () => {
    const { driver } = fakeDriver({
      resolveHfModel: async () => ({
        ok: false,
        failure: { kind: 'rate-limited', message: 'HTTP 429 Too Many Requests' },
      }),
    })
    renderDialog({ init: HF_INIT, driver })

    expect(await screen.findByText(t('embedder:hf.rateLimited'))).toBeTruthy()
    expect(screen.getByText('HTTP 429 Too Many Requests')).toBeTruthy()
    expect(screen.getByRole('button', { name: t('embedder:action.retry') })).toBeTruthy()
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

  it('marks a file with a published hash as matching and one without as hashed', async () => {
    const smoke = deferred<{ dim: number }>()
    const { driver } = fakeDriver({ smokeTestEmbed: () => smoke.promise })
    renderDialog({ init: HF_INIT, driver })

    await acceptLicense()
    await confirmOptions()
    await waitFor(() => expect(driver.smokeTestEmbed).toHaveBeenCalled())

    try {
      expect(screen.getAllByText(t('embedder:verifying.ok'))).toHaveLength(1)
      expect(screen.getAllByText(t('embedder:verifying.hashed'))).toHaveLength(3)
    } finally {
      // A smoke test left pending would hold the model's cleanup past this test.
      smoke.resolve({ dim: 384 })
    }
  })

  it('names the picked EP when the smoke test fails, says the files went and suggests another', async () => {
    const { driver } = fakeDriver({
      smokeTestEmbed: async () => {
        throw new Error('XNNPACK: unsupported operator')
      },
    })
    renderDialog({ init: HF_INIT, driver, executionProviders: ['cpu', 'xnnpack', 'nnapi'] })

    await acceptLicense()
    fireEvent.change(await screen.findByLabelText(t('embedder:executionProvider.label')), {
      target: { value: 'xnnpack' },
    })
    await confirmOptions()

    expect(
      await screen.findByText('The model downloaded and verified, but couldn’t run under XNNPACK.'),
    ).toBeTruthy()
    expect(
      screen.getByText(
        'The downloaded files were removed. Install it again and pick another execution provider.',
      ),
    ).toBeTruthy()
    await waitFor(() => expect(driver.deletePartial).toHaveBeenCalledTimes(2))
  })

  it('fails a runtime.json write as its own terminal failure, logged as such, not as a failed save', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const { driver } = fakeDriver({
      writeRuntimeEp: async () => {
        throw new Error('EACCES: permission denied')
      },
    })
    renderDialog({ init: HF_INIT, driver })

    await acceptLicense()
    await confirmOptions()

    expect(await screen.findByText(t('embedder:failedTitle.runtimeWriteFailed'))).toBeTruthy()
    expect(screen.getByText('EACCES: permission denied')).toBeTruthy()
    expect(screen.queryByText(t('embedder:failure.persistHint'))).toBeNull()
    expect(error).toHaveBeenCalledWith('embedder.runtime_write_failed', {
      modelId: MODEL_ID,
      ep: 'cpu',
      error: 'EACCES: permission denied',
    })
    expect(error).not.toHaveBeenCalledWith('embedder.persist_failed', expect.anything())
    expect(driver.smokeTestEmbed).not.toHaveBeenCalled()
  })

  it('runs no smoke test for an install cancelled while its EP is written', async () => {
    const runtime = deferred()
    const { driver, log } = fakeDriver({ writeRuntimeEp: () => runtime.promise })
    const { onResolve } = renderDialog({ init: HF_INIT, driver })

    await acceptLicense()
    await confirmOptions()
    await waitFor(() => expect(driver.writeRuntimeEp).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: t('embedder:action.cancel') }))
    runtime.resolve()

    await waitFor(() => expect(log.at(-1)).toBe('deletePartial'))
    expect(onResolve).toHaveBeenCalledWith({ kind: 'cancelled' })
    expect(driver.smokeTestEmbed).not.toHaveBeenCalled()
    expect(driver.persistInstall).not.toHaveBeenCalled()
  })

  it('says the files went, naming no EP, when the platform offers one', async () => {
    const { driver } = fakeDriver({
      smokeTestEmbed: async () => {
        throw new Error('unsupported operator')
      },
    })
    renderDialog({ init: HF_INIT, driver })

    await acceptLicense()
    await confirmOptions()

    expect(
      await screen.findByText('The model downloaded correctly but couldn’t be loaded.'),
    ).toBeTruthy()
    expect(
      screen.getByText(
        'The downloaded files were removed. This device couldn’t run the model: check the model card for supported hardware, or try a different model.',
      ),
    ).toBeTruthy()
    expect(screen.getByText('unsupported operator')).toBeTruthy()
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
      source: 'catalog',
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

  it('cleans nothing up when the host unmounts it on the commit, its step still settling', async () => {
    const { driver } = fakeDriver({ smokeTestEmbed: async () => ({ dim: CURATED.dim }) })
    let unmount = () => {}
    const onCommitted = vi.fn(() => unmount())
    unmount = renderDialog({ init: CURATED_INIT, driver, onCommitted }).unmount

    await acceptLicense()

    await waitFor(() => expect(onCommitted).toHaveBeenCalledWith(CURATED.id))
    await flush()
    expect(driver.persistInstall).toHaveBeenCalledTimes(1)
    expect(driver.deletePartial).not.toHaveBeenCalled()
  })

  it('fails a model whose dimension disagrees with the catalog as a dimension mismatch, logs it and cleans up', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const { driver } = fakeDriver({ smokeTestEmbed: async () => ({ dim: CURATED.dim + 1 }) })
    renderDialog({ init: CURATED_INIT, driver })

    await acceptLicense()

    expect(await screen.findByText(t('embedder:failedTitle.dimMismatch'))).toBeTruthy()
    expect(
      screen.getByText(
        t('embedder:failure.dimMismatchLead', { dim: CURATED.dim + 1, expected: CURATED.dim }),
      ),
    ).toBeTruthy()
    expect(screen.queryByText(t('embedder:failure.smokeTestHint'))).toBeNull()
    await waitFor(() => expect(driver.deletePartial).toHaveBeenCalledWith(CURATED.id))
    expect(driver.persistInstall).not.toHaveBeenCalled()
    expect(error).toHaveBeenCalledWith(
      'embedder.smoke_test_failed',
      expect.objectContaining({ modelId: CURATED.id, ep: 'cpu' }),
    )
  })

  // A catalog install picks no EP, so there is none to suggest changing.
  it('suggests no other EP when a curated model fails its smoke test', async () => {
    const { driver } = fakeDriver({
      smokeTestEmbed: async () => {
        throw new Error('unsupported operator')
      },
    })
    renderDialog({ init: CURATED_INIT, driver, executionProviders: ['cpu', 'xnnpack', 'nnapi'] })

    await acceptLicense()

    expect(
      await screen.findByText('The model downloaded correctly but couldn’t be loaded.'),
    ).toBeTruthy()
    expect(
      screen.getByText(
        'The downloaded files were removed. This device couldn’t run the model: check the model card for supported hardware, or try a different model.',
      ),
    ).toBeTruthy()
  })

  it("deletes a full disk's partial download at once, before the failure shows", async () => {
    const { driver, log } = fakeDriver({
      downloadFile: async () => {
        throw new EmbedderDownloadError('disk', 'ENOSPC: no space left on device')
      },
    })
    renderDialog({ init: CURATED_INIT, driver })

    await acceptLicense()

    expect(await screen.findByText(t('embedder:failedTitle.downloadFailed'))).toBeTruthy()
    expect(driver.deletePartial).toHaveBeenCalledTimes(1)
    expect(driver.deletePartial).toHaveBeenCalledWith(CURATED.id)
    expect(log.at(-1)).toBe('deletePartial')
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
      deletePartial: () => firstCleanup.promise.then(() => 'deleted'),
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
          return 'deleted'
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
      return 'deleted'
    })
    try {
      const { driver } = fakeDriver({
        deletePartial: async () => {
          order.push('dialog:deletePartial')
          return 'deleted'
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
        return 'deleted'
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
        return 'deleted'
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
    expect(screen.getByText(t('embedder:failure.hashMismatchHint'))).toBeTruthy()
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

describe('EmbedderDownloadDialog — leaving a retryable failure', () => {
  const failures = {
    download: {
      title: 'embedder:failedTitle.downloadFailed' as const,
      over: {
        downloadFile: async () => {
          throw new EmbedderDownloadError('network', 'connection reset')
        },
      },
    },
    verification: {
      title: 'embedder:failedTitle.verifyError' as const,
      over: {
        computeSha256: async () => {
          throw new Error('crypto module missing')
        },
      },
    },
  } satisfies Record<string, { title: string; over: Partial<DialogDriver> }>

  it.each([
    ['download', 'cancel'],
    ['download', 'unmount'],
    ['verification', 'cancel'],
    ['verification', 'unmount'],
  ] as const)(
    'deletes the bytes a failed %s kept for Retry when the user leaves (%s) instead',
    async (failure, how) => {
      const { driver } = fakeDriver(failures[failure].over)
      const { unmount } = renderDialog({ init: CURATED_INIT, driver })

      await acceptLicense()
      expect(await screen.findByText(t(failures[failure].title))).toBeTruthy()
      await flush()
      expect(driver.deletePartial).not.toHaveBeenCalled()

      if (how === 'cancel') {
        fireEvent.click(screen.getByRole('button', { name: t('embedder:action.cancel') }))
      } else {
        unmount()
      }
      await waitFor(() => expect(driver.deletePartial).toHaveBeenCalledWith(CURATED.id))
    },
  )

  it('deletes nothing for a committed install when the dialog unmounts after a retry succeeded', async () => {
    let attempts = 0
    const { driver } = fakeDriver({
      smokeTestEmbed: async () => ({ dim: CURATED.dim }),
      downloadFile: async () => {
        if (attempts++ === 0) throw new EmbedderDownloadError('network', 'connection reset')
      },
      computeSha256: async ({ fileName }) =>
        buildDownloadPlan(CURATED).find((planned) => planned.fileName === fileName)
          ?.expectedSha256 ?? '',
    })
    const { onResolve, unmount } = renderDialog({ init: CURATED_INIT, driver })

    await acceptLicense()
    fireEvent.click(await screen.findByRole('button', { name: t('embedder:action.retry') }))
    await waitFor(() =>
      expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({ kind: 'installed' })),
    )
    unmount()
    await flush()

    expect(driver.deletePartial).not.toHaveBeenCalled()
  })
})

describe('EmbedderDownloadDialog — the HF-id install options', () => {
  it('downloads the picked graph and commits the picked EP and the prefixes verbatim', async () => {
    const { driver, log } = fakeDriver({ smokeTestEmbed: async () => ({ dim: 768 }) })
    const { onResolve } = renderDialog({
      init: HF_INIT,
      driver,
      executionProviders: ['cpu', 'xnnpack', 'nnapi'],
    })

    await acceptLicense()
    fireEvent.change(await screen.findByLabelText(t('embedder:options.modelFile')), {
      target: { value: QUANTIZED.repoPath },
    })
    fireEvent.change(screen.getByLabelText(t('embedder:executionProvider.label')), {
      target: { value: 'xnnpack' },
    })
    fireEvent.change(screen.getByLabelText(t('embedder:options.documentPrefix')), {
      target: { value: 'search_document: ' },
    })
    fireEvent.change(screen.getByLabelText(t('embedder:options.queryPrefix')), {
      target: { value: ' query:  ' },
    })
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
    expect(persisted?.manifest).toStrictEqual({
      source: 'hf-id',
      dim: 768,
      files: HF_FILES,
      documentPrefix: 'search_document: ',
      queryPrefix: ' query:  ',
    })
    expect(persisted?.attestation).toMatchObject({ files: { 'model.onnx': QUANTIZED_SHA } })
  })
})

const BUNDLE: ImportBundle = {
  handle: 'pick-1',
  files: [
    { name: 'model_quantized.onnx', sizeBytes: 42_000_000 },
    { name: 'config.json', sizeBytes: 1_000 },
    { name: 'tokenizer.json', sizeBytes: 1_200_000 },
    { name: 'tokenizer_config.json', sizeBytes: 3_000 },
  ],
}
const IMPORT_INIT: DialogInit = { kind: 'import', bundle: BUNDLE }
const STAGED: StagedImportFile[] = [
  { fileName: 'model.onnx', sha256: '1'.repeat(64) },
  { fileName: 'config.json', sha256: '2'.repeat(64) },
  { fileName: 'tokenizer.json', sha256: '3'.repeat(64) },
  { fileName: 'tokenizer_config.json', sha256: '4'.repeat(64) },
]
const THREE_EPS: readonly ExecutionProviderName[] = ['cpu', 'xnnpack', 'nnapi']

const idField = () => screen.getByTestId<HTMLInputElement>('embedder-import-model-id')
const epSelect = () =>
  screen.getByLabelText<HTMLSelectElement>(t('embedder:executionProvider.label'))

async function confirmImport(ep?: ExecutionProviderName): Promise<void> {
  fireEvent.change(await screen.findByTestId('embedder-import-model-id'), {
    target: { value: IMPORT_ID },
  })
  if (ep !== undefined) fireEvent.change(epSelect(), { target: { value: ep } })
  fireEvent.click(screen.getByTestId('embedder-import-submit'))
}

describe('EmbedderDownloadDialog — a file import', () => {
  it('cleans nothing up after a committed import when the host unmounts it on the commit', async () => {
    const { driver, log } = fakeDriver({
      stageImport: async () => STAGED,
      smokeTestEmbed: async () => ({ dim: 256 }),
    })
    let unmount = () => {}
    const onCommitted = vi.fn(() => unmount())
    unmount = renderDialog({ init: IMPORT_INIT, driver, onCommitted }).unmount

    await confirmImport()

    await waitFor(() => expect(onCommitted).toHaveBeenCalledWith(IMPORT_ID))
    await flush()
    // Only the leftover clear before the stage.
    expect(log.filter((entry) => entry === 'deletePartial')).toHaveLength(1)
    expect(log.indexOf('deletePartial')).toBeLessThan(log.indexOf('stageImport'))
  })

  it('returns to import-confirm with the picks kept when the smoke test fails, then installs under another EP', async () => {
    let smokeRuns = 0
    const { driver, log } = fakeDriver({
      stageImport: async () => STAGED,
      smokeTestEmbed: async () => {
        smokeRuns += 1
        if (smokeRuns === 1) throw new Error('XNNPACK: unsupported operator')
        return { dim: 256 }
      },
    })
    const { onResolve } = renderDialog({
      init: IMPORT_INIT,
      driver,
      executionProviders: THREE_EPS,
    })

    await confirmImport('xnnpack')

    expect(
      await screen.findByText(
        t('embedder:import.smokeFailed', { ep: t('embedder:executionProvider.option.xnnpack') }),
      ),
    ).toBeTruthy()
    expect(screen.getByText('XNNPACK: unsupported operator')).toBeTruthy()
    expect(idField().value).toBe(IMPORT_ID)
    expect(epSelect().value).toBe('xnnpack')
    // Leftover clear, stage, EP, smoke test, then the staged folder's cleanup.
    expect(log).toEqual([
      'deletePartial',
      'stageImport',
      'writeRuntimeEp:xnnpack',
      'smokeTestEmbed',
      'deletePartial',
    ])
    expect(onResolve).not.toHaveBeenCalled()

    fireEvent.change(epSelect(), { target: { value: 'nnapi' } })
    fireEvent.click(screen.getByTestId('embedder-import-submit'))

    await waitFor(() =>
      expect(onResolve).toHaveBeenCalledWith({
        kind: 'installed',
        modelId: IMPORT_ID,
        meta: expect.anything(),
      }),
    )
    expect(log.slice(5)).toEqual([
      'deletePartial',
      'stageImport',
      'writeRuntimeEp:nnapi',
      'smokeTestEmbed',
      'persistInstall',
    ])
    expect(driver.stageImport).toHaveBeenLastCalledWith({ modelId: IMPORT_ID, bundle: BUNDLE })
    expect(driver.persistInstall).toHaveBeenCalledWith({
      source: 'custom-import',
      modelId: IMPORT_ID,
      licenseText: null,
      attestation: {
        source: 'custom-import',
        timestamp: expect.any(Number),
        userAttested: true,
        files: Object.fromEntries(STAGED.map((file) => [file.fileName, file.sha256])),
      },
      manifest: {
        source: 'custom-import',
        dim: 256,
        files: STAGED.map((file) => file.fileName),
      },
    })
  })

  it('commits non-empty prefixes verbatim and leaves empty ones out', async () => {
    const { driver } = fakeDriver({ stageImport: async () => STAGED })
    const { onResolve } = renderDialog({ init: IMPORT_INIT, driver })

    fireEvent.change(await screen.findByLabelText(t('embedder:options.documentPrefix')), {
      target: { value: 'search_document: ' },
    })
    await confirmImport()

    await waitFor(() =>
      expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({ kind: 'installed' })),
    )
    expect(driver.persistInstall.mock.calls[0]?.[0].manifest).toStrictEqual({
      source: 'custom-import',
      dim: 384,
      files: STAGED.map((file) => file.fileName),
      documentPrefix: 'search_document: ',
    })
  })

  it('fails under the removal mark before any clear or copy, as an embedder error', async () => {
    const mark = tryMarkLocalModelForRemoval(IMPORT_ID)
    if (!mark.ok) throw new Error('The mark must take')
    const { driver, log } = fakeDriver({ stageImport: async () => STAGED })
    renderDialog({ init: IMPORT_INIT, driver })

    await confirmImport()

    expect(await screen.findByText(t('embedder:failedTitle.embedderError'))).toBeTruthy()
    expect(screen.getByText(REMOVAL_REFUSAL(IMPORT_ID))).toBeTruthy()
    expect(log).toEqual([])
  })

  it('never reaches the driver for an id that names an install', async () => {
    const { driver, log } = fakeDriver({ stageImport: async () => STAGED })
    renderDialog({
      init: IMPORT_INIT,
      driver,
      findCollision: (id) => (id === IMPORT_ID ? { kind: 'installed' } : null),
    })

    await confirmImport()

    expect(await screen.findByText(t('embedder:import.alreadyInstalled'))).toBeTruthy()
    expect(screen.getByTestId<HTMLButtonElement>('embedder-import-submit').disabled).toBe(true)
    await flush()
    expect(log).toEqual([])
  })

  it('cancels a copy in flight and deletes the staged folder after it settles', async () => {
    const copy = deferred<StagedImportFile[]>()
    const { driver, log } = fakeDriver({
      stageImport: () => copy.promise,
      cancelStage: async () => {
        copy.reject(new Error('Stage cancelled'))
      },
    })
    const { onResolve } = renderDialog({ init: IMPORT_INIT, driver })

    await confirmImport()
    await waitFor(() => expect(driver.stageImport).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: t('embedder:action.cancel') }))

    await waitFor(() =>
      expect(log.slice(-3)).toEqual(['stageImport', 'cancelStage', 'deletePartial']),
    )
    expect(onResolve).toHaveBeenCalledWith({ kind: 'cancelled' })
    expect(driver.smokeTestEmbed).not.toHaveBeenCalled()
    expect(driver.persistInstall).not.toHaveBeenCalled()
  })

  it('starts no stage before a cancelled stage that still finished its copy has been deleted', async () => {
    const order: string[] = []
    const copy = deferred<StagedImportFile[]>()
    // A cancel landing after the last file: the copy still settles with every file staged.
    const first = fakeDriver({
      stageImport: () => copy.promise,
      deletePartial: async () => {
        order.push('first:deletePartial')
        return 'deleted'
      },
    })
    const firstView = renderDialog({ init: IMPORT_INIT, driver: first.driver })
    await confirmImport()
    await waitFor(() => expect(first.driver.stageImport).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: t('embedder:action.cancel') }))
    firstView.unmount()
    order.length = 0

    const second = fakeDriver({
      stageImport: async () => {
        order.push('second:stageImport')
        return STAGED
      },
    })
    renderDialog({ init: IMPORT_INIT, driver: second.driver })
    await confirmImport()
    await flush()
    expect(second.driver.stageImport).not.toHaveBeenCalled()

    copy.resolve(STAGED)
    await waitFor(() => expect(second.driver.stageImport).toHaveBeenCalled())
    expect(order).toEqual(['first:deletePartial', 'second:stageImport'])
    expect(first.driver.cancelStage).toHaveBeenCalledWith(IMPORT_ID)
    expect(first.driver.writeRuntimeEp).not.toHaveBeenCalled()
  })

  it('runs no smoke test for an import cancelled while its EP is written', async () => {
    const runtime = deferred()
    const { driver, log } = fakeDriver({
      stageImport: async () => STAGED,
      writeRuntimeEp: () => runtime.promise,
    })
    renderDialog({ init: IMPORT_INIT, driver })

    await confirmImport()
    await waitFor(() => expect(driver.writeRuntimeEp).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: t('embedder:action.cancel') }))
    runtime.resolve()

    await waitFor(() => expect(log.at(-1)).toBe('deletePartial'))
    expect(driver.smokeTestEmbed).not.toHaveBeenCalled()
    expect(driver.cancelStage).not.toHaveBeenCalled()
  })

  it('cleans up an import abandoned while it waits on an earlier cleanup, after it, without deadlock', async () => {
    const order: string[] = []
    const earlier = deferred()
    void runModelCleanup(IMPORT_ID, async () => {
      await earlier.promise
      order.push('earlier:settled')
      return 'deleted'
    })
    try {
      const { driver } = fakeDriver({
        deletePartial: async () => {
          order.push('dialog:deletePartial')
          return 'deleted'
        },
      })
      renderDialog({ init: IMPORT_INIT, driver })
      await confirmImport()
      await flush()
      expect(driver.deletePartial).not.toHaveBeenCalled()

      fireEvent.click(screen.getByRole('button', { name: t('embedder:action.cancel') }))
      await flush()
      expect(driver.deletePartial).not.toHaveBeenCalled()

      earlier.resolve()
      await waitFor(() => expect(driver.deletePartial).toHaveBeenCalledWith(IMPORT_ID))
      expect(order).toEqual(['earlier:settled', 'dialog:deletePartial'])
      await awaitModelCleanup(IMPORT_ID)
      expect(driver.stageImport).not.toHaveBeenCalled()
    } finally {
      earlier.resolve()
    }
  })
})

describe('EmbedderDownloadDialog — a cancel once the commit has started', () => {
  const paths = {
    'HF-id download': {
      init: HF_INIT,
      modelId: MODEL_ID,
      over: {},
      start: async () => {
        await acceptLicense()
        await confirmOptions()
      },
    },
    'import saving': {
      init: IMPORT_INIT,
      modelId: IMPORT_ID,
      over: { stageImport: async () => STAGED },
      start: () => confirmImport(),
    },
  } satisfies Record<
    string,
    { init: DialogInit; modelId: string; over: Partial<DialogDriver>; start: () => Promise<void> }
  >

  async function cancelDuringPersist(path: keyof typeof paths) {
    const persist = deferred()
    const { driver } = fakeDriver({ ...paths[path].over, persistInstall: () => persist.promise })
    const onOpenChange = vi.fn<(open: boolean) => void>()
    const { onResolve } = renderDialog({ init: paths[path].init, driver, onOpenChange })

    await paths[path].start()
    await waitFor(() => expect(driver.persistInstall).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: t('embedder:action.cancel') }))
    await flush()
    expect(onResolve).not.toHaveBeenCalled()
    expect(onOpenChange).not.toHaveBeenCalled()
    return { persist, driver, onResolve, onOpenChange }
  }

  it.each(Object.keys(paths) as (keyof typeof paths)[])(
    'waits for the commit and reports the install it made (%s)',
    async (path) => {
      const { persist, driver, onResolve, onOpenChange } = await cancelDuringPersist(path)

      persist.resolve()

      await waitFor(() =>
        expect(onResolve).toHaveBeenCalledWith({
          kind: 'installed',
          modelId: paths[path].modelId,
          meta: expect.anything(),
        }),
      )
      expect(onResolve).toHaveBeenCalledTimes(1)
      expect(onOpenChange).toHaveBeenCalledWith(false)
      expect(driver.cancelDownload).not.toHaveBeenCalled()
      expect(driver.cancelStage).not.toHaveBeenCalled()
    },
  )

  it.each([
    ['HF-id download', 'during the cleanup'],
    ['import saving', 'during the cleanup'],
    ['HF-id download', 'during the commit and again during the cleanup'],
    ['import saving', 'during the commit and again during the cleanup'],
  ] as const)(
    'reports a failed commit, not a cancel, when cancelled while its files are deleted (%s, %s)',
    async (path, when) => {
      const persist = deferred()
      const cleanupHeld = deferred()
      let persisted = false
      let cleaningAfterCommit = false
      const { driver } = fakeDriver({
        ...paths[path].over,
        persistInstall: () => {
          persisted = true
          return persist.promise
        },
        deletePartial: () => {
          if (!persisted) return Promise.resolve('deleted')
          cleaningAfterCommit = true
          return cleanupHeld.promise.then(() => 'deleted')
        },
      })
      const onOpenChange = vi.fn<(open: boolean) => void>()
      const { onResolve } = renderDialog({ init: paths[path].init, driver, onOpenChange })
      const pressCancel = () =>
        fireEvent.click(screen.getByRole('button', { name: t('embedder:action.cancel') }))

      await paths[path].start()
      await waitFor(() => expect(driver.persistInstall).toHaveBeenCalled())
      if (when !== 'during the cleanup') pressCancel()
      persist.reject(new Error('EACCES: permission denied'))
      await waitFor(() => expect(cleaningAfterCommit).toBe(true))
      pressCancel()
      await flush()
      expect(onResolve).not.toHaveBeenCalled()

      cleanupHeld.resolve()
      await waitFor(() =>
        expect(onResolve).toHaveBeenCalledWith({
          kind: 'error',
          reason: {
            kind: 'persist-failed',
            message: 'EACCES: permission denied',
            filesRemoved: true,
          },
        }),
      )
      expect(onResolve).toHaveBeenCalledTimes(1)
      expect(onOpenChange).toHaveBeenCalledWith(false)
    },
  )

  it.each(Object.keys(paths) as (keyof typeof paths)[])(
    'reports a failed commit to a Cancel that lands before its failure renders (%s)',
    async (path) => {
      const persist = deferred()
      const { driver } = fakeDriver({
        ...paths[path].over,
        persistInstall: () => persist.promise,
      })
      const onOpenChange = vi.fn<(open: boolean) => void>()
      const { onResolve } = renderDialog({ init: paths[path].init, driver, onOpenChange })

      await paths[path].start()
      await waitFor(() => expect(driver.persistInstall).toHaveBeenCalled())
      const cancel = screen.getByRole('button', { name: t('embedder:action.cancel') })
      persist.reject(new Error('EACCES: permission denied'))
      // Microtasks only: the step reaches its dispatch, but React renders on a later task, so the
      // button still runs the handler of the in-progress render.
      for (let hop = 0; hop < 100; hop += 1) await Promise.resolve()
      fireEvent.click(cancel)

      await waitFor(() =>
        expect(onResolve).toHaveBeenCalledWith({
          kind: 'error',
          reason: {
            kind: 'persist-failed',
            message: 'EACCES: permission denied',
            filesRemoved: true,
          },
        }),
      )
      expect(onResolve).toHaveBeenCalledTimes(1)
      expect(onOpenChange).toHaveBeenCalledWith(false)
    },
  )

  it('cancels at once from the import form a failed commit returned to', async () => {
    const { driver } = fakeDriver({
      stageImport: async () => STAGED,
      persistInstall: async () => {
        throw new Error('EACCES: permission denied')
      },
    })
    const onOpenChange = vi.fn<(open: boolean) => void>()
    const { onResolve } = renderDialog({ init: IMPORT_INIT, driver, onOpenChange })

    await confirmImport()
    expect(await screen.findByText('EACCES: permission denied')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: t('embedder:action.cancel') }))

    expect(onResolve).toHaveBeenCalledWith({ kind: 'cancelled' })
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('cancels at once an import retried after a failed commit, before its new commit starts', async () => {
    let persists = 0
    const copy = deferred<StagedImportFile[]>()
    const { driver } = fakeDriver({
      stageImport: () => (persists === 0 ? Promise.resolve(STAGED) : copy.promise),
      cancelStage: async () => {
        copy.reject(new Error('Stage cancelled'))
      },
      persistInstall: async () => {
        persists += 1
        throw new Error('EACCES: permission denied')
      },
    })
    const { onResolve } = renderDialog({ init: IMPORT_INIT, driver })

    await confirmImport()
    await waitFor(() => expect(driver.persistInstall).toHaveBeenCalled())
    fireEvent.click(await screen.findByTestId('embedder-import-submit'))
    await waitFor(() => expect(driver.stageImport).toHaveBeenCalledTimes(2))
    fireEvent.click(screen.getByRole('button', { name: t('embedder:action.cancel') }))

    expect(onResolve).toHaveBeenCalledWith({ kind: 'cancelled' })
  })

  it.each(Object.keys(paths) as (keyof typeof paths)[])(
    'waits for the commit and reports its failure (%s)',
    async (path) => {
      const { persist, onResolve, onOpenChange } = await cancelDuringPersist(path)

      persist.reject(new Error('EACCES: permission denied'))

      await waitFor(() =>
        expect(onResolve).toHaveBeenCalledWith({
          kind: 'error',
          reason: {
            kind: 'persist-failed',
            message: 'EACCES: permission denied',
            filesRemoved: true,
          },
        }),
      )
      expect(onResolve).toHaveBeenCalledTimes(1)
      expect(onOpenChange).toHaveBeenCalledWith(false)
    },
  )
})

describe('EmbedderDownloadDialog — a remount', () => {
  it('runs an HF-id install to the end under StrictMode, which abandons its first mount', async () => {
    const { driver } = fakeDriver()
    const onResolve = vi.fn<(result: DialogResolution) => void>()
    render(
      <StrictMode>
        <EmbedderDownloadDialog
          open
          onOpenChange={() => {}}
          init={HF_INIT}
          driver={driver}
          onResolve={onResolve}
          findCollision={() => null}
          executionProviders={['cpu']}
        />
      </StrictMode>,
    )

    await acceptLicense()
    await confirmOptions()

    await waitFor(() =>
      expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({ kind: 'installed' })),
    )
    expect(driver.persistInstall).toHaveBeenCalledTimes(1)
  })
})

describe("EmbedderDownloadDialog — a commit's host follow-ups", () => {
  const paths = {
    curated: {
      init: CURATED_INIT,
      modelId: CURATED.id,
      over: { smokeTestEmbed: async () => ({ dim: CURATED.dim }) },
      start: acceptLicense,
    },
    'HF-id': {
      init: HF_INIT,
      modelId: MODEL_ID,
      over: {},
      start: async () => {
        await acceptLicense()
        await confirmOptions()
      },
    },
    import: {
      init: IMPORT_INIT,
      modelId: IMPORT_ID,
      over: { stageImport: async () => STAGED },
      start: () => confirmImport(),
    },
  } satisfies Record<
    string,
    { init: DialogInit; modelId: string; over: Partial<DialogDriver>; start: () => Promise<void> }
  >
  const pathNames = Object.keys(paths) as (keyof typeof paths)[]

  it.each(pathNames)('reports the commit before it resolves the install (%s)', async (path) => {
    const order: string[] = []
    const { driver } = fakeDriver(paths[path].over)
    const { onResolve } = renderDialog({
      init: paths[path].init,
      driver,
      onCommitted: (modelId) => order.push(`committed:${modelId}`),
    })
    onResolve.mockImplementation((result) => {
      order.push(`resolved:${result.kind}`)
    })

    await paths[path].start()

    await waitFor(() => expect(onResolve).toHaveBeenCalled())
    expect(order).toEqual([`committed:${paths[path].modelId}`, 'resolved:installed'])
  })

  it.each(pathNames)(
    'reports a commit that lands after an unmount, though nothing resolves (%s)',
    async (path) => {
      const persist = deferred()
      const onCommitted = vi.fn<(modelId: string) => void>()
      const { driver } = fakeDriver({ ...paths[path].over, persistInstall: () => persist.promise })
      const { onResolve, unmount } = renderDialog({ init: paths[path].init, driver, onCommitted })

      await paths[path].start()
      await waitFor(() => expect(driver.persistInstall).toHaveBeenCalled())
      unmount()
      persist.resolve()

      await waitFor(() => expect(onCommitted).toHaveBeenCalledWith(paths[path].modelId))
      expect(onCommitted).toHaveBeenCalledTimes(1)
      expect(onResolve).not.toHaveBeenCalled()
    },
  )

  it.each(pathNames)('reports nothing for a commit that fails (%s)', async (path) => {
    const onCommitted = vi.fn<(modelId: string) => void>()
    const { driver } = fakeDriver({
      ...paths[path].over,
      persistInstall: async () => {
        throw new Error('EACCES: permission denied')
      },
    })
    const { onResolve } = renderDialog({ init: paths[path].init, driver, onCommitted })

    await paths[path].start()

    await waitFor(() => expect(driver.deletePartial).toHaveBeenCalled())
    await flush()
    expect(onCommitted).not.toHaveBeenCalled()
    expect(onResolve).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'installed' }))
  })
})

describe('EmbedderDownloadDialog — declining the license', () => {
  it.each([
    ['a curated', CURATED_INIT],
    ['an HF-id', HF_INIT],
  ] as const)(
    'resolves %s run as declined once, touching no file and showing no install',
    async (_label, init) => {
      const { driver, log } = fakeDriver()
      const onOpenChange = vi.fn<(open: boolean) => void>()
      const { onResolve } = renderDialog({ init, driver, onOpenChange })

      fireEvent.click(await screen.findByRole('button', { name: t('embedder:action.decline') }))
      await flush()

      expect(onResolve).toHaveBeenCalledTimes(1)
      expect(onResolve).toHaveBeenCalledWith({ kind: 'declined' })
      expect(onOpenChange).toHaveBeenCalledWith(false)
      expect(screen.queryByText(t('embedder:done'))).toBeNull()
      expect(
        log.filter((entry) => entry !== 'fetchModelCard' && entry !== 'resolveHfModel'),
      ).toEqual([])
    },
  )
})

describe('EmbedderDownloadDialog — a failure says whether its files went', () => {
  const XNNPACK = t('embedder:executionProvider.option.xnnpack')
  const throwing = async (): Promise<never> => {
    throw new Error('unsupported operator')
  }
  const startHfId = async () => {
    await acceptLicense()
    await confirmOptions()
  }
  const paths = {
    'a curated smoke test': {
      init: CURATED_INIT,
      eps: ['cpu'],
      clearsFirst: 0,
      over: { smokeTestEmbed: throwing },
      start: acceptLicense,
      removed: t('embedder:failure.smokeTestHint'),
      kept: t('embedder:failure.smokeTestHintKept'),
    },
    'an HF-id smoke test on a one-EP platform': {
      init: HF_INIT,
      eps: ['cpu'],
      clearsFirst: 1,
      over: { smokeTestEmbed: throwing },
      start: startHfId,
      removed: t('embedder:failure.smokeTestHint'),
      kept: t('embedder:failure.smokeTestHintKept'),
    },
    'an HF-id smoke test under a picked EP': {
      init: HF_INIT,
      eps: THREE_EPS,
      clearsFirst: 1,
      over: { smokeTestEmbed: throwing },
      start: startHfId,
      removed: t('embedder:failure.smokeTestHintOtherEp'),
      kept: t('embedder:failure.smokeTestHintOtherEpKept'),
    },
    'a full-disk download': {
      init: CURATED_INIT,
      eps: ['cpu'],
      clearsFirst: 0,
      over: {
        downloadFile: async () => {
          throw new EmbedderDownloadError('disk', 'ENOSPC: no space left on device')
        },
      },
      start: acceptLicense,
      removed: t('embedder:failure.downloadHint.disk'),
      kept: t('embedder:failure.downloadHintDiskKept'),
    },
    'a hash mismatch': {
      init: CURATED_INIT,
      eps: ['cpu'],
      clearsFirst: 0,
      over: { computeSha256: async () => '0'.repeat(64) },
      start: acceptLicense,
      removed: t('embedder:failure.hashMismatchHint'),
      kept: t('embedder:failure.hashMismatchHintKept'),
    },
    'an import smoke test': {
      init: IMPORT_INIT,
      eps: THREE_EPS,
      clearsFirst: 1,
      over: { stageImport: async () => STAGED, smokeTestEmbed: throwing },
      start: () => confirmImport('xnnpack'),
      removed: t('embedder:import.smokeFailed', { ep: XNNPACK }),
      kept: t('embedder:import.smokeFailedKept', { ep: XNNPACK }),
    },
    'an import smoke test on a one-EP platform': {
      init: IMPORT_INIT,
      eps: ['cpu'],
      clearsFirst: 1,
      over: { stageImport: async () => STAGED, smokeTestEmbed: throwing },
      start: () => confirmImport(),
      removed: t('embedder:import.smokeFailedOneEp'),
      kept: t('embedder:import.smokeFailedOneEpKept'),
    },
    'a curated commit': {
      init: CURATED_INIT,
      eps: ['cpu'],
      clearsFirst: 0,
      over: { smokeTestEmbed: async () => ({ dim: CURATED.dim }), persistInstall: throwing },
      start: acceptLicense,
      removed: t('embedder:failure.persistHint'),
      kept: t('embedder:failure.persistHintKept'),
    },
    'an HF-id commit': {
      init: HF_INIT,
      eps: ['cpu'],
      clearsFirst: 1,
      over: { persistInstall: throwing },
      start: startHfId,
      removed: t('embedder:failure.persistHint'),
      kept: t('embedder:failure.persistHintKept'),
    },
    'an import commit': {
      init: IMPORT_INIT,
      eps: ['cpu'],
      clearsFirst: 1,
      over: { stageImport: async () => STAGED, persistInstall: throwing },
      start: () => confirmImport(),
      removed: t('embedder:import.persistFailed'),
      kept: t('embedder:import.persistFailedKept'),
    },
  } satisfies Record<
    string,
    {
      init: DialogInit
      eps: readonly ExecutionProviderName[]
      clearsFirst: number
      over: Partial<DialogDriver>
      start: () => Promise<void>
      removed: string
      kept: string
    }
  >

  const outcomes = {
    'deletes the folder': { cleanup: async () => 'deleted', gone: true },
    'finds it claimed': { cleanup: async () => 'claimed', gone: false },
    throws: {
      cleanup: async () => {
        throw new Error('EBUSY: resource busy or locked')
      },
      gone: false,
    },
  } satisfies Record<
    string,
    { cleanup: () => Promise<EmbedderDeletePartialOutcome>; gone: boolean }
  >

  it.each(
    (Object.keys(paths) as (keyof typeof paths)[]).flatMap((path) =>
      (Object.keys(outcomes) as (keyof typeof outcomes)[]).map(
        (outcome) => [path, outcome] as const,
      ),
    ),
  )("after %s, a cleanup that %s decides the hint's claim", async (path, outcome) => {
    const { init, eps, clearsFirst, over, start, removed, kept } = paths[path]
    let deletes = 0
    const { driver } = fakeDriver({
      ...over,
      // A run's own clears before the failure succeed; only the failure's cleanup is under test.
      deletePartial: () =>
        deletes++ < clearsFirst ? Promise.resolve('deleted') : outcomes[outcome].cleanup(),
    })
    renderDialog({ init, driver, executionProviders: eps })

    await start()

    const { gone } = outcomes[outcome]
    expect(await screen.findByText(gone ? removed : kept)).toBeTruthy()
    expect(screen.queryByText(gone ? kept : removed)).toBeNull()
    expect(driver.deletePartial).toHaveBeenCalledTimes(clearsFirst + 1)
  })
})

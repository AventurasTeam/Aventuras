import { afterEach, describe, expect, it, vi } from 'vitest'

import type {
  ImportBundle,
  PersistInstallArgs,
} from '@/components/compounds/embedder-download-dialog-machine'
import type { EmbedderBridge, EmbedderDownloadProgress } from '@/types/embedder-bridge'

import { getCatalogEntry } from '../catalog'
import { __resetRemovalMarksForTest, tryMarkLocalModelForRemoval } from '../local/removal-mark'
import { EmbedderInitError } from '../types'
import { buildDownloadPlan, type DownloadPlanRow } from './catalog-files'
import { createEmbedderDownloadDriver } from './driver'
import { EmbedderDownloadError, HashMismatchError, ImportCancelledError } from './failure'
import { resolveHfModel } from './hf-model'

const entry = getCatalogEntry('Xenova/all-MiniLM-L6-v2')
if (!entry) throw new Error('fixture missing: Xenova/all-MiniLM-L6-v2')

const plan = buildDownloadPlan(entry)
const modelRow = plan.find((row) => row.fileName === 'model.onnx')
if (!modelRow) throw new Error('fixture missing model.onnx row')

const HF_ID = 'acme/tiny-embedder'
const HF_SHA = '5090578d9565bb06545b4552f76e6bc2c93e4a66'
const STREAMED = 'c'.repeat(64)

const lfsRow: DownloadPlanRow = {
  url: `https://huggingface.co/${HF_ID}/resolve/${HF_SHA}/onnx/model_quantized.onnx`,
  fileName: 'model.onnx',
  repoPath: 'onnx/model_quantized.onnx',
  expectedSha256: '9'.repeat(64),
  sizeBytes: 460_000,
}

const nullHashRow: DownloadPlanRow = {
  url: `https://huggingface.co/${HF_ID}/resolve/${HF_SHA}/config.json`,
  fileName: 'config.json',
  repoPath: 'config.json',
  expectedSha256: null,
  sizeBytes: 1_700,
}

function makeBridge(overrides: Partial<EmbedderBridge> = {}): EmbedderBridge {
  return {
    embed: vi.fn(),
    countTokens: vi.fn(async () => ({ ok: true, counts: [] as number[] }) as const),
    smokeTest: vi.fn(async () => ({ ok: true, dim: 384 }) as const),
    recordTestOutcome: vi.fn(async () => ({ ok: true }) as const),
    listInstalled: vi.fn(async () => []),
    downloadFile: vi.fn(async () => ({ ok: true, sha256: STREAMED }) as const),
    persistInstall: vi.fn(async () => undefined),
    cancelDownload: vi.fn(async () => undefined),
    cancelEmbed: vi.fn(async () => undefined),
    deletePartial: vi.fn(async () => 'deleted' as const),
    removeInstalled: vi.fn(async () => ({ ok: true }) as const),
    onDownloadProgress: vi.fn(() => () => {}),
    setRuntimeEp: vi.fn(async () => ({ ok: true }) as const),
    pickImportFiles: vi.fn(async () => ({ ok: true, pick: null }) as const),
    stageImport: vi.fn(
      async () => ({ ok: true, files: [] as { fileName: string; sha256: string }[] }) as const,
    ),
    cancelStage: vi.fn(async () => undefined),
    releaseImportPick: vi.fn(async () => undefined),
    ...overrides,
  }
}

function installBridge(overrides: Partial<EmbedderBridge> = {}): EmbedderBridge {
  const bridge = makeBridge(overrides)
  vi.stubGlobal('window', { aventurasEmbedder: bridge })
  return bridge
}

type ArgsFrom<S extends PersistInstallArgs['source']> = Extract<PersistInstallArgs, { source: S }>

const catalogArgs = (licenseText: string): ArgsFrom<'catalog'> => ({
  source: 'catalog',
  modelId: entry.id,
  licenseText,
  attestation: {
    source: 'catalog',
    timestamp: 1_700_000_000_000,
    sourceUrl: `https://huggingface.co/${entry.id}`,
    revision: entry.huggingfaceRevision,
  },
  manifest: { source: 'catalog', dim: 384, files: Object.keys(entry.files) },
})

const hfArgs: ArgsFrom<'hf-id'> = {
  source: 'hf-id',
  modelId: HF_ID,
  licenseText: '',
  attestation: {
    source: 'hf-id',
    timestamp: 1_700_000_000_000,
    licenseName: '',
    licenseKind: 'model-card',
    sourceUrl: `https://huggingface.co/${HF_ID}`,
    revision: HF_SHA,
    files: {
      'model.onnx': '9'.repeat(64),
      'config.json': STREAMED,
      'tokenizer.json': 'a'.repeat(64),
      'tokenizer_config.json': 'b'.repeat(64),
    },
  },
  manifest: {
    source: 'hf-id',
    dim: 384,
    files: ['model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json'],
    documentPrefix: 'search_document: ',
  },
}

const importArgs: ArgsFrom<'custom-import'> = {
  source: 'custom-import',
  modelId: 'my-org/my-finetune',
  licenseText: null,
  attestation: {
    source: 'custom-import',
    timestamp: 1_700_000_000_000,
    userAttested: true,
    files: {
      'model.onnx': STREAMED,
      'config.json': 'a'.repeat(64),
      'tokenizer.json': 'b'.repeat(64),
      'tokenizer_config.json': 'd'.repeat(64),
    },
  },
  manifest: {
    source: 'custom-import',
    dim: 384,
    files: ['model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json'],
  },
}

afterEach(() => {
  vi.unstubAllGlobals()
  __resetRemovalMarksForTest()
})

describe('createEmbedderDownloadDriver — downloadFile', () => {
  it('sends a catalog row with its url, model id, on-disk name and pinned hash', async () => {
    const bridge = installBridge()

    await createEmbedderDownloadDriver().downloadFile({
      modelId: entry.id,
      row: modelRow,
      onProgress: vi.fn(),
    })

    expect(bridge.downloadFile).toHaveBeenCalledWith({
      url: modelRow.url,
      modelId: entry.id,
      fileName: 'model.onnx',
      expectedSha256: modelRow.expectedSha256,
    })
  })

  it('sends an LFS row with its LFS hash and a row with no published hash as null', async () => {
    const bridge = installBridge()
    const driver = createEmbedderDownloadDriver()

    await driver.downloadFile({ modelId: HF_ID, row: lfsRow, onProgress: vi.fn() })
    await driver.downloadFile({ modelId: HF_ID, row: nullHashRow, onProgress: vi.fn() })

    expect(bridge.downloadFile).toHaveBeenNthCalledWith(1, {
      url: lfsRow.url,
      modelId: HF_ID,
      fileName: 'model.onnx',
      expectedSha256: '9'.repeat(64),
    })
    expect(bridge.downloadFile).toHaveBeenNthCalledWith(2, {
      url: nullHashRow.url,
      modelId: HF_ID,
      fileName: 'config.json',
      expectedSha256: null,
    })
  })

  it("throws main's classification for a network or disk failure", async () => {
    installBridge({
      downloadFile: vi.fn(async () => ({ ok: false, reason: 'network', message: 'boom' }) as const),
    })

    const error = await createEmbedderDownloadDriver()
      .downloadFile({ modelId: HF_ID, row: lfsRow, onProgress: vi.fn() })
      .then(
        () => null,
        (thrown: unknown) => thrown,
      )

    expect(error).toBeInstanceOf(EmbedderDownloadError)
    expect(error).toMatchObject({ code: 'network', message: 'boom' })
  })

  it('throws a cancellation, not a failure, when main reports the transfer cancelled', async () => {
    installBridge({
      downloadFile: vi.fn(
        async () => ({ ok: false, reason: 'cancelled', message: 'aborted' }) as const,
      ),
    })

    await expect(
      createEmbedderDownloadDriver().downloadFile({
        modelId: HF_ID,
        row: lfsRow,
        onProgress: vi.fn(),
      }),
    ).rejects.toThrow('Download cancelled')
  })

  it('subscribes before calling the bridge, filters by model id and file name, and unsubscribes', async () => {
    let emit: ((progress: EmbedderDownloadProgress) => void) | undefined
    const unsubscribe = vi.fn()
    const bridge = installBridge({
      onDownloadProgress: vi.fn((cb) => {
        emit = cb
        return unsubscribe
      }),
      downloadFile: vi.fn(async () => {
        emit?.({ modelId: HF_ID, fileName: 'tokenizer.json', bytesReceived: 5, bytesTotal: 5 })
        emit?.({ modelId: 'acme/other', fileName: 'model.onnx', bytesReceived: 7, bytesTotal: 9 })
        emit?.({ modelId: HF_ID, fileName: 'model.onnx', bytesReceived: 10, bytesTotal: 100 })
        emit?.({ modelId: HF_ID, fileName: 'model.onnx', bytesReceived: 100, bytesTotal: 100 })
        return { ok: true, sha256: STREAMED } as const
      }),
    })
    const onProgress = vi.fn()

    await createEmbedderDownloadDriver().downloadFile({ modelId: HF_ID, row: lfsRow, onProgress })

    expect(onProgress).toHaveBeenCalledTimes(2)
    expect(onProgress).toHaveBeenNthCalledWith(1, 10, 100)
    expect(onProgress).toHaveBeenNthCalledWith(2, 100, 100)
    expect(bridge.onDownloadProgress).toHaveBeenCalledTimes(1)
    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })
})

describe('createEmbedderDownloadDriver — computeSha256', () => {
  it('returns the hash main streamed for a completed download', async () => {
    installBridge()
    const driver = createEmbedderDownloadDriver()

    await driver.downloadFile({ modelId: HF_ID, row: nullHashRow, onProgress: vi.fn() })

    await expect(driver.computeSha256({ modelId: HF_ID, fileName: 'config.json' })).resolves.toBe(
      STREAMED,
    )
  })

  it("throws a hash mismatch carrying main's hash at the file, and keeps no hash to verify", async () => {
    installBridge({
      downloadFile: vi.fn(
        async () =>
          ({
            ok: false,
            reason: 'hash-mismatch',
            message: 'sha mismatch',
            sha256: 'd'.repeat(64),
          }) as const,
      ),
    })
    const driver = createEmbedderDownloadDriver()

    const thrown = await driver
      .downloadFile({ modelId: HF_ID, row: lfsRow, onProgress: vi.fn() })
      .catch((error: unknown) => error)

    expect(thrown).toBeInstanceOf(HashMismatchError)
    expect(thrown).toMatchObject({ fileName: 'model.onnx', sha256: 'd'.repeat(64) })
    await expect(driver.computeSha256({ modelId: HF_ID, fileName: 'model.onnx' })).rejects.toThrow()
  })

  it('throws for a file with no completed download, which the container reads as verify-error', async () => {
    installBridge()

    await expect(
      createEmbedderDownloadDriver().computeSha256({ modelId: HF_ID, fileName: 'model.onnx' }),
    ).rejects.toThrow(/model\.onnx/)
  })

  it('drops the earlier hash when a retry of the file fails', async () => {
    const downloadFile = vi
      .fn<EmbedderBridge['downloadFile']>()
      .mockResolvedValueOnce({ ok: true, sha256: STREAMED })
      .mockResolvedValueOnce({ ok: false, reason: 'network', message: 'reset' })
    installBridge({ downloadFile })
    const driver = createEmbedderDownloadDriver()

    await driver.downloadFile({ modelId: HF_ID, row: lfsRow, onProgress: vi.fn() })
    await expect(
      driver.downloadFile({ modelId: HF_ID, row: lfsRow, onProgress: vi.fn() }),
    ).rejects.toThrow('reset')

    await expect(driver.computeSha256({ modelId: HF_ID, fileName: 'model.onnx' })).rejects.toThrow()
  })

  it('keeps hashes per model', async () => {
    installBridge({
      downloadFile: vi.fn<EmbedderBridge['downloadFile']>(async ({ modelId }) => ({
        ok: true,
        sha256: modelId === HF_ID ? STREAMED : 'e'.repeat(64),
      })),
    })
    const driver = createEmbedderDownloadDriver()

    await driver.downloadFile({ modelId: HF_ID, row: lfsRow, onProgress: vi.fn() })
    await driver.downloadFile({ modelId: 'acme/other', row: lfsRow, onProgress: vi.fn() })

    await expect(driver.computeSha256({ modelId: HF_ID, fileName: 'model.onnx' })).resolves.toBe(
      STREAMED,
    )
    await expect(
      driver.computeSha256({ modelId: 'acme/other', fileName: 'model.onnx' }),
    ).resolves.toBe('e'.repeat(64))
  })
})

describe('createEmbedderDownloadDriver — writeRuntimeEp', () => {
  it("writes the user's EP with no test build: the smoke test that follows is the test", async () => {
    const bridge = installBridge()

    await createEmbedderDownloadDriver().writeRuntimeEp({ modelId: HF_ID, ep: 'cpu' })

    expect(bridge.setRuntimeEp).toHaveBeenCalledWith({
      modelId: HF_ID,
      ep: 'cpu',
      source: 'user',
      test: false,
    })
  })

  it("throws main's refusal as an init error", async () => {
    installBridge({
      setRuntimeEp: vi.fn(async () => ({ ok: false, message: 'EP refused' }) as const),
    })

    await expect(
      createEmbedderDownloadDriver().writeRuntimeEp({ modelId: HF_ID, ep: 'cpu' }),
    ).rejects.toThrow(EmbedderInitError)
  })
})

describe('createEmbedderDownloadDriver — smokeTestEmbed', () => {
  it("resolves the bridge's dimension, leaving the catalog check to the container", async () => {
    const bridge = installBridge({
      smokeTest: vi.fn(async () => ({ ok: true, dim: 768 }) as const),
    })

    await expect(
      createEmbedderDownloadDriver().smokeTestEmbed({ modelId: HF_ID }),
    ).resolves.toEqual({
      dim: 768,
    })
    expect(bridge.smokeTest).toHaveBeenCalledWith({ modelId: HF_ID })
  })

  it('runs under the model hold, so a model marked for removal never reaches the bridge', async () => {
    const bridge = installBridge()
    const mark = tryMarkLocalModelForRemoval(HF_ID)
    if (!mark.ok) throw new Error(`expected the mark, got ${mark.reason}`)

    await expect(createEmbedderDownloadDriver().smokeTestEmbed({ modelId: HF_ID })).rejects.toThrow(
      EmbedderInitError,
    )
    expect(bridge.smokeTest).not.toHaveBeenCalled()
    mark.release()
  })

  it('throws with the bridge error message on smoke-test failure', async () => {
    installBridge({
      smokeTest: vi.fn(
        async () => ({ ok: false, error: { kind: 'call', message: 'crashed' } }) as const,
      ),
    })

    await expect(createEmbedderDownloadDriver().smokeTestEmbed({ modelId: HF_ID })).rejects.toThrow(
      'crashed',
    )
  })
})

describe('createEmbedderDownloadDriver — persistInstall', () => {
  it('passes a catalog install with its license text and no hash of it: main hashes what it writes', async () => {
    const bridge = installBridge()
    const args = catalogArgs('MIT License\n\nPermission is hereby granted...')

    await createEmbedderDownloadDriver().persistInstall(args)

    expect(bridge.persistInstall).toHaveBeenCalledWith({
      source: 'catalog',
      modelId: entry.id,
      licenseText: args.licenseText,
      attestation: args.attestation,
      manifest: args.manifest,
    })
    expect(vi.mocked(bridge.persistInstall).mock.calls[0]?.[0].attestation).not.toHaveProperty(
      'licenseSha256',
    )
  })

  it("passes an HF-id card's empty license text, the files and the prefixes through", async () => {
    const bridge = installBridge()

    await createEmbedderDownloadDriver().persistInstall(hfArgs)

    expect(bridge.persistInstall).toHaveBeenCalledWith({
      source: 'hf-id',
      modelId: HF_ID,
      licenseText: '',
      attestation: hfArgs.attestation,
      manifest: hfArgs.manifest,
    })
  })

  it('leaves an empty prefix out of the manifest', async () => {
    const bridge = installBridge()

    await createEmbedderDownloadDriver().persistInstall({
      ...hfArgs,
      manifest: { ...hfArgs.manifest, documentPrefix: '', queryPrefix: 'search_query: ' },
    })

    expect(vi.mocked(bridge.persistInstall).mock.calls[0]?.[0].manifest).toEqual({
      source: 'hf-id',
      dim: 384,
      files: ['model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json'],
      queryPrefix: 'search_query: ',
    })
  })

  it("passes a custom import with no license text and the user's attestation as given", async () => {
    const bridge = installBridge()

    await createEmbedderDownloadDriver().persistInstall(importArgs)

    expect(bridge.persistInstall).toHaveBeenCalledWith(importArgs)
  })

  it.each<[string, PersistInstallArgs]>([
    [
      "an HF-id attestation missing a hash for one of the manifest's files",
      {
        ...hfArgs,
        attestation: { ...hfArgs.attestation, files: { 'model.onnx': '9'.repeat(64) } },
      },
    ],
    [
      "an attestation missing a hash for one of the manifest's files",
      {
        ...importArgs,
        attestation: { ...importArgs.attestation, files: { 'model.onnx': STREAMED } },
      },
    ],
  ])('refuses %s before reaching main', async (_label, args) => {
    const bridge = installBridge()

    await expect(createEmbedderDownloadDriver().persistInstall(args)).rejects.toThrow()
    expect(bridge.persistInstall).not.toHaveBeenCalled()
  })
})

describe('createEmbedderDownloadDriver — model-keyed calls', () => {
  it('deletePartial and cancelDownload name the model they were given', async () => {
    const bridge = installBridge()
    const driver = createEmbedderDownloadDriver()

    await driver.deletePartial(HF_ID)
    await driver.cancelDownload(HF_ID)

    expect(bridge.deletePartial).toHaveBeenCalledWith({ modelId: HF_ID })
    expect(bridge.cancelDownload).toHaveBeenCalledWith({ modelId: HF_ID })
  })

  it.each(['deleted', 'absent', 'kept-installed', 'claimed', 'busy'] as const)(
    "resolves main's %s outcome of a partial delete",
    async (outcome) => {
      installBridge({ deletePartial: vi.fn(async () => outcome) })

      await expect(createEmbedderDownloadDriver().deletePartial(HF_ID)).resolves.toBe(outcome)
    },
  )

  it('resolves HF ids through the shared resolver', () => {
    installBridge()

    expect(createEmbedderDownloadDriver().resolveHfModel).toBe(resolveHfModel)
  })
})

describe('createEmbedderDownloadDriver — bridge unavailable', () => {
  it('throws a clear error when window.aventurasEmbedder is missing', async () => {
    vi.stubGlobal('window', {})

    await expect(createEmbedderDownloadDriver().deletePartial(HF_ID)).rejects.toThrow(/bridge/i)
  })
})

describe('createEmbedderDownloadDriver — stageImport', () => {
  const bundle: ImportBundle = {
    handle: 'pick-1',
    files: [{ name: 'model_quantized.onnx', sizeBytes: 23 }],
  }

  it("stages the pick by its handle for the model and returns main's hashes", async () => {
    const files = [{ fileName: 'model.onnx', sha256: 'a'.repeat(64) }]
    const bridge = makeBridge({ stageImport: vi.fn(async () => ({ ok: true, files }) as const) })
    vi.stubGlobal('window', { aventurasEmbedder: bridge })

    await expect(
      createEmbedderDownloadDriver().stageImport({ modelId: 'acme/finetune', bundle }),
    ).resolves.toEqual(files)
    expect(bridge.stageImport).toHaveBeenCalledWith({ handle: 'pick-1', modelId: 'acme/finetune' })
  })

  it('throws a cancelled import, not a cancelled download, when main reports the stage cancelled', async () => {
    const bridge = makeBridge({
      stageImport: vi.fn(
        async () => ({ ok: false, reason: 'cancelled', message: 'Import cancelled' }) as const,
      ),
    })
    vi.stubGlobal('window', { aventurasEmbedder: bridge })

    const staging = createEmbedderDownloadDriver().stageImport({ modelId: 'acme/finetune', bundle })

    await expect(staging).rejects.toBeInstanceOf(ImportCancelledError)
    await expect(staging).rejects.toMatchObject({ cancelled: true, message: 'Import cancelled' })
  })

  it("throws main's message when it refuses the stage", async () => {
    const bridge = makeBridge({
      stageImport: vi.fn(
        async () =>
          ({
            ok: false,
            reason: 'invalid-request',
            message: '"acme/finetune" is already installed',
          }) as const,
      ),
    })
    vi.stubGlobal('window', { aventurasEmbedder: bridge })

    await expect(
      createEmbedderDownloadDriver().stageImport({ modelId: 'acme/finetune', bundle }),
    ).rejects.toThrow('already installed')
  })
})

describe('createEmbedderDownloadDriver — cancelStage', () => {
  it("asks main to stop the model's stage", async () => {
    const bridge = makeBridge()
    vi.stubGlobal('window', { aventurasEmbedder: bridge })

    await createEmbedderDownloadDriver().cancelStage('acme/finetune')

    expect(bridge.cancelStage).toHaveBeenCalledWith({ modelId: 'acme/finetune' })
  })
})

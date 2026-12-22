import { createHash } from 'node:crypto'

import { getDocumentAsync } from 'expo-document-picker'
import { copyAsync, createDownloadResumable } from 'expo-file-system/legacy'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type {
  ImportBundle,
  PersistInstallArgs,
} from '@/components/compounds/embedder-download-dialog-machine'
import { logger } from '@/lib/diagnostics'

import { getCatalogEntry } from '../catalog'
import type { DownloadPlanRow } from './catalog-files'
import { createEmbedderDownloadDriver } from './driver.native'
import { ImportCancelledError } from './failure'
import { resolveHfModel } from './hf-model'
import { pickImportFiles, releaseImportPick } from './import-pick.native'
import { modelDir } from '../local/paths.native'
import { evictBundle, setLocalModelEp, smokeTestLocal } from '../local/runtime.native'

// An in-memory disk: every write, delete and rename is logged in order.
const disk = vi.hoisted(() => ({
  files: new Map<string, string>(),
  dirs: new Set<string>(),
  log: [] as string[],
  failRenameTo: null as string | null,
  failDeleteOf: null as RegExp | null,
  failCopyOf: null as RegExp | null,
  // A matching write lands part of its content, then throws.
  failWriteOf: null as RegExp | null,
  failDirectoryDelete: false,
  onCopy: null as ((sourceName: string) => void) | null,
  onRead: null as (() => void) | null,
}))

vi.mock('expo-file-system', () => {
  const uriOf = (part: unknown): string =>
    typeof part === 'string' ? part : (part as { uri: string }).uri
  const bytesOf = (content: string): Uint8Array => new TextEncoder().encode(content)
  class Directory {
    readonly uri: string
    constructor(...parts: unknown[]) {
      this.uri = parts.map(uriOf).join('/')
    }
    get exists(): boolean {
      return disk.dirs.has(this.uri)
    }
    create(): void {
      disk.dirs.add(this.uri)
    }
    delete(): void {
      if (disk.failDirectoryDelete) throw new Error('directory delete failed')
      disk.log.push(`delete ${this.uri.slice(this.uri.lastIndexOf('/') + 1)}/`)
      disk.dirs.delete(this.uri)
      for (const path of [...disk.files.keys()]) {
        if (path.startsWith(`${this.uri}/`)) disk.files.delete(path)
      }
    }
  }
  class File {
    readonly uri: string
    readonly parentUri: string
    readonly name: string
    constructor(...parts: unknown[]) {
      this.uri = parts.map(uriOf).join('/')
      const cut = this.uri.lastIndexOf('/')
      this.parentUri = this.uri.slice(0, cut)
      this.name = this.uri.slice(cut + 1)
    }
    get exists(): boolean {
      return disk.files.has(this.uri)
    }
    get size(): number {
      return bytesOf(disk.files.get(this.uri) ?? '').length
    }
    write(content: string): void {
      disk.log.push(`write ${this.name}`)
      if (disk.failWriteOf?.test(this.name)) {
        disk.files.set(this.uri, content.slice(0, 1))
        throw new Error('write failed')
      }
      disk.files.set(this.uri, content)
    }
    delete(): void {
      if (disk.failDeleteOf?.test(this.name)) throw new Error('delete failed')
      disk.log.push(`delete ${this.name}`)
      disk.files.delete(this.uri)
    }
    // expo's rename throws when the destination exists; the mock keeps that.
    rename(newName: string): void {
      if (disk.failRenameTo === newName) throw new Error('rename failed')
      const target = `${this.parentUri}/${newName}`
      if (disk.files.has(target)) throw new Error(`${newName} already exists`)
      const content = disk.files.get(this.uri)
      if (content === undefined) throw new Error(`${this.name} does not exist`)
      disk.files.delete(this.uri)
      disk.files.set(target, content)
      disk.log.push(`rename ${this.name} -> ${newName}`)
    }
    // The real copy reads through a java.io.File, which refuses a content:// source.
    copy(): void {
      if (this.uri.startsWith('content://')) {
        throw new Error(`This method cannot be used with content URIs: ${this.uri}`)
      }
      throw new Error('the stage copies through the legacy copyAsync')
    }
    open() {
      const bytes = bytesOf(disk.files.get(this.uri) ?? '')
      let offset = 0
      return {
        readBytes: (length: number): Uint8Array => {
          disk.onRead?.()
          const chunk = bytes.slice(offset, offset + length)
          offset += chunk.length
          return chunk
        },
        close: (): void => {},
      }
    }
  }
  return { Directory, File, Paths: { document: 'file:///documents' } }
})

vi.mock('expo-file-system/legacy', () => ({
  createDownloadResumable: vi.fn(),
  // Like the real one: an async copy that takes a content:// source and refuses nothing it can read.
  copyAsync: vi.fn(async ({ from, to }: { from: string; to: string }) => {
    const sourceName = from.slice(from.lastIndexOf('/') + 1)
    const destinationName = to.slice(to.lastIndexOf('/') + 1)
    disk.onCopy?.(sourceName)
    if (disk.failCopyOf?.test(sourceName)) throw new Error('copy failed')
    const content = disk.files.get(from)
    if (content === undefined) throw new Error(`${sourceName} does not exist`)
    disk.files.set(to, content)
    disk.log.push(`copy ${sourceName} -> ${destinationName}`)
  }),
}))

vi.mock('expo-document-picker', () => ({ getDocumentAsync: vi.fn() }))

vi.mock('react-native-quick-crypto', async () => {
  const { createHash: nodeCreateHash } = await import('node:crypto')
  return { createHash: nodeCreateHash }
})

vi.mock('../local/runtime.native', () => ({
  smokeTestLocal: vi.fn(),
  evictBundle: vi.fn(async () => {}),
  setLocalModelEp: vi.fn(async () => {}),
}))

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex')

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve = () => {}
  const promise = new Promise<void>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

const MODEL_ID = 'acme/tiny-embedder'
const RESOLVE_BASE = `https://huggingface.co/${MODEL_ID}/resolve/${'f'.repeat(40)}`

const lfsRow: DownloadPlanRow = {
  url: `${RESOLVE_BASE}/onnx/model_quantized.onnx`,
  fileName: 'model.onnx',
  repoPath: 'onnx/model_quantized.onnx',
  expectedSha256: sha256('GRAPH'),
  sizeBytes: 5,
}

const nullHashRow: DownloadPlanRow = {
  url: `${RESOLVE_BASE}/config.json`,
  fileName: 'config.json',
  repoPath: 'config.json',
  expectedSha256: null,
  sizeBytes: 3,
}

const CORE_FILES = ['model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json']
const CORE_HASHES: Record<string, string> = Object.fromEntries(
  CORE_FILES.map((name) => [name, sha256(name)]),
)

const entry = getCatalogEntry('onnx-community/embeddinggemma-300m-ONNX')
if (!entry) throw new Error('fixture missing: onnx-community/embeddinggemma-300m-ONNX')

// Arrows, not declarations: a hoisted function would lose the `entry` narrowing above.
const dirOf = (id: string = MODEL_ID): string => modelDir(id).uri
const fileAt = (name: string, id: string = MODEL_ID): string | undefined =>
  disk.files.get(`${dirOf(id)}/${name}`)

// What a download or stage leaves for the commit, logging nothing.
function stageFolder(files: readonly string[], id: string = MODEL_ID): void {
  disk.dirs.add(dirOf(id))
  for (const name of files) disk.files.set(`${dirOf(id)}/${name}`, `${name} bytes`)
}

const stageGemma = (): void => stageFolder(Object.keys(entry.files), entry.id)

const gemmaArgs = (licenseText: string, dim = 768): PersistInstallArgs => ({
  source: 'catalog',
  modelId: entry.id,
  licenseText,
  attestation: {
    source: 'catalog',
    timestamp: 1_700_000_000_000,
    sourceUrl: `https://huggingface.co/${entry.id}`,
    revision: entry.huggingfaceRevision,
  },
  manifest: { source: 'catalog', dim, files: Object.keys(entry.files) },
})

function serveDownloads(content: string): void {
  vi.mocked(createDownloadResumable).mockImplementation(((_url: string, fileUri: string) => ({
    downloadAsync: async () => {
      disk.files.set(fileUri, content)
      return { status: 200 }
    },
    resumeAsync: async () => {
      disk.files.set(fileUri, content)
      return { status: 200 }
    },
    pauseAsync: async () => ({}),
  })) as unknown as typeof createDownloadResumable)
}

afterEach(() => {
  vi.restoreAllMocks()
})

beforeEach(() => {
  disk.files.clear()
  disk.dirs.clear()
  disk.log = []
  disk.failRenameTo = null
  disk.failDeleteOf = null
  disk.failCopyOf = null
  disk.failWriteOf = null
  disk.failDirectoryDelete = false
  disk.onCopy = null
  disk.onRead = null
  vi.mocked(copyAsync).mockClear()
  vi.mocked(getDocumentAsync).mockReset()
  vi.mocked(createDownloadResumable).mockReset()
  vi.mocked(smokeTestLocal).mockReset()
  vi.mocked(evictBundle).mockClear()
  vi.mocked(setLocalModelEp).mockClear()
})

describe('createEmbedderDownloadDriver (native) — downloadFile', () => {
  it('downloads after a cancel: each attempt starts uncancelled', async () => {
    serveDownloads('GRAPH')
    const driver = createEmbedderDownloadDriver()

    await driver.cancelDownload(MODEL_ID)
    await driver.downloadFile({ modelId: MODEL_ID, row: lfsRow, onProgress: vi.fn() })

    expect(fileAt('model.onnx')).toBe('GRAPH')
    expect(fileAt('model.onnx.part')).toBeUndefined()
  })

  describe('a cancel whose pause fails', () => {
    // A transfer held mid-flight: it settles once the test lets it, as a stopped one does.
    function heldTransfer(pause: () => Promise<unknown>, cancel: () => Promise<unknown>) {
      const settle = deferred()
      const pauseAsync = vi.fn(pause)
      const cancelAsync = vi.fn(cancel)
      let started = false
      vi.mocked(createDownloadResumable).mockImplementation((() => ({
        downloadAsync: async () => {
          started = true
          await settle.promise
          return { status: 200 }
        },
        resumeAsync: async () => ({ status: 200 }),
        pauseAsync,
        cancelAsync,
      })) as unknown as typeof createDownloadResumable)
      return { settle, pauseAsync, cancelAsync, started: () => started }
    }

    it('logs the failure and cancels the transfer outright', async () => {
      const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
      const transfer = heldTransfer(
        async () => {
          throw new Error('pause refused')
        },
        async () => {},
      )
      const driver = createEmbedderDownloadDriver()
      const downloading = driver.downloadFile({
        modelId: MODEL_ID,
        row: lfsRow,
        onProgress: vi.fn(),
      })
      await vi.waitFor(() => expect(transfer.started()).toBe(true))

      await driver.cancelDownload(MODEL_ID)

      expect(transfer.cancelAsync).toHaveBeenCalledOnce()
      expect(warn).toHaveBeenCalledWith('embedder.download_pause_failed', {
        modelId: MODEL_ID,
        error: 'pause refused',
      })
      transfer.settle.resolve()
      await expect(downloading).rejects.toMatchObject({ cancelled: true })
    })

    it('settles and logs both when the cancel fails too', async () => {
      const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
      const transfer = heldTransfer(
        async () => {
          throw new Error('pause refused')
        },
        async () => {
          throw new Error('cancel refused')
        },
      )
      const driver = createEmbedderDownloadDriver()
      const downloading = driver.downloadFile({
        modelId: MODEL_ID,
        row: lfsRow,
        onProgress: vi.fn(),
      })
      await vi.waitFor(() => expect(transfer.started()).toBe(true))

      await expect(driver.cancelDownload(MODEL_ID)).resolves.toBeUndefined()

      expect(warn).toHaveBeenCalledWith('embedder.download_cancel_failed', {
        modelId: MODEL_ID,
        error: 'cancel refused',
      })
      transfer.settle.resolve()
      await expect(downloading).rejects.toMatchObject({ cancelled: true })
    })

    it('never cancels a transfer whose pause succeeds, so its .part stays for the cleanup', async () => {
      const transfer = heldTransfer(
        async () => ({}),
        async () => {},
      )
      const driver = createEmbedderDownloadDriver()
      const downloading = driver.downloadFile({
        modelId: MODEL_ID,
        row: lfsRow,
        onProgress: vi.fn(),
      })
      await vi.waitFor(() => expect(transfer.started()).toBe(true))

      await driver.cancelDownload(MODEL_ID)

      expect(transfer.pauseAsync).toHaveBeenCalledOnce()
      expect(transfer.cancelAsync).not.toHaveBeenCalled()
      transfer.settle.resolve()
      await expect(downloading).rejects.toMatchObject({ cancelled: true })
    })
  })

  it('refuses a folder that holds meta.json before any transfer', async () => {
    disk.dirs.add(dirOf())
    disk.files.set(`${dirOf()}/meta.json`, '{}')
    serveDownloads('GRAPH')

    await expect(
      createEmbedderDownloadDriver().downloadFile({
        modelId: MODEL_ID,
        row: lfsRow,
        onProgress: vi.fn(),
      }),
    ).rejects.toMatchObject({ code: 'invalid-request' })
    expect(createDownloadResumable).not.toHaveBeenCalled()
    expect(fileAt('meta.json')).toBe('{}')
  })

  it('starts no transfer for a cancel that lands while a stale finished file is re-hashed', async () => {
    disk.dirs.add(dirOf())
    disk.files.set(`${dirOf()}/model.onnx`, 'STALE')
    const downloadAsync = vi.fn(async () => ({ status: 200 }))
    vi.mocked(createDownloadResumable).mockImplementation((() => ({
      downloadAsync,
      resumeAsync: downloadAsync,
      pauseAsync: async () => ({}),
    })) as unknown as typeof createDownloadResumable)
    const driver = createEmbedderDownloadDriver()

    // The re-hash is the first await: the cancel lands while it runs, with no transfer to pause.
    const downloading = driver.downloadFile({ modelId: MODEL_ID, row: lfsRow, onProgress: vi.fn() })
    await driver.cancelDownload(MODEL_ID)

    await expect(downloading).rejects.toMatchObject({ cancelled: true })
    expect(createDownloadResumable).toHaveBeenCalled()
    expect(downloadAsync).not.toHaveBeenCalled()
  })

  it('refuses an id that names no model folder before any transfer', async () => {
    serveDownloads('GRAPH')

    await expect(
      createEmbedderDownloadDriver().downloadFile({
        modelId: '..',
        row: lfsRow,
        onProgress: vi.fn(),
      }),
    ).rejects.toThrow(/not a valid model id/)
    expect(createDownloadResumable).not.toHaveBeenCalled()
    expect(disk.dirs.size).toBe(0)
  })

  it('skips a completed file whose hash matches the expected LFS hash', async () => {
    disk.dirs.add(dirOf())
    disk.files.set(`${dirOf()}/model.onnx`, 'GRAPH')
    const onProgress = vi.fn()

    await createEmbedderDownloadDriver().downloadFile({
      modelId: MODEL_ID,
      row: lfsRow,
      onProgress,
    })

    expect(createDownloadResumable).not.toHaveBeenCalled()
    expect(onProgress).toHaveBeenCalledWith(5, 5)
  })

  it('downloads a completed file again when its row publishes no hash', async () => {
    disk.dirs.add(dirOf())
    disk.files.set(`${dirOf()}/config.json`, 'OLD')
    serveDownloads('NEW')

    await createEmbedderDownloadDriver().downloadFile({
      modelId: MODEL_ID,
      row: nullHashRow,
      onProgress: vi.fn(),
    })

    expect(createDownloadResumable).toHaveBeenCalledTimes(1)
    expect(fileAt('config.json')).toBe('NEW')
  })
})

describe('createEmbedderDownloadDriver (native) — download progress', () => {
  it('reports the file size as the total once a transfer that named no length ends', async () => {
    vi.mocked(createDownloadResumable).mockImplementation(((
      _url: string,
      fileUri: string,
      _options: object,
      onWrite: (progress: { totalBytesWritten: number; totalBytesExpectedToWrite: number }) => void,
    ) => ({
      downloadAsync: async () => {
        disk.files.set(fileUri, 'GRAPH')
        onWrite({ totalBytesWritten: 5, totalBytesExpectedToWrite: 0 })
        return { status: 200 }
      },
      resumeAsync: async () => ({ status: 200 }),
      pauseAsync: async () => ({}),
    })) as unknown as typeof createDownloadResumable)
    const progress: [number, number][] = []

    await createEmbedderDownloadDriver().downloadFile({
      modelId: MODEL_ID,
      row: nullHashRow,
      onProgress: (received, total) => progress.push([received, total]),
    })

    expect(progress).toEqual([
      [5, 0],
      [5, 5],
    ])
    expect(fileAt('config.json')).toBe('GRAPH')
  })
})

describe('createEmbedderDownloadDriver (native) — computeSha256', () => {
  it('hashes the file as it sits in the model folder', async () => {
    disk.dirs.add(dirOf())
    disk.files.set(`${dirOf()}/config.json`, '{"model_type":"bert"}')

    await expect(
      createEmbedderDownloadDriver().computeSha256({ modelId: MODEL_ID, fileName: 'config.json' }),
    ).resolves.toBe(sha256('{"model_type":"bert"}'))
  })

  // Four 1 MiB reads, with the clock moved by `msPerRead` at each; returns what ran between reads.
  async function hashLargeGraph(msPerRead: number): Promise<string[][]> {
    const graph = 'g'.repeat(3 * 1024 * 1024 + 7)
    disk.dirs.add(dirOf())
    disk.files.set(`${dirOf()}/model.onnx`, graph)
    let now = 0
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const events: string[] = []
    disk.onRead = () => {
      now += msPerRead
      events.push('read')
    }
    const ticker = setInterval(() => events.push('tick'), 0)

    let hashed: string
    try {
      hashed = await createEmbedderDownloadDriver().computeSha256({
        modelId: MODEL_ID,
        fileName: 'model.onnx',
      })
    } finally {
      clearInterval(ticker)
    }

    expect(hashed).toBe(sha256(graph))
    const reads = events.flatMap((event, index) => (event === 'read' ? [index] : []))
    expect(reads).toHaveLength(4)
    return reads.slice(1).map((read, i) => events.slice(reads[i] + 1, read))
  }

  it('reads on without yielding while the hashing stays under its time budget', async () => {
    const between = await hashLargeGraph(0)

    expect(between).toEqual([[], [], []])
  })

  it('lets the event loop run each time 50 ms of hashing has passed since it last did', async () => {
    // 30 ms a read: the budget runs out at the second read, and not again before the last.
    const between = await hashLargeGraph(30)

    expect(between.map((ran) => ran.includes('tick'))).toEqual([false, true, false])
  })

  it('lets the event loop run before a hash settles, as callers start the next file at once', async () => {
    disk.dirs.add(dirOf())
    disk.files.set(`${dirOf()}/config.json`, '{"model_type":"bert"}')
    const events: string[] = []
    disk.onRead = () => events.push('read')

    const ticker = setInterval(() => events.push('tick'), 0)
    try {
      await createEmbedderDownloadDriver()
        .computeSha256({ modelId: MODEL_ID, fileName: 'config.json' })
        .then(() => events.push('settled'))
    } finally {
      clearInterval(ticker)
    }

    expect(events.slice(events.indexOf('read') + 1, events.indexOf('settled'))).toContain('tick')
  })
})

describe('createEmbedderDownloadDriver (native) — writeRuntimeEp and smokeTestEmbed', () => {
  it("writes the user's EP with no test build", async () => {
    await createEmbedderDownloadDriver().writeRuntimeEp({ modelId: MODEL_ID, ep: 'xnnpack' })

    expect(setLocalModelEp).toHaveBeenCalledWith(MODEL_ID, 'xnnpack', 'user', { test: false })
  })

  it("resolves the runtime's dimension, leaving the catalog check to the container", async () => {
    vi.mocked(smokeTestLocal).mockResolvedValue({ dim: 384 })

    await expect(
      createEmbedderDownloadDriver().smokeTestEmbed({ modelId: entry.id }),
    ).resolves.toEqual({ dim: 384 })
    expect(smokeTestLocal).toHaveBeenCalledWith(entry.id)
  })
})

describe('createEmbedderDownloadDriver (native) — persistInstall', () => {
  it('writes LICENSE.txt, .attestation, then the manifest through a temporary file and a rename', async () => {
    stageGemma()
    await createEmbedderDownloadDriver().persistInstall(gemmaArgs('Gemma terms'))

    expect(disk.log).toEqual([
      'write LICENSE.txt',
      'write .attestation',
      expect.stringMatching(/^write meta\.json\..+\.tmp$/),
      expect.stringMatching(/^rename meta\.json\..+\.tmp -> meta\.json$/),
    ])
    expect(JSON.parse(fileAt('.attestation', entry.id) ?? 'null')).toEqual({
      ...gemmaArgs('Gemma terms').attestation,
      licenseSha256: sha256('Gemma terms'),
    })
    expect(JSON.parse(fileAt('meta.json', entry.id) ?? 'null')).toEqual({
      id: entry.id,
      source: 'catalog',
      installedAt: 1_700_000_000_000,
      dim: 768,
      files: Object.keys(entry.files),
    })
    expect(fileAt('LICENSE.txt', entry.id)).toBe('Gemma terms')
    expect([...disk.files.keys()].filter((path) => path.endsWith('.tmp'))).toEqual([])
  })

  it('records an HF-id prefix verbatim, trailing whitespace kept', async () => {
    stageFolder(CORE_FILES)
    await createEmbedderDownloadDriver().persistInstall({
      source: 'hf-id',
      modelId: MODEL_ID,
      licenseText: '',
      attestation: {
        source: 'hf-id',
        timestamp: 1_700_000_000_000,
        licenseName: '',
        licenseKind: 'model-card',
        sourceUrl: `https://huggingface.co/${MODEL_ID}`,
        revision: 'f'.repeat(40),
        files: CORE_HASHES,
      },
      manifest: {
        source: 'hf-id',
        dim: 384,
        files: ['model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json'],
        documentPrefix: 'search_document: ',
      },
    })

    expect(JSON.parse(fileAt('meta.json') ?? 'null')).toMatchObject({
      id: MODEL_ID,
      source: 'hf-id',
      documentPrefix: 'search_document: ',
    })
    expect(JSON.parse(fileAt('.attestation') ?? 'null')).toMatchObject({
      licenseSha256: sha256(''),
    })
  })

  it('writes no LICENSE.txt for a custom import, and its attestation as given', async () => {
    const attestation = {
      source: 'custom-import' as const,
      timestamp: 1_700_000_000_000,
      userAttested: true as const,
      files: CORE_HASHES,
    }
    stageFolder(CORE_FILES)

    await createEmbedderDownloadDriver().persistInstall({
      source: 'custom-import',
      modelId: MODEL_ID,
      licenseText: null,
      attestation,
      manifest: {
        source: 'custom-import',
        dim: 384,
        files: ['model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json'],
      },
    })

    expect(disk.log).not.toContain('write LICENSE.txt')
    expect(fileAt('LICENSE.txt')).toBeUndefined()
    expect(JSON.parse(fileAt('.attestation') ?? 'null')).toEqual(attestation)
    expect(JSON.parse(fileAt('meta.json') ?? 'null')).toMatchObject({ source: 'custom-import' })
  })

  it('leaves an empty prefix out of meta.json', async () => {
    stageFolder(CORE_FILES)
    await createEmbedderDownloadDriver().persistInstall({
      source: 'custom-import',
      modelId: MODEL_ID,
      licenseText: null,
      attestation: {
        source: 'custom-import',
        timestamp: 1_700_000_000_000,
        userAttested: true,
        files: CORE_HASHES,
      },
      manifest: {
        source: 'custom-import',
        dim: 384,
        files: CORE_FILES,
        documentPrefix: '',
        queryPrefix: 'search_query: ',
      },
    })

    expect(JSON.parse(fileAt('meta.json') ?? 'null')).toEqual({
      id: MODEL_ID,
      source: 'custom-import',
      installedAt: 1_700_000_000_000,
      dim: 384,
      files: CORE_FILES,
      queryPrefix: 'search_query: ',
    })
  })

  it.each([
    ['a hash for a file the manifest lacks', { ...CORE_HASHES, 'extra.bin': sha256('extra') }],
    ["no hash for one of the manifest's files", { 'model.onnx': sha256('GRAPH') }],
  ])('refuses an attestation with %s before writing anything', async (_label, files) => {
    await expect(
      createEmbedderDownloadDriver().persistInstall({
        source: 'custom-import',
        modelId: MODEL_ID,
        licenseText: null,
        attestation: {
          source: 'custom-import',
          timestamp: 1_700_000_000_000,
          userAttested: true,
          files,
        },
        manifest: { source: 'custom-import', dim: 384, files: CORE_FILES },
      }),
    ).rejects.toThrow()

    expect(disk.log).toEqual([])
  })

  it("refuses an HF-id attestation whose files aren't the manifest's before writing anything", async () => {
    await expect(
      createEmbedderDownloadDriver().persistInstall({
        source: 'hf-id',
        modelId: MODEL_ID,
        licenseText: '',
        attestation: {
          source: 'hf-id',
          timestamp: 1_700_000_000_000,
          licenseName: '',
          licenseKind: 'model-card',
          sourceUrl: `https://huggingface.co/${MODEL_ID}`,
          revision: 'f'.repeat(40),
          files: { ...CORE_HASHES, 'extra.bin': sha256('extra') },
        },
        manifest: { source: 'hf-id', dim: 384, files: CORE_FILES },
      }),
    ).rejects.toThrow()

    expect(disk.log).toEqual([])
  })

  it('refuses a folder already holding meta.json and writes nothing into it', async () => {
    stageGemma()
    const committed = JSON.stringify({ id: entry.id, dim: 768 })
    disk.files.set(`${dirOf(entry.id)}/meta.json`, committed)

    await expect(
      createEmbedderDownloadDriver().persistInstall(gemmaArgs('Gemma terms', 512)),
    ).rejects.toThrow(/already installed/)

    expect(disk.log).toEqual([])
    expect(fileAt('meta.json', entry.id)).toBe(committed)
  })

  it('refuses a commit into a folder that was never created and creates none', async () => {
    await expect(
      createEmbedderDownloadDriver().persistInstall(gemmaArgs('Gemma terms')),
    ).rejects.toThrow(/not in its folder/)

    expect(disk.log).toEqual([])
    expect(disk.dirs.has(dirOf(entry.id))).toBe(false)
  })

  it('refuses a commit whose manifest lists a file missing from the folder, writing nothing', async () => {
    stageGemma()
    disk.files.delete(`${dirOf(entry.id)}/model_quantized.onnx_data`)

    await expect(
      createEmbedderDownloadDriver().persistInstall(gemmaArgs('Gemma terms')),
    ).rejects.toThrow(/model_quantized\.onnx_data not in its folder/)

    expect(disk.log).toEqual([])
  })

  it('leaves no meta.json, and no temporary file, when the temporary write fails', async () => {
    stageGemma()
    disk.failWriteOf = /^meta\.json\..+\.tmp$/

    await expect(
      createEmbedderDownloadDriver().persistInstall(gemmaArgs('Gemma terms')),
    ).rejects.toThrow('write failed')

    expect(fileAt('meta.json', entry.id)).toBeUndefined()
    expect([...disk.files.keys()].filter((path) => path.endsWith('.tmp'))).toEqual([])
  })

  it('leaves no meta.json, and no temporary file, when the rename fails', async () => {
    stageGemma()
    disk.failRenameTo = 'meta.json'

    await expect(
      createEmbedderDownloadDriver().persistInstall(gemmaArgs('Gemma terms')),
    ).rejects.toThrow('rename failed')

    expect(fileAt('meta.json', entry.id)).toBeUndefined()
    expect([...disk.files.keys()].filter((path) => path.endsWith('.tmp'))).toEqual([])
    expect(fileAt('LICENSE.txt', entry.id)).toBe('Gemma terms')
  })

  it("surfaces the rename's error when removing the temporary file fails too", async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    stageGemma()
    disk.failRenameTo = 'meta.json'
    disk.failDeleteOf = /^meta\.json\..+\.tmp$/

    await expect(
      createEmbedderDownloadDriver().persistInstall(gemmaArgs('Gemma terms')),
    ).rejects.toThrow('rename failed')

    expect(fileAt('meta.json', entry.id)).toBeUndefined()
    expect(warn).toHaveBeenCalledWith(
      'embedder.manifest_temp_cleanup_failed',
      expect.objectContaining({ error: 'delete failed' }),
    )
  })

  it('refuses an id that names no model folder before writing anything', async () => {
    await expect(
      createEmbedderDownloadDriver().persistInstall({ ...gemmaArgs('Gemma terms'), modelId: '..' }),
    ).rejects.toThrow(/not a valid model id/)

    expect(disk.log).toEqual([])
  })

  it('refuses a manifest that fails the schema before writing anything', async () => {
    await expect(
      createEmbedderDownloadDriver().persistInstall(gemmaArgs('Gemma terms', 0)),
    ).rejects.toThrow()

    expect(disk.log).toEqual([])
  })
})

describe('createEmbedderDownloadDriver (native) — deletePartial', () => {
  it('keeps a folder that holds meta.json: a committed install is never a partial', async () => {
    disk.dirs.add(dirOf())
    disk.files.set(`${dirOf()}/meta.json`, '{}')
    disk.files.set(`${dirOf()}/model.onnx`, 'GRAPH')

    await expect(createEmbedderDownloadDriver().deletePartial(MODEL_ID)).resolves.toBe(
      'kept-installed',
    )

    expect(disk.dirs.has(dirOf())).toBe(true)
    expect(fileAt('model.onnx')).toBe('GRAPH')
    expect(evictBundle).not.toHaveBeenCalled()
  })

  it('releases the cached session, then deletes a folder with no meta.json', async () => {
    disk.dirs.add(dirOf())
    disk.files.set(`${dirOf()}/model.onnx.part`, 'GRA')
    const release = deferred()
    vi.mocked(evictBundle).mockImplementationOnce(() => release.promise)

    const deleting = createEmbedderDownloadDriver().deletePartial(MODEL_ID)
    await tick()

    expect(evictBundle).toHaveBeenCalledWith(MODEL_ID)
    expect(disk.dirs.has(dirOf())).toBe(true)
    expect(fileAt('model.onnx.part')).toBe('GRA')
    release.resolve()
    await expect(deleting).resolves.toBe('deleted')
    expect(disk.dirs.has(dirOf())).toBe(false)
    expect(fileAt('model.onnx.part')).toBeUndefined()
  })

  // `..` resolves to the app's files folder, '' and '.' to the embedders root itself.
  it.each(['..', '.', ''])(
    "refuses the id '%s', which names no model's folder, and deletes nothing",
    async (modelId) => {
      disk.dirs.add(modelDir(modelId).uri)

      await expect(createEmbedderDownloadDriver().deletePartial(modelId)).rejects.toThrow(
        /not a valid model id/,
      )

      expect(disk.dirs.has(modelDir(modelId).uri)).toBe(true)
      expect(evictBundle).not.toHaveBeenCalled()
      expect(disk.log).toEqual([])
    },
  )

  it('reports a folder that was never created, releasing any session cached under the id', async () => {
    await expect(createEmbedderDownloadDriver().deletePartial(MODEL_ID)).resolves.toBe('absent')

    expect(evictBundle).toHaveBeenCalledWith(MODEL_ID)
    expect(disk.log).toEqual([])
  })
})

describe('createEmbedderDownloadDriver (native) — shared pieces', () => {
  it('resolves HF ids through the shared resolver', () => {
    expect(createEmbedderDownloadDriver().resolveHfModel).toBe(resolveHfModel)
  })
})

const PICKED: Record<string, string> = {
  'model_quantized.onnx': 'GRAPH',
  'model_quantized.onnx_data': 'WEIGHTS',
  'config.json': '{"model_type":"bert"}',
  'tokenizer.json': '{"version":"1.0"}',
  'tokenizer_config.json': '{}',
}

async function pickSet(files: Record<string, string>): Promise<ImportBundle> {
  for (const [name, content] of Object.entries(files)) {
    disk.files.set(`content://picks/${name}`, content)
  }
  vi.mocked(getDocumentAsync).mockResolvedValueOnce({
    canceled: false,
    assets: Object.entries(files).map(([name, content]) => ({
      name,
      uri: `content://picks/${name}`,
      size: content.length,
      lastModified: 0,
    })),
  })
  const bundle = await pickImportFiles()
  if (!bundle) throw new Error('expected a pick')
  return bundle
}

const copies = (): string[] => disk.log.filter((line) => line.startsWith('copy '))

describe('pickImportFiles (native)', () => {
  it('opens the multi-select picker without a cache copy and returns names, sizes and a handle, no URI', async () => {
    const bundle = await pickSet(PICKED)

    expect(getDocumentAsync).toHaveBeenCalledWith({
      multiple: true,
      copyToCacheDirectory: false,
      type: '*/*',
    })
    expect(bundle.files).toEqual([
      { name: 'model_quantized.onnx', sizeBytes: 5 },
      { name: 'model_quantized.onnx_data', sizeBytes: 7 },
      { name: 'config.json', sizeBytes: 21 },
      { name: 'tokenizer.json', sizeBytes: 17 },
      { name: 'tokenizer_config.json', sizeBytes: 2 },
    ])
    expect(bundle.handle).toMatch(/\S/)
    expect(JSON.stringify(bundle)).not.toContain('content://')
  })

  it('returns null when the picker is cancelled', async () => {
    vi.mocked(getDocumentAsync).mockResolvedValueOnce({ canceled: true, assets: null })

    await expect(pickImportFiles()).resolves.toBeNull()
  })
})

describe('createEmbedderDownloadDriver (native) — stageImport', () => {
  it('copies a picked set into the model folder, the graph as model.onnx and the sidecar under its name, returning each hash', async () => {
    const bundle = await pickSet(PICKED)

    const staged = await createEmbedderDownloadDriver().stageImport({ modelId: MODEL_ID, bundle })

    expect(staged).toEqual([
      { fileName: 'model.onnx', sha256: sha256('GRAPH') },
      { fileName: 'model_quantized.onnx_data', sha256: sha256('WEIGHTS') },
      { fileName: 'config.json', sha256: sha256('{"model_type":"bert"}') },
      { fileName: 'tokenizer.json', sha256: sha256('{"version":"1.0"}') },
      { fileName: 'tokenizer_config.json', sha256: sha256('{}') },
    ])
    expect(fileAt('model.onnx')).toBe('GRAPH')
    expect(fileAt('model_quantized.onnx_data')).toBe('WEIGHTS')
    expect(fileAt('model_quantized.onnx')).toBeUndefined()
    expect(fileAt('meta.json')).toBeUndefined()
    expect(copyAsync).toHaveBeenCalledTimes(5)
    expect(copyAsync).toHaveBeenCalledWith({
      from: 'content://picks/model_quantized.onnx',
      to: `${dirOf()}/model.onnx`,
    })
    expect(copyAsync).toHaveBeenCalledWith({
      from: 'content://picks/model_quantized.onnx_data',
      to: `${dirOf()}/model_quantized.onnx_data`,
    })
  })

  it('refuses an incomplete set before any copy, naming the missing file', async () => {
    const { 'tokenizer_config.json': _dropped, ...incomplete } = PICKED
    const bundle = await pickSet(incomplete)

    await expect(
      createEmbedderDownloadDriver().stageImport({ modelId: MODEL_ID, bundle }),
    ).rejects.toThrow('tokenizer_config.json')
    expect(copies()).toEqual([])
    expect(disk.dirs.has(dirOf())).toBe(false)
  })

  it('refuses an id the rule refuses before any copy', async () => {
    const bundle = await pickSet(PICKED)

    await expect(
      createEmbedderDownloadDriver().stageImport({ modelId: 'acme/..', bundle }),
    ).rejects.toThrow()
    expect(copies()).toEqual([])
  })

  it('refuses a sidecar whose name main cannot write before any copy', async () => {
    const { 'model_quantized.onnx_data': _weights, ...rest } = PICKED
    const bundle = await pickSet({ ...rest, 'my weights.onnx_data': 'WEIGHTS' })

    await expect(
      createEmbedderDownloadDriver().stageImport({ modelId: MODEL_ID, bundle }),
    ).rejects.toThrow(/Not part of a model/)
    expect(copies()).toEqual([])
  })

  it('refuses a folder that holds meta.json before any copy and leaves it as it was', async () => {
    disk.dirs.add(dirOf())
    disk.files.set(`${dirOf()}/meta.json`, '{}')
    const bundle = await pickSet(PICKED)

    await expect(
      createEmbedderDownloadDriver().stageImport({ modelId: MODEL_ID, bundle }),
    ).rejects.toThrow(/already installed/)
    expect(copies()).toEqual([])
    expect(fileAt('meta.json')).toBe('{}')
  })

  it('clears a leftover partial, releasing its cached session, before staging', async () => {
    disk.dirs.add(dirOf())
    disk.files.set(`${dirOf()}/model.onnx.part`, 'GRA')
    const bundle = await pickSet(PICKED)
    const release = deferred()
    vi.mocked(evictBundle).mockImplementationOnce(() => release.promise)

    const staging = createEmbedderDownloadDriver().stageImport({ modelId: MODEL_ID, bundle })
    await tick()

    expect(evictBundle).toHaveBeenCalledWith(MODEL_ID)
    expect(fileAt('model.onnx.part')).toBe('GRA')
    expect(copyAsync).not.toHaveBeenCalled()
    release.resolve()
    await staging
    expect(fileAt('model.onnx.part')).toBeUndefined()
    expect(fileAt('model.onnx')).toBe('GRAPH')
  })

  it('deletes the folder when a copy fails', async () => {
    disk.failCopyOf = /^tokenizer\.json$/
    const bundle = await pickSet(PICKED)

    await expect(
      createEmbedderDownloadDriver().stageImport({ modelId: MODEL_ID, bundle }),
    ).rejects.toThrow('copy failed')
    expect(disk.dirs.has(dirOf())).toBe(false)
    expect([...disk.files.keys()].filter((path) => path.startsWith(`${dirOf()}/`))).toEqual([])
  })

  it("rejects with the copy's error when removing the folder fails too, and logs the cleanup", async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    disk.failCopyOf = /^tokenizer\.json$/
    disk.failDirectoryDelete = true
    const bundle = await pickSet(PICKED)

    await expect(
      createEmbedderDownloadDriver().stageImport({ modelId: MODEL_ID, bundle }),
    ).rejects.toThrow('copy failed')
    expect(warn).toHaveBeenCalledWith(
      'embedder.import_cleanup_failed',
      expect.objectContaining({ dir: dirOf(), error: 'directory delete failed' }),
    )
  })

  it('refuses a released handle', async () => {
    const bundle = await pickSet(PICKED)
    await releaseImportPick(bundle.handle)

    await expect(
      createEmbedderDownloadDriver().stageImport({ modelId: MODEL_ID, bundle }),
    ).rejects.toThrow(/pick/i)
    expect(copies()).toEqual([])
  })

  it('stops between files on cancel and deletes the folder', async () => {
    const bundle = await pickSet(PICKED)
    const driver = createEmbedderDownloadDriver()

    const staging = driver.stageImport({ modelId: MODEL_ID, bundle })
    const outcome = expect(staging).rejects.toBeInstanceOf(ImportCancelledError)
    await driver.cancelStage(MODEL_ID)
    expect(disk.dirs.has(dirOf())).toBe(false)
    await outcome

    expect(copies()).toEqual(['copy model_quantized.onnx -> model.onnx'])
  })

  it('rejects a cancel that lands while the last file is copied and hashed, deleting the folder', async () => {
    const bundle = await pickSet(PICKED)
    const driver = createEmbedderDownloadDriver()
    disk.onCopy = (sourceName) => {
      if (sourceName === 'tokenizer_config.json') void driver.cancelStage(MODEL_ID)
    }

    await expect(driver.stageImport({ modelId: MODEL_ID, bundle })).rejects.toBeInstanceOf(
      ImportCancelledError,
    )

    expect(copies()).toHaveLength(5)
    expect(disk.dirs.has(dirOf())).toBe(false)
  })

  it('settles a cancel that lands before the first copy, with nothing copied and the folder gone', async () => {
    disk.dirs.add(dirOf())
    disk.files.set(`${dirOf()}/model.onnx.part`, 'GRA')
    const bundle = await pickSet(PICKED)
    const driver = createEmbedderDownloadDriver()

    const staging = driver.stageImport({ modelId: MODEL_ID, bundle })
    const outcome = expect(staging).rejects.toBeInstanceOf(ImportCancelledError)
    await driver.cancelStage(MODEL_ID)
    await outcome

    expect(copies()).toEqual([])
    expect(disk.dirs.has(dirOf())).toBe(false)
  })

  it('stages again from the same pick after a cancel', async () => {
    const bundle = await pickSet(PICKED)
    const driver = createEmbedderDownloadDriver()
    const first = driver.stageImport({ modelId: MODEL_ID, bundle })
    const firstOutcome = expect(first).rejects.toBeInstanceOf(ImportCancelledError)
    await driver.cancelStage(MODEL_ID)
    await firstOutcome

    await expect(driver.stageImport({ modelId: MODEL_ID, bundle })).resolves.toHaveLength(5)
    expect(fileAt('model.onnx')).toBe('GRAPH')
  })
})

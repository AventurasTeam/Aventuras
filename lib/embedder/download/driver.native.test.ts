import { createHash } from 'node:crypto'

import { createDownloadResumable } from 'expo-file-system/legacy'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PersistInstallArgs } from '@/components/compounds/embedder-download-dialog-machine'
import { logger } from '@/lib/diagnostics'

import { getCatalogEntry } from '../catalog'
import type { DownloadPlanRow } from './catalog-files'
import { createEmbedderDownloadDriver } from './driver.native'
import { resolveHfModel } from './hf-model'
import { modelDir } from '../local/paths.native'
import { evictBundle, setLocalModelEp, smokeTestLocal } from '../local/runtime.native'

// An in-memory disk: every write, delete and rename is logged in order.
const disk = vi.hoisted(() => ({
  files: new Map<string, string>(),
  dirs: new Set<string>(),
  log: [] as string[],
  failRenameTo: null as string | null,
  failDeleteOf: null as RegExp | null,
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
    open() {
      const bytes = bytesOf(disk.files.get(this.uri) ?? '')
      let offset = 0
      return {
        readBytes: (length: number): Uint8Array => {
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

vi.mock('expo-file-system/legacy', () => ({ createDownloadResumable: vi.fn() }))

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

const gemmaArgs = (licenseText: string | null, dim = 768): PersistInstallArgs => ({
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

describe('createEmbedderDownloadDriver (native) — computeSha256', () => {
  it('hashes the file as it sits in the model folder', async () => {
    disk.dirs.add(dirOf())
    disk.files.set(`${dirOf()}/config.json`, '{"model_type":"bert"}')

    await expect(
      createEmbedderDownloadDriver().computeSha256({ modelId: MODEL_ID, fileName: 'config.json' }),
    ).resolves.toBe(sha256('{"model_type":"bert"}'))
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
    await createEmbedderDownloadDriver().persistInstall({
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

    await createEmbedderDownloadDriver().persistInstall({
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
    await createEmbedderDownloadDriver().persistInstall({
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

  it('refuses a custom import carrying license text before writing anything', async () => {
    await expect(
      createEmbedderDownloadDriver().persistInstall({
        modelId: MODEL_ID,
        licenseText: 'MIT',
        attestation: {
          source: 'custom-import',
          timestamp: 1_700_000_000_000,
          userAttested: true,
          files: CORE_HASHES,
        },
        manifest: { source: 'custom-import', dim: 384, files: CORE_FILES },
      }),
    ).rejects.toThrow()

    expect(disk.log).toEqual([])
  })

  it('refuses a catalog install with no license text before writing anything', async () => {
    await expect(createEmbedderDownloadDriver().persistInstall(gemmaArgs(null))).rejects.toThrow()

    expect(disk.log).toEqual([])
  })

  it('replaces a meta.json already in the folder', async () => {
    disk.dirs.add(dirOf(entry.id))
    disk.files.set(`${dirOf(entry.id)}/meta.json`, JSON.stringify({ id: 'stale' }))

    await createEmbedderDownloadDriver().persistInstall(gemmaArgs('Gemma terms', 512))

    expect(JSON.parse(fileAt('meta.json', entry.id) ?? 'null')).toMatchObject({
      id: entry.id,
      dim: 512,
    })
  })

  it('leaves no meta.json, and no temporary file, when the rename fails', async () => {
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

    await createEmbedderDownloadDriver().deletePartial(MODEL_ID)

    expect(disk.dirs.has(dirOf())).toBe(true)
    expect(fileAt('model.onnx')).toBe('GRAPH')
    expect(evictBundle).not.toHaveBeenCalled()
  })

  it('releases the cached session, then deletes a folder with no meta.json', async () => {
    disk.dirs.add(dirOf())
    disk.files.set(`${dirOf()}/model.onnx.part`, 'GRA')

    await createEmbedderDownloadDriver().deletePartial(MODEL_ID)

    expect(evictBundle).toHaveBeenCalledWith(MODEL_ID)
    expect(disk.dirs.has(dirOf())).toBe(false)
    expect(fileAt('model.onnx.part')).toBeUndefined()
  })
})

describe('createEmbedderDownloadDriver (native) — shared pieces', () => {
  it('resolves HF ids through the shared resolver', () => {
    expect(createEmbedderDownloadDriver().resolveHfModel).toBe(resolveHfModel)
  })

  it('has no file import yet', async () => {
    await expect(
      createEmbedderDownloadDriver().stageImport({
        modelId: MODEL_ID,
        bundle: { handle: 'p', files: [] },
      }),
    ).rejects.toThrow('File import is not available yet')
  })
})

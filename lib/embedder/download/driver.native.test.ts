import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { logger } from '@/lib/diagnostics'

import { getCatalogEntry } from '../catalog'
import { createEmbedderDownloadDriver } from './driver.native'
import { modelDir } from '../local/paths.native'
import { smokeTestLocal } from '../local/runtime.native'

// An in-memory disk: every write, delete and rename is logged in order.
const disk = vi.hoisted(() => ({
  files: new Map<string, string>(),
  dirs: new Set<string>(),
  log: [] as string[],
  failRenameTo: null as string | null,
  failDeleteOf: null as RegExp | null,
}))

vi.mock('expo-file-system', () => {
  const uriOf = (parent: unknown): string =>
    typeof parent === 'string' ? parent : (parent as { uri: string }).uri
  class Directory {
    readonly uri: string
    constructor(parent: unknown, name: string) {
      this.uri = `${uriOf(parent)}/${name}`
    }
    get exists(): boolean {
      return disk.dirs.has(this.uri)
    }
    create(): void {
      disk.dirs.add(this.uri)
    }
  }
  class File {
    readonly uri: string
    readonly parentUri: string
    readonly name: string
    constructor(parent: unknown, name: string) {
      this.parentUri = uriOf(parent)
      this.name = name
      this.uri = `${this.parentUri}/${name}`
    }
    get exists(): boolean {
      return disk.files.has(this.uri)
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
  }
  return { Directory, File, Paths: { document: 'file:///documents' } }
})

vi.mock('expo-file-system/legacy', () => ({ createDownloadResumable: vi.fn() }))

vi.mock('react-native-quick-crypto', async () => {
  const { createHash } = await import('node:crypto')
  return { createHash }
})

vi.mock('../local/runtime.native', () => ({
  smokeTestLocal: vi.fn(),
  evictBundle: vi.fn(async () => {}),
}))

const entry = getCatalogEntry('onnx-community/embeddinggemma-300m-ONNX')
if (!entry) throw new Error('fixture missing: onnx-community/embeddinggemma-300m-ONNX')

const META = {
  displayName: entry.displayName,
  source: `https://huggingface.co/${entry.id}`,
  revision: entry.huggingfaceRevision,
  sizeBytes: entry.size_bytes,
  fileCount: Object.keys(entry.files).length,
}

// An arrow, not a declaration: a hoisted function would lose the `entry` narrowing above.
const fileAt = (name: string): string | undefined =>
  disk.files.get(`${modelDir(entry.id).uri}/${name}`)

afterEach(() => {
  vi.restoreAllMocks()
})

beforeEach(() => {
  disk.files.clear()
  disk.dirs.clear()
  disk.log = []
  disk.failRenameTo = null
  disk.failDeleteOf = null
  vi.mocked(smokeTestLocal).mockReset()
})

describe('createEmbedderDownloadDriver (native) — smokeTestEmbed', () => {
  it("resolves the runtime's dimension when it matches the catalog entry", async () => {
    vi.mocked(smokeTestLocal).mockResolvedValue({ dim: 768 })

    await expect(
      createEmbedderDownloadDriver(entry).smokeTestEmbed({ ep: 'cpu' }),
    ).resolves.toEqual({ dim: 768 })
    expect(smokeTestLocal).toHaveBeenCalledWith(entry.id)
  })

  it('rejects naming both dimensions when the runtime reports another', async () => {
    vi.mocked(smokeTestLocal).mockResolvedValue({ dim: 384 })

    const error = await createEmbedderDownloadDriver(entry)
      .smokeTestEmbed({ ep: 'cpu' })
      .then(
        () => null,
        (thrown: unknown) => thrown,
      )

    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('384')
    expect((error as Error).message).toContain('768')
  })
})

describe('createEmbedderDownloadDriver (native) — persistInstall', () => {
  it('writes LICENSE.txt, .attestation, then the manifest through a temporary file and a rename', async () => {
    const before = Date.now()

    await createEmbedderDownloadDriver(entry).persistInstall({
      meta: META,
      licenseText: 'Gemma terms',
      dim: 512,
    })

    expect(disk.log).toEqual([
      'write LICENSE.txt',
      'write .attestation',
      expect.stringMatching(/^write meta\.json\..+\.tmp$/),
      expect.stringMatching(/^rename meta\.json\..+\.tmp -> meta\.json$/),
    ])
    const attestation = JSON.parse(fileAt('.attestation') ?? 'null') as { timestamp: number }
    expect(attestation.timestamp).toBeGreaterThanOrEqual(before)
    expect(attestation).toEqual({
      source: 'catalog',
      timestamp: attestation.timestamp,
      licenseSha256: '8b2288f4ec72a2b2022e6fb3e894eec5102df0d456a0a3adcd87cc58204621c3',
      sourceUrl: META.source,
      revision: META.revision,
    })
    const meta = JSON.parse(fileAt('meta.json') ?? 'null') as Record<string, unknown>
    expect(meta).toEqual({
      id: entry.id,
      source: 'catalog',
      installedAt: attestation.timestamp,
      dim: 512,
      files: expect.arrayContaining([
        'model.onnx',
        'model_quantized.onnx_data',
        'config.json',
        'tokenizer.json',
        'tokenizer_config.json',
      ]),
    })
    expect(meta.files).toHaveLength(5)
    expect(fileAt('LICENSE.txt')).toBe('Gemma terms')
    expect([...disk.files.keys()].filter((path) => path.endsWith('.tmp'))).toEqual([])
  })

  it('replaces a meta.json already in the folder', async () => {
    disk.dirs.add(modelDir(entry.id).uri)
    disk.files.set(`${modelDir(entry.id).uri}/meta.json`, JSON.stringify({ id: 'stale' }))

    await createEmbedderDownloadDriver(entry).persistInstall({
      meta: META,
      licenseText: 'Gemma terms',
      dim: 512,
    })

    expect(JSON.parse(fileAt('meta.json') ?? 'null')).toMatchObject({ id: entry.id, dim: 512 })
  })

  it('leaves no meta.json, and no temporary file, when the rename fails', async () => {
    disk.failRenameTo = 'meta.json'

    await expect(
      createEmbedderDownloadDriver(entry).persistInstall({
        meta: META,
        licenseText: 'Gemma terms',
        dim: 768,
      }),
    ).rejects.toThrow('rename failed')

    expect(fileAt('meta.json')).toBeUndefined()
    expect([...disk.files.keys()].filter((path) => path.endsWith('.tmp'))).toEqual([])
    expect(fileAt('LICENSE.txt')).toBe('Gemma terms')
  })

  it("surfaces the rename's error when removing the temporary file fails too", async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    disk.failRenameTo = 'meta.json'
    disk.failDeleteOf = /^meta\.json\..+\.tmp$/

    await expect(
      createEmbedderDownloadDriver(entry).persistInstall({
        meta: META,
        licenseText: 'Gemma terms',
        dim: 768,
      }),
    ).rejects.toThrow('rename failed')

    expect(fileAt('meta.json')).toBeUndefined()
    expect(warn).toHaveBeenCalledWith(
      'embedder.manifest_temp_cleanup_failed',
      expect.objectContaining({ error: 'delete failed' }),
    )
  })

  it('refuses a manifest that fails the schema before writing anything', async () => {
    await expect(
      createEmbedderDownloadDriver(entry).persistInstall({
        meta: META,
        licenseText: 'Gemma terms',
        dim: 0,
      }),
    ).rejects.toThrow()

    expect(disk.log).toEqual([])
  })
})

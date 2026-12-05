import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  __resetRemovalMarksForTest,
  sanitizeModelDirName,
  tryMarkLocalModelForRemoval,
  type InstalledModelInfo,
} from '@/lib/embedder'
import { installedModelsStore } from '@/lib/stores'

import { refreshInstalledModels } from './installed-models'

const embedder = vi.hoisted(() => ({
  listInstalledLocal: vi.fn<() => Promise<InstalledModelInfo[]>>(),
}))

// Only the default lister is replaced: the removal marks stay the real module's.
vi.mock('@/lib/embedder', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listInstalledLocal: embedder.listInstalledLocal,
}))

function ready(id: string): InstalledModelInfo {
  return {
    id,
    dirName: sanitizeModelDirName(id),
    sizeBytes: 1_000,
    corruptMeta: false,
    source: 'custom-import',
    installedAt: 1_700_000_000_000,
    dim: 384,
    files: ['model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json'],
    missingFiles: [],
  }
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

beforeEach(() => {
  installedModelsStore.__reset()
  __resetRemovalMarksForTest()
  embedder.listInstalledLocal.mockReset()
})

describe('refreshInstalledModels', () => {
  it('lets a mount refresh join the default scan already in flight', async () => {
    const scan = deferred<InstalledModelInfo[]>()
    embedder.listInstalledLocal.mockReturnValue(scan.promise)

    const first = refreshInstalledModels(undefined, { coalesce: true })
    const second = refreshInstalledModels(undefined, { coalesce: true })
    expect(embedder.listInstalledLocal).toHaveBeenCalledTimes(1)

    scan.resolve([ready('acme/a')])
    await Promise.all([first, second])
    expect(installedModelsStore.getState()).toStrictEqual({
      status: 'ready',
      models: [ready('acme/a')],
    })
  })

  it('lets a mount refresh join a fresh refresh in flight', async () => {
    const scan = deferred<InstalledModelInfo[]>()
    embedder.listInstalledLocal.mockReturnValue(scan.promise)

    const fresh = refreshInstalledModels()
    const mount = refreshInstalledModels(undefined, { coalesce: true })
    expect(embedder.listInstalledLocal).toHaveBeenCalledTimes(1)

    scan.resolve([])
    await Promise.all([fresh, mount])
  })

  // A reset supersedes the scan in flight: a mount joining it would wait on a listing the store
  // ignores.
  it('scans afresh for a mount after a reset superseded the scan in flight', async () => {
    const stale = deferred<InstalledModelInfo[]>()
    const current = deferred<InstalledModelInfo[]>()
    embedder.listInstalledLocal
      .mockReturnValueOnce(stale.promise)
      .mockReturnValueOnce(current.promise)

    const first = refreshInstalledModels(undefined, { coalesce: true })
    installedModelsStore.__reset()
    const mount = refreshInstalledModels(undefined, { coalesce: true })
    expect(embedder.listInstalledLocal).toHaveBeenCalledTimes(2)

    stale.resolve([ready('acme/stale')])
    current.resolve([ready('acme/current')])
    await Promise.all([first, mount])
    expect(installedModelsStore.getState()).toStrictEqual({
      status: 'ready',
      models: [ready('acme/current')],
    })
  })

  it('scans afresh for a mount after an injected refresh superseded the scan in flight', async () => {
    const stale = deferred<InstalledModelInfo[]>()
    embedder.listInstalledLocal.mockReturnValueOnce(stale.promise).mockResolvedValueOnce([])

    const first = refreshInstalledModels(undefined, { coalesce: true })
    await refreshInstalledModels(async () => [ready('acme/story')])
    const mount = refreshInstalledModels(undefined, { coalesce: true })
    expect(embedder.listInstalledLocal).toHaveBeenCalledTimes(2)

    stale.resolve([ready('acme/stale')])
    await Promise.all([first, mount])
    expect(installedModelsStore.getState()).toStrictEqual({ status: 'ready', models: [] })
  })

  it('starts a new scan for a mount once the earlier scan has settled', async () => {
    embedder.listInstalledLocal.mockResolvedValue([])

    await refreshInstalledModels(undefined, { coalesce: true })
    await refreshInstalledModels(undefined, { coalesce: true })

    expect(embedder.listInstalledLocal).toHaveBeenCalledTimes(2)
  })

  it('never coalesces an imperative refresh', async () => {
    embedder.listInstalledLocal.mockResolvedValue([])

    await Promise.all([refreshInstalledModels(), refreshInstalledModels()])

    expect(embedder.listInstalledLocal).toHaveBeenCalledTimes(2)
  })

  it('lets a post-delete refresh win over a mount scan that lands after it', async () => {
    const mountScan = deferred<InstalledModelInfo[]>()
    const postDeleteScan = deferred<InstalledModelInfo[]>()
    embedder.listInstalledLocal
      .mockReturnValueOnce(mountScan.promise)
      .mockReturnValueOnce(postDeleteScan.promise)

    const mount = refreshInstalledModels(undefined, { coalesce: true })
    const afterDelete = refreshInstalledModels()
    expect(embedder.listInstalledLocal).toHaveBeenCalledTimes(2)

    postDeleteScan.resolve([ready('acme/kept')])
    await afterDelete
    mountScan.resolve([ready('acme/kept'), ready('acme/removed')])
    await mount

    expect(installedModelsStore.getState()).toStrictEqual({
      status: 'ready',
      models: [ready('acme/kept')],
    })
  })

  it('leaves out a model whose folder is marked for removal', async () => {
    embedder.listInstalledLocal.mockResolvedValue([ready('acme/kept'), ready('Acme/Going')])
    const mark = tryMarkLocalModelForRemoval('acme/going')
    if (!mark.ok) throw new Error(`expected the mark, got ${mark.reason}`)

    await refreshInstalledModels()
    mark.release()

    expect(installedModelsStore.getState()).toStrictEqual({
      status: 'ready',
      models: [ready('acme/kept')],
    })
  })

  it('records a failed listing as an error, not as an empty list', async () => {
    embedder.listInstalledLocal.mockRejectedValue(new Error('bridge gone'))

    await refreshInstalledModels()

    expect(installedModelsStore.getState()).toStrictEqual({
      status: 'error',
      message: 'bridge gone',
    })
  })

  it('refreshes the same store through an injected lister', async () => {
    const injected = vi.fn(async () => [ready('acme/story')])

    await refreshInstalledModels(injected, { coalesce: true })

    expect(embedder.listInstalledLocal).not.toHaveBeenCalled()
    expect(installedModelsStore.getState()).toStrictEqual({
      status: 'ready',
      models: [ready('acme/story')],
    })
  })

  it('refreshes through an injected lister even while the default scan is in flight', async () => {
    const scan = deferred<InstalledModelInfo[]>()
    embedder.listInstalledLocal.mockReturnValue(scan.promise)
    const injected = vi.fn(async () => [ready('acme/story')])

    const fresh = refreshInstalledModels()
    await refreshInstalledModels(injected, { coalesce: true })

    expect(injected).toHaveBeenCalledTimes(1)
    scan.resolve([])
    await fresh
  })
})

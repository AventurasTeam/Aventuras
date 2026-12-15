// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { InstalledModelInfo } from '@/lib/embedder'
import { installedModelsStore, type InstalledModelsState } from '@/lib/stores'

import { useInstalledModels, useInstalledModelsForOpen } from './use-installed-models'

const embedder = vi.hoisted(() => ({
  listInstalledLocal: vi.fn<() => Promise<InstalledModelInfo[]>>(),
}))

// Only the default lister is replaced, so a hook with no argument scans through this stub.
vi.mock('@/lib/embedder', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listInstalledLocal: embedder.listInstalledLocal,
}))

function ready(id: string): InstalledModelInfo {
  return {
    id,
    dirName: id.toLowerCase().replaceAll('/', '--'),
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

const ids = (models: readonly InstalledModelInfo[] | null): string[] | null =>
  models?.map((model) => model.id) ?? null

const installed = (state: InstalledModelsState): readonly InstalledModelInfo[] | null =>
  state.status === 'ready' ? state.models : null

beforeEach(() => {
  installedModelsStore.__reset()
  embedder.listInstalledLocal.mockReset()
})

afterEach(() => {
  cleanup()
})

describe('useInstalledModels', () => {
  it('updates every mounted consumer after one refresh, without a remount', async () => {
    let listing = [ready('acme/a'), ready('acme/b')]
    const listInstalled = vi.fn(async () => listing)
    const first = renderHook(() => useInstalledModels(listInstalled))
    const second = renderHook(() => useInstalledModels(listInstalled))
    await waitFor(() => expect(ids(second.result.current.installed)).toEqual(['acme/a', 'acme/b']))

    listing = [ready('acme/a')]
    await act(async () => {
      first.result.current.refresh()
    })

    await waitFor(() => expect(ids(first.result.current.installed)).toEqual(['acme/a']))
    expect(ids(second.result.current.installed)).toEqual(['acme/a'])
  })

  it('ignores an earlier listing that resolves after a newer one', async () => {
    const calls: ReturnType<typeof deferred<InstalledModelInfo[]>>[] = []
    const listInstalled = vi.fn(() => {
      const call = deferred<InstalledModelInfo[]>()
      calls.push(call)
      return call.promise
    })
    const { result } = renderHook(() => useInstalledModels(listInstalled))
    await act(async () => {
      result.current.refresh()
    })
    expect(calls).toHaveLength(2)

    await act(async () => {
      calls[1].resolve([ready('acme/kept')])
      await calls[1].promise
    })
    await waitFor(() => expect(ids(result.current.installed)).toEqual(['acme/kept']))

    await act(async () => {
      calls[0].resolve([ready('acme/kept'), ready('acme/removed')])
      await calls[0].promise
    })
    expect(ids(result.current.installed)).toEqual(['acme/kept'])
  })

  it('reports a failed listing as an error, never as an empty list', async () => {
    const listInstalled = vi.fn(async (): Promise<InstalledModelInfo[]> => {
      throw new Error('bridge gone')
    })

    const { result } = renderHook(() => useInstalledModels(listInstalled))

    await waitFor(() =>
      expect(result.current.state).toStrictEqual({ status: 'error', message: 'bridge gone' }),
    )
    expect(result.current.installed).toBeNull()
  })

  it('recovers from an error on a later refresh', async () => {
    const listInstalled = vi
      .fn<() => Promise<InstalledModelInfo[]>>()
      .mockRejectedValueOnce(new Error('bridge gone'))
      .mockResolvedValue([ready('acme/a')])
    const { result } = renderHook(() => useInstalledModels(listInstalled))
    await waitFor(() => expect(result.current.state.status).toBe('error'))

    await act(async () => {
      result.current.refresh()
    })

    await waitFor(() => expect(ids(result.current.installed)).toEqual(['acme/a']))
  })

  it('reads a failed listing as failed only while no newer scan is in flight', async () => {
    const retry = deferred<InstalledModelInfo[]>()
    const listInstalled = vi
      .fn<() => Promise<InstalledModelInfo[]>>()
      .mockRejectedValueOnce(new Error('bridge gone'))
      .mockReturnValueOnce(retry.promise)
    const { result } = renderHook(() => useInstalledModels(listInstalled))
    expect(result.current.listingFailed).toBe(false)

    await waitFor(() => expect(result.current.listingFailed).toBe(true))

    await act(async () => {
      result.current.refresh()
    })
    expect(result.current.state.status).toBe('error')
    expect(result.current.listingFailed).toBe(false)

    await act(async () => {
      retry.resolve([ready('acme/a')])
      await retry.promise
    })
    expect(result.current.listingFailed).toBe(false)
    expect(ids(result.current.installed)).toEqual(['acme/a'])
  })

  it('lets every consumer mounting during one default scan share it', async () => {
    const scan = deferred<InstalledModelInfo[]>()
    embedder.listInstalledLocal.mockReturnValue(scan.promise)

    const first = renderHook(() => useInstalledModels())
    const second = renderHook(() => useInstalledModels())
    expect(embedder.listInstalledLocal).toHaveBeenCalledTimes(1)

    await act(async () => {
      scan.resolve([ready('acme/a')])
      await scan.promise
    })
    expect(ids(first.result.current.installed)).toEqual(['acme/a'])
    expect(ids(second.result.current.installed)).toEqual(['acme/a'])
  })

  it('starts a fresh default scan on refresh and keeps its listing over a mount scan landing later', async () => {
    const mountScan = deferred<InstalledModelInfo[]>()
    const refreshScan = deferred<InstalledModelInfo[]>()
    embedder.listInstalledLocal
      .mockReturnValueOnce(mountScan.promise)
      .mockReturnValueOnce(refreshScan.promise)
    const { result } = renderHook(() => useInstalledModels())

    await act(async () => {
      result.current.refresh()
    })
    expect(embedder.listInstalledLocal).toHaveBeenCalledTimes(2)

    await act(async () => {
      refreshScan.resolve([ready('acme/kept')])
      await refreshScan.promise
    })
    await act(async () => {
      mountScan.resolve([ready('acme/kept'), ready('acme/removed')])
      await mountScan.promise
    })
    expect(ids(result.current.installed)).toEqual(['acme/kept'])
  })
})

describe('useInstalledModelsForOpen', () => {
  const renderForOpen = (openSeq: number) =>
    renderHook((props: { openSeq: number }) => useInstalledModelsForOpen(props.openSeq), {
      initialProps: { openSeq },
    })

  it('scans nothing before the first open', async () => {
    embedder.listInstalledLocal.mockResolvedValue([])

    const { result } = renderForOpen(0)
    await act(async () => {})

    expect(embedder.listInstalledLocal).not.toHaveBeenCalled()
    expect(result.current).toStrictEqual({ status: 'loading' })
  })

  it('reads a new open as loading until its own scan lands, over a listing already known', async () => {
    const second = deferred<InstalledModelInfo[]>()
    embedder.listInstalledLocal
      .mockResolvedValueOnce([ready('acme/a')])
      .mockReturnValueOnce(second.promise)
    const { result, rerender } = renderForOpen(1)
    await waitFor(() => expect(ids(installed(result.current))).toEqual(['acme/a']))

    rerender({ openSeq: 2 })

    expect(result.current).toStrictEqual({ status: 'loading' })
    expect(embedder.listInstalledLocal).toHaveBeenCalledTimes(2)
    await act(async () => {
      second.resolve([])
      await second.promise
    })
    expect(result.current).toStrictEqual({ status: 'ready', models: [] })
  })

  it('reads an open once its scan lands, even a listing equal to the last one', async () => {
    const second = deferred<InstalledModelInfo[]>()
    embedder.listInstalledLocal
      .mockResolvedValueOnce([ready('acme/a')])
      .mockReturnValueOnce(second.promise)
    const { result, rerender } = renderForOpen(1)
    await waitFor(() => expect(ids(installed(result.current))).toEqual(['acme/a']))

    rerender({ openSeq: 2 })
    expect(result.current).toStrictEqual({ status: 'loading' })
    await act(async () => {
      second.resolve([ready('acme/a')])
      await second.promise
    })

    expect(ids(installed(result.current))).toEqual(['acme/a'])
  })

  it('reads a failed scan as an error for that open, and scans again on the next', async () => {
    embedder.listInstalledLocal
      .mockRejectedValueOnce(new Error('bridge gone'))
      .mockResolvedValueOnce([ready('acme/a')])
    const { result, rerender } = renderForOpen(1)
    await waitFor(() =>
      expect(result.current).toStrictEqual({ status: 'error', message: 'bridge gone' }),
    )

    rerender({ openSeq: 2 })

    await waitFor(() => expect(ids(installed(result.current))).toEqual(['acme/a']))
  })

  it('waits for a scan begun at the open, not a mount scan already in flight', async () => {
    const before = deferred<InstalledModelInfo[]>()
    const atOpen = deferred<InstalledModelInfo[]>()
    embedder.listInstalledLocal
      .mockReturnValueOnce(before.promise)
      .mockReturnValueOnce(atOpen.promise)
    renderHook(() => useInstalledModels())

    const { result } = renderForOpen(1)
    expect(embedder.listInstalledLocal).toHaveBeenCalledTimes(2)
    await act(async () => {
      before.resolve([ready('acme/removed')])
      await before.promise
    })
    expect(result.current).toStrictEqual({ status: 'loading' })

    await act(async () => {
      atOpen.resolve([])
      await atOpen.promise
    })
    expect(result.current).toStrictEqual({ status: 'ready', models: [] })
  })

  it("lets a mount refresh join the open's scan", async () => {
    const scan = deferred<InstalledModelInfo[]>()
    embedder.listInstalledLocal.mockReturnValue(scan.promise)

    renderForOpen(1)
    renderHook(() => useInstalledModels())

    expect(embedder.listInstalledLocal).toHaveBeenCalledTimes(1)
    await act(async () => {
      scan.resolve([])
      await scan.promise
    })
  })
})

// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { APP_SETTINGS_DEFAULTS } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { EMBEDDER_CATALOG, type InstalledModelInfo } from '@/lib/embedder'
import type { LocalModelUser, RemoveLocalModelResult } from '@/lib/embedder-swap'
import { hydrateAppSettings, resetAllStores } from '@/lib/stores'
import { toast } from '@/lib/toast'

import { useRemoveLocalModel } from './use-remove-local-model'

vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn() } }))
vi.mock('@/lib/embedder-swap', () => ({
  listLocalModelUsers: vi.fn(),
  removeLocalModel: vi.fn(),
}))

const [LIGHTWEIGHT] = EMBEDDER_CATALOG.models

const CURATED: InstalledModelInfo = {
  id: LIGHTWEIGHT.id,
  dirName: 'minilm-folder',
  sizeBytes: 1,
  corruptMeta: false,
  source: 'catalog',
  installedAt: 1,
  dim: LIGHTWEIGHT.dim,
  files: [],
  missingFiles: [],
}

// A damaged folder lists with the id its folder name implies.
const DAMAGED: InstalledModelInfo = {
  id: 'acme/tiny-embed',
  dirName: 'acme--tiny-embed',
  sizeBytes: 1,
  corruptMeta: true,
  source: null,
  installedAt: null,
  dim: null,
  files: [],
  missingFiles: [],
}

const USERS: LocalModelUser[] = [{ storyId: 's1', title: 'The Long Night' }]

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void }
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

async function seed(over: { embeddingModelId: string | null; backend?: 'local' | 'provider' }) {
  const result = await hydrateAppSettings(async () => ({
    ...APP_SETTINGS_DEFAULTS,
    embeddingModelId: over.embeddingModelId,
    defaultStorySettings: {
      ...APP_SETTINGS_DEFAULTS.defaultStorySettings,
      embeddingBackend: over.backend ?? 'local',
    },
  }))
  if (result.status !== 'ok') throw new Error(`App settings seed rejected: ${result.error}`)
}

beforeEach(async () => {
  vi.mocked(toast.error).mockClear()
  vi.spyOn(logger, 'error').mockImplementation(() => {})
  resetAllStores()
  await seed({ embeddingModelId: null })
})
afterEach(cleanup)

describe('useRemoveLocalModel', () => {
  it('opens once the users read lands, with the users it read', async () => {
    const read = deferred<LocalModelUser[]>()
    const { result } = renderHook(() => useRemoveLocalModel(CURATED, vi.fn(), () => read.promise))
    expect(result.current.dialogProps.open).toBe(false)

    act(() => void result.current.openDialog())
    expect(result.current.dialogProps.open).toBe(false)

    await act(async () => read.resolve(USERS))
    expect(result.current.dialogProps.open).toBe(true)
    expect(result.current.dialogProps.users).toEqual(USERS)
  })

  it('logs, toasts and opens nothing when the users read throws; the next press reads again', async () => {
    const listUsers = vi
      .fn<(modelId: string) => Promise<LocalModelUser[]>>()
      .mockRejectedValueOnce(new Error('db locked'))
      .mockResolvedValueOnce(USERS)
    const remove = vi.fn<(modelId: string) => Promise<RemoveLocalModelResult>>()
    const { result } = renderHook(() => useRemoveLocalModel(CURATED, remove, listUsers))

    await act(async () => result.current.openDialog())
    expect(result.current.dialogProps.open).toBe(false)
    expect(remove).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledWith(
      "Couldn't check which stories use this model. Try again.",
    )
    expect(logger.error).toHaveBeenCalledWith('embedder.remove_users_read_failed', {
      modelId: LIGHTWEIGHT.id,
      error: 'db locked',
    })

    await act(async () => result.current.openDialog())
    expect(result.current.dialogProps.open).toBe(true)
    expect(result.current.dialogProps.users).toEqual(USERS)
    expect(toast.error).toHaveBeenCalledTimes(1)
  })

  it('takes the latest press: an earlier read that lands after it is ignored', async () => {
    const first = deferred<LocalModelUser[]>()
    const second = deferred<LocalModelUser[]>()
    const reads = [first, second]
    const { result } = renderHook(() =>
      useRemoveLocalModel(CURATED, vi.fn(), () => reads.shift()!.promise),
    )
    act(() => void result.current.openDialog())
    act(() => void result.current.openDialog())

    await act(async () => second.resolve([{ storyId: 's2', title: 'Ash and Ember' }]))
    await act(async () => first.resolve(USERS))
    expect(result.current.dialogProps.users).toEqual([{ storyId: 's2', title: 'Ash and Ember' }])
  })

  it('runs the remove once for two presses, and keeps the dialog undismissable meanwhile', async () => {
    const settle = deferred<RemoveLocalModelResult>()
    const remove = vi.fn((_modelId: string) => settle.promise)
    const { result } = renderHook(() => useRemoveLocalModel(CURATED, remove, async () => []))
    act(() => void result.current.openDialog())
    await waitFor(() => expect(result.current.dialogProps.open).toBe(true))

    act(() => result.current.dialogProps.onConfirm())
    act(() => result.current.dialogProps.onConfirm())
    expect(remove).toHaveBeenCalledTimes(1)
    expect(remove).toHaveBeenCalledWith(LIGHTWEIGHT.id)
    expect(result.current.dialogProps.phase).toBe('pending')

    act(() => result.current.dialogProps.onOpenChange(false))
    expect(result.current.dialogProps.open).toBe(true)

    await act(async () => settle.resolve({ status: 'removed' }))
    expect(result.current.dialogProps.open).toBe(false)
    expect(result.current.dialogProps.phase).toBe('idle')
  })

  it('keeps the dialog open with the refusal line, and Remove again re-runs the remove', async () => {
    const remove = vi
      .fn<(modelId: string) => Promise<RemoveLocalModelResult>>()
      .mockResolvedValueOnce({
        status: 'refused',
        refusal: {
          kind: 'stories',
          stories: [{ storyId: 's1', title: 'The Long Night', activity: 'generating' }],
        },
      })
      .mockResolvedValueOnce({ status: 'removed' })
    const { result } = renderHook(() => useRemoveLocalModel(CURATED, remove, async () => USERS))
    act(() => void result.current.openDialog())
    await waitFor(() => expect(result.current.dialogProps.open).toBe(true))

    act(() => result.current.dialogProps.onConfirm())
    await waitFor(() => expect(result.current.dialogProps.phase).toBe('refused'))
    expect(result.current.dialogProps.open).toBe(true)
    expect(result.current.dialogProps.message).toBe(
      `MiniLM-L6 (lightweight) is in use: "The Long Night" is generating. Remove it when that finishes.`,
    )

    act(() => result.current.dialogProps.onConfirm())
    await waitFor(() => expect(result.current.dialogProps.open).toBe(false))
    expect(remove).toHaveBeenCalledTimes(2)
  })

  it('opens clean after a refusal: the old line is gone', async () => {
    const remove = vi.fn<(modelId: string) => Promise<RemoveLocalModelResult>>(async () => ({
      status: 'refused',
      refusal: { kind: 'held' },
    }))
    const { result } = renderHook(() => useRemoveLocalModel(CURATED, remove, async () => []))
    act(() => void result.current.openDialog())
    await waitFor(() => expect(result.current.dialogProps.open).toBe(true))
    act(() => result.current.dialogProps.onConfirm())
    await waitFor(() => expect(result.current.dialogProps.phase).toBe('refused'))

    act(() => result.current.dialogProps.onOpenChange(false))
    await act(async () => result.current.openDialog())
    expect(result.current.dialogProps.phase).toBe('idle')
    expect(result.current.dialogProps.message).toBeNull()
  })

  it('shows a failed result and a thrown remove as the failure line, dialog open', async () => {
    const remove = vi
      .fn<(modelId: string) => Promise<RemoveLocalModelResult>>()
      .mockResolvedValueOnce({ status: 'failed', message: 'EBUSY: resource busy' })
      .mockRejectedValueOnce(new Error('bridge went away'))
    const { result } = renderHook(() => useRemoveLocalModel(CURATED, remove, async () => []))
    act(() => void result.current.openDialog())
    await waitFor(() => expect(result.current.dialogProps.open).toBe(true))

    act(() => result.current.dialogProps.onConfirm())
    await waitFor(() => expect(result.current.dialogProps.phase).toBe('failed'))
    expect(result.current.dialogProps.message).toBe(
      "Couldn't remove the model: EBUSY: resource busy",
    )

    act(() => result.current.dialogProps.onConfirm())
    await waitFor(() =>
      expect(result.current.dialogProps.message).toBe(
        "Couldn't remove the model: bridge went away",
      ),
    )
    expect(result.current.dialogProps.phase).toBe('failed')
    expect(result.current.dialogProps.open).toBe(true)
  })

  it('labels a curated install by its catalog name and any other by its id', () => {
    const curated = renderHook(() => useRemoveLocalModel(CURATED))
    expect(curated.result.current.dialogProps.modelLabel).toBe('MiniLM-L6 (lightweight)')
    const damaged = renderHook(() => useRemoveLocalModel(DAMAGED))
    expect(damaged.result.current.dialogProps.modelLabel).toBe('acme/tiny-embed')
  })

  describe('isAppDefault', () => {
    it('is true when the default is this model', async () => {
      await seed({ embeddingModelId: LIGHTWEIGHT.id })
      const { result } = renderHook(() => useRemoveLocalModel(CURATED))
      expect(result.current.dialogProps.isAppDefault).toBe(true)
    })

    it('compares folders, so a damaged row of the default counts', async () => {
      await seed({ embeddingModelId: 'Acme/Tiny-Embed' })
      const { result } = renderHook(() => useRemoveLocalModel(DAMAGED))
      expect(result.current.dialogProps.isAppDefault).toBe(true)
    })

    it('is false for another model, an empty default, or a provider backend', async () => {
      await seed({ embeddingModelId: 'other/model' })
      expect(
        renderHook(() => useRemoveLocalModel(CURATED)).result.current.dialogProps.isAppDefault,
      ).toBe(false)
      await seed({ embeddingModelId: null })
      expect(
        renderHook(() => useRemoveLocalModel(CURATED)).result.current.dialogProps.isAppDefault,
      ).toBe(false)
      await seed({ embeddingModelId: LIGHTWEIGHT.id, backend: 'provider' })
      expect(
        renderHook(() => useRemoveLocalModel(CURATED)).result.current.dialogProps.isAppDefault,
      ).toBe(false)
    })
  })
})

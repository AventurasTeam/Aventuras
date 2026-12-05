import { afterEach, describe, expect, it, vi } from 'vitest'

import type { StorySettings } from '@/lib/db'

import { installedModel } from './__tests__/installed-fixtures'
import type { InstalledModelInfo } from './installed'
import { __resetRemovalMarksForTest, tryMarkLocalModelForRemoval } from './local/removal-mark'
import { listInstalledLocal } from './local/runtime'
import type { EmbedderAppDefaults } from './resolve-config'
import { resolveEmbedderConfigLive } from './resolve-live'

vi.mock('./local/runtime', async (importOriginal) => {
  const { installedModel } = await import('@/lib/embedder/__tests__/installed-fixtures')
  return {
    ...(await importOriginal<Record<string, unknown>>()),
    listInstalledLocal: vi.fn(async () => [installedModel('Xenova/all-MiniLM-L6-v2')]),
  }
})

const MINILM = 'Xenova/all-MiniLM-L6-v2'
const GEMMA = 'onnx-community/embeddinggemma-300m-ONNX'

type StoryInput = Pick<
  StorySettings,
  'embeddingBackend' | 'embedding_model_id' | 'embedding_provider_id'
>

const app: EmbedderAppDefaults = {
  embeddingModelId: null,
  embeddingProviderId: null,
  defaultStorySettings: {},
}
const localStory: StoryInput = {
  embeddingBackend: 'local',
  embedding_model_id: MINILM,
  embedding_provider_id: undefined,
}
const providerStory: StoryInput = {
  embeddingBackend: 'provider',
  embedding_model_id: 'text-embedding-3-small',
  embedding_provider_id: 'prov-1',
}

const lister = (models: InstalledModelInfo[]) => vi.fn(async () => models)

afterEach(() => {
  __resetRemovalMarksForTest()
  vi.clearAllMocks()
})

describe('resolveEmbedderConfigLive', () => {
  it('lists once for a local story and resolves against that listing', async () => {
    const listInstalled = lister([installedModel(MINILM)])

    await expect(resolveEmbedderConfigLive(localStory, app, {}, listInstalled)).resolves.toEqual({
      ok: true,
      config: { backend: 'local', modelId: MINILM, dim: 384, documentPrefix: '', queryPrefix: '' },
    })
    expect(listInstalled).toHaveBeenCalledTimes(1)
  })

  it('never lists for a provider story', async () => {
    const listInstalled = lister([installedModel(MINILM)])

    await expect(
      resolveEmbedderConfigLive(providerStory, app, { providerDim: 1536 }, listInstalled),
    ).resolves.toEqual({
      ok: true,
      config: {
        backend: 'provider',
        providerId: 'prov-1',
        modelId: 'text-embedding-3-small',
        dim: 1536,
        truncation: null,
      },
    })
    expect(listInstalled).not.toHaveBeenCalled()
  })

  it("takes the app default's backend when there is no story", async () => {
    const listInstalled = lister([installedModel(MINILM)])
    const providerApp: EmbedderAppDefaults = {
      embeddingModelId: 'text-embedding-3-small',
      embeddingProviderId: 'prov-1',
      defaultStorySettings: { embeddingBackend: 'provider' },
    }

    await expect(
      resolveEmbedderConfigLive(null, { ...app, embeddingModelId: MINILM }, {}, listInstalled),
    ).resolves.toMatchObject({ ok: true, config: { backend: 'local', modelId: MINILM } })
    await expect(
      resolveEmbedderConfigLive(null, providerApp, {}, listInstalled),
    ).resolves.toMatchObject({ ok: true, config: { backend: 'provider' } })
    expect(listInstalled).toHaveBeenCalledTimes(1)
  })

  it('reads a model whose folder is being removed as not installed', async () => {
    expect(tryMarkLocalModelForRemoval(MINILM).ok).toBe(true)

    await expect(
      resolveEmbedderConfigLive(localStory, app, {}, lister([installedModel(MINILM)])),
    ).resolves.toEqual({ ok: false, reason: 'model-not-installed', modelId: MINILM })
  })

  // The mark is read once the listing lands, so one set while the scan runs still counts.
  it('reads a mark set while the listing is in flight', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const listInstalled = vi.fn(async () => {
      await gate
      return [installedModel(MINILM)]
    })

    const pending = resolveEmbedderConfigLive(localStory, app, {}, listInstalled)
    expect(tryMarkLocalModelForRemoval(MINILM).ok).toBe(true)
    release()

    await expect(pending).resolves.toEqual({
      ok: false,
      reason: 'model-not-installed',
      modelId: MINILM,
    })
  })

  it('leaves other models listed while one is being removed', async () => {
    expect(tryMarkLocalModelForRemoval(GEMMA).ok).toBe(true)

    await expect(
      resolveEmbedderConfigLive(
        localStory,
        app,
        {},
        lister([installedModel(MINILM), installedModel(GEMMA)]),
      ),
    ).resolves.toMatchObject({ ok: true, config: { modelId: MINILM } })
  })

  // A failed scan says nothing about what is on disk; "not installed" would send the user
  // to reinstall a model they have.
  it('rejects when the listing rejects', async () => {
    const listInstalled = vi.fn(async (): Promise<InstalledModelInfo[]> => {
      throw new Error('ipc down')
    })

    await expect(resolveEmbedderConfigLive(localStory, app, {}, listInstalled)).rejects.toThrow(
      'ipc down',
    )
  })

  it('lists through the platform runtime when no lister is passed', async () => {
    await expect(resolveEmbedderConfigLive(localStory, app, {})).resolves.toMatchObject({
      ok: true,
      config: { modelId: MINILM },
    })
    expect(listInstalledLocal).toHaveBeenCalledTimes(1)
  })
})

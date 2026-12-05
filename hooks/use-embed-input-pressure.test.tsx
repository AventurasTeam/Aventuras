// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { APP_SETTINGS_DEFAULTS } from '@/lib/db'
import type { InstalledModelInfo } from '@/lib/embedder'
import {
  appSettingsStore,
  currentStoryStore,
  hydrateAppSettings,
  installedModelsStore,
} from '@/lib/stores'

import { useEmbedInputPressure } from './use-embed-input-pressure'

const MINILM = 'Xenova/all-MiniLM-L6-v2'

const embedder = vi.hoisted(() => ({
  listInstalledLocal: vi.fn<() => Promise<InstalledModelInfo[]>>(),
}))

vi.mock('@/lib/embedder', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listInstalledLocal: embedder.listInstalledLocal,
}))

const miniLmInstall: InstalledModelInfo = {
  id: MINILM,
  dirName: 'xenova--all-minilm-l6-v2',
  sizeBytes: 90_000_000,
  corruptMeta: false,
  source: 'catalog',
  installedAt: 1_700_000_000_000,
  dim: 384,
  files: ['model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json'],
  missingFiles: [],
}

async function seedLocalDefault(modelId: string) {
  await hydrateAppSettings(async () => ({
    ...APP_SETTINGS_DEFAULTS,
    embeddingModelId: modelId,
    defaultStorySettings: {
      ...APP_SETTINGS_DEFAULTS.defaultStorySettings,
      embeddingBackend: 'local',
    },
  }))
}

beforeEach(async () => {
  appSettingsStore.__reset()
  currentStoryStore.__reset()
  installedModelsStore.__reset()
  embedder.listInstalledLocal.mockReset()
  await seedLocalDefault(MINILM)
})

afterEach(() => {
  cleanup()
})

describe('useEmbedInputPressure', () => {
  it('reads a local embedder window once the listing has it installed', async () => {
    embedder.listInstalledLocal.mockResolvedValue([miniLmInstall])

    const { result } = renderHook(() => useEmbedInputPressure('some text'))

    await waitFor(() => expect(result.current.window.source).toBe('catalog'))
    expect(result.current.window.tokens).toBe(512)
  })

  it('reads no window while the listing has not landed', async () => {
    embedder.listInstalledLocal.mockReturnValue(new Promise(() => {}))

    const { result } = renderHook(() => useEmbedInputPressure('some text'))
    await waitFor(() => expect(embedder.listInstalledLocal).toHaveBeenCalled())

    expect(result.current.window).toEqual({ tokens: null, source: 'unknown' })
  })
})

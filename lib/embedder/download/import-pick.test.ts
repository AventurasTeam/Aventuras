import { afterEach, describe, expect, it, vi } from 'vitest'

import type { EmbedderBridge } from '@/types/embedder-bridge'

import { pickImportFiles, releaseImportPick } from './import-pick'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('pickImportFiles', () => {
  it("returns main's pick as a bundle of names, sizes and the handle", async () => {
    const pick = { handle: 'pick-1', files: [{ name: 'model_quantized.onnx', sizeBytes: 23 }] }
    vi.stubGlobal('window', {
      aventurasEmbedder: {
        pickImportFiles: vi.fn<EmbedderBridge['pickImportFiles']>(async () => ({ ok: true, pick })),
      },
    })

    await expect(pickImportFiles()).resolves.toEqual({ handle: 'pick-1', files: pick.files })
  })

  it('returns null when the user cancels the picker', async () => {
    vi.stubGlobal('window', {
      aventurasEmbedder: {
        pickImportFiles: vi.fn<EmbedderBridge['pickImportFiles']>(async () => ({
          ok: true,
          pick: null,
        })),
      },
    })

    await expect(pickImportFiles()).resolves.toBeNull()
  })

  it("throws main's message when it refuses the pick", async () => {
    vi.stubGlobal('window', {
      aventurasEmbedder: {
        pickImportFiles: vi.fn<EmbedderBridge['pickImportFiles']>(async () => ({
          ok: false,
          message: 'config.json is inside the embedders folder; pick files from elsewhere',
        })),
      },
    })

    await expect(pickImportFiles()).rejects.toThrow('inside the embedders folder')
  })
})

describe('releaseImportPick', () => {
  it('drops the handle in main', async () => {
    const releaseImport = vi.fn<EmbedderBridge['releaseImportPick']>(async () => {})
    vi.stubGlobal('window', { aventurasEmbedder: { releaseImportPick: releaseImport } })

    await releaseImportPick('pick-1')

    expect(releaseImport).toHaveBeenCalledWith({ handle: 'pick-1' })
  })

  it('does nothing without the bridge: there is no pick to drop', async () => {
    vi.stubGlobal('window', {})

    await expect(releaseImportPick('pick-1')).resolves.toBeUndefined()
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'

import { logger } from '@/lib/diagnostics'
import type { InstalledModelInfo } from '@/lib/embedder'

import { curatedInstallStateOf } from './curated-install-state'

const MINILM = 'Xenova/all-MiniLM-L6-v2'
const MINILM_DIR = 'xenova--all-minilm-l6-v2'

function parsed(
  id: string,
  overrides: Partial<Extract<InstalledModelInfo, { corruptMeta: false }>> = {},
): InstalledModelInfo {
  return {
    id,
    dirName: id.toLowerCase().replaceAll('/', '--'),
    sizeBytes: 1_000_000,
    corruptMeta: false,
    source: 'catalog',
    installedAt: 1_700_000_000_000,
    dim: 384,
    files: ['model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json'],
    missingFiles: [],
    ...overrides,
  }
}

function corrupt(dirName: string): InstalledModelInfo {
  return {
    id: dirName.replaceAll('--', '/'),
    dirName,
    sizeBytes: 1_000_000,
    corruptMeta: true,
    source: null,
    installedAt: null,
    dim: null,
    files: [],
    missingFiles: [],
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('curatedInstallStateOf', () => {
  it('is null while the listing has no answer', () => {
    expect(curatedInstallStateOf(MINILM, null, false)).toBeNull()
  })

  it('is listing-failed when the listing failed, whatever it last held', () => {
    expect(curatedInstallStateOf(MINILM, null, true)).toEqual({
      kind: 'listing-failed',
      modelId: MINILM,
    })
    expect(curatedInstallStateOf(MINILM, [parsed(MINILM)], true)).toEqual({
      kind: 'listing-failed',
      modelId: MINILM,
    })
  })

  it('is ready for a ready install of the picked curated model', () => {
    expect(curatedInstallStateOf(MINILM, [parsed(MINILM)], false)).toEqual({
      kind: 'ready',
      modelId: MINILM,
    })
  })

  it('is absent when the picked model is not installed', () => {
    expect(curatedInstallStateOf(MINILM, [], false)).toEqual({ kind: 'absent', modelId: MINILM })
  })

  it('is damaged, naming the missing files, for an install that lacks one', () => {
    expect(
      curatedInstallStateOf(MINILM, [parsed(MINILM, { missingFiles: ['tokenizer.json'] })], false),
    ).toEqual({
      kind: 'damaged',
      modelId: MINILM,
      files: {
        reason: 'model-files-missing',
        corruptMeta: false,
        missingFiles: ['tokenizer.json'],
      },
    })
  })

  it('is damaged with corruptMeta for a folder whose manifest is unusable', () => {
    expect(curatedInstallStateOf(MINILM, [corrupt(MINILM_DIR)], false)).toEqual({
      kind: 'damaged',
      modelId: MINILM,
      files: { reason: 'model-files-missing', corruptMeta: true, missingFiles: [] },
    })
  })

  it('logs and refuses as listing-failed a catalog-sourced id with no integration row', () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const id = 'acme/curated-without-row'

    expect(curatedInstallStateOf(id, [parsed(id)], false)).toEqual({
      kind: 'listing-failed',
      modelId: id,
    })
    expect(error).toHaveBeenCalledWith('embedder.onboarding_curated_gate_unexpected', {
      modelId: id,
      reason: 'missing-local-integration',
    })
  })
})

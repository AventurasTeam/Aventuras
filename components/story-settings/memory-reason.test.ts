import { describe, expect, it } from 'vitest'

import type { EmbedderConfigFailure } from '@/lib/embedder'
import { t } from '@/lib/i18n'

import { memoryReasonText } from './memory-reason'

const MODEL_ID = 'acme/custom-embed'

describe('memoryReasonText', () => {
  it.each([
    ['no-model', 'storySettings:memory.reason.modelMissing'],
    ['no-provider', 'storySettings:memory.reason.providerUnconfigured'],
    ['model-not-installed', 'storySettings:memory.reason.modelNotInstalled'],
    ['missing-local-integration', 'storySettings:memory.reason.missingIntegration'],
  ] as const)('gives %s its own line', (reason, key) => {
    const failure: EmbedderConfigFailure =
      reason === 'model-not-installed'
        ? { ok: false, reason, modelId: MODEL_ID }
        : { ok: false, reason }

    expect(memoryReasonText(failure)).toBe(t(key))
  })

  it('names every missing file', () => {
    const line = memoryReasonText({
      ok: false,
      modelId: MODEL_ID,
      reason: 'model-files-missing',
      missingFiles: ['tokenizer.json', 'config.json'],
      corruptMeta: false,
    })

    expect(line).toBe(
      t('storySettings:memory.reason.filesMissing', { files: 'tokenizer.json, config.json' }),
    )
    expect(line).toContain('tokenizer.json')
    expect(line).toContain('config.json')
  })

  it('reads a corrupt manifest as a damaged install, not as missing files', () => {
    expect(
      memoryReasonText({
        ok: false,
        modelId: MODEL_ID,
        reason: 'model-files-missing',
        missingFiles: [],
        corruptMeta: true,
      }),
    ).toBe(t('storySettings:memory.reason.damaged'))
  })

  it('never gives two reasons the same copy', () => {
    const failures: EmbedderConfigFailure[] = [
      { ok: false, reason: 'no-model' },
      { ok: false, reason: 'no-provider' },
      { ok: false, reason: 'model-not-installed', modelId: MODEL_ID },
      { ok: false, reason: 'missing-local-integration' },
      {
        ok: false,
        modelId: MODEL_ID,
        reason: 'model-files-missing',
        missingFiles: ['tokenizer.json'],
        corruptMeta: false,
      },
      {
        ok: false,
        modelId: MODEL_ID,
        reason: 'model-files-missing',
        missingFiles: [],
        corruptMeta: true,
      },
    ]

    expect(new Set(failures.map(memoryReasonText)).size).toBe(failures.length)
  })
})

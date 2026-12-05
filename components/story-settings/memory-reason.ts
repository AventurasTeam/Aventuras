import type { EmbedderConfigFailure } from '@/lib/embedder'
import { t } from '@/lib/i18n'

const REASON_KEY = {
  'no-model': 'modelMissing',
  'no-provider': 'providerUnconfigured',
  'model-not-installed': 'modelNotInstalled',
  'missing-local-integration': 'missingIntegration',
} as const satisfies Record<Exclude<EmbedderConfigFailure['reason'], 'model-files-missing'>, string>

/** The Memory tab's line for a story whose embedder config doesn't resolve. */
export function memoryReasonText(failure: EmbedderConfigFailure): string {
  if (failure.reason === 'model-files-missing') {
    return failure.corruptMeta
      ? t('storySettings:memory.reason.damaged')
      : t('storySettings:memory.reason.filesMissing', { files: failure.missingFiles.join(', ') })
  }
  return t(`storySettings:memory.reason.${REASON_KEY[failure.reason]}`)
}

import { windowCopyOf } from '@/components/reader/context-window-copy'
import { cutOffKeyOf } from '@/components/reader/cut-off-copy'
import { t } from '@/lib/i18n'
import { pipelineErrorDetail, type PipelineError } from '@/lib/pipeline'
import { excerpt } from '@/lib/text'

// A provider's unreadable body can make one line of thousands of characters.
const MAX_REASON_CHARS = 160

// Undefined when it has no letter or digit, as the bare `[` that opens a `ZodError`'s message has none.
function firstLine(text: string): string | undefined {
  const line = excerpt(text.split('\n', 1)[0], MAX_REASON_CHARS)
  return line != null && /[\p{L}\p{N}]/u.test(line) ? line : undefined
}

/** Why a run whose every call is lore management's failed, for a toast's brackets; undefined when
 * there's nothing to say. */
export function failureReason(error: PipelineError): string | undefined {
  switch (error.kind) {
    case 'reply-cut-off': {
      // The type allows these two causes, but the copy names a limit and neither is one.
      if (error.cause === 'interrupted' || error.cause === 'content-filter') return undefined
      const { key, values } = cutOffKeyOf(error)
      return t(`chapters:failureReason.cutOff.${key}`, values)
    }
    case 'context-window': {
      const copy = windowCopyOf(error)
      if (copy === null) return undefined
      // Without the provider's message: it has no bound, and its stand-in names the provider's id.
      return copy.key === 'provider'
        ? t('chapters:failureReason.contextWindow.provider')
        : t('chapters:failureReason.contextWindow.check', copy.values)
    }
    default:
      return firstLine(pipelineErrorDetail(error))
  }
}

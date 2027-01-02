import { windowCopyOf } from '@/components/reader/context-window-copy'
import { cutOffKeyOf } from '@/components/reader/cut-off-copy'
import { t } from '@/lib/i18n'
import { pipelineErrorDetail, type PipelineError } from '@/lib/pipeline'

// A provider's unreadable body can make one line of thousands of characters.
const MAX_REASON_CHARS = 240

// A line with no letter or digit gives no reason: a provider's text can open with a rule, `---`.
function firstLine(text: string): string | undefined {
  // By code point, not at the last space: a long URL or a Chinese message would drop out whole.
  const chars = Array.from(text.split('\n', 1)[0].trim())
  const line = chars.slice(0, MAX_REASON_CHARS).join('').trimEnd()
  if (!/[\p{L}\p{N}]/u.test(line)) return undefined
  return chars.length > MAX_REASON_CHARS ? `${line}…` : line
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
    case 'provider':
      return error.reason === 'timeout'
        ? t('chapters:failureReason.timeout')
        : firstLine(error.detail)
    default:
      return firstLine(pipelineErrorDetail(error))
  }
}

import { generationWindow, resolveModelCapabilities, type GenerationWindow } from '@/lib/ai'
import type { ProviderInstance } from '@/lib/db'
import { t } from '@/lib/i18n'

export type RowWindow = {
  window: GenerationWindow
  /** The user's figure, `contextWindowOverrides[modelId]`. */
  configured: number | undefined
  /** The detected figure, `cachedModels[].capabilities.contextWindow`. */
  detected: number | undefined
}

/** The chip's state for one model; an id such as `constructor` reads only its own keys. */
export function rowWindow(provider: ProviderInstance, modelId: string): RowWindow {
  const overrides = provider.contextWindowOverrides
  return {
    window: generationWindow([provider], provider.id, modelId),
    configured:
      overrides !== undefined && Object.hasOwn(overrides, modelId) ? overrides[modelId] : undefined,
    detected: resolveModelCapabilities(provider.id, modelId, [provider])?.contextWindow,
  }
}

function oneDecimal(value: number): number {
  return Math.round(value * 10) / 10
}

/**
 * `k` and `M`, at most one decimal: binary thousands for a whole multiple of 1,024 that isn't one
 * of 1,000, decimal otherwise; `M` once the thousands would take four digits. The editor shows the
 * exact figure.
 */
export function windowChipLabel(tokens: number): string {
  // 128,000 is a whole multiple of both: a catalog publishing it means 128k, not 125k.
  const base = tokens % 1000 !== 0 && tokens % 1024 === 0 ? 1024 : 1000
  const thousands = oneDecimal(tokens / base)
  if (thousands >= 1000) {
    return t('settings:providers.models.window.chip.millionsLabel', {
      value: oneDecimal(tokens / (base * base)),
    })
  }
  if (tokens >= base) {
    return t('settings:providers.models.window.chip.thousandsLabel', { value: thousands })
  }
  return t('settings:providers.models.window.chip.tokensLabel', { value: tokens })
}

const DIGITS = /^\d+$/

/** A positive safe integer from trimmed digits, else null. */
export function parseWindowInput(raw: string): number | null {
  const text = raw.trim()
  if (!DIGITS.test(text)) return null
  const tokens = Number(text)
  return Number.isSafeInteger(tokens) && tokens > 0 ? tokens : null
}

export function windowSaveEnabled(raw: string, configured: number | undefined): boolean {
  const tokens = parseWindowInput(raw)
  return tokens !== null && tokens !== configured
}

export type WindowSecondaryAction = 'reset-to-detected' | 'clear' | 'clear-detected'

/** app-settings.md → Context window: the one secondary action the editor offers, by state. */
export function windowSecondaryAction(
  configured: number | undefined,
  detected: number | undefined,
): WindowSecondaryAction | null {
  if (configured !== undefined) return detected !== undefined ? 'reset-to-detected' : 'clear'
  return detected !== undefined ? 'clear-detected' : null
}

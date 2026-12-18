import type { CapabilityOverride, ProviderCapabilities } from '@/lib/db'

export type MatryoshkaBadgeState = 'detected' | 'set-by-you' | 'unconfigured' | 'disabled-by-you'

// Detected `matryoshkaDims` is a plain number array: only positive integers count.
function rungsOf(dims: readonly number[] | undefined): number[] {
  const valid = (dims ?? []).filter((dim) => Number.isInteger(dim) && dim > 0)
  return [...new Set(valid)].sort((a, b) => a - b)
}

function stateOf(
  detected: ProviderCapabilities | undefined,
  override: CapabilityOverride | undefined,
): MatryoshkaBadgeState {
  if (override?.matryoshkaSupported === false) return 'disabled-by-you'
  if (override?.matryoshkaSupported === true || override?.matryoshkaDims !== undefined) {
    return 'set-by-you'
  }
  return detected?.matryoshkaSupported === true ? 'detected' : 'unconfigured'
}

/** app-settings.md → Models — split by capability: the `🪆` badge's state, rungs and warning. */
export function matryoshkaBadge(
  detected: ProviderCapabilities | undefined,
  override: CapabilityOverride | undefined,
  nativeDim: number | undefined,
): { state: MatryoshkaBadgeState; rungs: number[]; mismatch: boolean } {
  const state = stateOf(detected, override)
  const rungs = rungsOf(override?.matryoshkaDims ?? detected?.matryoshkaDims)
  const on = state === 'detected' || state === 'set-by-you'
  const mismatch =
    on && nativeDim !== undefined && rungs.length > 0 && rungs.every((rung) => rung >= nativeDim)
  return { state, rungs, mismatch }
}

/** The footer's secondary action, offered only over the user's own Matryoshka keys. */
export function matryoshkaSecondaryAction(
  detected: ProviderCapabilities | undefined,
  override: CapabilityOverride | undefined,
): 'reset-to-detected' | 'clear' | null {
  if (override?.matryoshkaSupported === undefined && override?.matryoshkaDims === undefined) {
    return null
  }
  const detectedMetadata =
    detected?.matryoshkaSupported !== undefined || (detected?.matryoshkaDims?.length ?? 0) > 0
  return detectedMetadata ? 'reset-to-detected' : 'clear'
}

import type { CapabilityOverrideChange } from '@/lib/actions'

export type BadgeCapability = 'reasoning' | 'structuredOutput' | 'toolCalling'

/** The order a Text row shows its badges in. */
export const TEXT_BADGES: readonly BadgeCapability[] = [
  'reasoning',
  'structuredOutput',
  'toolCalling',
]

export const BADGE_GLYPH: Readonly<Record<BadgeCapability, string>> = {
  reasoning: '🧠',
  structuredOutput: '⚙',
  toolCalling: '🔧',
}

export type BadgeVisual = 'detected-on' | 'user-on' | 'off' | 'user-off' | 'unknown'

function setTo(capability: BadgeCapability, value: boolean): CapabilityOverrideChange {
  const set: Partial<Record<BadgeCapability, boolean>> = {}
  set[capability] = value
  return { set }
}

/**
 * The override one click writes (app-settings.md → Capability badges per category): the flipped
 * value, stored only where it differs from detection (absent counts as off), else the key removed.
 * `toolCalling` with nothing detected cycles no key → `true` → `false` → no key instead.
 */
export function nextBadgeChange(
  capability: BadgeCapability,
  detected: boolean | undefined,
  override: boolean | undefined,
): CapabilityOverrideChange {
  if (capability === 'toolCalling' && detected === undefined) {
    if (override === undefined) return setTo(capability, true)
    return override ? setTo(capability, false) : { remove: [capability] }
  }
  const next = !(override ?? detected ?? false)
  return next === (detected ?? false) ? { remove: [capability] } : setTo(capability, next)
}

/** Any stored override reads as the user's; only `toolCalling` has an unknown state. */
export function badgeVisual(
  capability: BadgeCapability,
  detected: boolean | undefined,
  override: boolean | undefined,
): BadgeVisual {
  if (override !== undefined) return override ? 'user-on' : 'user-off'
  if (detected !== undefined) return detected ? 'detected-on' : 'off'
  return capability === 'toolCalling' ? 'unknown' : 'off'
}

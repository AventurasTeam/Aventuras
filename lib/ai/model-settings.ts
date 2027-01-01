import type { ModelSettings } from '../db'
import type { StoryOverrideTarget } from './agents'

// Which slots hold each field (patterns/model-settings.md → Which fields an owner shows). Keyed by
// every field, so one ModelSettings gains is a type error until its slots are listed here.
const FIELD_SLOTS = {
  temperature: 'all',
  maxOutput: 'all',
  reasoning: 'all',
  timeout: 'all',
  structuredOutput: 'agents',
  closeConversation: 'lore-mgmt',
  closeTools: 'lore-mgmt',
  customJson: 'all',
} as const satisfies Record<keyof ModelSettings, 'all' | 'agents' | 'lore-mgmt'>

type FieldSlot = (typeof FIELD_SLOTS)[keyof typeof FIELD_SLOTS]

const FIELDS = Object.keys(FIELD_SLOTS) as (keyof ModelSettings)[]

/** Who holds a set of call settings: one of the two profile kinds, or a story's override. */
export type ModelSettingsOwner =
  | { kind: 'narrative-profile' }
  | { kind: 'agent-profile' }
  | { kind: 'override'; target: StoryOverrideTarget }

// No default: a slot value FIELD_SLOTS gains is a type error here until each owner's answer is set.
function slotHolds(slot: FieldSlot, owner: ModelSettingsOwner): boolean {
  switch (slot) {
    case 'all':
      return true
    case 'agents':
      return (
        owner.kind === 'agent-profile' ||
        (owner.kind === 'override' && owner.target !== 'narrative')
      )
    // An agent profile can serve any agent, the chapter close's included.
    case 'lore-mgmt':
      return (
        owner.kind === 'agent-profile' ||
        (owner.kind === 'override' && owner.target === 'lore-mgmt')
      )
  }
}

/** An owner's call settings: a profile's or an override's, without their identity, unset dropped. */
export function modelSettingsOf(owner: ModelSettings): ModelSettings {
  return Object.fromEntries(
    FIELDS.flatMap((field) => (owner[field] === undefined ? [] : [[field, owner[field]]])),
  ) as ModelSettings
}

/** The fields a story's override for `target` holds. */
export function overrideFieldsOf(target: StoryOverrideTarget): readonly (keyof ModelSettings)[] {
  return FIELDS.filter((field) => slotHolds(FIELD_SLOTS[field], { kind: 'override', target }))
}

/** The fields `owner` shows, in `FIELD_SLOTS` order; an override's are `overrideFieldsOf`'s. */
export function ownerFieldsOf(owner: ModelSettingsOwner): readonly (keyof ModelSettings)[] {
  if (owner.kind === 'override') return overrideFieldsOf(owner.target)
  return FIELDS.filter((field) => slotHolds(FIELD_SLOTS[field], owner))
}

/** `settings` limited to the fields `target`'s override holds, as copied when it's made. */
export function overrideSettingsOf(
  target: StoryOverrideTarget,
  settings: ModelSettings,
): ModelSettings {
  const fields = overrideFieldsOf(target)
  return Object.fromEntries(
    Object.entries(modelSettingsOf(settings)).filter(([field]) =>
      fields.includes(field as keyof ModelSettings),
    ),
  ) as ModelSettings
}

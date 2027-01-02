import type { BranchLeadRead } from '@/hooks/use-branch-lead'
import type { StoryDefinition } from '@/lib/db'
import { deepEqual } from '@/lib/deep-equal'
import { t } from '@/lib/i18n'
import { presetValue, type WizardPreset } from '@/lib/wizard'
import { startsNeedingLead } from '@/lib/world'

import type { FlaggedChange } from './flagged-fields'

/** In the tab's order, which the save bar lists them in. */
export const DEFINITION_KEYS = ['mode', 'narration', 'genre', 'tone', 'setting'] as const
export type DefinitionKey = (typeof DEFINITION_KEYS)[number]
export type DefinitionDraft = Pick<StoryDefinition, DefinitionKey>
export type DefinitionEdits = Readonly<Partial<DefinitionDraft>>

type Labeled = DefinitionDraft['genre']

const BLANK: Labeled = { label: '', promptBody: '' }

export function toDefinitionDraft(definition: StoryDefinition): DefinitionDraft {
  const { mode, narration, genre, tone, setting } = definition
  return { mode, narration, genre, tone, setting }
}

function trimmed({ label, promptBody }: Labeled): Labeled {
  return { label: label.trim(), promptBody: promptBody.trim() }
}

/** The held edits as a save writes them: text trimmed, as the wizard trims it. */
export function definitionPatch(edits: DefinitionEdits): Partial<DefinitionDraft> {
  const patch: Partial<DefinitionDraft> = { ...edits }
  if (edits.genre !== undefined) patch.genre = trimmed(edits.genre)
  if (edits.tone !== undefined) patch.tone = trimmed(edits.tone)
  if (edits.setting !== undefined) patch.setting = edits.setting.trim()
  return patch
}

/** Whether a save of `edits[key]` would write what `stored` has, outer spaces aside. */
export function savesSameDefinition(
  key: DefinitionKey,
  edits: DefinitionEdits,
  stored: DefinitionDraft,
): boolean {
  return deepEqual(definitionPatch(edits)[key], definitionPatch(stored)[key])
}

/** In the tab's order. */
export function definitionDirtyKeys(
  edits: DefinitionEdits,
  stored: DefinitionDraft,
): DefinitionKey[] {
  return DEFINITION_KEYS.filter(
    (key) => edits[key] !== undefined && !savesSameDefinition(key, edits, stored),
  )
}

export function definitionDirtyFields(keys: readonly DefinitionKey[]): string[] {
  return keys.map((key) => t(`storySettings:generation.field.${key}`))
}

export function definitionFlaggedChanges(
  keys: readonly DefinitionKey[],
  draft: DefinitionDraft,
): FlaggedChange[] {
  const changes: FlaggedChange[] = []
  if (keys.includes('mode')) changes.push({ key: 'mode', to: draft.mode })
  if (keys.includes('narration')) changes.push({ key: 'narration' })
  return changes
}

/**
 * Whether the save action would refuse the draft for want of a lead. False while the branch's read
 * is pending or failed: the action then decides.
 */
export function leadSaveRefusal(
  stored: DefinitionDraft,
  draft: DefinitionDraft,
  read: Pick<BranchLeadRead, 'status' | 'lead'>,
): boolean {
  return read.status === 'ready' && read.lead === null && startsNeedingLead(stored, draft)
}

/**
 * Whether a preset pick over `current` would lose text only the draft holds: not what is stored,
 * which Discard brings back, nor blank, nor a preset's own.
 */
export function pickReplacesTyping(
  current: Labeled,
  stored: Labeled,
  presets: readonly WizardPreset[],
): boolean {
  const savesAs = (text: Labeled) => deepEqual(trimmed(current), trimmed(text))
  return !(
    savesAs(stored) ||
    savesAs(BLANK) ||
    presets.some((preset) => savesAs(presetValue(preset)))
  )
}

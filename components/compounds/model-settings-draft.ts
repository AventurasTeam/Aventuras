import { modelSettingsOf, ownerFieldsOf, type ModelSettingsOwner } from '@/lib/ai'
import type { ModelSettings } from '@/lib/db'
import { deepEqual } from '@/lib/deep-equal'
import { isJsonObject } from '@/lib/json-object'

import type { ModelRef } from './provider-model-picker'

export type ModelSettingsDraft = {
  model: ModelRef | null
  settings: Omit<ModelSettings, 'customJson'>
  customJsonText: string
}

/** A field of the draft; `customJson` is its text. */
export type ModelSettingsDraftField = 'model' | keyof ModelSettings

type BoundedField = 'temperature' | 'maxOutput' | 'timeout'

export type DraftInvalidReason =
  | { kind: 'custom-json'; detail: 'unparseable' | 'not-object' }
  | { kind: 'out-of-bounds'; field: BoundedField }

export type ParsedModelSettings = { model: ModelRef | null; settings: ModelSettings }

export type ParseDraftResult =
  | { ok: true; value: ParsedModelSettings }
  | { ok: false; reason: DraftInvalidReason }

export type SettingsPatch = {
  set: Partial<ModelSettings>
  remove: (keyof ModelSettings)[]
}

// patterns/model-settings.md → Fields: temperature's range is the schema's; a token count or a
// number of seconds is a positive whole number, with no upper bound (the slider's custom mark).
const IN_BOUNDS: Readonly<Record<BoundedField, (value: number) => boolean>> = {
  temperature: (value) => value >= 0 && value <= 2,
  maxOutput: (value) => Number.isSafeInteger(value) && value > 0,
  timeout: (value) => Number.isInteger(value) && value > 0,
}

function isBounded(field: keyof ModelSettings): field is BoundedField {
  return Object.hasOwn(IN_BOUNDS, field)
}

export function draftOf(model: ModelRef | null, settings: ModelSettings): ModelSettingsDraft {
  const { customJson, ...rest } = modelSettingsOf(settings)
  return {
    model: model === null ? null : { providerId: model.providerId, modelId: model.modelId },
    settings: rest,
    customJsonText: customJson === undefined ? '' : JSON.stringify(customJson, null, 2),
  }
}

type CustomJsonRead =
  | { ok: true; value: Record<string, unknown> | undefined }
  | { ok: false; reason: DraftInvalidReason }

function readCustomJson(text: string): CustomJsonRead {
  const trimmed = text.trim()
  if (trimmed === '') return { ok: true, value: undefined }
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return { ok: false, reason: { kind: 'custom-json', detail: 'unparseable' } }
  }
  return isJsonObject(parsed)
    ? { ok: true, value: parsed }
    : { ok: false, reason: { kind: 'custom-json', detail: 'not-object' } }
}

/** `stored` decides which numbers are judged: only a changed field can be out of bounds. */
export function parseDraft(
  draft: ModelSettingsDraft,
  owner: ModelSettingsOwner,
  stored: ModelSettings,
): ParseDraftResult {
  // In shown order, so the first reason names the field highest on the card.
  for (const field of ownerFieldsOf(owner).filter(isBounded)) {
    const value = draft.settings[field]
    if (value === undefined || value === stored[field]) continue
    if (!IN_BOUNDS[field](value)) {
      return { ok: false, reason: { kind: 'out-of-bounds', field } }
    }
  }
  const customJson = readCustomJson(draft.customJsonText)
  if (!customJson.ok) return customJson
  return {
    ok: true,
    value: {
      model: draft.model,
      settings: modelSettingsOf({ ...draft.settings, customJson: customJson.value }),
    },
  }
}

export function settingsPatch(stored: ModelSettings, parsed: ModelSettings): SettingsPatch {
  const before = modelSettingsOf(stored)
  const after = modelSettingsOf(parsed)
  const keys = [
    ...new Set([...Object.keys(before), ...Object.keys(after)]),
  ] as (keyof ModelSettings)[]
  const set: Partial<ModelSettings> = {}
  const remove: (keyof ModelSettings)[] = []
  for (const key of keys) {
    if (after[key] === undefined) remove.push(key)
    else if (!deepEqual(after[key], before[key])) Object.assign(set, { [key]: after[key] })
  }
  return { set, remove }
}

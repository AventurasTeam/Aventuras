import {
  draftOf,
  parseDraft,
  settingsPatch,
  type DraftInvalidReason,
  type ModelSettingsDraft,
  type ModelSettingsDraftField,
} from '@/components/compounds/model-settings-draft'
import type { ModelRef } from '@/components/compounds/provider-model-picker'
import type { AppSettingsOp, ProfilePatch } from '@/lib/actions'
import {
  LIVE_AGENT_IDS,
  modelSettingsOf,
  resolveModelCapabilities,
  sameProfileName,
  type LiveAgentId,
  type ModelSettingsOwner,
} from '@/lib/ai'
import type { ModelProfile, ModelSettings, ProviderInstance } from '@/lib/db'
import { deepEqual } from '@/lib/deep-equal'

export type ProfileCardDraft = { name: string; description: string; form: ModelSettingsDraft }

export type ProfileDraftField = 'name' | 'description' | ModelSettingsDraftField

type DraftedSettings = ModelSettingsDraft['settings']

/** A card's draft a field each, every one present; `customJson` is its text. */
export type ProfileDraftFields = Pick<ProfileCardDraft, 'name' | 'description'> &
  Pick<ModelSettingsDraft, 'model'> & {
    [K in keyof Required<DraftedSettings>]: DraftedSettings[K] | undefined
  } & { customJson: string }

export type ProfileDraftFault =
  | { kind: 'name-empty' }
  | { kind: 'name-taken' }
  | { kind: 'form'; reason: DraftInvalidReason }
  | { kind: 'provider-gone'; providerId: string }

/** Each touched row's picked profile, by agent; an absent agent reads its stored value. */
export type AssignmentsDraft = Readonly<Partial<Record<LiveAgentId, string>>>

type ProfileRemoveKey = NonNullable<ProfilePatch['remove']>[number]

// Keyed by every field, so one ModelSettings gains is a type error until it has a place in the
// card's order here.
const SETTINGS_FIELD_ORDER = {
  temperature: true,
  maxOutput: true,
  reasoning: true,
  timeout: true,
  structuredOutput: true,
  closeConversation: true,
  closeTools: true,
  customJson: true,
} as const satisfies Record<keyof ModelSettings, true>

const SETTINGS_FIELDS = Object.keys(SETTINGS_FIELD_ORDER) as (keyof ModelSettings)[]

export function ownerOfProfile(profile: Pick<ModelProfile, 'kind'>): ModelSettingsOwner {
  return profile.kind === 'narrative' ? { kind: 'narrative-profile' } : { kind: 'agent-profile' }
}

export function profileCardDraftOf(profile: ModelProfile): ProfileCardDraft {
  return {
    name: profile.name,
    description: profile.description ?? '',
    form: draftOf(profile.modelRef ?? null, modelSettingsOf(profile)),
  }
}

const UNSET_SETTINGS = {
  temperature: undefined,
  maxOutput: undefined,
  reasoning: undefined,
  timeout: undefined,
  structuredOutput: undefined,
  closeConversation: undefined,
  closeTools: undefined,
} as const satisfies Record<keyof DraftedSettings, undefined>

function formFieldsOf({
  model,
  settings,
  customJsonText,
}: ModelSettingsDraft): Omit<ProfileDraftFields, 'name' | 'description'> {
  return { model, ...UNSET_SETTINGS, ...settings, customJson: customJsonText }
}

export function profileFieldsOf({ name, description, form }: ProfileCardDraft): ProfileDraftFields {
  return { name, description, ...formFieldsOf(form) }
}

/** The one field of the card's draft that the model form's change is to. */
export function profileFormChange(
  form: ModelSettingsDraft,
  field: ModelSettingsDraftField,
): Partial<ProfileDraftFields> {
  return { [field]: formFieldsOf(form)[field] }
}

export function profileDraftFromFields({
  name,
  description,
  model,
  customJson,
  ...settings
}: ProfileDraftFields): ProfileCardDraft {
  return {
    name,
    description,
    form: { model, settings: modelSettingsOf(settings), customJsonText: customJson },
  }
}

/** `profile`'s card with `edits` over it. */
export function profileDraftOver(
  profile: ModelProfile,
  edits: Readonly<Partial<ProfileDraftFields>>,
): ProfileCardDraft {
  return profileDraftFromFields({ ...profileFieldsOf(profileCardDraftOf(profile)), ...edits })
}

function sameModel(draft: ModelRef | null, stored: ModelRef | undefined): boolean {
  if (draft === null || stored === undefined) return draft === null && stored === undefined
  return draft.providerId === stored.providerId && draft.modelId === stored.modelId
}

function customJsonChanged(text: string, stored: ModelSettings['customJson']): boolean {
  const trimmed = text.trim()
  if (trimmed === '') return stored !== undefined
  try {
    return !deepEqual(JSON.parse(trimmed), stored)
  } catch {
    return true
  }
}

function settingChanged(
  field: keyof ModelSettings,
  form: ModelSettingsDraft,
  stored: ModelSettings,
): boolean {
  if (field === 'customJson') return customJsonChanged(form.customJsonText, stored.customJson)
  return !deepEqual(form.settings[field], stored[field])
}

/** The changed fields, in card order. */
export function profileDraftDirtyFields(
  profile: ModelProfile,
  draft: ProfileCardDraft,
): ProfileDraftField[] {
  const stored = modelSettingsOf(profile)
  const fields: ProfileDraftField[] = []
  if (draft.name.trim() !== profile.name.trim()) fields.push('name')
  if (draft.description.trim() !== (profile.description ?? '').trim()) fields.push('description')
  if (!sameModel(draft.form.model, profile.modelRef)) fields.push('model')
  for (const field of SETTINGS_FIELDS) {
    if (settingChanged(field, draft.form, stored)) fields.push(field)
  }
  return fields
}

/** C2's profile patch for a draft whose form parses; null when nothing changed or it doesn't. */
export function profileDraftToPatch(
  profile: ModelProfile,
  draft: ProfileCardDraft,
): ProfilePatch | null {
  const stored = modelSettingsOf(profile)
  const parsed = parseDraft(draft.form, ownerOfProfile(profile), stored)
  if (!parsed.ok) return null
  const set: Partial<Omit<ModelProfile, 'id' | 'kind'>> = {}
  const remove: ProfileRemoveKey[] = []
  const name = draft.name.trim()
  if (name !== profile.name.trim()) set.name = name
  const description = draft.description.trim()
  if (description !== (profile.description ?? '').trim()) {
    if (description === '') remove.push('description')
    else set.description = description
  }
  const { model, settings } = parsed.value
  if (!sameModel(model, profile.modelRef)) {
    if (model === null) remove.push('modelRef')
    else set.modelRef = { providerId: model.providerId, modelId: model.modelId }
  }
  const changes = settingsPatch(stored, settings)
  Object.assign(set, changes.set)
  remove.push(...SETTINGS_FIELDS.filter((field) => changes.remove.includes(field)))
  const hasSet = Object.keys(set).length > 0
  if (!hasSet && remove.length === 0) return null
  return { ...(hasSet ? { set } : {}), ...(remove.length > 0 ? { remove } : {}) }
}

/** The first reason the draft can't be written, judging only what changed; null when it can. */
export function profileDraftFault(
  profile: ModelProfile,
  draft: ProfileCardDraft,
  ctx: { profiles: readonly ModelProfile[]; providers: readonly ProviderInstance[] },
): ProfileDraftFault | null {
  const dirty = profileDraftDirtyFields(profile, draft)
  if (dirty.includes('name')) {
    const name = draft.name.trim()
    if (name === '') return { kind: 'name-empty' }
    if (
      ctx.profiles.some((other) => other.id !== profile.id && sameProfileName(other.name, name))
    ) {
      return { kind: 'name-taken' }
    }
  }
  const parsed = parseDraft(draft.form, ownerOfProfile(profile), modelSettingsOf(profile))
  if (!parsed.ok) return { kind: 'form', reason: parsed.reason }
  const model = draft.form.model
  if (
    dirty.includes('model') &&
    model !== null &&
    !ctx.providers.some((provider) => provider.id === model.providerId)
  ) {
    return { kind: 'provider-gone', providerId: model.providerId }
  }
  return null
}

export function storedAssignment(
  stored: Readonly<Record<string, string>>,
  agent: LiveAgentId,
): string | null {
  return Object.hasOwn(stored, agent) ? stored[agent] : null
}

/** One set operation per touched row whose value differs from the stored one (C2). */
export function assignmentOps(
  stored: Readonly<Record<string, string>>,
  draft: AssignmentsDraft,
): AppSettingsOp[] {
  return LIVE_AGENT_IDS.flatMap((agent): AppSettingsOp[] => {
    const next = draft[agent]
    if (next === undefined || next === storedAssignment(stored, agent)) return []
    return [{ kind: 'set-assignment', agent, profileId: next }]
  })
}

/** What the rows show with nothing picked: the live agents' stored profiles. */
export function storedAssignmentRows(stored: Readonly<Record<string, string>>): AssignmentsDraft {
  return Object.fromEntries(
    LIVE_AGENT_IDS.flatMap((agent) => {
      const profileId = storedAssignment(stored, agent)
      return profileId === null ? [] : [[agent, profileId]]
    }),
  )
}

/**
 * After a delete made on the tab: rows naming the profile leave the draft and read stored again.
 * The same object when no row names it.
 */
export function assignmentsAfterDelete(
  draft: AssignmentsDraft,
  deletedProfileId: string,
): AssignmentsDraft {
  const kept = Object.entries(draft).filter(([, profileId]) => profileId !== deletedProfileId)
  return kept.length === Object.keys(draft).length ? draft : Object.fromEntries(kept)
}

/** A row only the unsaved draft gives the profile: the draft pick goes, and the row reads `backTo`. */
export type DeleteDraftOnlyRow = {
  agent: LiveAgentId
  /** The stored agent profile's name the row goes back to; `null` when none is stored. */
  backTo: string | null
}

/** A row stored on the profile but drafted onto another agent profile: the draft pick stays. */
export type DeleteKeptPick = { agent: LiveAgentId; profile: string }

export type DeleteImpact = {
  /** Agents whose stored assignment the delete unsets, whatever their rows' drafts say. */
  readonly stored: readonly LiveAgentId[]
  readonly draftOnly: readonly DeleteDraftOnlyRow[]
  readonly keptPicks: readonly DeleteKeptPick[]
}

/**
 * What a delete made on the tab does to the Assignments rows, live agents only (`translation` and
 * `retrieval` have no row). Names are looked up among agent profiles, the only ones a row offers.
 */
export function deleteImpactOf(
  profileId: string,
  stored: Readonly<Record<string, string>>,
  draft: AssignmentsDraft,
  profiles: readonly ModelProfile[],
): DeleteImpact {
  const storedAgents: LiveAgentId[] = []
  const draftOnly: DeleteDraftOnlyRow[] = []
  const keptPicks: DeleteKeptPick[] = []
  const agentProfileName = (id: string | null) =>
    profiles.find((profile) => profile.kind === 'agent' && profile.id === id)?.name ?? null
  for (const agent of LIVE_AGENT_IDS) {
    const storedId = storedAssignment(stored, agent)
    const drafted = draft[agent]
    if (storedId === profileId) {
      storedAgents.push(agent)
      const keptName =
        drafted === undefined || drafted === profileId ? null : agentProfileName(drafted)
      if (keptName !== null) keptPicks.push({ agent, profile: keptName })
    } else if (drafted === profileId) {
      draftOnly.push({ agent, backTo: agentProfileName(storedId) })
    }
  }
  return { stored: storedAgents, draftOnly, keptPicks }
}

/** The first touched row naming a profile no longer stored, in agent order. */
export function assignmentFault(
  draft: AssignmentsDraft,
  profiles: readonly ModelProfile[],
): { agent: LiveAgentId; profileId: string } | null {
  for (const agent of LIVE_AGENT_IDS) {
    const profileId = draft[agent]
    if (profileId === undefined) continue
    if (!profiles.some((profile) => profile.id === profileId)) return { agent, profileId }
  }
  return null
}

/** True only for a resolved `toolCalling: false`: an absent flag lets a close run. */
export function loreMgmtToolCallingOff(
  profileId: string | null | undefined,
  modelOf: (profileId: string) => ModelRef | null,
  providers: readonly ProviderInstance[],
): boolean {
  if (profileId == null) return false
  const model = modelOf(profileId)
  if (model === null) return false
  return resolveModelCapabilities(model.providerId, model.modelId, providers)?.toolCalling === false
}

/** `copyName(name, 1)`, else the first count up from 2 whose name no profile has. */
export function duplicateNameOf(
  name: string,
  taken: readonly string[],
  copyName: (base: string, n: number) => string,
): string {
  // Distinct names leave one of the first taken.length + 1 free; a locale's plural form without
  // {{count}} repeats one name, which would otherwise never end the loop.
  for (let n = 1; n <= taken.length + 1; n += 1) {
    const candidate = copyName(name, n)
    if (!taken.some((other) => sameProfileName(other, candidate))) return candidate
  }
  return copyName(name, 1)
}

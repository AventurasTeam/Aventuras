import {
  draftOf,
  parseDraft,
  type DraftInvalidReason,
  type ModelSettingsDraft,
} from '@/components/compounds/model-settings-draft'
import type { ModelRef } from '@/components/compounds/provider-model-picker'
import {
  LIVE_AGENT_IDS,
  modelSettingsOf,
  overrideSettingsOf,
  resolveModel,
  STORY_OVERRIDE_TARGETS,
  type ResolveFailureKind,
  type ResolveModelConfig,
  type ResolveModelResult,
  type StoryOverrideTarget,
} from '@/lib/ai'
import {
  STORY_AGENT_IDS,
  type ModelOverride,
  type ModelSettings,
  type ProviderInstance,
  type StoryAgentId,
  type StorySettings,
} from '@/lib/db'
import { deepEqual } from '@/lib/deep-equal'
import { t } from '@/lib/i18n'

export type ChainDescription =
  | { kind: 'resolved'; modelId: string; profileName: string | null }
  | { kind: 'broken'; failure: ResolveFailureKind }

export type OverrideRow = {
  draft: ModelSettingsDraft & { model: ModelRef }
  /** What `parseDraft` judges against: the saved settings, else the copy made at creation. */
  baseline: ModelSettings
}
export type OverrideRows = Partial<Record<StoryOverrideTarget, OverrideRow>>

// The App Settings chain beneath any override: what the sentinel shows and what an override copies.
function resolveChain(target: StoryOverrideTarget, config: ResolveModelConfig): ResolveModelResult {
  return resolveModel(target, { ...config, storyModels: undefined })
}

/** The App Settings chain beneath any override — what the sentinel shows. */
export function describeChain(
  target: StoryOverrideTarget,
  config: ResolveModelConfig,
): ChainDescription {
  const result = resolveChain(target, config)
  if (!result.ok) return { kind: 'broken', failure: result.kind }
  const profile =
    result.profileId == null ? undefined : config.profiles.find((p) => p.id === result.profileId)
  return { kind: 'resolved', modelId: result.modelId, profileName: profile?.name ?? null }
}

export function overrideProviderMissing(
  ref: ModelOverride,
  providers: readonly ProviderInstance[],
): boolean {
  return !providers.some((provider) => provider.id === ref.providerId)
}

function rowDraftOf(model: ModelRef, settings: ModelSettings): OverrideRow['draft'] {
  return { ...draftOf(model, settings), model }
}

function rowOfOverride(override: ModelOverride): OverrideRow {
  return {
    draft: rowDraftOf({ providerId: override.providerId, modelId: override.modelId }, override),
    baseline: modelSettingsOf(override),
  }
}

/** One row per stored override, each judged against what it stores. */
export function rowsOf(stored: StorySettings['models']): OverrideRows {
  const rows: OverrideRows = {}
  for (const target of STORY_OVERRIDE_TARGETS) {
    const override = stored[target]
    if (override != null) rows[target] = rowOfOverride(override)
  }
  return rows
}

/**
 * The row a model pick leaves on `target` (story-settings.md → An override row). An existing row
 * keeps its settings and baseline; a new one copies the chain's slot fields (none if broken).
 */
export function overrideRowFromPick(
  target: StoryOverrideTarget,
  ref: ModelRef,
  current: OverrideRow | undefined,
  config: ResolveModelConfig,
): OverrideRow {
  const model = { providerId: ref.providerId, modelId: ref.modelId }
  if (current !== undefined) return { ...current, draft: { ...current.draft, model } }
  const chain = resolveChain(target, config)
  const copied = chain.ok ? overrideSettingsOf(target, chain.params) : {}
  return { draft: rowDraftOf(model, copied), baseline: copied }
}

/** The override Save writes for the row, or why it can't be written. */
export function parseRow(
  target: StoryOverrideTarget,
  row: OverrideRow,
): { ok: true; override: ModelOverride } | { ok: false; reason: DraftInvalidReason } {
  const parsed = parseDraft(row.draft, { kind: 'override', target }, row.baseline)
  if (!parsed.ok) return parsed
  const { model } = row.draft
  return {
    ok: true,
    override: { providerId: model.providerId, modelId: model.modelId, ...parsed.value.settings },
  }
}

function sameOverride(a: ModelOverride, b: ModelOverride): boolean {
  return (
    a.providerId === b.providerId &&
    a.modelId === b.modelId &&
    deepEqual(modelSettingsOf(a), modelSettingsOf(b))
  )
}

/** Whether Save writes the same for both rows of a slot; a row that doesn't parse writes nothing. */
export function savesSameRow(
  target: StoryOverrideTarget,
  a: OverrideRow | undefined,
  b: OverrideRow | undefined,
): boolean {
  if (a === undefined || b === undefined) return a === b
  const parsedA = parseRow(target, a)
  const parsedB = parseRow(target, b)
  return parsedA.ok && parsedB.ok && sameOverride(parsedA.override, parsedB.override)
}

/** The slots Save would change, in rail order; a row that doesn't parse counts. */
export function rowsDirtyTargets(
  rows: OverrideRows,
  stored: StorySettings['models'],
): StoryOverrideTarget[] {
  return STORY_OVERRIDE_TARGETS.filter((target) => {
    const row = rows[target]
    const saved = stored[target]
    if (row === undefined || saved == null) return (row === undefined) !== (saved == null)
    const parsed = parseRow(target, row)
    return !parsed.ok || !sameOverride(parsed.override, saved)
  })
}

/** The `models` Save writes whole, or the first slot in rail order it can't write. */
export function modelsPatchOf(
  rows: OverrideRows,
):
  | { ok: true; models: StorySettings['models'] }
  | { ok: false; target: StoryOverrideTarget; reason: DraftInvalidReason } {
  const models: StorySettings['models'] = {}
  for (const target of STORY_OVERRIDE_TARGETS) {
    const row = rows[target]
    if (row === undefined) continue
    const parsed = parseRow(target, row)
    if (!parsed.ok) return { ok: false, target, reason: parsed.reason }
    models[target] = parsed.override
  }
  return { ok: true, models }
}

const INVALID_JSON_COPY = {
  unparseable: 'storySettings:models.invalid.customJsonUnparseable',
  'not-object': 'storySettings:models.invalid.customJsonNotObject',
} as const

/** The Models section's refusal, naming the slot as the save bar's dirty list does. */
export function invalidReasonText(target: StoryOverrideTarget, reason: DraftInvalidReason): string {
  const slot = t(`storySettings:models.field.${target}`)
  if (reason.kind === 'custom-json') return t(INVALID_JSON_COPY[reason.detail], { slot })
  return t('storySettings:models.invalid.outOfBounds', {
    slot,
    field: t(`modelSettings.${reason.field}.label`),
  })
}

/** story-settings.md → An override row: the collapsed row's line, an unset value as `default`. */
export function overrideSummary(settings: ModelSettings): string {
  const unset = t('storySettings:models.summary.unset')
  return t('storySettings:models.summary.line', {
    temperature:
      settings.temperature === undefined
        ? unset
        : t('storySettings:models.summary.temperature', { value: settings.temperature }),
    maxOutput:
      settings.maxOutput === undefined
        ? unset
        : t('storySettings:models.summary.tokens', { value: settings.maxOutput }),
    timeout:
      settings.timeout === undefined
        ? unset
        : t('storySettings:models.summary.seconds', { count: settings.timeout }),
  })
}

const LIVE_AGENTS: ReadonlySet<string> = new Set(LIVE_AGENT_IDS)

/** Agents `Add override` still offers: a pipeline reads them, and no row or pending row has one. */
export function availableAgents(
  models: Partial<Record<StoryOverrideTarget, unknown>>,
  pending: readonly StoryAgentId[],
): StoryAgentId[] {
  return STORY_AGENT_IDS.filter(
    (agent) => LIVE_AGENTS.has(agent) && models[agent] == null && !pending.includes(agent),
  )
}

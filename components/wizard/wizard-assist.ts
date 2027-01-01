import type { ZodType } from 'zod'

import {
  generateStructured,
  resolveModel,
  type GenerateStructuredResult,
  modelConfigOf,
  type ResolveModelConfig,
} from '@/lib/ai'
import { resolveCalendar } from '@/lib/calendar'
import type { WizardWorkingState } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { IdBiMap, parseAndSubstitute, substituteIds } from '@/lib/ids'
import { renderTemplate, TEMPLATE_IDS, type TemplateId } from '@/lib/prompts'
import { appSettingsStore, wizardStore } from '@/lib/stores'
import { oneLine } from '@/lib/text'
import {
  castSuggestionsSchema,
  descriptionOutputSchema,
  labeledPromptOutputSchema,
  loreSuggestionsSchema,
  openingOutputSchema,
  settingOutputSchema,
  titleChipsSchema,
  type CastSuggestions,
  type LabeledPromptOutput,
  type LoreSuggestions,
  type SettingOutput,
} from '@/lib/wizard'

import { computeSampleRender } from './step-calendar-logic'
import { activeLead } from './step-cast-logic'

const ASSIST_TARGET = 'wizard-assist'

/** Shared shape for every wizard-assist "generate" call — one per step-body file. */
export type WizardAssistRun<T> = (
  guidance: string,
  signal: AbortSignal,
) => Promise<GenerateStructuredResult<T>>

/**
 * List-result runs additionally receive the names already on screen, so a
 * `Generate more` asks for something the earlier pages did not already contain.
 */
export type WizardAssistListRun<T> = (
  guidance: string,
  signal: AbortSignal,
  exclude: readonly string[],
) => Promise<GenerateStructuredResult<T>>

/** Shared shape for every wizard-assist "refine" call (prose results only). */
export type WizardAssistRefine<T> = (
  current: T,
  instruction: string,
  signal: AbortSignal,
) => Promise<GenerateStructuredResult<T>>

/** Store-ready opening: model placeholders already resolved back to real ids. */
export type OpeningAssistValue = {
  content: string
  sceneEntities: string[]
  currentLocationId: string | null
  model: string | null
}
export type TitleAssistValue = { titles: string[] }
export type DescriptionAssistValue = { description: string }
// Aliases of the schema-inferred types, not re-declarations: a hand-written
// copy stays assignable when a field is added to the schema, so the new field
// is typed away rather than surfacing as a build error.
export type LoreAssistValue = LoreSuggestions
export type CastAssistValue = CastSuggestions
export type GenreAssistValue = LabeledPromptOutput
export type ToneAssistValue = LabeledPromptOutput
export type SettingAssistValue = SettingOutput

export type WizardAssistDeps = {
  /** Test seam — production reads the live app-settings store. */
  resolveConfig?: () => ResolveModelConfig
  /** Test seam — production uses the real structured model call. */
  generate?: typeof generateStructured
}

function config(deps?: WizardAssistDeps): ResolveModelConfig {
  return deps?.resolveConfig?.() ?? modelConfigOf(appSettingsStore.getAppSettings(), undefined)
}

export function resolveWizardAssistModelId(deps?: WizardAssistDeps): string | null {
  const resolved = resolveModel(ASSIST_TARGET, config(deps))
  return resolved.ok ? resolved.modelId : null
}

// `tags` are a user-only search/filter axis (data-model.md → `tags json`), so
// they stay off the template surface for the same reason PROMPT_ENTITY_FIELDS
// projects runtime entity rows: packs are user-authored, and anything reachable
// from one can't be withdrawn later without breaking it.
function withoutTags<T extends { tags: readonly string[] }>(row: T): Record<string, unknown> {
  const { tags, ...rest } = row
  return rest
}

// The unresolved asks and `parentUnknown` are wizard bookkeeping for the editor's warnings and
// Finish's placement, not documented variables.
function castRowForTemplate(row: WizardWorkingState['cast'][number]): Record<string, unknown> {
  if (row.kind === 'character') {
    const { unresolvedFactionName, ...character } = row
    return withoutTags(character)
  }
  if (row.kind !== 'location') return withoutTags(row)
  const { parentUnknown, unresolvedParentLocationName, ...location } = row
  return withoutTags(location)
}

/** What a call gives its template beside the story: one shape per kind of wizard template. */
type WizardCall =
  | { shape: 'generate'; guidance: string }
  | { shape: 'list'; guidance: string; suggested: readonly string[] }
  | { shape: 'refine'; current: unknown; instruction: string }

type WizardTemplateId = Extract<TemplateId, `tmpl_wizard_${string}`>
type RefineId = Extract<WizardTemplateId, `${string}_refine`>
type ListId = typeof TEMPLATE_IDS.wizardLore | typeof TEMPLATE_IDS.wizardCast
/** The one shape a template takes: a call of another shape would leave a variable it reads out. */
type CallFor<Id extends WizardTemplateId> = Extract<
  WizardCall,
  { shape: Id extends RefineId ? 'refine' : Id extends ListId ? 'list' : 'generate' }
>

/**
 * Exactly the variables `TEMPLATE_VARIABLES` lists for a wizard template of this call's shape.
 * Projected, not spread: `step` and `effectiveDim*` are wizard mechanics no prompt should read.
 */
export function wizardTemplateContext(
  state: WizardWorkingState,
  call: WizardCall,
): Record<string, unknown> {
  const { definition, leadEntityId, opening } = state
  const leadRow = activeLead(state.cast, leadEntityId)
  const lead = leadRow == null ? null : { id: leadRow.id, name: oneLine(leadRow.name) }
  const startTime = computeSampleRender(
    resolveCalendar(definition.calendarSystemId),
    definition.worldTimeOrigin,
  )
  const lore = state.lore.map(withoutTags)
  const cast = state.cast.map(castRowForTemplate)

  // substituteIds numbers its placeholders in key order, so a reorder renumbers a prompt's ids.
  switch (call.shape) {
    case 'generate':
      return {
        definition,
        leadEntityId,
        lead,
        startTime,
        opening,
        lore,
        cast,
        guidance: call.guidance,
      }
    case 'list':
      return {
        definition,
        leadEntityId,
        lead,
        startTime,
        opening,
        lore,
        cast,
        guidance: call.guidance,
        suggested: [...call.suggested],
      }
    case 'refine':
      return {
        definition,
        leadEntityId,
        lead,
        startTime,
        opening,
        lore,
        cast,
        current: call.current,
        instruction: call.instruction,
      }
  }
}

// Ids in the context become placeholders through `idMap`, so a caller that reverse-substitutes
// the reply through it reads real ids back out.
function generateFromState<T, Id extends WizardTemplateId>(
  templateId: Id,
  schema: ZodType<T>,
  call: CallFor<Id>,
  idMap: IdBiMap,
  signal: AbortSignal,
  deps?: WizardAssistDeps,
): Promise<GenerateStructuredResult<T>> {
  const context = substituteIds(wizardTemplateContext(wizardStore.getWizard().state, call), idMap)
  const prompt = renderTemplate(templateId, context)
  const generate = deps?.generate ?? generateStructured
  return generate(ASSIST_TARGET, prompt, schema, config(deps), signal, { actionId: null })
}

function resolveOpening(
  value: { prose: string; sceneEntities: string[]; currentLocationId: string | null },
  idMap: IdBiMap,
  deps?: WizardAssistDeps,
): OpeningAssistValue {
  // Per-ref, not one try around the whole object: a model that hallucinates one
  // id would otherwise cost every OTHER resolvable ref too. `model` stays set
  // regardless — the prose came from the model whether or not its refs resolved,
  // and nulling it here would commit an AI opening as hand-written (finish.ts
  // omits `model` when it is null).
  const dropped: string[] = []
  const resolveRef = (ref: string): string | null => {
    try {
      return parseAndSubstitute(ref, idMap)
    } catch {
      dropped.push(ref)
      return null
    }
  }

  const sceneEntities = value.sceneEntities.map(resolveRef).filter((id): id is string => id != null)
  const currentLocationId =
    value.currentLocationId == null ? null : resolveRef(value.currentLocationId)

  if (dropped.length > 0) {
    logger.warn('provider.wizard_opening_unresolved_refs', {
      dropped,
      kept: sceneEntities.length,
    })
  }

  return {
    content: value.prose,
    sceneEntities,
    currentLocationId,
    model: resolveWizardAssistModelId(deps) ?? ASSIST_TARGET,
  }
}

// Generate and refine share the opening's id round-trip: ids go in as placeholders and the
// reply's refs resolve back.
async function openingCall<Id extends WizardTemplateId>(
  templateId: Id,
  call: CallFor<Id>,
  signal: AbortSignal,
  deps?: WizardAssistDeps,
): Promise<GenerateStructuredResult<OpeningAssistValue>> {
  const idMap = new IdBiMap()
  const result = await generateFromState(templateId, openingOutputSchema, call, idMap, signal, deps)
  if (result.status !== 'ok') return result
  return {
    status: 'ok',
    value: resolveOpening(result.value, idMap, deps),
    recoverable: result.recoverable,
  }
}

export function runOpeningAssist(
  guidance: string,
  signal: AbortSignal,
  deps?: WizardAssistDeps,
): Promise<GenerateStructuredResult<OpeningAssistValue>> {
  return openingCall(TEMPLATE_IDS.wizardOpening, { shape: 'generate', guidance }, signal, deps)
}

export function runTitleAssist(
  guidance: string,
  signal: AbortSignal,
  deps?: WizardAssistDeps,
): Promise<GenerateStructuredResult<TitleAssistValue>> {
  return generateFromState(
    TEMPLATE_IDS.wizardTitleChips,
    titleChipsSchema,
    { shape: 'generate', guidance },
    new IdBiMap(),
    signal,
    deps,
  )
}

export function runDescriptionAssist(
  guidance: string,
  signal: AbortSignal,
  deps?: WizardAssistDeps,
): Promise<GenerateStructuredResult<DescriptionAssistValue>> {
  return generateFromState(
    TEMPLATE_IDS.wizardDescription,
    descriptionOutputSchema,
    { shape: 'generate', guidance },
    new IdBiMap(),
    signal,
    deps,
  )
}

/**
 * @param suggested Titles already on screen from earlier pages. Excluded
 * alongside the committed rows so `Generate more` sends a prompt that differs
 * from the one that produced them, instead of re-rolling and being deduped.
 */
export function runLoreAssist(
  guidance: string,
  signal: AbortSignal,
  deps?: WizardAssistDeps,
  suggested: readonly string[] = [],
): Promise<GenerateStructuredResult<LoreAssistValue>> {
  return generateFromState(
    TEMPLATE_IDS.wizardLore,
    loreSuggestionsSchema,
    { shape: 'list', guidance, suggested },
    new IdBiMap(),
    signal,
    deps,
  )
}

/**
 * @param suggested Names already on screen from earlier pages — excluded
 * alongside the authored cast so `Generate more` is additive (same contract
 * as runLoreAssist).
 */
export function runCastAssist(
  guidance: string,
  signal: AbortSignal,
  deps?: WizardAssistDeps,
  suggested: readonly string[] = [],
): Promise<GenerateStructuredResult<CastAssistValue>> {
  return generateFromState(
    TEMPLATE_IDS.wizardCast,
    castSuggestionsSchema,
    { shape: 'list', guidance, suggested },
    new IdBiMap(),
    signal,
    deps,
  )
}

// Cumulative refine (wizard.md → Refine): the CURRENT preview is the input, so
// repeated refines compound rather than re-rolling from the base state. Each
// pass renders its own refine template with `current` + `instruction` as real
// context variables — no guidance, which belongs to a generate.
export function refineOpeningAssist(
  current: OpeningAssistValue,
  instruction: string,
  signal: AbortSignal,
  deps?: WizardAssistDeps,
): Promise<GenerateStructuredResult<OpeningAssistValue>> {
  return openingCall(
    TEMPLATE_IDS.wizardOpeningRefine,
    { shape: 'refine', current, instruction },
    signal,
    deps,
  )
}

export function refineDescriptionAssist(
  current: DescriptionAssistValue,
  instruction: string,
  signal: AbortSignal,
  deps?: WizardAssistDeps,
): Promise<GenerateStructuredResult<DescriptionAssistValue>> {
  return generateFromState(
    TEMPLATE_IDS.wizardDescriptionRefine,
    descriptionOutputSchema,
    { shape: 'refine', current, instruction },
    new IdBiMap(),
    signal,
    deps,
  )
}

export function runGenreAssist(
  guidance: string,
  signal: AbortSignal,
  deps?: WizardAssistDeps,
): Promise<GenerateStructuredResult<GenreAssistValue>> {
  return generateFromState(
    TEMPLATE_IDS.wizardGenre,
    labeledPromptOutputSchema,
    { shape: 'generate', guidance },
    new IdBiMap(),
    signal,
    deps,
  )
}

export function runToneAssist(
  guidance: string,
  signal: AbortSignal,
  deps?: WizardAssistDeps,
): Promise<GenerateStructuredResult<ToneAssistValue>> {
  return generateFromState(
    TEMPLATE_IDS.wizardTone,
    labeledPromptOutputSchema,
    { shape: 'generate', guidance },
    new IdBiMap(),
    signal,
    deps,
  )
}

export function runSettingAssist(
  guidance: string,
  signal: AbortSignal,
  deps?: WizardAssistDeps,
): Promise<GenerateStructuredResult<SettingAssistValue>> {
  return generateFromState(
    TEMPLATE_IDS.wizardSetting,
    settingOutputSchema,
    { shape: 'generate', guidance },
    new IdBiMap(),
    signal,
    deps,
  )
}

export function refineGenreAssist(
  current: GenreAssistValue,
  instruction: string,
  signal: AbortSignal,
  deps?: WizardAssistDeps,
): Promise<GenerateStructuredResult<GenreAssistValue>> {
  return generateFromState(
    TEMPLATE_IDS.wizardGenreRefine,
    labeledPromptOutputSchema,
    { shape: 'refine', current, instruction },
    new IdBiMap(),
    signal,
    deps,
  )
}

export function refineToneAssist(
  current: ToneAssistValue,
  instruction: string,
  signal: AbortSignal,
  deps?: WizardAssistDeps,
): Promise<GenerateStructuredResult<ToneAssistValue>> {
  return generateFromState(
    TEMPLATE_IDS.wizardToneRefine,
    labeledPromptOutputSchema,
    { shape: 'refine', current, instruction },
    new IdBiMap(),
    signal,
    deps,
  )
}

export function refineSettingAssist(
  current: SettingAssistValue,
  instruction: string,
  signal: AbortSignal,
  deps?: WizardAssistDeps,
): Promise<GenerateStructuredResult<SettingAssistValue>> {
  return generateFromState(
    TEMPLATE_IDS.wizardSettingRefine,
    settingOutputSchema,
    { shape: 'refine', current, instruction },
    new IdBiMap(),
    signal,
    deps,
  )
}

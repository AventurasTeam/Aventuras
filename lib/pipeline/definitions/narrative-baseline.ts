import { eq } from 'drizzle-orm'

import { promptEstimateOf, type PromptHalves, type PromptSectionsInput } from '@/lib/ai'
import {
  entities as entitiesTable,
  inheritedEntryMetadata,
  type DbCtx,
  type Entity,
  type StoryDefinition,
  type StorySettings,
} from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { IdBiMap } from '@/lib/ids'
import { resolveSuggestionEmission } from '@/lib/piggyback'
import { renderTemplate, TEMPLATE_IDS } from '@/lib/prompts'
import { readRowCosts, readStructuralFloor, type QueryAll, type RowCosts } from '@/lib/retrieval'
import { messageOf } from '@/lib/thrown'
import { resolveLead } from '@/lib/world'

import { readSceneSource } from './entry-reads'
import {
  assembleGenerationContext,
  readGenerationSources,
  type GenerationRetrieval,
} from './generation-context'
import { resolvePiggybackFires } from './per-turn-piggyback'

export type BaselineReadCtx = { db: DbCtx['db']; queryAll: QueryAll }

export type NarrativeBaselineInput = {
  branchId: string
  definition: StoryDefinition
  /** The stored settings with any draft already laid over them. */
  settings: StorySettings
}

export type NarrativeBaseline =
  | { status: 'ok'; baselineTokens: number; bufferTokens: number }
  | { status: 'error'; detail: string }

const NONE = { selected: [] }
const NOTHING_RANKED: GenerationRetrieval['bundles'] = {
  entities: NONE,
  lore: NONE,
  happenings: NONE,
  threads: NONE,
  chapters: NONE,
}

const readEntities = (db: DbCtx['db'], branchId: string): Promise<Entity[]> =>
  db.select().from(entitiesTable).where(eq(entitiesTable.branchId, branchId))

/**
 * The per-turn narrative call's prompt with nothing retrieved, as the branch stands
 * (story-settings.md → Retrieval budgets). SQLite alone, so a story that isn't open reads as an
 * open one does; narrative-baseline.test.ts holds it to a real turn's call.
 */
export async function narrativeBaselinePrompt(
  ctx: BaselineReadCtx,
  input: NarrativeBaselineInput,
): Promise<{
  prompt: PromptHalves
  sections: PromptSectionsInput & Required<Pick<PromptSectionsInput, 'history'>>
}> {
  const { branchId, definition, settings } = input
  const templateId = TEMPLATE_IDS.perTurnNarrative
  const [sources, entities] = await Promise.all([
    readGenerationSources(ctx.db, { branchId, settings, templateId }),
    readEntities(ctx.db, branchId),
  ])
  const scene = inheritedEntryMetadata(sources.sceneSource?.metadata)
  const { floor } = await readStructuralFloor(ctx.queryAll, {
    branchId,
    storeEntities: entities,
    sceneEntityIds: scene.sceneEntities,
    currentLocationId: scene.currentLocationId,
  })
  const piggybackFires = resolvePiggybackFires({ piggybackMode: settings.piggybackMode ?? 'off' })
  const { context, historyProse } = assembleGenerationContext(
    {
      ...sources,
      definition,
      settings,
      entities,
      lead: resolveLead(new Map(entities.map((e) => [e.id, e])), branchId),
      idMap: new IdBiMap(),
      retrieval: { floor, bundles: NOTHING_RANKED, selectedLocationIds: [] },
    },
    {
      templateId,
      piggybackFires,
      suggestionsFire: piggybackFires && resolveSuggestionEmission(settings).settingsAllowEmission,
      priceHistory: true,
    },
  )
  const { sections: halves, ...prompt } = renderTemplate(templateId, context, { sections: true })
  const startedAt = performance.now()
  const blank = renderTemplate(
    templateId,
    { ...context, entries: context.entries.map((entry) => ({ ...entry, content: '' })) },
    { sections: true },
  ).sections
  const renderMs = performance.now() - startedAt
  // priceHistory above is what puts the prose there.
  return { prompt, sections: { halves, history: { blank, prose: historyProse!, renderMs } } }
}

/** narrativeBaselinePrompt counted as the pre-send check would. Never rejects. */
export async function estimateNarrativeBaseline(
  ctx: BaselineReadCtx,
  input: NarrativeBaselineInput,
): Promise<NarrativeBaseline> {
  const { branchId } = input
  const startedAt = performance.now()
  try {
    const { prompt, sections } = await narrativeBaselinePrompt(ctx, input)
    const baselineTokens = promptEstimateOf(prompt, sections)
    const ms = Math.round(performance.now() - startedAt)
    logger.debug('app.prompt_baseline_estimated', { branchId, baselineTokens, ms })
    return {
      status: 'ok',
      baselineTokens,
      // Off the buffer, not the rendered section: a pack without one still projects.
      bufferTokens: sections.history.prose.tokens,
    }
  } catch (error) {
    const detail = messageOf(error)
    logger.warn('app.prompt_baseline_failed', { branchId, detail })
    return { status: 'error', detail }
  }
}

/** Each type's rows, priced as the ranker would at the branch's scene; null when a read failed. */
export async function readBranchRowCosts(
  ctx: BaselineReadCtx,
  input: Pick<NarrativeBaselineInput, 'branchId' | 'definition'>,
): Promise<RowCosts | null> {
  const { branchId, definition } = input
  try {
    const [source, entities] = await Promise.all([
      readSceneSource(ctx.db, branchId),
      readEntities(ctx.db, branchId),
    ])
    const scene = inheritedEntryMetadata(source?.metadata)
    return await readRowCosts(ctx.queryAll, {
      branchId,
      storeEntities: entities,
      sceneEntityIds: scene.sceneEntities,
      currentLocationId: scene.currentLocationId,
      definition,
    })
  } catch (error) {
    logger.warn('app.row_costs_read_failed', { branchId, detail: messageOf(error) })
    return null
  }
}

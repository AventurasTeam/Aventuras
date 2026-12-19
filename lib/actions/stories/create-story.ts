import { eq } from 'drizzle-orm'

import type { ProviderInstanceWithStub } from '@/lib/ai'
import {
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  branches,
  entities,
  entryMetadataSchema,
  lore,
  providerStoredGuardOp,
  stories,
  storyDefinitionSchema,
  storyEntries,
  storySettingsSchema,
  wizardSessions,
  type EmbeddedFieldRow,
  type EntityKind,
  type EntityStateByKind,
  type EntryMetadata,
  type SqlOp,
  type StoryDefinition,
  type StorySettings,
  type WizardLoreDraft,
} from '@/lib/db'
import { embedAndBuildVecOps, type EmbedderConfig } from '@/lib/embedder'
import { generateId } from '@/lib/ids'
import { countTokens } from '@/lib/tokens'

import type { DbCtx } from '../types'

/**
 * One wizard-authored entity row, already mapped to its per-kind `state` shape.
 * Discriminated on `kind` because the insert below is raw — nothing runs
 * `entityStateSchemaForKind` on the way in, so pairing a kind with another
 * kind's state has to fail at compile time or it never fails at all.
 */
export type WizardCastEntityInput = {
  [K in EntityKind]: {
    id: string
    kind: K
    name: string
    description: string | null
    /** `retired` is unreachable at wizard time (canon). */
    status: 'active' | 'staged'
    tags: readonly string[]
    state: EntityStateByKind[K]
  }
}[EntityKind]

export type CreateStoryInput = {
  storyId?: string
  // Draft-promote seam: storyId names an existing draft (a status='draft'
  // stories row + a wizard_sessions row keyed by the same id). When set, the
  // draft's rows are deleted as the first ops of the same transaction as the
  // fresh insert, so a failed commit leaves the draft untouched.
  replaceExistingStoryId?: boolean
  title: string
  description?: string
  definition: StoryDefinition
  settings: StorySettings
  openingContent: string
  /** Carries no lead stamp: `leadId` is the opening's one stamp source. */
  openingMetadata: Omit<EntryMetadata, 'leadId'> & { leadId?: never }
  /** Wizard-authored cast. Each row embeds name + description. */
  cast?: readonly WizardCastEntityInput[]
  /** The wizard's active lead: a cast character, inserted flagged; the opening is stamped with it. */
  leadId?: string
  /** Wizard-authored initial lore. Each row embeds title + body. */
  lore?: readonly WizardLoreDraft[]
  // Embed step (wizard Finish hard gate): when present, the cast's and lore rows'
  // vec ops are spliced into the atomic batch as ONE batched call (Contract C5 —
  // no second embed path). An embed failure throws OUT of here before
  // runInTransaction runs, so the batch never executes and nothing persists —
  // that IS the rollback (the transaction is one single-RPC batch).
  embed?: {
    config: EmbedderConfig
    exec: (sql: string) => Promise<void>
    provider?: ProviderInstanceWithStub
  }
}

/** The creation batch was refused: the story's embedding provider is no longer stored. */
export class StoryProviderRemovedError extends Error {
  constructor(providerId: string, options?: ErrorOptions) {
    super(
      `Embedding provider ${providerId} is no longer stored; refusing to create the story`,
      options,
    )
    this.name = 'StoryProviderRemovedError'
  }
}

// Told apart by the row, never the error text; a failed or empty read can't say, so it refuses nothing.
export async function providerStillStored(db: DbCtx['db'], providerId: string): Promise<boolean> {
  try {
    const [row] = await db
      .select({ providers: appSettings.providers })
      .from(appSettings)
      .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
    return row?.providers.some((p) => p.id === providerId) ?? true
  } catch {
    return true
  }
}

export async function createStoryWithBranch(
  input: CreateStoryInput,
  ctx: DbCtx,
  nowMs: number = Date.now(),
): Promise<{ storyId: string; branchId: string }> {
  const definition = storyDefinitionSchema.parse(input.definition)
  const settings = storySettingsSchema.parse(input.settings)
  const openingFields = entryMetadataSchema.parse(input.openingMetadata)
  const metadata: EntryMetadata =
    input.leadId == null ? openingFields : { ...openingFields, leadId: input.leadId }

  if (
    input.leadId != null &&
    !(input.cast ?? []).some((r) => r.id === input.leadId && r.kind === 'character')
  ) {
    throw new Error('leadId requires a matching cast character')
  }

  const storyId = input.storyId ?? generateId('story')
  const branchId = generateId('br')
  const openingId = generateId('entry')

  // The guard follows the provider the story is written with, embed rows or not.
  const guardedProviderId =
    settings.embeddingBackend === 'provider' && settings.embedding_provider_id
      ? settings.embedding_provider_id
      : null
  const ops: SqlOp[] = guardedProviderId == null ? [] : [providerStoredGuardOp(guardedProviderId)]
  if (input.replaceExistingStoryId && input.storyId) {
    ops.push(
      ctx.db.delete(stories).where(eq(stories.id, input.storyId)).toSQL(),
      ctx.db.delete(wizardSessions).where(eq(wizardSessions.id, input.storyId)).toSQL(),
    )
  }

  ops.push(
    ctx.db
      .insert(stories)
      .values({
        id: storyId,
        title: input.title,
        description: input.description ?? null,
        status: 'active',
        definition,
        settings,
        currentBranchId: branchId,
        createdAt: nowMs,
        updatedAt: nowMs,
      })
      .toSQL(),
    ctx.db
      .insert(branches)
      .values({ id: branchId, storyId, name: 'main', createdAt: nowMs })
      .toSQL(),
  )

  for (const row of input.cast ?? []) {
    ops.push(
      ctx.db
        .insert(entities)
        .values({
          id: row.id,
          branchId,
          kind: row.kind,
          name: row.name,
          description: row.description,
          status: row.status,
          isLead: row.id === input.leadId ? 1 : 0,
          injectionMode: 'auto',
          state: row.state,
          tags: [...row.tags],
          // Dirty by default: the same-batch splice below is what clears it. If a
          // future reorder or a caller that omits `embed` ever skips the splice,
          // the row stays flagged for the sync/drain stage instead of silently
          // defaulting to 0 and going permanently invisible to retrieval.
          embeddingStale: 1,
          createdAt: nowMs,
          updatedAt: nowMs,
        })
        .toSQL(),
    )
  }

  ops.push(
    ctx.db
      .insert(storyEntries)
      .values({
        id: openingId,
        branchId,
        position: 1,
        kind: 'opening',
        content: input.openingContent,
        contentTokens: countTokens(input.openingContent),
        metadata,
        createdAt: nowMs,
      })
      .toSQL(),
  )

  // Trimmed once, up front: the insert below and the embed further down both
  // read these, and the AI-import path already trims at its Zod parse boundary
  // (lib/wizard/assist-schemas.ts). Untrimmed, a hand-typed row embeds a
  // composite that differs from what the reader renders.
  const loreRows = (input.lore ?? []).map((row) => ({
    ...row,
    title: row.title.trim(),
    body: row.body.trim(),
    category: row.category.trim(),
  }))

  for (const row of loreRows) {
    ops.push(
      ctx.db
        .insert(lore)
        .values({
          id: row.id,
          branchId,
          title: row.title,
          body: row.body,
          category: row.category.length > 0 ? row.category : null,
          tags: [...row.tags],
          keywords: [],
          injectionMode: row.injectionMode,
          priority: row.priority,
          // Dirty by default — see the cast-entity insert above for why.
          embeddingStale: 1,
          createdAt: nowMs,
          updatedAt: nowMs,
        })
        .toSQL(),
    )
  }

  // Splice AFTER the entities/lore INSERTs: embedAndBuildVecOps's per-row
  // stale-clear UPDATE assumes its source row already sits earlier in the same
  // batch. Cast + lore share one call (Contract C5) so neither costs a
  // second provider round-trip.
  if (input.embed) {
    const rows: EmbeddedFieldRow[] = []
    for (const row of input.cast ?? []) {
      rows.push({ kind: 'entity', id: row.id, branchId, fields: [row.name, row.description] })
    }
    for (const row of loreRows) {
      rows.push({ kind: 'lore', id: row.id, branchId, fields: [row.title, row.body] })
    }
    if (rows.length > 0) {
      const vecOps = await embedAndBuildVecOps(
        input.embed.config,
        rows,
        input.embed.exec,
        input.embed.provider,
      )
      ops.push(...vecOps)
    }
  }

  try {
    await ctx.runInTransaction(ops)
  } catch (error) {
    if (guardedProviderId != null && !(await providerStillStored(ctx.db, guardedProviderId))) {
      throw new StoryProviderRemovedError(guardedProviderId, { cause: error })
    }
    throw error
  }
  return { storyId, branchId }
}

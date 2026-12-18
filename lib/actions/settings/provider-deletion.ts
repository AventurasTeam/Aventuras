import { and, asc, desc, eq, isNotNull, ne, sql, type AnyColumn, type SQL } from 'drizzle-orm'

import { STORY_OVERRIDE_TARGETS } from '@/lib/ai'
import {
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  stories,
  type ModelProfile,
  type ProviderInstance,
  type SqlOp,
} from '@/lib/db'
import { rehydrateAppSettings } from '@/lib/stores'

import { appSettingsUpdateOp, rehydrateOrThrowStale, runGuarded, type BatchGuard } from './persist'
import type { DbCtx } from '../types'

export type ProviderDeletionStory = { readonly id: string; readonly title: string }

export type ProviderDeletionBlockers = {
  readonly isDefault: boolean
  readonly appEmbedder: boolean
  /** Scan order: COALESCE(last_opened_at, updated_at) DESC, updated_at DESC, id ASC. */
  readonly stories: readonly ProviderDeletionStory[]
}

export type ProviderDeletionImpact = {
  readonly profileIds: readonly string[]
  /** Each story once, scan order. */
  readonly stories: readonly ProviderDeletionStory[]
}

export type ProviderDeletionInspection =
  | { readonly status: 'missing' }
  | { readonly status: 'blocked'; readonly blockers: ProviderDeletionBlockers }
  | { readonly status: 'clear'; readonly impact: ProviderDeletionImpact }

export type DeleteProviderResult =
  | { readonly status: 'deleted' }
  | { readonly status: 'blocked'; readonly blockers: ProviderDeletionBlockers }
  | { readonly status: 'missing' }

type JsonObject = Record<string, unknown>

type SettingsRow = {
  providers: readonly ProviderInstance[]
  profiles: readonly ModelProfile[]
  defaultProviderId: string | null
  embeddingProviderId: string | null
  defaultStorySettings: string | null
}

type ScannedStory = { id: string; title: string; settings: string | null }

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// Read as text past the column's JSON mapper: json_valid nulls a malformed blob in SQL, so one bad
// blob reads as no settings and never fails the inspection.
function validJsonText(column: AnyColumn): SQL<string | null> {
  return sql<string | null>`CASE WHEN json_valid(${column}) THEN ${column} END`
}

// Plain property guards, never the settings schema: one wrong-shaped key must not hide a blocker.
function parseJsonObject(text: string | null): JsonObject | null {
  if (text === null) return null
  try {
    const parsed: unknown = JSON.parse(text)
    return isJsonObject(parsed) ? parsed : null
  } catch {
    return null
  }
}

function embedsThrough(settings: JsonObject, providerId: string): boolean {
  return settings.embeddingBackend === 'provider' && settings.embedding_provider_id === providerId
}

function overridesOn(settings: JsonObject, providerId: string): boolean {
  const models = settings.models
  if (!isJsonObject(models)) return false
  return STORY_OVERRIDE_TARGETS.some((target) => {
    const override = models[target]
    return isJsonObject(override) && override.providerId === providerId
  })
}

async function readSettingsRow(db: DbCtx['db']): Promise<SettingsRow | undefined> {
  const [row] = await db
    .select({
      providers: appSettings.providers,
      profiles: appSettings.profiles,
      defaultProviderId: appSettings.defaultProviderId,
      embeddingProviderId: appSettings.embeddingProviderId,
      defaultStorySettings: validJsonText(appSettings.defaultStorySettings),
    })
    .from(appSettings)
    .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
  return row
}

// The one scan the blockers and the impact both read, in the dialogs' recency order.
async function readStoryScan(db: DbCtx['db']): Promise<ScannedStory[]> {
  const rows = await db
    .select({ id: stories.id, title: stories.title, settings: validJsonText(stories.settings) })
    .from(stories)
    .where(and(ne(stories.status, 'draft'), isNotNull(stories.settings)))
    .orderBy(
      desc(sql`coalesce(${stories.lastOpenedAt}, ${stories.updatedAt})`),
      desc(stories.updatedAt),
      asc(stories.id),
    )
  return rows
}

/**
 * What deleting the provider would block on or leave dangling, read without writing: `missing` when
 * the row holds no such provider, else every blocker that holds, else the impact. Titles are raw;
 * the dialog cuts and blanks them.
 */
export async function inspectProviderDeletion(
  providerId: string,
  db: DbCtx['db'],
): Promise<ProviderDeletionInspection> {
  const row = await readSettingsRow(db)
  if (row === undefined || !row.providers.some((provider) => provider.id === providerId))
    return { status: 'missing' }
  const embedderStories: ProviderDeletionStory[] = []
  const overrideStories: ProviderDeletionStory[] = []
  for (const story of await readStoryScan(db)) {
    const settings = parseJsonObject(story.settings)
    if (settings === null) continue
    const named = { id: story.id, title: story.title }
    if (embedsThrough(settings, providerId)) embedderStories.push(named)
    if (overridesOn(settings, providerId)) overrideStories.push(named)
  }
  const blockers: ProviderDeletionBlockers = {
    isDefault: row.defaultProviderId === providerId,
    appEmbedder:
      row.embeddingProviderId === providerId &&
      parseJsonObject(row.defaultStorySettings)?.embeddingBackend === 'provider',
    stories: embedderStories,
  }
  if (blockers.isDefault || blockers.appEmbedder || blockers.stories.length > 0)
    return { status: 'blocked', blockers }
  return {
    status: 'clear',
    impact: {
      profileIds: row.profiles
        .filter((profile) => profile.modelRef?.providerId === providerId)
        .map((profile) => profile.id),
      stories: overrideStories,
    },
  }
}

// An absent backend key and a malformed blob read as not `provider`, as the inspection reads them.
function backendIsProvider(column: AnyColumn): SQL {
  return sql`CASE WHEN json_valid(${column})
    THEN json_extract(${column}, '$.embeddingBackend') IS 'provider' ELSE 0 END`
}

function providerDeletionGuard(providerId: string): BatchGuard {
  return {
    at: 'before',
    violated: sql`${appSettings.defaultProviderId} IS ${providerId}
      OR (${appSettings.embeddingProviderId} IS ${providerId}
        AND ${backendIsProvider(appSettings.defaultStorySettings)})
      OR EXISTS (SELECT 1 FROM ${stories} WHERE ${stories.status} <> 'draft'
        AND ${backendIsProvider(stories.settings)}
        AND CASE WHEN json_valid(${stories.settings})
          THEN json_extract(${stories.settings}, '$.embedding_provider_id') IS ${providerId}
          ELSE 0 END)`,
    // The guarded row holds no stories, so the writer judges a refused batch by inspecting again.
    refusal: () => null,
  }
}

function removeProviderOp(db: DbCtx['db'], providerId: string): SqlOp {
  return appSettingsUpdateOp(db, {
    providers: sql`(SELECT json_group_array(json(p.value))
      FROM json_each(${appSettings.providers}) p
      WHERE json_extract(p.value, '$.id') IS NOT ${providerId})`,
  })
}

/**
 * Removes the provider's element and nothing else, leaving every reference to it as data. A blocker
 * that lands after the inspection fails the batch through the guard, and the result is `blocked`
 * with what a second inspection finds; a failure no blocker explains throws. A failed re-read after
 * the delete throws `AppSettingsStaleStoreError`, the provider gone.
 */
export async function deleteProvider(
  providerId: string,
  ctx: DbCtx,
): Promise<DeleteProviderResult> {
  const inspection = await inspectProviderDeletion(providerId, ctx.db)
  if (inspection.status === 'missing') {
    // A card the store still shows goes with the re-read; a failed one changes nothing here.
    await rehydrateAppSettings(ctx.db)
    return inspection
  }
  if (inspection.status === 'blocked') return inspection
  try {
    await runGuarded(
      [providerDeletionGuard(providerId)],
      [removeProviderOp(ctx.db, providerId)],
      ctx,
    )
  } catch (error) {
    const again = await inspectProviderDeletion(providerId, ctx.db).catch(() => null)
    if (again?.status === 'blocked') return again
    throw error
  }
  await rehydrateOrThrowStale(ctx)
  return { status: 'deleted' }
}

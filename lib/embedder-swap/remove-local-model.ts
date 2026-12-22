import { asc, desc, sql } from 'drizzle-orm'

import {
  branches,
  db,
  runInTransaction,
  stories,
  storySettingsSchema,
  type DbCtx,
  type StorySettings,
} from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  removeInstalledLocal,
  sanitizeModelDirName,
  tryMarkLocalModelForRemoval,
} from '@/lib/embedder'
import { currentStoryStore, generationStore } from '@/lib/stores'
import { messageOf } from '@/lib/thrown'

import {
  drainRunningStoryIds,
  markerTarget,
  storyAdmissionOwner,
  storyIdsWithAdmittedLocalTarget,
} from './app-deps'
import { refreshInstalledModels } from './installed-models'

export type LocalModelUser = { storyId: string; title: string }

export type LocalModelActivity = 'generating' | 'updating-memory' | 're-indexing'

export type BusyLocalModelUser = LocalModelUser & { activity: LocalModelActivity }

export type RemoveLocalModelRefusal =
  | { kind: 'stories'; stories: readonly [BusyLocalModelUser, ...BusyLocalModelUser[]] }
  | { kind: 'held' }

export type RemoveLocalModelResult =
  | { status: 'removed' }
  | { status: 'refused'; refusal: RemoveLocalModelRefusal }
  | { status: 'failed'; message: string }

/** A blob that fails its schema keeps only the local model the settings repair carries. */
type StoredSettings =
  | { parsed: true; settings: StorySettings }
  | { parsed: false; carriedLocalModelId: string | null }

type StoryRead = {
  storyId: string
  title: string
  isDraft: boolean
  stored: StoredSettings
}

const defaultCtx = (): DbCtx => ({ db, runInTransaction })

// Read as text, past the column's JSON mapper: json_valid nulls a malformed blob in SQL,
// which reads as no settings, so one bad blob never fails every remove.
const settingsText = sql<
  string | null
>`CASE WHEN json_valid(${stories.settings}) THEN ${stories.settings} END`

const UNREADABLE: StoredSettings = { parsed: false, carriedLocalModelId: null }

function readStoredSettings(text: string | null): StoredSettings {
  if (text == null) return UNREADABLE
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return UNREADABLE
  }
  const parsed = storySettingsSchema.safeParse(raw)
  if (parsed.success) return { parsed: true, settings: parsed.data }
  return { parsed: false, carriedLocalModelId: repairCarriedLocalModelId(raw) }
}

/** As `resetStorySettings` carries it: a local backend and a non-blank model id, both or neither. */
function repairCarriedLocalModelId(raw: unknown): string | null {
  const fields = (raw ?? {}) as Record<string, unknown>
  const backend = storySettingsSchema.shape.embeddingBackend.safeParse(fields.embeddingBackend)
  const modelId = fields.embedding_model_id
  return backend.success &&
    backend.data === 'local' &&
    typeof modelId === 'string' &&
    modelId.trim() !== ''
    ? modelId
    : null
}

/** Every story, in the deletion dialogs' recency order. */
async function readStories(ctx: DbCtx): Promise<StoryRead[]> {
  const rows = await ctx.db
    .select({
      storyId: stories.id,
      title: stories.title,
      status: stories.status,
      settings: settingsText,
    })
    .from(stories)
    .orderBy(
      desc(sql`coalesce(${stories.lastOpenedAt}, ${stories.updatedAt})`),
      desc(stories.updatedAt),
      asc(stories.id),
    )
  return rows.map((row) => ({
    storyId: row.storyId,
    title: row.title,
    isDraft: row.status === 'draft',
    stored: readStoredSettings(row.settings),
  }))
}

async function readBranchIdsByStory(ctx: DbCtx): Promise<Map<string, string[]>> {
  const rows = await ctx.db.select({ id: branches.id, storyId: branches.storyId }).from(branches)
  const byStory = new Map<string, string[]>()
  for (const row of rows) byStory.set(row.storyId, [...(byStory.get(row.storyId) ?? []), row.id])
  return byStory
}

function usesFolder(settings: StorySettings, folder: string): boolean {
  if (
    settings.embeddingBackend === 'local' &&
    sanitizeModelDirName(settings.embedding_model_id) === folder
  )
    return true
  if (settings.embedding_swap_target == null) return false
  const target = markerTarget(settings)
  return target?.backend === 'local' && sanitizeModelDirName(target.modelId) === folder
}

function storedUsesFolder(stored: StoredSettings, folder: string): boolean {
  if (stored.parsed) return usesFolder(stored.settings, folder)
  return (
    stored.carriedLocalModelId != null &&
    sanitizeModelDirName(stored.carriedLocalModelId) === folder
  )
}

function activityOf(storyId: string, branchIds: readonly string[]): LocalModelActivity | null {
  const owner = storyAdmissionOwner(storyId)
  if (generationStore.isStoryGenerating(storyId, branchIds) || owner === 'turn') return 'generating'
  if (owner === 'embedder') return 're-indexing'
  if (drainRunningStoryIds().includes(storyId)) return 'updating-memory'
  return null
}

/**
 * Non-draft stories whose settings select the model, or whose stored marker targets it, on the
 * local backend; drafts are left out as the deletion dialogs leave them out.
 */
export async function listLocalModelUsers(
  modelId: string,
  ctx: DbCtx = defaultCtx(),
): Promise<LocalModelUser[]> {
  const folder = sanitizeModelDirName(modelId)
  return (await readStories(ctx))
    .filter((row) => !row.isDraft && storedUsesFolder(row.stored, folder))
    .map(({ storyId, title }) => ({ storyId, title }))
}

/**
 * Deletes a local model's folder unless a story using it, or a call on it, is running. The check
 * and the removal mark are one synchronous step, so an embed admitted after it fails as an
 * embedder error instead of reading deleted files.
 */
export async function removeLocalModel(
  modelId: string,
  ctx: DbCtx = defaultCtx(),
): Promise<RemoveLocalModelResult> {
  const folder = sanitizeModelDirName(modelId)
  const [rows, branchIdsByStory] = await Promise.all([readStories(ctx), readBranchIdsByStory(ctx)])

  // No await from here until the mark is set.
  const involved = new Map<string, readonly string[]>()
  for (const row of rows) {
    if (storedUsesFolder(row.stored, folder))
      involved.set(row.storyId, branchIdsByStory.get(row.storyId) ?? [])
  }
  const open = currentStoryStore.getCurrentStory()
  if (open != null && usesFolder(open.settings, folder)) {
    const known = involved.get(open.storyId) ?? branchIdsByStory.get(open.storyId) ?? []
    // The current branch may be a fork made current after the branches were read.
    involved.set(open.storyId, known.includes(open.branchId) ? known : [...known, open.branchId])
  }
  for (const storyId of storyIdsWithAdmittedLocalTarget(modelId)) {
    if (!involved.has(storyId)) involved.set(storyId, branchIdsByStory.get(storyId) ?? [])
  }

  const rank = new Map(rows.map((row, index) => [row.storyId, index]))
  const titles = new Map(rows.map((row) => [row.storyId, row.title]))
  const busy: BusyLocalModelUser[] = []
  for (const [storyId, branchIds] of involved) {
    const activity = activityOf(storyId, branchIds)
    if (activity != null) busy.push({ storyId, title: titles.get(storyId) ?? storyId, activity })
  }
  if (busy.length > 0) {
    busy.sort(
      (a, b) =>
        (rank.get(a.storyId) ?? Number.MAX_SAFE_INTEGER) -
        (rank.get(b.storyId) ?? Number.MAX_SAFE_INTEGER),
    )
    const [first, ...rest] = busy
    return { status: 'refused', refusal: { kind: 'stories', stories: [first, ...rest] } }
  }

  const mark = tryMarkLocalModelForRemoval(modelId)
  if (!mark.ok) return { status: 'refused', refusal: { kind: 'held' } }

  let result: RemoveLocalModelResult
  try {
    const removal = await removeInstalledLocal(modelId)
    if (removal.ok) result = { status: 'removed' }
    else if ('reason' in removal) result = { status: 'refused', refusal: { kind: 'held' } }
    else result = { status: 'failed', message: removal.message }
  } catch (error) {
    result = { status: 'failed', message: messageOf(error) }
  } finally {
    mark.release()
  }
  if (result.status === 'failed') {
    logger.warn('embedder.remove_failed', { modelId, error: result.message })
  }
  // After the release: the listing drops marked folders, and a failed delete must list again.
  await refreshInstalledModels()
  return result
}

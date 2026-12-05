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
  drainRunningStoryId,
  isStoryEmbedderInFlight,
  storyAdmissionOwner,
  storyIdsWithAdmittedLocalTarget,
} from './app-deps'
import { refreshInstalledModels } from './installed-models'

export type LocalModelUser = { storyId: string; title: string }

export type LocalModelActivity = 'generating' | 'updating-memory' | 're-indexing'

export type RemoveLocalModelRefusal =
  | { kind: 'stories'; stories: (LocalModelUser & { activity: LocalModelActivity })[] }
  | { kind: 'held' }

export type RemoveLocalModelResult =
  | { status: 'removed' }
  | { status: 'refused'; refusal: RemoveLocalModelRefusal }
  | { status: 'failed'; message: string }

/** The keys that place a story on an embedder, each one kept only when it is well-typed. */
type EmbeddingFields = Partial<
  Pick<
    StorySettings,
    'embeddingBackend' | 'embedding_model_id' | 'embedding_swap_target' | 'embedding_swap_backend'
  >
>

type StoryRead = {
  storyId: string
  title: string
  isDraft: boolean
  embedding: EmbeddingFields
}

const defaultCtx = (): DbCtx => ({ db, runInTransaction })

// Read as text, past the column's JSON mapper: json_valid nulls a malformed blob in SQL,
// which reads as no fields, so one bad blob never fails every remove.
const settingsText = sql<
  string | null
>`CASE WHEN json_valid(${stories.settings}) THEN ${stories.settings} END`

const settingsShape = storySettingsSchema.shape

// Key by key, not the whole schema: the settings repair keeps a schema-failing blob's backend and
// model id, so a bad key elsewhere must not hide a story the repair puts back on the model.
function readEmbeddingFields(text: string | null): EmbeddingFields {
  if (text == null) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return {}
  }
  const raw = (parsed ?? {}) as Record<string, unknown>
  const backend = settingsShape.embeddingBackend.safeParse(raw.embeddingBackend)
  const modelId = settingsShape.embedding_model_id.safeParse(raw.embedding_model_id)
  const target = settingsShape.embedding_swap_target.safeParse(raw.embedding_swap_target)
  const targetBackend = settingsShape.embedding_swap_backend.safeParse(raw.embedding_swap_backend)
  return {
    embeddingBackend: backend.success ? backend.data : undefined,
    embedding_model_id: modelId.success ? modelId.data : undefined,
    embedding_swap_target: target.success ? target.data : undefined,
    embedding_swap_backend: targetBackend.success ? targetBackend.data : undefined,
  }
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
    embedding: readEmbeddingFields(row.settings),
  }))
}

async function readBranchIdsByStory(ctx: DbCtx): Promise<Map<string, string[]>> {
  const rows = await ctx.db.select({ id: branches.id, storyId: branches.storyId }).from(branches)
  const byStory = new Map<string, string[]>()
  for (const row of rows) byStory.set(row.storyId, [...(byStory.get(row.storyId) ?? []), row.id])
  return byStory
}

function usesFolder(fields: EmbeddingFields, folder: string): boolean {
  if (
    fields.embeddingBackend === 'local' &&
    fields.embedding_model_id != null &&
    sanitizeModelDirName(fields.embedding_model_id) === folder
  )
    return true
  if (fields.embedding_swap_target == null) return false
  // An absent marker backend means the target shares the story's backend.
  const targetBackend = fields.embedding_swap_backend ?? fields.embeddingBackend
  return targetBackend === 'local' && sanitizeModelDirName(fields.embedding_swap_target) === folder
}

function activityOf(storyId: string, branchIds: readonly string[]): LocalModelActivity | null {
  const owner = storyAdmissionOwner(storyId)
  if (generationStore.isStoryGenerating(storyId, branchIds) || owner === 'turn') return 'generating'
  if (owner === 'embedder' || isStoryEmbedderInFlight(storyId)) return 're-indexing'
  if (drainRunningStoryId() === storyId) return 'updating-memory'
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
    .filter((row) => !row.isDraft && usesFolder(row.embedding, folder))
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
    if (usesFolder(row.embedding, folder))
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
  const busy: (LocalModelUser & { activity: LocalModelActivity })[] = []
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
    return { status: 'refused', refusal: { kind: 'stories', stories: busy } }
  }

  const mark = tryMarkLocalModelForRemoval(modelId)
  if (!mark.ok) return { status: 'refused', refusal: { kind: 'held' } }

  let result: RemoveLocalModelResult
  try {
    const removal = await removeInstalledLocal(modelId)
    result = removal.ok ? { status: 'removed' } : { status: 'failed', message: removal.message }
  } catch (error) {
    result = { status: 'failed', message: messageOf(error) }
  } finally {
    mark.release()
  }
  if (result.status === 'failed') {
    logger.warn('embedder.remove_failed', { modelId, error: result.message })
  }
  // After the release: the listing drops marked folders, and a failed delete must list again.
  await refreshInstalledModels().catch((error: unknown) => {
    logger.warn('embedder.installed_refresh_failed', { error: messageOf(error) })
  })
  return result
}
